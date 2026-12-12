import { DataSource, Repository } from '@rosen-bridge/extended-typeorm';

import { EventResult, EventTriggerEntity } from '../../lib';
import EventTriggerAction from '../../lib/actions/eventTriggerAction';
import { block } from '../extractor/testData';
import { createDatabase } from '../extractor/testUtils';
import { sampleEventEntity } from './eventTriggerActionData';

let dataSource: DataSource;

describe('EventTrigger', () => {
  let action: EventTriggerAction;
  let repository: Repository<EventTriggerEntity>;
  beforeEach(async () => {
    dataSource = await createDatabase();
    action = new EventTriggerAction(dataSource);
    repository = dataSource.getRepository(EventTriggerEntity);
  });

  describe('spendBoxes', () => {
    /**
     * @target eventTriggerActions.spendBoxes should spend specified boxes and update spend block info
     * @dependencies
     * @scenario
     * - insert two boxes with different id
     * - run test (call `spendBoxes` with mocked data spending the first box)
     * @expected
     * - to spend the box with boxId equals to 'id'
     * - to return the spent box id
     */
    it('should spend specified boxes and update spend block info', async () => {
      await repository.insert([
        sampleEventEntity,
        { ...sampleEventEntity, identifier: 'boxId2', id: 2 },
      ]);
      const result = await action.spendBoxes(
        [
          {
            boxId: 'id',
            txId: 'spendTxId',
            index: 0,
            extras: { result: EventResult.fraud, paymentTxId: 'txId' },
          },
        ],
        block,
        'extractorId',
      );
      expect(
        (await repository.findBy({ identifier: 'id', spendBlock: 'hash' }))
          .length,
      ).toEqual(1);
      expect(
        (await repository.findBy({ identifier: 'id2', spendBlock: 'hash' }))
          .length,
      ).toEqual(0);
      expect(result).toEqual([{ identifier: 'id' }]);
    });
  });

  describe('deleteBlockData', () => {
    /**
     * @target EventTriggerAction.deleteBlockData should clear result and
     * paymentTxId when reverting a spending block
     * @dependencies
     * - SQLite DataSource
     * - Repository<EventTriggerEntity>
     * - EventTriggerAction
     * - sampleEventEntity fixture
     * @scenario
     * - insert a surviving event trigger created in an earlier block and a same-block trigger created in block 'hash'
     * - spend the surviving trigger in block 'hash' with result and paymentTxId (and seed spendIndex)
     * - call deleteBlockData for spending block 'hash'
     * @expected
     * - the surviving trigger remains with spendBlock, spendHeight, spendTxId, spendIndex, result, and paymentTxId reset to null
     * - the same-block trigger created in 'hash' is deleted
     */
    it('should clear result and paymentTxId when reverting a spending block', async () => {
      await repository.insert([
        { ...sampleEventEntity, id: 1, block: 'earlierHash', height: 9 },
        {
          ...sampleEventEntity,
          id: 2,
          identifier: 'sameBlockId',
          txId: 'sameBlockTxId',
          block: block.hash,
          height: block.height,
        },
      ]);
      await action.spendBoxes(
        [
          {
            boxId: 'id',
            txId: 'spendTxId',
            index: 0,
            extras: { result: EventResult.fraud, paymentTxId: 'paymentTx1' },
          },
        ],
        block,
        'extractorId',
      );
      await repository.update(
        { identifier: 'id', extractor: 'extractorId' },
        { spendIndex: 0 },
      );

      const beforeRevert = await repository.findOneBy({
        identifier: 'id',
        extractor: 'extractorId',
      });
      expect(beforeRevert?.spendBlock).toEqual(block.hash);
      expect(beforeRevert?.spendIndex).toEqual(0);
      expect(beforeRevert?.result).toEqual(EventResult.fraud);
      expect(beforeRevert?.paymentTxId).toEqual('paymentTx1');

      const deleted = await action.deleteBlockData(block.hash, 'extractorId');
      expect(deleted.updatedData).toEqual([{ identifier: 'id' }]);
      expect(deleted.deletedData.map((item) => item.identifier)).toEqual([
        'sameBlockId',
      ]);

      const reverted = await repository.findOneBy({
        identifier: 'id',
        extractor: 'extractorId',
      });
      expect(reverted).not.toBeNull();
      expect(reverted?.spendBlock).toBeNull();
      expect(reverted?.spendHeight).toBeNull();
      expect(reverted?.spendTxId).toBeNull();
      expect(reverted?.spendIndex).toBeNull();
      expect(reverted?.result).toBeNull();
      expect(reverted?.paymentTxId).toBeNull();

      const deletedSameBlock = await repository.findOneBy({
        identifier: 'sameBlockId',
        extractor: 'extractorId',
      });
      expect(deletedSameBlock).toBeNull();
    });

    /**
     * @target EventTriggerAction.deleteBlockData should report a trigger created
     * and spent in the same block only in deletedData
     * @dependencies
     * - SQLite DataSource
     * - Repository<EventTriggerEntity>
     * - EventTriggerAction
     * - sampleEventEntity fixture
     * @scenario
     * - insert an event trigger created in block 'hash'
     * - spend that same trigger in block 'hash' with result and paymentTxId
     * - call deleteBlockData for block 'hash' and 'extractorId'
     * @expected
     * - the trigger appears only in deletedData and NOT in updatedData
     * - the trigger row is removed from the database
     */
    it('should report a trigger created and spent in the same block only in deletedData', async () => {
      await repository.insert([
        {
          ...sampleEventEntity,
          id: 1,
          identifier: 'sameBlockCreatedAndSpentId',
          txId: 'sameBlockCreateTxId',
          block: block.hash,
          height: block.height,
        },
      ]);
      await action.spendBoxes(
        [
          {
            boxId: 'sameBlockCreatedAndSpentId',
            txId: 'sameBlockSpendTxId',
            index: 0,
            extras: {
              result: EventResult.successful,
              paymentTxId: 'sameBlockPayTx',
            },
          },
        ],
        block,
        'extractorId',
      );

      const deleted = await action.deleteBlockData(block.hash, 'extractorId');
      expect(deleted.deletedData.map((item) => item.identifier)).toEqual([
        'sameBlockCreatedAndSpentId',
      ]);
      expect(deleted.updatedData).toEqual([]);

      const remaining = await repository.findOneBy({
        identifier: 'sameBlockCreatedAndSpentId',
        extractor: 'extractorId',
      });
      expect(remaining).toBeNull();
    });

    /**
     * @target EventTriggerAction.deleteBlockData should only clear resolution
     * fields for matching spendBlock and extractor
     * @dependencies
     * - SQLite DataSource
     * - Repository<EventTriggerEntity>
     * - EventTriggerAction
     * - sampleEventEntity fixture
     * @scenario
     * - insert three triggers created in earlierHash: one spent in block 'hash' by extractorId,
     *   one spent in block 'otherSpendHash' by extractorId, and one spent in block 'hash' by otherExtractor
     * - call deleteBlockData for block 'hash' and 'extractorId'
     * @expected
     * - only the matching trigger has result and paymentTxId reset to null
     * - the other two triggers preserve their spendBlock, result, and paymentTxId
     */
    it('should only clear resolution fields for matching spendBlock and extractor', async () => {
      await repository.insert([
        {
          ...sampleEventEntity,
          id: 1,
          identifier: 'matchingId',
          block: 'earlierHash',
          height: 9,
          extractor: 'extractorId',
        },
        {
          ...sampleEventEntity,
          id: 2,
          identifier: 'otherBlockId',
          txId: 'tx2',
          block: 'earlierHash',
          height: 9,
          extractor: 'extractorId',
        },
        {
          ...sampleEventEntity,
          id: 3,
          identifier: 'otherExtractorId',
          txId: 'tx3',
          block: 'earlierHash',
          height: 9,
          extractor: 'otherExtractor',
        },
      ]);

      await action.spendBoxes(
        [
          {
            boxId: 'matchingId',
            txId: 'spend1',
            index: 0,
            extras: {
              result: EventResult.successful,
              paymentTxId: 'pay1',
            },
          },
        ],
        block,
        'extractorId',
      );
      await action.spendBoxes(
        [
          {
            boxId: 'otherBlockId',
            txId: 'spend2',
            index: 0,
            extras: {
              result: EventResult.successful,
              paymentTxId: 'pay2',
            },
          },
        ],
        { ...block, hash: 'otherSpendHash', height: block.height + 1 },
        'extractorId',
      );
      await action.spendBoxes(
        [
          {
            boxId: 'otherExtractorId',
            txId: 'spend3',
            index: 0,
            extras: {
              result: EventResult.fraud,
              paymentTxId: 'pay3',
            },
          },
        ],
        block,
        'otherExtractor',
      );

      await action.deleteBlockData(block.hash, 'extractorId');

      const matching = await repository.findOneBy({
        identifier: 'matchingId',
        extractor: 'extractorId',
      });
      expect(matching?.spendBlock).toBeNull();
      expect(matching?.result).toBeNull();
      expect(matching?.paymentTxId).toBeNull();

      const otherBlock = await repository.findOneBy({
        identifier: 'otherBlockId',
        extractor: 'extractorId',
      });
      expect(otherBlock?.spendBlock).toEqual('otherSpendHash');
      expect(otherBlock?.result).toEqual(EventResult.successful);
      expect(otherBlock?.paymentTxId).toEqual('pay2');

      const otherExtractor = await repository.findOneBy({
        identifier: 'otherExtractorId',
        extractor: 'otherExtractor',
      });
      expect(otherExtractor?.spendBlock).toEqual(block.hash);
      expect(otherExtractor?.result).toEqual(EventResult.fraud);
      expect(otherExtractor?.paymentTxId).toEqual('pay3');
    });
  });
});
