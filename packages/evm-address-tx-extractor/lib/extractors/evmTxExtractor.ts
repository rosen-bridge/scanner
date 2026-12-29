import {
  isCallException,
  JsonRpcProvider,
  Transaction,
  TransactionResponse,
} from 'ethers';

import {
  AbstractExtractor,
  BlockTransactionContext,
} from '@rosen-bridge/abstract-extractor';
import { AbstractLogger, DummyLogger } from '@rosen-bridge/abstract-logger';
import { DataSource, SelectQueryBuilder } from '@rosen-bridge/extended-typeorm';
import { BlockInfo } from '@rosen-bridge/scanner-interfaces';

import { TxAction } from '../actions/db';
import { AddressTxsEntity } from '../entities/addressTxsEntity';
import { EvmTxStatus, ExtractedTx } from '../interfaces/types';

export class EvmTxExtractor extends AbstractExtractor<
  TransactionResponse,
  AddressTxsEntity
> {
  readonly logger: AbstractLogger;
  readonly action: TxAction;
  private readonly id: string;
  private readonly address: string;
  private readonly provider: JsonRpcProvider;
  private readonly checkNonceAtToHeight: boolean;

  /**
   * address should be lower case (without checksum)
   */
  constructor(
    dataSource: DataSource,
    id: string,
    address: string,
    rpcUrl: string,
    authToken?: string,
    checkNonceAtToHeight = false,
    logger: AbstractLogger = new DummyLogger(),
  ) {
    super();
    this.id = id;
    this.address = address;
    this.logger = logger;
    this.action = new TxAction(dataSource, this.logger.child('txAction'));
    this.provider = authToken
      ? new JsonRpcProvider(`${rpcUrl}/${authToken}`)
      : new JsonRpcProvider(rpcUrl);
    this.checkNonceAtToHeight = checkNonceAtToHeight;
  }

  /**
   * get Id for current extractor
   */
  getId = () => this.id;

  /**
   * fetches the status of all transactions of the address from the network
   * @param txs
   * @param block
   * @returns map of transaction hash to its status
   */
  prepareBlock = async (
    txs: Array<TransactionResponse>,
    block: BlockInfo,
  ): Promise<Map<string, EvmTxStatus>> => {
    const statuses = new Map<string, EvmTxStatus>();
    for (const tx of txs) {
      if (tx.from === null) {
        throw Error('ImpossibleBehavior: RPC transactions must have `from`.');
      }
      if (tx.hash === null) {
        throw Error('ImpossibleBehavior: RPC transactions must have `hash`.');
      }
      if (!this.isFromAddress(tx)) continue;
      try {
        const result = await tx.wait(0);
        if (!result)
          throw Error(
            `ImpossibleBehavior: Evm Tx [${tx.hash}] is included in block [${block.hash}] but waiting resulted is null or undefined`,
          );
        statuses.set(tx.hash, EvmTxStatus.succeed);
      } catch (e) {
        if (!isCallException(e)) throw e;
        statuses.set(tx.hash, EvmTxStatus.failed);
      }
    }
    return statuses;
  };

  /**
   * gets block id and transactions corresponding to the block and saves all transaction ids in database
   * @param txs
   * @param block
   * @param ctx block transaction context, containing the prepared statuses
   */
  processTransactions = async (
    txs: Array<TransactionResponse>,
    block: BlockInfo,
    ctx: BlockTransactionContext,
  ): Promise<boolean> => {
    const statuses = ctx.prepared as Map<string, EvmTxStatus> | undefined;
    if (!statuses)
      throw Error(
        `Transaction statuses of block [${block.hash}] are not prepared`,
      );
    const extractedTxs: Array<ExtractedTx> = [];
    for (const tx of txs) {
      if (!this.isFromAddress(tx)) continue;
      const status = statuses.get(tx.hash);
      if (!status)
        throw Error(
          `Status of Evm Tx [${tx.hash}] in block [${block.hash}] is not prepared`,
        );
      extractedTxs.push({
        unsignedHash: Transaction.from(tx).unsignedHash,
        signedHash: tx.hash,
        nonce: tx.nonce,
        address: tx.from.toLowerCase(),
        status: status,
      });
    }
    if (extractedTxs.length > 0)
      await this.action.storeTxs(
        extractedTxs,
        block,
        this.getId(),
        ctx.manager,
      );
    return true;
  };

  /**
   * checks if the transaction is sent from the tracked address
   * @param tx
   */
  private isFromAddress = (tx: TransactionResponse): boolean =>
    tx.from.toLowerCase() === this.address;

  /**
   * fork one block and remove all stored txId for this block
   * @param hash : block hash
   * @param ctx block transaction context
   */
  forkBlock = async (
    hash: string,
    ctx: BlockTransactionContext,
  ): Promise<void> => {
    await this.action.deleteBlockTxs(hash, this.getId(), ctx.manager);
  };

  /**
   * Initializes the database with older boxes related to the address
   */
  initializeData = async () => {
    return;
  };

  /**
   * Builds a list of query that returns used blocks by selecting the `block` column from the `evmAddressTxEntity` repository,
   * filtered by the provided `extractorId`
   *
   * @returns A list of query builder selecting used blocks
   */
  createUsedBlocksQuery = (): SelectQueryBuilder<AddressTxsEntity>[] =>
    this.action.createUsedBlocksQuery(this.getId());

  /**
   * checks if nonce changes within the specified height range
   *
   * @param fromHeight - Start height of the range being evaluated.
   * @param toHeight - End height of the range being evaluated.
   * @returns `true` if the range may contain relevant transactions,
   * `false` if it is guaranteed to be empty.
   */
  hasEventInHeightRange = async (
    fromHeight: number,
    toHeight: number,
  ): Promise<boolean> => {
    const lastDbNonce = await this.action.getNonceUpToHeight(
      this.getId(),
      this.address,
      fromHeight,
    );

    let networkNonce: number;
    if (this.checkNonceAtToHeight) {
      try {
        networkNonce = await this.provider.getTransactionCount(
          this.address,
          toHeight,
        );

        this.logger.debug(`Nonce at height [${toHeight}] is [${networkNonce}]`);
      } catch (error) {
        this.logger.debug(
          `Failed to fetch nonce at height [${toHeight}], falling back to latest nonce: ${error}`,
        );
        networkNonce = await this.provider.getTransactionCount(this.address);
      }
    } else {
      networkNonce = await this.provider.getTransactionCount(this.address);
    }

    this.logger.debug(
      `Checking range [${fromHeight}, ${toHeight}] with db nonce [${lastDbNonce}] and using network nonce [${networkNonce}]`,
    );

    const nextExpectedNonce = lastDbNonce + 1;

    if (networkNonce < nextExpectedNonce) {
      throw new Error(
        `ImpossibleBehavior: Next network nonce [${networkNonce}] is less than the expected nonce [${nextExpectedNonce}]`,
      );
    }
    if (networkNonce === nextExpectedNonce) {
      this.logger.debug(
        `No related transaction is expected to be found in block range [${fromHeight}, ${toHeight}]`,
      );
      return false;
    }
    const possibleTxCount = networkNonce - nextExpectedNonce;
    this.logger.debug(
      `It's possible to have [${possibleTxCount}] related transaction(s) in block range [${fromHeight}, ${toHeight}]`,
    );
    return true;
  };
}
