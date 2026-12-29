import {
  AbstractExtractor,
  BlockTransactionContext,
} from '@rosen-bridge/abstract-extractor';
import {
  DataSource,
  EntityManager,
  ObjectLiteral,
  SelectQueryBuilder,
} from '@rosen-bridge/extended-typeorm';
import {
  BlockInfo,
  Block,
  AbstractNetworkConnector,
} from '@rosen-bridge/scanner-interfaces';

import { WebSocketScanner } from '../../../lib';
import { BlockEntity } from '../../../lib/entities/blockEntity';
import { ExtractorStatusEntity } from '../../../lib/entities/extractorStatusEntity';
import { migrations } from '../../../lib/migrations';
import { GeneralScanner } from '../../../lib/scanner/abstract/generalScanner';
import { AbstractScanner } from '../../../lib/scanner/abstract/scanner';
import { BlockDbAction } from '../../../lib/scanner/action';
import { BlockCleanupConfig } from './../../../lib/scanner/interfaces';

export interface TestTransaction {
  height: number;
  blockHash: string;
}

export class ExtractorTest extends AbstractExtractor<
  TestTransaction,
  ObjectLiteral
> {
  id: string;
  forked: Array<string>;
  txs: Array<{ txs: Array<TestTransaction>; block: BlockInfo }>;

  constructor(id: string) {
    super();
    this.id = id;
    this.forked = [];
    this.txs = [];
  }

  processTransactions = (
    txs: Array<TestTransaction>,
    block: BlockInfo,
    ctx: BlockTransactionContext, // eslint-disable-line @typescript-eslint/no-unused-vars
  ): Promise<boolean> => {
    this.txs.push({ txs, block });
    return Promise.resolve(true);
  };

  getId = (): string => {
    return this.id;
  };
  forkBlock = (
    hash: string,
    ctx: BlockTransactionContext, // eslint-disable-line @typescript-eslint/no-unused-vars
  ): Promise<void> => {
    this.forked.push(hash);
    return Promise.resolve();
  };
  initializeData = () => {
    return Promise.resolve();
  };

  createUsedBlocksQuery: () => SelectQueryBuilder<ObjectLiteral>[];
}

/**
 * An extractor that stores one row for each block. There is no extracted data
 * entity in this package, so the row is an `ExtractorStatusEntity` with
 * extractor id as its `scannerId` and block hash as its `extractorId`
 */
export class StoringExtractorTest extends ExtractorTest {
  contexts: Array<BlockTransactionContext> = [];
  callbacks: Array<string> = [];

  processTransactions = async (
    txs: Array<TestTransaction>,
    block: BlockInfo,
    ctx: BlockTransactionContext,
  ): Promise<boolean> => {
    this.contexts.push(ctx);
    await ctx.manager.getRepository(ExtractorStatusEntity).insert({
      scannerId: this.id,
      extractorId: block.hash,
      updateHeight: block.height,
      updateBlockHash: block.hash,
    });
    ctx.afterCommit(() => {
      this.callbacks.push(`insert ${block.hash}`);
    });
    return true;
  };

  forkBlock = async (hash: string, ctx: BlockTransactionContext) => {
    await ctx.manager
      .getRepository(ExtractorStatusEntity)
      .delete({ scannerId: this.id, extractorId: hash });
    ctx.afterCommit(() => {
      this.callbacks.push(`delete ${hash}`);
    });
  };

  /**
   * returns hash of the blocks with stored data, sorted by height
   */
  getStoredBlocks = async (dataSource: DataSource): Promise<string[]> => {
    const rows = await dataSource
      .getRepository(ExtractorStatusEntity)
      .find({ where: { scannerId: this.id }, order: { updateHeight: 'ASC' } });
    return rows.map((row) => row.extractorId);
  };
}

/**
 * runs the function in a transaction and rolls it back
 */
export const runAndRollback = async (
  dataSource: DataSource,
  fn: (manager: EntityManager) => Promise<unknown>,
) => {
  const runner = dataSource.createQueryRunner();
  await runner.startTransaction();
  try {
    await fn(runner.manager);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
};

export class NetworkConnectorTest extends AbstractNetworkConnector<TestTransaction> {
  getBlockAtHeight = (height: number): Promise<Block> => {
    return Promise.resolve({
      parentHash: '0',
      hash: '1',
      height: height,
      timestamp: 10,
    });
  };

  getCurrentHeight = (): Promise<number> => {
    return Promise.resolve(0);
  };

  getBlockTxs = (): Promise<Array<TestTransaction>> => {
    return Promise.resolve([]);
  };
}

export class TestAbstractScanner extends AbstractScanner<TestTransaction> {
  constructor(
    private scannerName: string,
    dataSource: DataSource,
    blockCleanupConfig: BlockCleanupConfig,
  ) {
    super(blockCleanupConfig);
    this.action = new BlockDbAction(dataSource, scannerName);
  }

  name = (): string => this.scannerName;
}

export class TestGeneralScanner extends GeneralScanner<TestTransaction> {
  constructor(
    name: string,
    dataSource: DataSource,
    networkConnector: NetworkConnectorTest,
    blockCleanupConfig: BlockCleanupConfig,
    heightGap: number = 1,
  ) {
    super(
      name,
      dataSource,
      0,
      networkConnector,
      100,
      blockCleanupConfig,
      undefined,
      undefined,
      heightGap,
    );
  }

  getFirstBlock = async (): Promise<Block> => {
    return { height: 2, hash: '2', parentHash: '1', timestamp: 20 };
  };

  removeOldUnusedBlocks = () => Promise.resolve();
}

export const createDatabase = async () => {
  const dataSource = new DataSource({
    type: 'sqlite',
    database: `:memory:`,
    entities: [BlockEntity, ExtractorStatusEntity],
    synchronize: false,
    migrations: migrations.sqlite,
    logging: false,
  });
  await dataSource.initialize();
  await dataSource.runMigrations();
  return dataSource;
};

export const insertBlocks = async (
  scanner: AbstractScanner<TestTransaction>,
  count: number,
) => {
  for (let index = 1; index <= count; index++) {
    const parent = index > 1 ? `${index - 1}` : ' ';
    await scanner.action.saveBlock(
      {
        parentHash: parent,
        hash: `${index}`,
        height: index,
        timestamp: 10 * index,
      },
      scanner.action.dataSource.manager,
    );
  }
};

export class TestWebSocketScanner extends WebSocketScanner<{ id: string }> {
  constructor(dataSource: DataSource, blockCleanupConfig: BlockCleanupConfig) {
    super('test scanner', blockCleanupConfig);
    this.action = new BlockDbAction(dataSource, this.name());
  }

  mockedTryFnCall = (fn: () => Promise<boolean>, msg: string) =>
    this.tryRunningFunction(fn, msg, () => {});

  start = async () => Promise.resolve();

  removeOldUnusedBlocks = () => Promise.resolve();

  stop = async () => Promise.resolve();
}

export class FailExtractor extends AbstractExtractor<
  { id: string },
  ObjectLiteral
> {
  forkBlock = async () => Promise.resolve();

  getId = () => 'fail extractor';

  initializeData = () => Promise.resolve();

  processTransactions = () => Promise.resolve(false);

  createUsedBlocksQuery: () => SelectQueryBuilder<ObjectLiteral>[];
}
