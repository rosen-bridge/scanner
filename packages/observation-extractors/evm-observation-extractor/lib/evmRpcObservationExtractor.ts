import { blake2b } from 'blakejs';
import { isCallException, TransactionResponse } from 'ethers';

import { BlockTransactionContext } from '@rosen-bridge/abstract-extractor';
import {
  AbstractObservationExtractor,
  ExtractedObservation,
} from '@rosen-bridge/abstract-observation-extractor';
import { BlockInfo } from '@rosen-bridge/scanner-interfaces';

export abstract class EvmRpcObservationExtractor extends AbstractObservationExtractor<TransactionResponse> {
  /**
   * extracts observations of the valid rosen transactions of the block
   * transactions that are failed in the network are ignored
   * @param txs
   * @param block
   * @returns extracted observations
   */
  prepareBlock = async (
    txs: Array<TransactionResponse>,
    block: BlockInfo,
  ): Promise<Array<ExtractedObservation>> => {
    const observations: Array<ExtractedObservation> = [];
    for (const transaction of txs) {
      const data = this.extractor.get(transaction);
      if (data) {
        try {
          const result = await transaction.wait(0);
          if (result) {
            const requestId = Buffer.from(
              blake2b(this.getTxId(transaction), undefined, 32),
            ).toString('hex');
            observations.push({
              fromChain: this.FROM_CHAIN,
              toChain: data.toChain,
              amount: data.amount,
              sourceChainTokenId: data.sourceChainTokenId,
              targetChainTokenId: data.targetChainTokenId,
              sourceTxId: data.sourceTxId,
              bridgeFee: data.bridgeFee,
              networkFee: data.networkFee,
              sourceBlockId: block.hash,
              requestId: requestId,
              toAddress: data.toAddress,
              fromAddress: data.fromAddress,
              rawData: data.rawData,
            });
          } else
            throw Error(
              `ImpossibleBehavior: Evm Tx [${transaction.hash}] is included in block [${block.hash}] but waiting resulted is null or undefined`,
            );
        } catch (e) {
          if (isCallException(e))
            this.logger.debug(
              `found valid lock transaction [${transaction.hash}] but tx is failed`,
            );
          else throw e;
        }
      }
    }
    return observations;
  };

  /**
   * stores the observations extracted in `prepareBlock`
   * @param txs
   * @param block
   * @param ctx block transaction context
   */
  processTransactions = async (
    txs: Array<TransactionResponse>,
    block: BlockInfo,
    ctx: BlockTransactionContext,
  ): Promise<boolean> => {
    const observations = this.getPreparedData(
      block,
      ctx,
    ) as Array<ExtractedObservation>;
    return this.actions.storeObservations(
      observations,
      block,
      this.getId(),
      ctx.manager,
    );
  };

  /**
   * gets transaction id from TransactionType
   */
  getTxId = (tx: TransactionResponse) => {
    if (tx.hash == null) {
      throw Error(
        'ImpossibleBehavior: Transactions coming from RPC have to be signed.',
      );
    }
    return tx.hash;
  };
}
