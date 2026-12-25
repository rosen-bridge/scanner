import { AbstractLogger, DummyLogger } from '@rosen-bridge/abstract-logger';
import {
  AbstractNetworkConnector,
  Block,
} from '@rosen-bridge/scanner-interfaces';
import axios, { Axios } from '@rosen-clients/rate-limited-axios';

import {
  DecredBlockHeader,
  DecredDcrdataBlockTxs,
  DecredDcrdataTransaction,
} from '../types';

const MAX_CONCURRENT_TX_FETCHES = 8;
const HEX_HASH_REGEX = /^[0-9a-f]{64}$/i;

const assertHexHash = (value: string, label: string): string => {
  if (typeof value !== 'string' || !HEX_HASH_REGEX.test(value)) {
    throw new Error(`Invalid Decred ${label} [${value}]`);
  }
  return value;
};

const assertValidHeaderFields = (
  header: DecredBlockHeader,
  expectedHash?: string,
): void => {
  if (!header || typeof header !== 'object') {
    throw new Error('Malformed Decred block header payload');
  }
  if (typeof header.hash !== 'string' || header.hash.length === 0) {
    throw new Error('Decred block header is missing hash');
  }
  if (
    expectedHash !== undefined &&
    header.hash.toLowerCase() !== expectedHash.toLowerCase()
  ) {
    throw new Error(
      `Voting block hash mismatch [expected ${expectedHash}, received ${header.hash}]`,
    );
  }
  if (
    typeof header.confirmations !== 'number' ||
    !Number.isFinite(header.confirmations)
  ) {
    throw new Error(
      `Voting block [${header.hash}] has missing or non-numeric confirmations`,
    );
  }
  if (typeof header.height !== 'number' || !Number.isInteger(header.height)) {
    throw new Error(
      `Voting block [${header.hash}] has missing or non-integer height`,
    );
  }
  if (typeof header.time !== 'number' || !Number.isFinite(header.time)) {
    throw new Error(
      `Voting block [${header.hash}] has missing or non-numeric timestamp`,
    );
  }
};

export class DecredDcrdataNetwork extends AbstractNetworkConnector<DecredDcrdataTransaction> {
  private readonly url: string;
  private readonly timeout: number;
  private readonly logger: AbstractLogger;
  private client: Axios;

  constructor(
    url: string,
    timeout: number,
    logger: AbstractLogger = new DummyLogger(),
  ) {
    super();
    this.url = url;
    this.timeout = timeout;
    this.logger = logger;
    this.client = axios.create({
      baseURL: this.url,
      timeout: this.timeout,
    });
  }

  /**
   * returns the latest bridge-block height (bestHeight - 1) from dcrdata
   */
  getCurrentHeight = async (): Promise<number> => {
    try {
      const response = await this.client.get<number | string>(
        '/api/block/best/height',
      );
      const raw = response.data;
      const isValidHeight =
        (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) ||
        (typeof raw === 'string' && /^\d+$/.test(raw.trim()));
      if (!isValidHeight) {
        throw new Error(`Invalid best height response: ${raw}`);
      }
      const bestHeight = Number(typeof raw === 'string' ? raw.trim() : raw);
      if (!Number.isSafeInteger(bestHeight)) {
        throw new Error(`Unsafe best height response: ${raw}`);
      }
      return Math.max(0, bestHeight - 1);
    } catch (error) {
      throw new Error(
        `Failed to get current Decred height from dcrdata: ${error}`,
      );
    }
  };

  /**
   * returns the approval-bound bridge block for real Decred height `height`:
   * hash = hash(B[height + 1]), parentHash = hash(B[height]), height = `height`
   * @param height real Decred block height containing the regular transactions
   */
  getBlockAtHeight = async (height: number): Promise<Block> => {
    try {
      const response = await this.client.get<DecredBlockHeader>(
        `/api/block/${height + 1}/header`,
      );
      const votingHeader = response.data;
      assertValidHeaderFields(votingHeader);
      if (votingHeader.confirmations < 1) {
        throw new Error(
          `Voting block [${votingHeader.hash}] is not on the main chain (confirmations: ${votingHeader.confirmations})`,
        );
      }
      if (votingHeader.height !== height + 1) {
        throw new Error(
          `Voting block [${votingHeader.hash}] height [${votingHeader.height}] does not match expected [${height + 1}]`,
        );
      }
      if (
        typeof votingHeader.previousblockhash !== 'string' ||
        votingHeader.previousblockhash.length === 0
      ) {
        throw new Error(
          `Voting block [${votingHeader.hash}] at height [${height + 1}] is missing previousblockhash`,
        );
      }

      // Leave txCount undefined so GeneralScanner accepts empty results on disapproved blocks
      return {
        hash: votingHeader.hash,
        parentHash: votingHeader.previousblockhash,
        height,
        timestamp: votingHeader.time,
      };
    } catch (error) {
      throw new Error(
        `Failed to get Decred bridge block at height ${height} from dcrdata: ${error}`,
      );
    }
  };

  /**
   * returns approved TxTreeRegular transactions (excluding coinbase) of block B[h]
   * given the hash of its voting block B[h + 1] via native dcrdata /api/* routes
   * @param blockHash hash of the voting block B[h + 1]
   * @param height expected real height h of the regular-transaction block
   */
  getBlockTxs = async (
    blockHash: string,
    height?: number,
  ): Promise<Array<DecredDcrdataTransaction>> => {
    try {
      assertHexHash(blockHash, 'voting block hash');
      // Must query /verbose (never /header by hash, which resolves by height to main chain)
      const votingBlock = (
        await this.client.get<DecredBlockHeader>(
          `/api/block/hash/${blockHash}/verbose`,
        )
      ).data;

      assertValidHeaderFields(votingBlock, blockHash);
      if (votingBlock.confirmations < 1) {
        throw new Error(
          `Voting block [${blockHash}] is not on the main chain (confirmations: ${votingBlock.confirmations})`,
        );
      }
      if (height !== undefined && votingBlock.height - 1 !== height) {
        throw new Error(
          `Voting block [${blockHash}] height [${votingBlock.height}] does not match expected bridge block height [${height}]`,
        );
      }
      if (
        typeof votingBlock.votebits !== 'number' ||
        !Number.isInteger(votingBlock.votebits)
      ) {
        throw new Error(
          `Voting block [${blockHash}] has missing or non-integer votebits`,
        );
      }
      if ((votingBlock.votebits & 0x0001) === 0) {
        this.logger.warn(
          `Decred block at height [${votingBlock.height - 1}] disapproved by voting block [${blockHash}] (votebits: ${votingBlock.votebits})`,
        );
        return [];
      }
      if (
        typeof votingBlock.previousblockhash !== 'string' ||
        votingBlock.previousblockhash.length === 0
      ) {
        throw new Error(
          `Voting block [${blockHash}] is missing previousblockhash`,
        );
      }

      const targetBlockHash = assertHexHash(
        votingBlock.previousblockhash,
        'target block hash',
      );
      const blockTxs = (
        await this.client.get<DecredDcrdataBlockTxs>(
          `/api/block/hash/${targetBlockHash}/tx`,
        )
      ).data;

      if (!Array.isArray(blockTxs?.tx) || blockTxs.tx.length === 0) {
        throw new Error(
          `Target block [${targetBlockHash}] returned missing or empty regular tx list`,
        );
      }

      // Skip index 0 (regular-tree coinbase) and ignore stx (stake tree),
      // fetching regular txs with bounded concurrency while preserving block order
      const regularTxIds = blockTxs.tx.slice(1);
      const fetched = new Array<DecredDcrdataTransaction | undefined>(
        regularTxIds.length,
      );
      let nextIdx = 0;
      let failed = false;
      const workerCount = Math.min(
        MAX_CONCURRENT_TX_FETCHES,
        regularTxIds.length,
      );
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (!failed && nextIdx < regularTxIds.length) {
            const currentIdx = nextIdx++;
            const txId = regularTxIds[currentIdx];
            try {
              if (typeof txId !== 'string' || !HEX_HASH_REGEX.test(txId)) {
                throw new Error(
                  `Target block [${targetBlockHash}] contained invalid txId at regular index [${currentIdx + 1}]`,
                );
              }
              const tx = (
                await this.client.get<DecredDcrdataTransaction>(
                  `/api/tx/${txId}`,
                )
              ).data;
              if (
                !tx ||
                typeof tx.txid !== 'string' ||
                tx.txid.toLowerCase() !== txId.toLowerCase()
              ) {
                throw new Error(
                  `Transaction id mismatch [expected ${txId}, received ${tx?.txid}]`,
                );
              }
              if (
                typeof tx.confirmations !== 'number' ||
                !Number.isFinite(tx.confirmations) ||
                tx.confirmations < 2
              ) {
                throw new Error(
                  `Transaction [${txId}] lost confirmation mid-scan (confirmations: ${tx.confirmations})`,
                );
              }
              if (
                typeof tx.block?.blockhash !== 'string' ||
                tx.block.blockhash.toLowerCase() !==
                  targetBlockHash.toLowerCase()
              ) {
                throw new Error(
                  `Transaction [${txId}] blockhash [${tx.block?.blockhash}] does not match target block [${targetBlockHash}]`,
                );
              }
              if (
                tx.tree === 0 &&
                !tx.vin?.some((vin) => Boolean(vin.coinbase))
              ) {
                fetched[currentIdx] = tx;
              }
            } catch (err) {
              failed = true;
              throw err;
            }
          }
        }),
      );

      return fetched.filter(
        (tx): tx is DecredDcrdataTransaction => tx !== undefined,
      );
    } catch (error) {
      throw new Error(
        `Failed to get Decred block transactions for voting block ${blockHash} from dcrdata: ${error}`,
      );
    }
  };
}
