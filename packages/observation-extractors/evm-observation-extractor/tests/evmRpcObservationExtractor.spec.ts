/* eslint-disable @typescript-eslint/no-explicit-any */
import { vi } from 'vitest';

import { ObservationEntity } from '@rosen-bridge/abstract-observation-extractor';
import { DataSource } from '@rosen-bridge/extended-typeorm';
import { TokenMap } from '@rosen-bridge/tokens';

import { expectedObservation, rosenData, tx, txRes } from './testData';
import { TestEvmRpcObservationExtractor } from './testObservationExtractor';
import { createDatabase, generateBlockEntity } from './utils.mock';

vi.mock('ethers', async (importOriginal) => {
  const ref = await importOriginal<typeof import('ethers')>();
  return {
    ...ref,
    JsonRpcProvider: vi.fn().mockImplementation(() => {
      return {};
    }),
  };
});

describe('EvmRpcObservationExtractor', () => {
  let dataSource: DataSource;
  let extractor: TestEvmRpcObservationExtractor;

  beforeEach(async () => {
    dataSource = await createDatabase();
    extractor = new TestEvmRpcObservationExtractor(dataSource, new TokenMap(), {
      get: vi.fn(),
    } as any);
  });

  describe('processTransactions', () => {
    /**
     * @target EvmRpcObservationExtractor.processTransactions
     * should return true and insert observation into database on valid lock tx
     * @dependencies
     * @scenario
     * - mock rosen-extractor to return rosen data
     * - mock `wait` function of the transaction to return tx object
     * - run test
     * - check returned value
     * - check database
     * @expected
     * - it should return true
     * - observation should be inserted into database
     */
    it('should return true and insert observation into database on valid lock tx', async () => {
      vi.spyOn(extractor.getRosenExtractor(), 'get').mockReturnValue(rosenData);

      vi.spyOn(txRes, 'wait').mockReturnValue(tx as any);

      // run test
      const block = generateBlockEntity(dataSource, 'block-id');
      const res = await extractor.processTransactions([txRes], block, {
        manager: dataSource.manager,
        afterCommit: vi.fn(),
        prepared: await extractor.prepareBlock([txRes], block),
      });

      // check returned valid
      expect(res).toEqual(true);

      // check database
      const repository = dataSource.getRepository(ObservationEntity);
      const [rows, rowsCount] = await repository.findAndCount();
      expect(rowsCount).toEqual(1);
      const observation1 = rows[0];
      expect(observation1).toEqual(expectedObservation);
    }, 100000);

    /**
     * @target EvmRpcObservationExtractor.processTransactions
     * should return true but insert no tx when transaction is failed
     * @dependencies
     * @scenario
     * - mock rosen-extractor to return rosen data
     * - mock `wait` function of the transaction to throw CallException error
     * - run test
     * - check returned value
     * - check database
     * @expected
     * - it should return true
     * - no observation should be inserted into database
     */
    it('should return true but insert no tx when transaction is failed', async () => {
      vi.spyOn(extractor.getRosenExtractor(), 'get').mockReturnValue(rosenData);

      vi.spyOn(txRes, 'wait').mockImplementation(() => {
        throw {
          code: 'CALL_EXCEPTION',
        };
      });

      // run test
      const block = generateBlockEntity(dataSource, 'block-id');
      const res = await extractor.processTransactions([txRes], block, {
        manager: dataSource.manager,
        afterCommit: vi.fn(),
        prepared: await extractor.prepareBlock([txRes], block),
      });

      // check returned valid
      expect(res).toEqual(true);

      // check database
      const repository = dataSource.getRepository(ObservationEntity);
      const [, rowsCount] = await repository.findAndCount();
      expect(rowsCount).toEqual(0);
    }, 100000);

    /**
     * @target EvmRpcObservationExtractor.processTransactions
     * should return true with no observation in database on invalid lock tx
     * @dependencies
     * @scenario
     * - mock rosen-extractor to return undefined
     * - run test
     * - check returned value
     * - check database
     * @expected
     * - it should return true
     * - no observation should be into database
     */
    it('should return true with no observation in database on invalid lock tx', async () => {
      vi.spyOn(extractor.getRosenExtractor(), 'get').mockReturnValue(undefined);

      const block = generateBlockEntity(dataSource, 'block-id');
      const res = await extractor.processTransactions([txRes], block, {
        manager: dataSource.manager,
        afterCommit: vi.fn(),
        prepared: await extractor.prepareBlock([txRes], block),
      });

      // check returned valid
      expect(res).toEqual(true);

      // check database
      const repository = dataSource.getRepository(ObservationEntity);
      const [, rowsCount] = await repository.findAndCount();
      expect(rowsCount).toEqual(0);
    }, 100000);

    /**
     * @target EvmRpcObservationExtractor.processTransactions should store the prepared observations without any network call
     * @dependencies
     * - database
     * - network
     * @scenario
     * - prepare the block
     * - run test (call `processTransactions` with the prepared data)
     * @expected
     * - should return true and store the observation
     * - the network should not be called while processing
     */
    it('should store the prepared observations without any network call', async () => {
      vi.spyOn(extractor.getRosenExtractor(), 'get').mockReturnValue(rosenData);
      const networkSpy = vi.spyOn(txRes, 'wait').mockReturnValue(tx as any);
      networkSpy.mockClear();
      const block = generateBlockEntity(dataSource, 'block-id');
      const prepared = await extractor.prepareBlock([txRes], block);
      expect(networkSpy).toHaveBeenCalledTimes(1);
      networkSpy.mockClear();
      const repository = dataSource.getRepository(ObservationEntity);
      expect(await repository.count()).toEqual(0);

      const res = await extractor.processTransactions([txRes], block, {
        manager: dataSource.manager,
        afterCommit: vi.fn(),
        prepared,
      });

      expect(res).toEqual(true);
      expect(networkSpy).not.toHaveBeenCalled();
      expect(await repository.find()).toEqual([expectedObservation]);
    });

    /**
     * @target EvmRpcObservationExtractor.processTransactions should fail when the block is not prepared
     * @dependencies
     * - database
     * - network
     * @scenario
     * - run test (call `processTransactions` with a context without prepared data)
     * @expected
     * - should throw without any network call or write
     */
    it('should fail when the block is not prepared', async () => {
      vi.spyOn(extractor.getRosenExtractor(), 'get').mockReturnValue(rosenData);
      const networkSpy = vi.spyOn(txRes, 'wait').mockReturnValue(tx as any);
      networkSpy.mockClear();
      const block = generateBlockEntity(dataSource, 'block-id');
      await expect(
        extractor.processTransactions([txRes], block, {
          manager: dataSource.manager,
          afterCommit: vi.fn(),
        }),
      ).rejects.toThrow('not prepared');
      expect(networkSpy).not.toHaveBeenCalled();
      expect(await dataSource.getRepository(ObservationEntity).count()).toEqual(
        0,
      );
    });
  });
});
