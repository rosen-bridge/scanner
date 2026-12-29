import { chunk, pick } from 'lodash-es';

import {
  AbstractErgoBoxAction,
  DB_CHUNK_SIZE,
  EntityInfo,
  SpendInfo,
} from '@rosen-bridge/abstract-extractor';
import { AbstractLogger } from '@rosen-bridge/abstract-logger';
import { DataSource, EntityManager, In } from '@rosen-bridge/extended-typeorm';
import { BlockInfo } from '@rosen-bridge/scanner-interfaces';

import EventTriggerEntity from '../entities/eventTriggerEntity';
import { ExtractedEventTrigger } from '../interfaces/extractedEventTrigger';
import { JsonBI } from '../utils';

class EventTriggerAction extends AbstractErgoBoxAction<
  ExtractedEventTrigger,
  EventTriggerEntity
> {
  constructor(dataSource: DataSource, logger?: AbstractLogger) {
    super(dataSource, EventTriggerEntity, logger);
  }

  /**
   * create the box entity from extracted data and block information
   */
  createEntity = (
    triggerBoxes: ExtractedEventTrigger[],
    block: BlockInfo,
    extractor: string,
  ): Omit<EventTriggerEntity, 'id'>[] => {
    return triggerBoxes.map((trigger) => ({
      txId: trigger.txId,
      eventId: trigger.eventId,
      identifier: trigger.identifier,
      serialized: trigger.serialized,
      block: block.hash,
      height: block.height,
      extractor: extractor,
      WIDsCount: trigger.WIDsCount,
      WIDsHash: trigger.WIDsHash,
      amount: trigger.amount,
      bridgeFee: trigger.bridgeFee,
      fromAddress: trigger.fromAddress,
      toAddress: trigger.toAddress,
      fromChain: trigger.fromChain,
      networkFee: trigger.networkFee,
      sourceChainTokenId: trigger.sourceChainTokenId,
      targetChainTokenId: trigger.targetChainTokenId,
      sourceBlockId: trigger.sourceBlockId,
      toChain: trigger.toChain,
      sourceTxId: trigger.sourceTxId,
      sourceChainHeight: trigger.sourceChainHeight,
    }));
  };

  /**
   * convert the database entity back to raw data
   */
  convertEntityToData = (
    entities: EventTriggerEntity[],
  ): ExtractedEventTrigger[] => {
    return entities.map((data) =>
      pick(data, [
        'eventId',
        'txId',
        'identifier',
        'serialized',
        'fromChain',
        'toChain',
        'fromAddress',
        'toAddress',
        'amount',
        'bridgeFee',
        'networkFee',
        'sourceChainTokenId',
        'targetChainTokenId',
        'sourceBlockId',
        'sourceTxId',
        'WIDsCount',
        'WIDsHash',
        'sourceChainHeight',
      ]),
    );
  };

  /**
   * update spending information of stored event triggers
   * and set result and paymentTxId of the event
   * chunk spendInfos to prevent large database queries
   * @param spendInfoArray
   * @param block
   * @param extractorId
   * @param manager entity manager of the block transaction, if there is any
   * @returns spent box ids
   */
  spendBoxes = async (
    spendInfoArray: Array<SpendInfo>,
    block: BlockInfo,
    extractorId: string,
    manager: EntityManager | undefined,
  ): Promise<EntityInfo[]> => {
    const repository = manager
      ? manager.getRepository(EventTriggerEntity)
      : this.repository;
    const spentData = [];
    const spendInfoChunks = chunk(spendInfoArray, DB_CHUNK_SIZE);
    for (const spendInfoChunk of spendInfoChunks) {
      const spentTriggers = await repository.findBy({
        identifier: In(spendInfoChunk.map((spendInfo) => spendInfo.boxId)),
        extractor: extractorId,
      });
      for (const spentTrigger of spentTriggers) {
        const spendInfo = spendInfoChunk.find(
          (info) => info.boxId === spentTrigger.identifier,
        );
        if (!spendInfo || !spendInfo.extras || !spendInfo.extras.result) {
          throw Error(
            `ImpossibleBehavior:: spending information extras does not contain result, ${JsonBI.stringify(
              spendInfo,
            )}`,
          );
        }
        await repository.update(
          { identifier: spendInfo.boxId, extractor: extractorId },
          {
            spendBlock: block.hash,
            spendHeight: block.height,
            spendTxId: spendInfo.txId,
            result: spendInfo.extras.result,
            paymentTxId: spendInfo.extras.paymentTxId || '',
          },
        );
        spentData.push({ identifier: spendInfo.boxId });
        this.logger.info(
          `Spent trigger [${spentTrigger.identifier}] of event [${spentTrigger.eventId}] at height ${block.height}`,
        );
        this.logger.debug(
          `Spent trigger: [${JSON.stringify(
            spentTrigger,
          )}] with spending information [${JsonBI.stringify(spendInfo)}]`,
        );
      }
    }
    return spentData;
  };
}

export default EventTriggerAction;
