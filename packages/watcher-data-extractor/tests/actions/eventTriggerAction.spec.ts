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
     * @target eventTriggerActions.deleteBlockData should clear result and paymentTxId when reverting a spending block
     * @dependencies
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
        { ...sampleEventEntity, block: 'earlierHash', height: 9 },
        {
          ...sampleEventEntity,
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
  });
});
