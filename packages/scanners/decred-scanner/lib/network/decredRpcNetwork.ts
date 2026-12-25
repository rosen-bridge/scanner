import { randomBytes } from 'crypto';
import https from 'https';

import { AbstractLogger, DummyLogger } from '@rosen-bridge/abstract-logger';
import {
  AbstractNetworkConnector,
  Block,
} from '@rosen-bridge/scanner-interfaces';
import axios, { Axios } from '@rosen-clients/rate-limited-axios';

import {
  DecredBlockHeader,
  DecredRpcAuth,
  DecredRpcTransaction,
  DecredRpcVerboseBlock,
  JsonRpcResult,
} from '../types';

const assertValidRpcHeaderFields = (
  header: DecredBlockHeader,
  expectedHash: string,
): void => {
  if (!header || typeof header !== 'object') {
    throw new Error('Malformed Decred RPC block header payload');
  }
  if (
    typeof header.hash !== 'string' ||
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
      `Voting block [${expectedHash}] has missing or non-numeric confirmations`,
    );
  }
  if (typeof header.height !== 'number' || !Number.isInteger(header.height)) {
    throw new Error(
      `Voting block [${expectedHash}] has missing or non-integer height`,
    );
  }
  if (typeof header.time !== 'number' || !Number.isFinite(header.time)) {
    throw new Error(
      `Voting block [${expectedHash}] has missing or non-numeric timestamp`,
    );
  }
};

export class DecredRpcNetwork extends AbstractNetworkConnector<DecredRpcTransaction> {
  private readonly url: string;
  private readonly timeout: number;
  private readonly logger: AbstractLogger;
  private client: Axios;

  /**
   * creates a Decred JSON-RPC scanner network connector
   * @param url dcrd JSON-RPC endpoint URL
   * @param timeout HTTP request timeout in milliseconds
   * @param auth optional HTTP Basic auth credentials
   * @param caCert optional PEM-encoded TLS CA certificate content (string or Buffer, not a file path)
   * @param logger optional logger instance
   */
  constructor(
    url: string,
    timeout: number,
    auth?: DecredRpcAuth,
    caCert?: string | Buffer,
    logger: AbstractLogger = new DummyLogger(),
  ) {
    super();
    this.url = url;
    this.timeout = timeout;
    this.logger = logger;
    this.client = axios.create({
      baseURL: this.url,
      timeout: this.timeout,
      headers: { 'Content-Type': 'application/json' },
      ...(auth ? { auth } : {}),
      ...(caCert ? { httpsAgent: new https.Agent({ ca: caCert }) } : {}),
    });
  }

  private generateRandomId = () => randomBytes(32).toString('hex');

  /**
   * returns the latest bridge-block height (bestHeight - 1), ensuring every scannable
   * block already has a voting block at height + 1
   */
  getCurrentHeight = async (): Promise<number> => {
    try {
      const height = await this.makeRpcCall<number>('getblockcount', []);
      if (
        typeof height !== 'number' ||
        !Number.isInteger(height) ||
        height < 0
      ) {
        throw new Error(`Invalid getblockcount response: ${height}`);
      }
      return Math.max(0, height - 1);
    } catch (error) {
      throw new Error(`Failed to get current Decred height: ${error}`);
    }
  };

  /**
   * returns the approval-bound bridge block for real Decred height `height`:
   * hash = hash(B[height + 1]), parentHash = hash(B[height]), height = `height`
   * @param height real Decred block height containing the regular transactions
   */
  getBlockAtHeight = async (height: number): Promise<Block> => {
    try {
      const votingHash = await this.makeRpcCall<string>('getblockhash', [
        height + 1,
      ]);
      if (typeof votingHash !== 'string' || votingHash.length === 0) {
        throw new Error(
          `Invalid getblockhash response at height ${height + 1}`,
        );
      }
      const votingHeader = await this.makeRpcCall<DecredBlockHeader>(
        'getblockheader',
        [votingHash, true],
      );
      assertValidRpcHeaderFields(votingHeader, votingHash);
      if (votingHeader.confirmations < 1) {
        throw new Error(
          `Voting block [${votingHash}] is not on the main chain (confirmations: ${votingHeader.confirmations})`,
        );
      }
      if (votingHeader.height !== height + 1) {
        throw new Error(
          `Voting block [${votingHash}] height [${votingHeader.height}] does not match expected [${height + 1}]`,
        );
      }
      if (
        typeof votingHeader.previousblockhash !== 'string' ||
        votingHeader.previousblockhash.length === 0
      ) {
        throw new Error(
          `Voting block [${votingHash}] at height [${height + 1}] is missing previousblockhash`,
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
        `Failed to get Decred bridge block at height ${height}: ${error}`,
      );
    }
  };

  /**
   * returns approved TxTreeRegular transactions (excluding coinbase) of block B[h]
   * given the hash of its voting block B[h + 1]
   * @param blockHash hash of the voting block B[h + 1]
   * @param height expected real height h of the regular-transaction block
   */
  getBlockTxs = async (
    blockHash: string,
    height?: number,
  ): Promise<Array<DecredRpcTransaction>> => {
    try {
      const votingHeader = await this.makeRpcCall<DecredBlockHeader>(
        'getblockheader',
        [blockHash, true],
      );
      assertValidRpcHeaderFields(votingHeader, blockHash);
      if (votingHeader.confirmations < 1) {
        throw new Error(
          `Voting block [${blockHash}] is not on the main chain (confirmations: ${votingHeader.confirmations})`,
        );
      }
      if (height !== undefined && votingHeader.height - 1 !== height) {
        throw new Error(
          `Voting block [${blockHash}] height [${votingHeader.height}] does not match expected bridge block height [${height}]`,
        );
      }
      if (
        typeof votingHeader.votebits !== 'number' ||
        !Number.isInteger(votingHeader.votebits)
      ) {
        throw new Error(
          `Voting block [${blockHash}] has missing or non-integer votebits`,
        );
      }
      if ((votingHeader.votebits & 0x0001) === 0) {
        this.logger.warn(
          `Decred block at height [${votingHeader.height - 1}] disapproved by voting block [${blockHash}] (votebits: ${votingHeader.votebits})`,
        );
        return [];
      }
      if (
        typeof votingHeader.previousblockhash !== 'string' ||
        votingHeader.previousblockhash.length === 0
      ) {
        throw new Error(
          `Voting block [${blockHash}] is missing previousblockhash`,
        );
      }

      const targetBlock = await this.makeRpcCall<DecredRpcVerboseBlock>(
        'getblock',
        [votingHeader.previousblockhash, true, true],
      );
      if (
        typeof targetBlock?.hash !== 'string' ||
        targetBlock.hash.toLowerCase() !==
          votingHeader.previousblockhash.toLowerCase()
      ) {
        throw new Error(
          `Target block hash [${targetBlock?.hash}] does not match voting block previousblockhash [${votingHeader.previousblockhash}]`,
        );
      }
      if (targetBlock.height !== votingHeader.height - 1) {
        throw new Error(
          `Target block [${targetBlock.hash}] height [${targetBlock.height}] does not match expected height [${votingHeader.height - 1}]`,
        );
      }
      if (
        typeof targetBlock.confirmations !== 'number' ||
        !Number.isFinite(targetBlock.confirmations) ||
        targetBlock.confirmations < 2
      ) {
        throw new Error(
          `Target block [${targetBlock.hash}] lost main-chain approval mid-scan (confirmations: ${targetBlock.confirmations})`,
        );
      }

      if (!Array.isArray(targetBlock.rawtx) || targetBlock.rawtx.length === 0) {
        throw new Error(
          `Target block [${targetBlock.hash}] returned missing or empty rawtx array`,
        );
      }

      for (const tx of targetBlock.rawtx) {
        if (!tx || typeof tx.txid !== 'string' || tx.txid.length === 0) {
          throw new Error(
            `Target block [${targetBlock.hash}] contained regular transaction with missing txid`,
          );
        }
      }

      // Return only TxTreeRegular non-coinbase transactions, ignoring rawstx
      return targetBlock.rawtx.filter(
        (tx) => !tx.vin?.some((vin) => Boolean(vin.coinbase)),
      );
    } catch (error) {
      throw new Error(
        `Failed to get Decred block transactions for voting block ${blockHash}: ${error}`,
      );
    }
  };

  /**
   * executes a JSON-RPC call against dcrd, validating both id and HTTP-200 error payload
   * @param method JSON-RPC method name
   * @param params JSON-RPC positional parameters
   */
  private makeRpcCall = async <T>(
    method: string,
    params: Array<unknown> = [],
  ): Promise<T> => {
    const randomId = this.generateRandomId();
    try {
      const response = await this.client.post<JsonRpcResult<T>>('', {
        method,
        params,
        id: randomId,
      });

      if (response.data.id !== randomId) {
        throw new Error(
          `Request and response id are different ['${randomId}' != '${response.data.id}']`,
        );
      }
      if (response.data.error) {
        throw new Error(
          `RPC error [${response.data.error.code}]: ${response.data.error.message}`,
        );
      }
      if (response.data.result === undefined || response.data.result === null) {
        throw new Error(`RPC response for [${method}] is missing result`);
      }

      return response.data.result;
    } catch (error: unknown) {
      const baseError = `Failed to make RPC call [${method}]: `;
      const genericError = error as { message?: string };
      throw new Error(baseError + (genericError.message || 'Unknown error'));
    }
  };
}
