import { DataSource, Repository } from '@rosen-bridge/extended-typeorm';

import { EventResult, EventTriggerEntity } from '../../lib';
import EventTriggerAction from '../../lib/actions/eventTriggerAction';
import { block } from '../extractor/testData';
import { createDatabase } from '../extractor/testUtils';
import { sampleEventEntity } from './eventTriggerActionData';

let dataSource: DataSource;

describe('EventTriggerAction', () => {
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
        undefined,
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

    /**
     * @target eventTriggerActions.spendBoxes should write only through the given manager
     * @dependencies
     * - database
     * @scenario
     * - insert a box
     * - run test in a transaction (call `spendBoxes`)
     * - roll back the transaction
     * @expected
     * - the box should be spent in the transaction
     * - the box should be unspent after the rollback
     */
    it('should write only through the given manager', async () => {
      await repository.insert(sampleEventEntity);
      const runner = dataSource.createQueryRunner();
      await runner.startTransaction();
      await action.spendBoxes(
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
        runner.manager,
      );
      expect(
        await runner.manager
          .getRepository(EventTriggerEntity)
          .countBy({ spendBlock: 'hash' }),
      ).toEqual(1);
      await runner.rollbackTransaction();
      expect(await repository.countBy({ spendBlock: 'hash' })).toEqual(0);
    });
  });
});
