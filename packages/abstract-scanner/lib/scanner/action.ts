import { uniqueId } from 'lodash-es';

import { BlockTransactionContext } from '@rosen-bridge/abstract-extractor';
import { AbstractLogger, DummyLogger } from '@rosen-bridge/abstract-logger';
import {
  DataSource,
  DeleteResult,
  EntityManager,
  MoreThanOrEqual,
  Repository,
  In,
  ObjectLiteral,
  QueryRunner,
  SelectQueryBuilder,
} from '@rosen-bridge/extended-typeorm';
import { Block } from '@rosen-bridge/scanner-interfaces';

import { BlockEntity } from '../entities/blockEntity';
import { ExtractorStatusEntity } from '../entities/extractorStatusEntity';

export class BlockDbAction {
  readonly blockRepository: Repository<BlockEntity>;
  readonly extractorStatusRepository: Repository<ExtractorStatusEntity>;
  readonly dataSource: DataSource;
  readonly scannerName: string;
  readonly logger: AbstractLogger;

  constructor(
    dataSource: DataSource,
    scannerName: string,
    logger?: AbstractLogger,
  ) {
    this.blockRepository = dataSource.getRepository(BlockEntity);
    this.extractorStatusRepository = dataSource.getRepository(
      ExtractorStatusEntity,
    );
    this.dataSource = dataSource;
    this.scannerName = scannerName;
    this.logger = logger ? logger : new DummyLogger();
  }

  readonly name = () => this.scannerName;

  /**
   * get last saved block
   * @return Promise<BlockEntity or undefined>
   */
  getLastSavedBlock = async (): Promise<BlockEntity | undefined> => {
    const lastBlock = await this.blockRepository.find({
      where: { scanner: this.name() },
      order: { height: 'DESC' },
      take: 1,
    });
    if (lastBlock.length !== 0) {
      return lastBlock[0];
    } else {
      return undefined;
    }
  };

  /**
   * get last n stored blocks in database
   * @param skip
   * @param count
   */
  getLastSavedBlocks = async (
    skip: number,
    count: number,
  ): Promise<Array<BlockEntity>> => {
    return await this.blockRepository.find({
      where: { scanner: this.name() },
      order: { height: 'DESC' },
      skip: skip,
      take: count,
    });
  };

  /**
   * get first saved block
   * @return Promise<BlockEntity or undefined>
   */
  getFirstSavedBlock = async (): Promise<BlockEntity | undefined> => {
    const lastBlock = await this.blockRepository.find({
      where: { scanner: this.name() },
      order: { height: 'ASC' },
      take: 1,
    });
    if (lastBlock.length !== 0) {
      return lastBlock[0];
    } else {
      return undefined;
    }
  };

  /**
   * get block hash and height
   * @param height
   * @return Promise<BlockEntity|undefined>
   */
  getBlockAtHeight = async (
    height: number,
  ): Promise<BlockEntity | undefined> => {
    const block = await this.blockRepository.findOneBy({
      height: height,
      scanner: this.name(),
    });
    if (block !== null) {
      return block;
    } else {
      return undefined;
    }
  };

  /**
   * get block with entered blockhash
   * @param hash
   */
  getBlockWithHash = async (hash: string) => {
    return this.blockRepository.findOneBy({
      hash: hash,
      scanner: this.name(),
    });
  };

  /**
   * run the function in a single database transaction
   * - if it succeeds, commit the transaction and then run the functions
   *   registered with `afterCommit` in order; their errors are only logged
   * - if it returns false or throws, roll back the transaction and drop the
   *   registered functions
   * @param fn
   * @returns result of the function
   * @throws error of the function, after the rollback
   */
  runInBlockTransaction = async <T>(
    fn: (ctx: BlockTransactionContext) => Promise<T | false>,
  ): Promise<T | false> => {
    const hooks: Array<() => void | Promise<void>> = [];
    let result: T | false;
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      await runner.startTransaction();
      try {
        result = await fn({
          manager: runner.manager,
          afterCommit: (hook) => {
            hooks.push(hook);
          },
        });
        if (result === false) {
          await runner.rollbackTransaction();
          return false;
        }
        await runner.commitTransaction();
      } catch (e) {
        if (runner.isTransactionActive) await this.rollback(runner);
        throw e;
      }
    } finally {
      await runner.release();
    }
    for (const hook of hooks) {
      try {
        await hook();
      } catch (e) {
        this.logger.error(`An error occurred in an after commit hook: ${e}`);
        if (e instanceof Error && e.stack) this.logger.error(e.stack);
      }
    }
    return result;
  };

  /**
   * roll back the transaction of a failed block
   * a rollback error is only logged, to not hide the original error
   * @param runner
   */
  private rollback = async (runner: QueryRunner): Promise<void> => {
    try {
      await runner.rollbackTransaction();
    } catch (e) {
      this.logger.error(`Failed to roll back the block transaction: ${e}`);
    }
  };

  /**
   * it deletes every block that more than or equal height
   * @param height
   * @param manager entity manager of the block transaction, if there is any
   * @return Promise<DeleteResult>
   */
  removeBlocksFromHeight = async (
    height: number,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<DeleteResult> => {
    this.logger.debug(`Removing blocks from height ${height}`);
    return await manager.getRepository(BlockEntity).delete({
      height: MoreThanOrEqual(height),
      scanner: this.name(),
    });
  };

  /**
   * insert a block into database
   * @param block
   * @param manager entity manager of the block transaction
   * @returns the inserted block
   */
  saveBlock = async (
    block: Block,
    manager: EntityManager,
  ): Promise<BlockEntity> => {
    const repository = manager.getRepository(BlockEntity);
    const date = new Date(block.timestamp * 1000);
    const blockInfo = {
      height: block.height,
      hash: block.hash,
      parentHash: block.parentHash,
      scanner: this.name(),
      extra: block.extra,
      timestamp: block.timestamp,
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
    };
    this.logger.debug(
      `Inserting block with info: ${JSON.stringify(blockInfo)}`,
    );
    await repository.insert(blockInfo);
    return await repository.findOneByOrFail({
      height: block.height,
      scanner: this.name(),
    });
  };

  /**
   * Update status of the extractors to a processed block
   * @param height height of the processed block
   * @param blockHash hash of the processed block
   * @param extractorIds
   * @param manager entity manager of the block transaction
   */
  updateExtractorsStatus = async (
    height: number,
    blockHash: string,
    extractorIds: string[],
    manager: EntityManager,
  ): Promise<void> => {
    this.logger.debug(
      `Updating extractors status to block at height ${height} in scanner ${this.name()}`,
      { extractorIds },
    );
    await manager
      .getRepository(ExtractorStatusEntity)
      .update(
        { extractorId: In(extractorIds), scannerId: this.name() },
        { updateHeight: height, updateBlockHash: blockHash },
      );
  };

  /**
   * Revert status of the extractors to the parent of a forked block
   * @param height height of the forked block
   * @param parentHash parent hash of the forked block
   * @param extractorIds
   * @param manager entity manager of the block transaction
   */
  revertExtractorsStatus = async (
    height: number,
    parentHash: string,
    extractorIds: string[],
    manager: EntityManager,
  ): Promise<void> => {
    this.logger.debug(
      `Reverting extractors status to previous block at height ${height - 1}`,
    );
    await this.updateExtractorsStatus(
      height - 1,
      parentHash,
      extractorIds,
      manager,
    );
  };

  /**
   * Insert a newly initialized extractor or update an existing extractor status
   * @param extractorId
   * @param height
   * @param blockHash
   * @returns
   */
  updateOrInsertExtractorStatus = async (
    extractorId: string,
    height: number,
    blockHash: string,
  ) => {
    this.logger.debug(
      'Inserting new extractor status or Updating existing resynced extractor status',
      {
        extractorId,
        height,
        blockHash,
      },
    );
    return await this.extractorStatusRepository.save({
      scannerId: this.name(),
      extractorId,
      updateHeight: height,
      updateBlockHash: blockHash,
    });
  };

  /**
   * Return extractors` status specified by id
   * @param extractorIds
   * @returns extractors` status
   */
  getExtractorsStatus = async (
    extractorIds: string[],
  ): Promise<ExtractorStatusEntity[]> => {
    return await this.extractorStatusRepository.findBy({
      scannerId: this.name(),
      extractorId: In(extractorIds),
    });
  };

  /**
   * Generates queries with unique parameters
   *
   * @param queryBuilders
   * @returns queries and their unique parameters
   */
  generateQueriesWithUniqueParams = (
    queryBuilders: SelectQueryBuilder<ObjectLiteral>[],
  ): { queryParts: string[]; parameters: Record<string, unknown> } => {
    let queryParts: string[] = [],
      parameters: Record<string, unknown> = {};

    queryBuilders.forEach((queryBuilder) => {
      const prefix = uniqueId('query');

      const queryWithUniqueParams = queryBuilder
        .getQuery()
        .replace(/:(\w+)/g, (_, key) => `:${prefix}${key}`);

      queryParts.push(queryWithUniqueParams);

      const queryParams = queryBuilder.getParameters();
      const prefixedParams = Object.fromEntries(
        Object.entries(queryParams).map(([key, value]) => [
          `${prefix}${key}`,
          value,
        ]),
      );
      parameters = { ...parameters, ...prefixedParams };
    });

    return { queryParts, parameters };
  };

  /**
   * Removes unused blocks based on the queries retrieving used blocks
   *
   * @param extractorUsedBlocksQueries
   * @param deletedBlockCount
   * @param scannerName
   * @param thresholdTimestamp
   * @returns The hashes of the removed unused blocks
   */
  removeUnusedBlocksInBatches = async (
    extractorUsedBlocksQueries: SelectQueryBuilder<ObjectLiteral>[],
    deletedBlockCount: number,
    scannerName: string,
    thresholdTimestamp: number,
  ): Promise<void> => {
    const { queryParts, parameters } = this.generateQueriesWithUniqueParams(
      extractorUsedBlocksQueries,
    );
    const blocksToDelete = this.blockRepository
      .createQueryBuilder('blockEntity')
      .select('blockEntity.id', 'id')
      .where(`blockEntity.scanner = :scannerName`, { scannerName })
      .andWhere('blockEntity.timestamp < :thresholdTimestamp', {
        thresholdTimestamp,
      })
      .setParameters({ ...parameters })
      .orderBy('blockEntity.height', 'ASC')
      .take(deletedBlockCount);

    if (queryParts.length > 0) {
      const unionQuery = queryParts.map((sql) => `(${sql})`).join(' UNION ');
      blocksToDelete.andWhere(`blockEntity.hash NOT IN (${unionQuery})`);
    }
    await this.blockRepository
      .createQueryBuilder()
      .delete()
      .where(() => {
        return `id IN (${blocksToDelete.getQuery()})`;
      })
      .setParameters(blocksToDelete.getParameters())
      .execute();
  };
}
