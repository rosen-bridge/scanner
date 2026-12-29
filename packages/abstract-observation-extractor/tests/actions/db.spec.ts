import { BlockEntity } from '@rosen-bridge/abstract-scanner';
import { DataSource } from '@rosen-bridge/extended-typeorm';

import { ObservationEntity } from '../../lib';
import { ObservationEntityAction } from '../../lib/actions/db';
import { observationEntity1, observationEntity2 } from '../extractor/testData';
import { firstObservations, secondObservations } from '../observations.mock';
import {
  createDatabase,
  generateBlockEntity,
  runAndRollback,
} from '../utils.mock';

let dataSource: DataSource;
let action: ObservationEntityAction;

describe('ObservationEntityAction', () => {
  beforeEach(async () => {
    dataSource = await createDatabase();
    action = new ObservationEntityAction(dataSource);
  });

  describe('storeObservations', () => {
    /**
     * 2 valid Observations should save successfully
     * Dependency: Nothing
     * Scenario: 2 observation should save successfully
     * Expected: storeObservations should returns true and database row count should be 2 and each row should save
     *  observations correctly
     */
    it('checks observations saved successfully', async () => {
      const res = await action.storeObservations(
        firstObservations,
        generateBlockEntity(dataSource, '1'),
        'extractor-test',
        dataSource.manager,
      );
      expect(res).toEqual(true);
      const repository = await dataSource.getRepository(ObservationEntity);
      const [rows, rowsCount] = await repository.findAndCount();
      expect(rowsCount).toEqual(2);
      expect(rows[0]).toEqual(
        expect.objectContaining({
          ...firstObservations[0],
          block: '1',
          extractor: 'extractor-test',
          height: 1,
        }),
      );
      expect(rows[1]).toEqual(
        expect.objectContaining({
          ...firstObservations[1],
          block: '1',
          extractor: 'extractor-test',
          height: 1,
        }),
      );
    });

    /**
     * different observations with different extractor should save successfully
     * Dependency: Observation for the first extractor should be in the database
     * Scenario: second extractor should save different observation in the database
     * Expected: storeObservations should returns true and each saved observation should have valid fields
     */
    it('checks that observations saved successfully with two different extractor', async () => {
      const repository = dataSource.getRepository(ObservationEntity);
      await repository.insert([
        {
          ...firstObservations[0],
          extractor: 'first-extractor',
          block: '1',
          height: 1,
        },
        {
          ...firstObservations[1],
          extractor: 'first-extractor',
          block: '1',
          height: 1,
        },
      ]);
      const res = await action.storeObservations(
        secondObservations,
        generateBlockEntity(dataSource, '1'),
        'second-extractor',
        dataSource.manager,
      );
      expect(res).toEqual(true);
      const [secondInsertRows, secondInsertRowsCount] =
        await repository.findAndCount();
      expect(secondInsertRowsCount).toEqual(4);
      expect(secondInsertRows[2]).toEqual(
        expect.objectContaining({
          ...secondObservations[0],
          block: '1',
          extractor: 'second-extractor',
          height: 1,
        }),
      );
      expect(secondInsertRows[3]).toEqual(
        expect.objectContaining({
          ...secondObservations[1],
          block: '1',
          extractor: 'second-extractor',
          height: 1,
        }),
      );
    });

    /**
     * duplicated observation field should update
     * Dependency: 2 observation should be in the database
     * Scenario: 2 observation added to the table and then another observation with same 'requestId' & 'extractor' but different
     *  'toAddress' field added to table
     * Expected: storeObservations should returns true and last observation fields should update
     */
    it('checks that duplicated observation updated with same extractor', async () => {
      const repository = dataSource.getRepository(ObservationEntity);
      await repository.insert([
        {
          ...firstObservations[0],
          extractor: 'first-extractor',
          block: '1',
          height: 1,
        },
        {
          ...firstObservations[1],
          extractor: 'first-extractor',
          block: '1',
          height: 1,
        },
      ]);
      const res = await action.storeObservations(
        [{ ...firstObservations[0], toAddress: 'newAddress' }],
        generateBlockEntity(dataSource, '1'),
        'first-extractor',
        dataSource.manager,
      );
      expect(res).toEqual(true);
      const [secondInsertRows, secondInsertRowsCount] =
        await repository.findAndCount();
      expect(secondInsertRowsCount).toEqual(2);
      expect(secondInsertRows[0]).toEqual(
        expect.objectContaining({
          ...firstObservations[0],
          block: '1',
          extractor: 'first-extractor',
          height: 1,
          toAddress: 'newAddress',
        }),
      );
    });

    /**
     * two observation with same requestId but different extractor added to the table
     * Dependency: 2 observation should be in the database table for the 'first-extractor'
     * Scenario: 2 observation added to the table and then another observation with same 'requestId' but different
     *  'observation' added to table
     * Expected: storeObservations should returns true and each saved observation should have valid observation in
     *  each step and new observations should insert in the database
     */
    it('checks that two observation with different extractor but same requestId added to table', async () => {
      const repository = dataSource.getRepository(ObservationEntity);
      await repository.insert([
        {
          ...firstObservations[0],
          extractor: 'first-extractor',
          block: '1',
          height: 1,
        },
        {
          ...firstObservations[1],
          extractor: 'first-extractor',
          block: '1',
          height: 1,
        },
      ]);
      const res = await action.storeObservations(
        [{ ...firstObservations[0] }],
        generateBlockEntity(dataSource, '1'),
        'second-extractor',
        dataSource.manager,
      );
      expect(res).toEqual(true);
      const [secondInsertRows, secondInsertRowsCount] =
        await repository.findAndCount();
      expect(secondInsertRowsCount).toEqual(3);
      expect(secondInsertRows[2]).toEqual(
        expect.objectContaining({
          ...firstObservations[0],
          block: '1',
          extractor: 'second-extractor',
          height: 1,
        }),
      );
    });

    /**
     * two observation with same extractor but different requestId added to the table
     * Dependency: 2 observation should be in the database table for the 'first-extractor'
     * Scenario: 2 observation added to the table and then another observation with same 'extractor' but different
     *  'requestId' field added to table
     * Expected: storeObservations should returns true and each saved observation should have valid observation in
     *  each step and new observations should insert in the database
     */
    it('checks that two observation with different requestId but same extractor added to table', async () => {
      const repository = dataSource.getRepository(ObservationEntity);
      await repository.insert([
        {
          ...firstObservations[0],
          extractor: 'first-extractor',
          block: '1',
          height: 1,
        },
        {
          ...firstObservations[1],
          extractor: 'first-extractor',
          block: '1',
          height: 1,
        },
      ]);
      const res = await action.storeObservations(
        [{ ...firstObservations[0], requestId: 'reqId1-1' }],
        generateBlockEntity(dataSource, '1'),
        'first-extractor',
        dataSource.manager,
      );
      expect(res).toEqual(true);
      const [secondInsertRows, secondInsertRowsCount] =
        await repository.findAndCount();
      expect(secondInsertRowsCount).toEqual(3);
      expect(secondInsertRows[2]).toEqual(
        expect.objectContaining({
          ...firstObservations[0],
          block: '1',
          extractor: 'first-extractor',
          height: 1,
          requestId: 'reqId1-1',
        }),
      );
    });

    /**
     * @target should not raise duplicate data error when storing an observation that already exists with a different extractor value
     * @dependencies
     * - dataSource
     * @scenario
     * - insert two observations with identical fields except extractor
     * - call storeObservations with an observation matching the existing one for 'first-extractor' but with new rawData
     * @expected
     * - storeObservations should return true
     * - repository should still contain exactly two records
     * - the record with extractor 'first-extractor' should be updated with the new rawData
     */
    it('should not raise duplicate data error when storing an observation that already exists with a different extractor value', async () => {
      const repository = dataSource.getRepository(ObservationEntity);
      await repository.insert([
        {
          ...firstObservations[0],
          extractor: 'first-extractor',
          block: '1',
          height: 1,
        },
        {
          ...firstObservations[0],
          extractor: 'second-extractor',
          block: '1',
          height: 1,
        },
      ]);
      const res = await action.storeObservations(
        [{ ...firstObservations[0], rawData: 'override-mocked-raw-data' }],
        generateBlockEntity(dataSource, '1'),
        'first-extractor',
        dataSource.manager,
      );
      expect(res).toEqual(true);
      const [newRows, count] = await repository.findAndCount();
      expect(count).toEqual(2);
      expect(newRows[0]).toEqual(
        expect.objectContaining({
          ...firstObservations[0],
          block: '1',
          extractor: 'first-extractor',
          height: 1,
          rawData: 'override-mocked-raw-data',
        }),
      );
      expect(newRows[1]).toEqual(expect.objectContaining(firstObservations[0]));
    });

    /**
     * @target storeObservations should read and write only through the given manager
     * @dependencies
     * - database
     * @scenario
     * - run test twice in a transaction (call `storeObservations` with the same
     *   observations in two blocks)
     * - roll back the transaction
     * @expected
     * - should start no other transaction
     * - the second call should update the observations stored by the first one
     * - no observation should exist after the rollback
     */
    it('should store observations only through the given manager', async () => {
      const block1 = generateBlockEntity(dataSource, '1');
      const block2 = generateBlockEntity(dataSource, '2', '1', 2);
      await runAndRollback(dataSource, async (manager) => {
        const startSpy = vi.spyOn(manager.queryRunner!, 'startTransaction');
        for (const block of [block1, block2])
          expect(
            await action.storeObservations(
              firstObservations,
              block,
              'extractor-test',
              manager,
            ),
          ).toEqual(true);
        expect(startSpy).not.toHaveBeenCalled();
        const rows = await manager.getRepository(ObservationEntity).find();
        expect(rows.map((row) => row.block)).toEqual(['2', '2']);
      });
      expect(await dataSource.getRepository(ObservationEntity).count()).toEqual(
        0,
      );
    });

    /**
     * @target storeObservations should throw database errors
     * @dependencies
     * - database
     * @scenario
     * - run test with an invalid observation (call `storeObservations`)
     * @expected
     * - should throw the database error
     */
    it('should throw database errors', async () => {
      const block = generateBlockEntity(dataSource, '1');
      const invalidObservation = {
        ...firstObservations[0],
        amount: null as unknown as string,
      };
      await runAndRollback(dataSource, async (manager) => {
        await expect(
          action.storeObservations(
            [invalidObservation],
            block,
            'extractor-test',
            manager,
          ),
        ).rejects.toThrow('NOT NULL constraint failed');
      });
    });
  });

  /**
   * Test when fork a block must deleted from database
   */
  describe('deleteBlockObservation', () => {
    it('should remove only block with specific block id and extractor id', async () => {
      const genHexString = (len = 64) => {
        const hex = '0123456789ABCDEF';
        let output = '';
        for (let i = 0; i < len; ++i) {
          output += hex.charAt(Math.floor(Math.random() * hex.length));
        }
        return output;
      };
      const insertObservation = async (
        extractor: string,
        block: BlockEntity,
      ) => {
        await action.storeObservations(
          [
            {
              sourceBlockId: block.hash,
              bridgeFee: '100',
              networkFee: '1000',
              amount: '10000',
              fromAddress: genHexString(),
              requestId: genHexString(),
              sourceChainTokenId: genHexString(),
              sourceTxId: genHexString(),
              targetChainTokenId: genHexString(),
              toChain: genHexString(),
              toAddress: genHexString(),
              fromChain: genHexString(),
              rawData: 'mocked',
            },
          ],
          block,
          extractor,
          dataSource.manager,
        );
      };
      const block1 = generateBlockEntity(dataSource, 'block1');
      const block2 = generateBlockEntity(dataSource, 'block2', 'block1', 2);
      await insertObservation('cardano', block1);
      await insertObservation('cardano', block2);
      await insertObservation('ergo', block1);
      await insertObservation('ergo', block2);
      expect(
        (await dataSource.getRepository(ObservationEntity).find()).length,
      ).toEqual(4);
      await action.deleteBlockObservation('block1', 'ergo', dataSource.manager);
      expect(
        (await dataSource.getRepository(ObservationEntity).find()).length,
      ).toEqual(3);
    });

    /**
     * @target deleteBlockObservation should delete only through the given manager
     * @dependencies
     * - database
     * @scenario
     * - store two observations
     * - run test in a transaction (call `deleteBlockObservation`)
     * - roll back the transaction
     * @expected
     * - observations should not exist in the transaction
     * - observations should exist after the rollback
     */
    it('should delete observations only through the given manager', async () => {
      const repository = dataSource.getRepository(ObservationEntity);
      await action.storeObservations(
        firstObservations,
        generateBlockEntity(dataSource, '1'),
        'extractor-test',
        dataSource.manager,
      );
      await runAndRollback(dataSource, async (manager) => {
        await action.deleteBlockObservation('1', 'extractor-test', manager);
        expect(await manager.getRepository(ObservationEntity).count()).toEqual(
          0,
        );
      });
      expect(await repository.count()).toEqual(2);
    });
  });

  describe('createUsedBlocksQuery', () => {
    /**
     * @target createUsedBlocksQuery should return only the used blocks associated with the input `extractorId`
     * @dependencies
     * - Database
     * @scenario
     * - Insert 2 observationEntities with two different `extractorId‍‍` into the table
     * - call `createUsedBlocksQuery` with the specific extractorId
     * @expected
     * - the returned blocks match those associated with the input `extractorId`
     */
    it('should return only the used blocks associated with the input `extractorId`', async () => {
      const sampleObservationEntities = [
        observationEntity1,
        observationEntity2,
      ];
      const repository = dataSource.getRepository(ObservationEntity);
      await repository.insert(sampleObservationEntities);

      const extractorId = observationEntity1.extractor;

      const executeUsedBlocksQuery =
        await action.createUsedBlocksQuery(extractorId);

      const usedBlocks: string[] = [];
      await Promise.all(
        executeUsedBlocksQuery.map(async (query) =>
          (await query.getRawMany()).map((row) => usedBlocks.push(row.block)),
        ),
      );

      const sampleBlocks = [observationEntity1.block];

      expect(sampleBlocks).toEqual(usedBlocks);
    });
  });
});
