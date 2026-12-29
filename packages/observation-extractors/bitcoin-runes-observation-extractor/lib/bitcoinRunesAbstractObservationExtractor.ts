import { blake2b } from 'blakejs';

import { BlockTransactionContext } from '@rosen-bridge/abstract-extractor';
import { AbstractLogger } from '@rosen-bridge/abstract-logger';
import {
  AbstractObservationExtractor,
  ExtractedObservation,
} from '@rosen-bridge/abstract-observation-extractor';
import { DataSource } from '@rosen-bridge/extended-typeorm';
import {
  AbstractRosenDataExtractor,
  TokenTransformation,
} from '@rosen-bridge/rosen-extractor';
import { BlockInfo } from '@rosen-bridge/scanner-interfaces';
import { TokenMap } from '@rosen-bridge/tokens';

import { AbstractRunesProtocolNetwork } from './abstractRunesProtocolNetwork';
import { BITCOIN_RUNES_CHAIN } from './constants';

export abstract class BitcoinRunesAbstractObservationExtractor<
  TransactionType,
> extends AbstractObservationExtractor<TransactionType> {
  readonly FROM_CHAIN = BITCOIN_RUNES_CHAIN;

  constructor(
    protected readonly lockAddress: string,
    protected readonly runesProtocolNetwork: AbstractRunesProtocolNetwork,
    dataSource: DataSource,
    tokens: TokenMap,
    extractor: AbstractRosenDataExtractor<TransactionType>,
    logger?: AbstractLogger,
  ) {
    super(dataSource, tokens, extractor, logger);
  }

  /**
   * extracts observations of the valid rosen transactions of the block, using the
   * runes data fetched from the network
   * if it fails due to unexpected reasons such as network issues, it re-throws the error
   * @param txs
   * @param block
   * @returns extracted observations
   */
  prepareBlock = async (
    txs: Array<TransactionType>,
    block: BlockInfo,
  ): Promise<Array<ExtractedObservation>> => {
    const observations: Array<ExtractedObservation> = [];
    for (const transaction of txs) {
      const data = this.extractor.get(transaction);

      if (!data) continue;

      const txId = this.getTxId(transaction);

      // validate rune conditions and fill token info in data
      let runesTransformation: TokenTransformation | undefined;

      try {
        const runes = await this.runesProtocolNetwork.getTxOutputRunes(
          txId,
          block.height,
        );

        for (const outRune of runes) {
          // check if rune is transferred to the lock address
          if (outRune.address !== this.lockAddress) continue;

          // check if rune is supported by Rosen bridge
          const wrappedRune = this.tokens.search(this.FROM_CHAIN, {
            tokenId: outRune.runeId,
          });

          if (
            wrappedRune.length > 0 &&
            Object.hasOwn(wrappedRune[0], data.toChain)
          ) {
            const wrappedAmount = this.tokens
              .wrapAmount(
                outRune.runeId,
                BigInt(outRune.runeAmount),
                this.FROM_CHAIN,
              )
              .amount.toString();
            runesTransformation = {
              from: outRune.runeId,
              to: this.tokens.getID(wrappedRune[0], data.toChain),
              amount: wrappedAmount,
            };

            break;
          }
        }
      } catch (e) {
        this.logger.debug(`Failed to get Runes data from tx [${txId}]: ${e}`);
        throw e;
      }

      if (!runesTransformation) {
        this.logger.debug(`No supported Runes is locked`);
        continue;
      }

      const requestId = Buffer.from(
        blake2b(this.getTxId(transaction), undefined, 32),
      ).toString('hex');

      observations.push({
        fromChain: this.FROM_CHAIN,
        toChain: data.toChain,
        amount: runesTransformation.amount,
        sourceChainTokenId: runesTransformation.from,
        targetChainTokenId: runesTransformation.to,
        sourceTxId: data.sourceTxId,
        bridgeFee: data.bridgeFee,
        networkFee: data.networkFee,
        sourceBlockId: block.hash,
        requestId: requestId,
        toAddress: data.toAddress,
        fromAddress: data.fromAddress,
        rawData: data.rawData,
      });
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
    txs: Array<TransactionType>,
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
}
