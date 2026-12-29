import { ObservationEntity } from '@rosen-bridge/abstract-observation-extractor';
import { DataSource } from '@rosen-bridge/extended-typeorm';
import { AbstractRosenDataExtractor } from '@rosen-bridge/rosen-extractor';
import { TokenMap } from '@rosen-bridge/tokens';

import {
  TestBitcoinRunesAbstractObservationExtractor,
  TestTransactionType,
} from './testBitcoinRunesAbstractObservationExtractor';
import {
  mockBlock,
  mockLockAddress,
  mockTxOutputRunes,
  mockTokens,
  ergoEventData,
  mockTxId,
  mockObservation,
} from './testData';
import { TestRunesProtocolNetwork } from './testRunesProtocolNetwork';
import { createDatabase } from './testUtils';

describe('BitcoinRunesAbstractObservationExtractor', () => {
  let extractor: TestBitcoinRunesAbstractObservationExtractor;
  let mockDataSource: DataSource;
  let mockTokenMap: TokenMap;
  let mockRosenDataExtractor: AbstractRosenDataExtractor<TestTransactionType>;
  let testRunesProtocolNetwork: TestRunesProtocolNetwork;

  beforeEach(async () => {
    mockDataSource = await createDatabase();
    mockTokenMap = new TokenMap();
    await mockTokenMap.updateConfigByJson(mockTokens);

    mockRosenDataExtractor = {
      get: vi.fn(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any;

    testRunesProtocolNetwork = new TestRunesProtocolNetwork();

    extractor = new TestBitcoinRunesAbstractObservationExtractor(
      mockLockAddress,
      testRunesProtocolNetwork,
      mockDataSource,
      mockTokenMap,
      mockRosenDataExtractor,
      undefined,
    );
  });

  describe('processTransactions', () => {
    /**
     * @target BitcoinRunesAbstractObservationExtractor.processTransactions should process ergo event transaction successfully
     * @dependencies
     * @scenario
     * - stub getTxOutputRunes to resolve to a mock object
     * - stub actions.storeObservations to resolve to true
     * - define a mock tx array containing 1 transaction
     * - call processTransactions using the mock tx array and block
     * @expected
     * - actions.storeObservations should have been called once with observations, block, and chain id
     * - processTransactions should have returned true
     */
    it('should process ergo event transaction successfully', async () => {
      // arrange
      vi.spyOn(mockRosenDataExtractor, 'get').mockReturnValue(ergoEventData);
      vi.spyOn(testRunesProtocolNetwork, 'getTxOutputRunes').mockResolvedValue(
        mockTxOutputRunes,
      );

      const storeObservationsSpy = vi
        .spyOn(extractor['actions'], 'storeObservations')
        .mockResolvedValue(true);

      const mockTxs: TestTransactionType[] = [{ txId: mockTxId }];

      // act
      const result = await extractor.processTransactions(mockTxs, mockBlock, {
        manager: mockDataSource.manager,
        afterCommit: vi.fn(),
        prepared: await extractor.prepareBlock(mockTxs, mockBlock),
      });

      // assert
      expect(storeObservationsSpy).toHaveBeenCalledExactlyOnceWith(
        [mockObservation],
        mockBlock,
        'test-observation-extractor',
        mockDataSource.manager,
      );

      expect(result).toBe(true);
    });

    /**
     * @target BitcoinRunesAbstractObservationExtractor.processTransactions should store the prepared observations without any network call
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
      vi.spyOn(mockRosenDataExtractor, 'get').mockReturnValue(ergoEventData);
      const networkSpy = vi
        .spyOn(testRunesProtocolNetwork, 'getTxOutputRunes')
        .mockResolvedValue(mockTxOutputRunes);
      const block = mockBlock;
      const prepared = await extractor.prepareBlock(
        [{ txId: mockTxId }],
        block,
      );
      expect(networkSpy).toHaveBeenCalledTimes(1);
      networkSpy.mockClear();
      const repository = mockDataSource.getRepository(ObservationEntity);
      expect(await repository.count()).toEqual(0);

      const res = await extractor.processTransactions(
        [{ txId: mockTxId }],
        block,
        {
          manager: mockDataSource.manager,
          afterCommit: vi.fn(),
          prepared,
        },
      );

      expect(res).toEqual(true);
      expect(networkSpy).not.toHaveBeenCalled();
      expect(await repository.find()).toEqual([
        expect.objectContaining(mockObservation),
      ]);
    });

    /**
     * @target BitcoinRunesAbstractObservationExtractor.processTransactions should fail when the block is not prepared
     * @dependencies
     * - database
     * - network
     * @scenario
     * - run test (call `processTransactions` with a context without prepared data)
     * @expected
     * - should throw without any network call or write
     */
    it('should fail when the block is not prepared', async () => {
      vi.spyOn(mockRosenDataExtractor, 'get').mockReturnValue(ergoEventData);
      const networkSpy = vi
        .spyOn(testRunesProtocolNetwork, 'getTxOutputRunes')
        .mockResolvedValue(mockTxOutputRunes);
      const block = mockBlock;
      await expect(
        extractor.processTransactions([{ txId: mockTxId }], block, {
          manager: mockDataSource.manager,
          afterCommit: vi.fn(),
        }),
      ).rejects.toThrow('not prepared');
      expect(networkSpy).not.toHaveBeenCalled();
      expect(
        await mockDataSource.getRepository(ObservationEntity).count(),
      ).toEqual(0);
    });
  });

  describe('prepareBlock', () => {
    /**
     * @target BitcoinRunesAbstractObservationExtractor.prepareBlock should throw when processing block height is greater than synced height
     * @dependencies
     * @scenario
     * - stub getTxOutputRunes to resolve to a mock object that its height is set to less than processing block height
     * - define a mock tx array containing 1 transaction
     * - call prepareBlock using the mock tx array and block
     * @expected
     * - prepareBlock should have thrown
     */
    it('should throw when processing block height is greater than synced height', async () => {
      // arrange
      vi.spyOn(mockRosenDataExtractor, 'get').mockReturnValue(ergoEventData);
      vi.spyOn(testRunesProtocolNetwork, 'getTxOutputRunes').mockResolvedValue(
        Object.assign({}, mockTxOutputRunes, { height: mockBlock.height - 1 }),
      );

      const mockTxs: TestTransactionType[] = [{ txId: mockTxId }];

      // act and assert
      await expect(
        async () => await extractor.prepareBlock(mockTxs, mockBlock),
      ).rejects.toThrow();
    });
  });
});
