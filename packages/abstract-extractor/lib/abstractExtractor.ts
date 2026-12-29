import {
  EntityManager,
  ObjectLiteral,
  SelectQueryBuilder,
} from '@rosen-bridge/extended-typeorm';
import { BlockInfo } from '@rosen-bridge/scanner-interfaces';

/**
 * Context of the database transaction in which a scanner processes or forks a
 * single block. The transaction is shared by all extractors of the scanner.
 */
export interface BlockTransactionContext {
  /**
   * Entity manager of the block transaction. All database reads and writes of
   * the block must go through it.
   */
  manager: EntityManager;
  /**
   * Register a non-database side effect (callback, in-memory state change,
   * cleanup job) to run once the block transaction is committed.
   * Registered functions are dropped when the transaction is rolled back.
   */
  afterCommit: (fn: () => void | Promise<void>) => void;
  /**
   * Result of this extractor's `prepareBlock` for the block being processed
   */
  prepared?: unknown;
}

/**
 * Base class of all extractors.
 *
 * The scanner processes (and forks) each block in one database transaction,
 * and passes its context to `processTransactions` and `forkBlock`. Every
 * implementation must respect these rules (TypeScript does not reject an
 * implementation that leaves the `ctx` parameter out):
 * - Read and write the database only through `ctx.manager`. Opening another
 *   transaction blocks forever on SQLite, and on Postgres its writes are not
 *   atomic with the block.
 * - Use the same `DataSource` as the scanner, as `ctx.manager` belongs to it.
 * - Register every non-database side effect with `ctx.afterCommit`.
 * - Fetch blockchain or any other network data only in `prepareBlock`.
 */
export abstract class AbstractExtractor<
  TransactionType,
  ExtractorEntity extends ObjectLiteral,
> {
  /**
   * Fetch the network data required to process a block. The scanner calls it
   * before opening the block transaction, and passes the result to
   * `processTransactions` as `ctx.prepared`.
   * It must not write to the database, trigger callbacks or change in-memory
   * state, as it is called again if the block is retried.
   * Override it only if the extractor needs such data.
   *
   * @param txs - List of transactions or blockchain data structures in the block
   * @param block - Block information containing metadata about the block
   * @returns Promise<unknown> - the prepared data, `undefined` by default
   */
  prepareBlock = async (
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    txs: Array<TransactionType>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    block: BlockInfo,
  ): Promise<unknown> => {
    return undefined;
  };

  /**
   * Process a list of transactions (or other blockchain data) in a block and store required information.
   * This method is the core of the extraction process and should be implemented to handle
   * the specific data extraction logic for your blockchain.
   *
   * @param txs - List of transactions or blockchain data structures in the block
   * @param block - Block information containing metadata about the block
   * @param ctx - Context of the block transaction
   * @returns Promise<boolean> - true if the process completed successfully, false otherwise
   */
  abstract processTransactions: (
    txs: Array<TransactionType>,
    block: BlockInfo,
    ctx: BlockTransactionContext,
  ) => Promise<boolean>;

  /**
   * Return a unique identifier for this extractor.
   * This ID must be unique across all extractors in the system to prevent conflicts.
   *
   * @returns string - Unique extractor identifier
   */
  abstract getId: () => string;

  /**
   * Fork (rollback) one block and remove all stored information for this block.
   * This is essential for handling blockchain reorganizations where blocks
   * need to be removed from the database.
   *
   * @param hash - Block hash to fork/remove
   * @param ctx - Context of the block transaction
   */
  abstract forkBlock: (
    hash: string,
    ctx: BlockTransactionContext,
  ) => Promise<void>;

  /**
   * Initialize extractor database with historical data created below the initial height.
   * This method is called during extractor setup to populate the database with
   * data that existed before the scanner started monitoring.
   *
   * @param initialBlock - The block from which to start scanning (initial height)
   */
  abstract initializeData: (initialBlock: BlockInfo) => Promise<void>;

  /**
   * hasEventInHeightRange used by the scanner's fast-forward mechanism.
   * During a large sync, instead of fetching and processing thousands of blocks one by one,
   * the scanner checks this method. If an external API or node can confirm that *no relevant events*
   * exist in the `[fromHeight, toHeight]` range, return `false`. The scanner will then skip fetching
   * these blocks entirely, vastly improving sync speed.
   * Returns `true`, forcing the scanner to safely process every single block sequentially.
   *
   * @param fromHeight - The starting block height of the chunk being evaluated.
   * @param toHeight - The ending block height of the chunk.
   * @returns {Promise<boolean>} `true` if events exist (or if unknown). `false` ONLY if it's guaranteed the range is empty.
   */
  public hasEventInHeightRange = async (
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    fromHeight: number,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    toHeight: number,
  ): Promise<boolean> => {
    return true;
  };

  /**
   * Create a list of query for used blocks associated with the given `extractorId`
   * This method only builds the query and does not execute it
   *
   * @returns A list of TypeORM SelectQueryBuilder that selects used block values or
   * `undefined` if the extractor has no associated entity
   */
  abstract createUsedBlocksQuery: () => SelectQueryBuilder<ExtractorEntity>[];
}
