import {
  AbstractExtractor,
  BlockTransactionContext,
} from '@rosen-bridge/abstract-extractor';
import { AbstractLogger, DummyLogger } from '@rosen-bridge/abstract-logger';
import { ObjectLiteral } from '@rosen-bridge/extended-typeorm';
import {
  BlockInfo,
  ErgoNetworkType,
  Transaction,
} from '@rosen-bridge/scanner-interfaces';

import { generateTracker } from '../boxHandler';
import { MAX_BOX_LENGTH } from '../const';
import { ErgoBox, Token } from '../interfaces';
import { AbstractErgoNetwork } from '../network/abstract/abstractErgoNetwork';
import { ExplorerErgoNetwork } from '../network/explorerErgoNetwork';
import { NodeErgoNetwork } from '../network/nodeErgoNetwork';

export class BoxExtractor extends AbstractExtractor<
  Transaction,
  ObjectLiteral
> {
  private address: string;
  private tokens: Array<Token>;
  readonly logger: AbstractLogger;
  private network: AbstractErgoNetwork;
  /**
   * List of tracked boxes along with their associated block information.
   */
  private boxes: ErgoBox[] = [];

  constructor(
    ergoNetworkType: ErgoNetworkType,
    networkUrl: string,
    address: string,
    tokens: Array<Token>,
    logger?: AbstractLogger,
  ) {
    super();
    this.address = address;
    this.tokens = tokens;
    this.logger = logger ? logger : new DummyLogger();

    if (ergoNetworkType == ErgoNetworkType.Explorer) {
      this.network = new ExplorerErgoNetwork(address, tokens, networkUrl);
    } else {
      this.network = new NodeErgoNetwork(address, tokens, networkUrl);
    }
  }

  /** @returns the unique ID of extractor */
  getId = (): string => 'BoxExtractor';

  /**
   * Fetches the initial box from the network if there is no tracked box.
   *
   * @returns The initial box, or undefined if it is not needed or not found
   */
  prepareBlock = async (): Promise<ErgoBox | undefined> => {
    if (this.boxes.length > 0) return undefined;
    const box = await this.network.getBox();
    this.logger.debug(`Initial box fetched: ${box ? box.boxId : 'none'}`);
    return box;
  };

  /**
   * Processes transactions in a block to update the tracked boxes.
   *
   * - Adds new boxes matching the tracker
   * - Removes spent boxes
   * - Removes boxes older than MAX_BOX_HEIGHT
   *
   * The boxes are updated only after the block transaction is committed.
   *
   * @param txs - Array of transactions in the block
   * @param block - The current block being processed
   * @param ctx - The block transaction context, containing the prepared box
   * @returns True if processed successfully, false on failure
   */
  processTransactions = async (
    txs: Array<Transaction>,
    block: BlockInfo,
    ctx: BlockTransactionContext,
  ): Promise<boolean> => {
    const spentBoxes = new Set<string>();
    let candidateBoxes: ErgoBox[] = [];
    this.logger.debug('processTransactions: start');
    try {
      const boxes = [...this.boxes];
      if (boxes.length === 0 && ctx.prepared) {
        boxes.push(ctx.prepared as ErgoBox);
      }
      const tracker = generateTracker(this.address, this.tokens);
      this.logger.debug(
        `Tracker generated for address: ${this.address} with tokens: ${JSON.stringify(this.tokens.map((token) => token.tokenId))}`,
      );
      for (const tx of txs) {
        for (const out of tx.outputs) {
          if (tracker(out)) {
            const mapped = {
              ...out,
              blockId: block.hash,
            };
            candidateBoxes.push(mapped);
            this.logger.debug('Candidate matched by tracker', {
              boxId: out.boxId,
              txId: tx.id,
            });
          }
        }
        for (const input of tx.inputs) {
          spentBoxes.add(input.boxId);
        }
      }
      candidateBoxes = candidateBoxes.filter((b) => !spentBoxes.has(b.boxId));
      if (candidateBoxes.length > 1) {
        throw Error(
          'ImpossibleBehaviour: more than one candidateBox after filtering',
        );
      }
      boxes.push(...candidateBoxes);
      if (boxes.length > MAX_BOX_LENGTH) {
        const removedBox = boxes.shift();
        this.logger.debug(`remove box ${removedBox?.boxId} from tracked boxes`);
      }
      ctx.afterCommit(() => {
        this.boxes = boxes;
        this.logger.debug('Boxes updated');
      });
      this.logger.debug('processTransactions: completed successfully');

      return true;
    } catch (error) {
      this.logger.error('BoxExtractor processTransactions failed:', error);
      return false;
    }
  };

  /**
   * No-op initialization.
   *
   */
  initializeData = async (): Promise<void> => {
    // intentionally empty; this extractor does not require initialization
  };

  /**
   * Handles blockchain forks by removing boxes belonging to the forked block hash.
   * The boxes are updated only after the block transaction is committed.
   *
   * @param  hash - The hash of the forked block.
   * @param ctx - The block transaction context
   */
  forkBlock = async (
    hash: string,
    ctx: BlockTransactionContext,
  ): Promise<void> => {
    const boxes = this.boxes.filter((b) => b.blockId !== hash);
    ctx.afterCommit(() => {
      this.boxes = boxes;
    });
  };

  /**
   * Retrieves the most recent tracked box.
   *
   * @returns The latest tracked box, or undefined if none exist.
   */
  getRecentBox = (): ErgoBox | undefined => {
    return this.boxes.at(-1);
  };

  /**
   * Create a query for blocks that are already used
   * No action needed in box-tracker extractors
   */
  createUsedBlocksQuery = (): [] => [];
}
