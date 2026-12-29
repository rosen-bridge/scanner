import { difference, pick } from 'lodash-es';

import { AbstractLogger, DummyLogger } from '@rosen-bridge/abstract-logger';
import {
  DataSource,
  EntityManager,
  EntityTarget,
  FindOptionsWhere,
  In,
  Repository,
  SelectQueryBuilder,
} from '@rosen-bridge/extended-typeorm';
import JsonBigInt from '@rosen-bridge/json-bigint';
import { BlockInfo } from '@rosen-bridge/scanner-interfaces';

import { AbstractEntityData, EntityInfo } from '../../interfaces';
import { AbstractErgoEntity } from '../entities/abstractErgoEntity';

export abstract class AbstractErgoAction<
  ExtractedData extends AbstractEntityData,
  ExtractorEntity extends AbstractErgoEntity,
> {
  protected readonly repository: Repository<ExtractorEntity>;

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly repo: EntityTarget<ExtractorEntity>,
    protected readonly logger: AbstractLogger = new DummyLogger(),
  ) {
    this.repository = this.dataSource.getRepository(repo);
  }

  /**
   * create the database entity from extracted data and block information
   */
  protected abstract createEntity: (
    data: ExtractedData[],
    block: BlockInfo,
    extractor: string,
  ) => Array<Omit<ExtractorEntity, 'id'>>;

  /**
   * convert the database entity back to raw data
   */
  protected abstract convertEntityToData: (
    entities: ExtractorEntity[],
  ) => ExtractedData[];

  /**
   * run the function using the given manager, without starting a transaction
   * if there is no manager, run it in its own atomic transaction
   * @param manager
   * @param fn
   * @returns result of the function
   */
  protected runWithManager = async <T>(
    manager: EntityManager | undefined,
    fn: (manager: EntityManager) => Promise<T>,
  ): Promise<T> => {
    if (manager) return await fn(manager);
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const result = await fn(queryRunner.manager);
      await queryRunner.commitTransaction();
      return result;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  };

  /**
   * insert entities extracted from a block to database
   * @param manager
   * @param entitiesToInsert
   * @param block
   * @param extractor
   */
  protected insertEntities = async (
    manager: EntityManager,
    entitiesToInsert: Array<ExtractedData>,
    block: BlockInfo,
    extractor: string,
  ) => {
    const repository = manager.getRepository(this.repo);
    await repository.insert(
      this.createEntity(entitiesToInsert, block, extractor) as any, // eslint-disable-line @typescript-eslint/no-explicit-any
    );
  };

  /**
   * update an entity in the database
   * @param manager
   * @param updatedEntity
   * @param block
   * @param extractor
   */
  protected updateEntity = async (
    manager: EntityManager,
    updatedEntity: ExtractedData,
    block: BlockInfo,
    extractor: string,
  ) => {
    const repository = manager.getRepository(this.repo);
    const entity = this.createEntity([updatedEntity], block, extractor)[0];
    await repository.update(
      {
        identifier: entity.identifier,
        extractor: extractor,
      } as FindOptionsWhere<ExtractorEntity>,
      entity as any, // eslint-disable-line @typescript-eslint/no-explicit-any
    );
  };

  /**
   * delete all database records that were created from a specific block
   * @param manager
   * @param extractor
   * @param block
   * @returns
   */
  protected deleteBlockRecords = async (
    manager: EntityManager,
    extractor: string,
    block: string,
  ): Promise<ExtractedData[]> => {
    const repository = manager.getRepository(this.repo);
    const deletedData = await repository.find({
      where: {
        extractor: extractor,
        block: block,
      } as FindOptionsWhere<ExtractorEntity>,
    });
    await repository.delete({
      extractor: extractor,
      block: block,
    } as unknown as FindOptionsWhere<ExtractorEntity>);
    return this.convertEntityToData(deletedData);
  };

  /**
   * override this method to revert the updates made to entities when a block is deleted
   * e.g., mark boxes as unspent, update related entities, etc.
   * @param manager
   * @param extractor
   * @param block
   * @returns
   */
  protected revertBlockUpdates = async (
    manager: EntityManager, // eslint-disable-line @typescript-eslint/no-unused-vars
    extractor: string, // eslint-disable-line @typescript-eslint/no-unused-vars
    block: string, // eslint-disable-line @typescript-eslint/no-unused-vars
  ): Promise<ExtractorEntity[]> => {
    return [];
  };

  /**
   * delete extracted data from a specific block
   * if an entity is updated using the data in this block revert the update
   * if an entity is created in this block remove it from database
   * @param block
   * @param extractor
   * @param manager entity manager of the block transaction, or undefined to
   * run in its own transaction
   * @return deleted items and updated entity identifiers
   */
  deleteBlockData = async (
    block: string,
    extractor: string,
    manager: EntityManager | undefined,
  ): Promise<{ deletedData: ExtractedData[]; updatedData: EntityInfo[] }> => {
    this.logger.info(
      `Deleting data in block ${block} and extractor ${extractor}`,
    );
    const result = await this.runWithManager(manager, async (manager) => {
      const updatedData = await this.revertBlockUpdates(
        manager,
        extractor,
        block,
      );
      const deletedData = await this.deleteBlockRecords(
        manager,
        extractor,
        block,
      );
      return {
        deletedData,
        updatedData: updatedData.map((data) => pick(data, 'identifier')),
      };
    });
    this.logger.debug(
      `Deleted data successfully in block ${block} and extractor ${extractor}`,
    );
    return result;
  };

  /**
   * insert all extracted entity data in an atomic transaction
   * update the data if a entity with the same id is already stored in db
   * @param entities
   * @param block
   * @param extractor
   * @param manager entity manager of the block transaction, or undefined to
   * run in its own transaction
   * @return true if the entities are stored successfully
   * in case of any problem, throws the error if a manager is given and returns
   * false otherwise
   */
  storeEntities = async (
    entities: Array<ExtractedData>,
    block: BlockInfo,
    extractor: string,
    manager: EntityManager | undefined,
  ): Promise<boolean> => {
    this.logger.debug(
      `Storing entities in block ${block.hash} and ${extractor} extractor`,
    );
    try {
      await this.runWithManager(manager, (manager) =>
        this.insertOrUpdateEntities(manager, entities, block, extractor),
      );
      return true;
    } catch (e) {
      this.logger.error(`An error occurred during store entities action: ${e}`);
      if (manager) throw e;
      return false;
    }
  };

  /**
   * insert new entities and update the ones already stored in db
   * @param manager
   * @param entities
   * @param block
   * @param extractor
   */
  private insertOrUpdateEntities = async (
    manager: EntityManager,
    entities: Array<ExtractedData>,
    block: BlockInfo,
    extractor: string,
  ): Promise<void> => {
    const repository = manager.getRepository(this.repo);
    const dbEntityIdentifiers = (
      await repository.findBy({
        identifier: In(entities.map((item) => item.identifier)),
        extractor: extractor,
      } as FindOptionsWhere<ExtractorEntity>)
    ).map((entity) => entity.identifier);
    if (dbEntityIdentifiers.length > 0)
      this.logger.debug(
        `Found stored entities with same identifier`,
        dbEntityIdentifiers,
      );

    const entitiesToUpdate = entities.filter((entity) =>
      dbEntityIdentifiers.includes(entity.identifier),
    );
    const entitiesToInsert = difference(entities, entitiesToUpdate);

    if (entitiesToInsert.length > 0) {
      this.logger.debug(
        `Inserting ${entitiesToInsert.length} new entities to database`,
      );
      await this.insertEntities(manager, entitiesToInsert, block, extractor);
    }
    if (entitiesToUpdate.length > 0)
      this.logger.info(
        `Updating entities with following Ids in the database: [${entitiesToUpdate
          .map((entity) => entity.identifier)
          .join(', ')}]`,
      );
    for (const entity of entitiesToUpdate) {
      this.logger.debug(
        `Updating entities in database [${JsonBigInt.stringify(entity)}]`,
      );
      await this.updateEntity(manager, entity, block, extractor);
    }
  };

  /**
   * remove all existing data for the extractor
   * @param extractorId
   */
  removeAllData = async (extractorId: string) => {
    this.logger.debug(`Removing all old data for extractor ${extractorId}`);
    await this.repository.delete({
      extractor: extractorId,
    } as FindOptionsWhere<ExtractorEntity>);
  };

  /**
   * Builds a query that returns used blocks by selecting the `block` column from the `ExtractorEntity` repository,
   * filtered by the provided `extractorId`
   *
   * @param extractorId - Identifier of the extractor
   * @returns A query builder selecting used blocks
   */
  createUsedBlocksQuery = (
    extractorId: string,
  ): SelectQueryBuilder<ExtractorEntity>[] => {
    return [
      this.repository
        .createQueryBuilder('extractorEntity')
        .select('extractorEntity.block', 'block')
        .where('extractorEntity.extractor = :extractorId', { extractorId }),
    ];
  };
}
