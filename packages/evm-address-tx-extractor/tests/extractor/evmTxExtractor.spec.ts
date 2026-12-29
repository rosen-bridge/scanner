/* eslint-disable @typescript-eslint/no-explicit-any */
import { Transaction } from 'ethers';
import { vi } from 'vitest';

import { DataSource, Repository } from '@rosen-bridge/extended-typeorm';

import { EvmTxExtractor, AddressTxsEntity, EvmTxStatus } from '../../lib';
import {
  createDatabase,
  insertMockBlock,
  insertMockTransactions,
} from '../testUtils';
import { rpcInstance } from './mocked/ethers.mock';
import { address, txs, expectedExtractedTxs } from './testData';

let dataSource: DataSource;

vi.mock('ethers', async (importOriginal) => {
  const ref = await importOriginal<typeof import('ethers')>();
  return {
    ...ref,
    JsonRpcProvider: vi.fn().mockImplementation(() => {
      return rpcInstance;
    }),
  };
});

describe('EvmTxExtractor', () => {
  beforeEach(async () => {
    dataSource = await createDatabase();
    vi.clearAllMocks();
  });

  const block = { height: 0, hash: 'block 1' };
  const createExtractor = () =>
    new EvmTxExtractor(
      dataSource,
      'extractor1',
      address,
      'https://test.rpc.com',
      undefined,
      false,
    );

  /**
   * mocks `wait` of the txs: the first two succeed and the last one fails with
   * a call exception. the second tx is not from the tracked address
   */
  const mockWait = () => [
    vi.spyOn(txs[0], 'wait').mockResolvedValue(Transaction.from(txs[0]) as any),
    vi.spyOn(txs[1], 'wait').mockResolvedValue(Transaction.from(txs[1]) as any),
    vi.spyOn(txs[2], 'wait').mockRejectedValue({ code: 'CALL_EXCEPTION' }),
  ];

  describe('prepareBlock', () => {
    /**
     * @target EvmTxExtractor.prepareBlock should return status of the transactions of the address
     * @dependencies
     * - rpc
     * @scenario
     * - mock `wait` function of the transactions
     *   - the first one to return the transaction
     *   - the last one to throw CallException
     * - run test (call `prepareBlock` with 3 txs, one of them from another address)
     * @expected
     * - should return succeed and failed status for txs of the address
     * - should ignore the tx of the other address
     * - should write nothing to database
     */
    it('should return status of the transactions of the address', async () => {
      const waitSpies = mockWait();
      const result = await createExtractor().prepareBlock(txs, block);
      expect(result).toEqual(
        new Map([
          [txs[0].hash, EvmTxStatus.succeed],
          [txs[2].hash, EvmTxStatus.failed],
        ]),
      );
      expect(waitSpies[1]).not.toHaveBeenCalled();
      expect(await dataSource.getRepository(AddressTxsEntity).count()).toEqual(
        0,
      );
    });

    /**
     * @target EvmTxExtractor.prepareBlock should rethrow errors other than CallException
     * @dependencies
     * - rpc
     * @scenario
     * - mock `wait` function of a transaction to throw a network error
     * - run test (call `prepareBlock`)
     * @expected
     * - should throw the same error
     */
    it('should rethrow errors other than CallException', async () => {
      vi.spyOn(txs[0], 'wait').mockRejectedValue(Error('timeout'));
      await expect(
        createExtractor().prepareBlock([txs[0]], block),
      ).rejects.toThrow('timeout');
    });

    /**
     * @target EvmTxExtractor.prepareBlock should throw when result of waiting is null
     * @dependencies
     * - rpc
     * @scenario
     * - mock `wait` function of a transaction to return null
     * - run test (call `prepareBlock`)
     * @expected
     * - should throw ImpossibleBehavior
     */
    it('should throw when result of waiting is null', async () => {
      vi.spyOn(txs[0], 'wait').mockResolvedValue(null);
      await expect(
        createExtractor().prepareBlock([txs[0]], block),
      ).rejects.toThrow('ImpossibleBehavior');
    });

    /**
     * @target EvmTxExtractor.prepareBlock should throw when `from` or `hash` is null
     * @dependencies
     * @scenario
     * - run test for a tx with null `from` and one with null `hash`
     * @expected
     * - should throw ImpossibleBehavior
     */
    it.each(['from', 'hash'])(
      'should throw when `%s` is null',
      async (field) => {
        const tx = { from: address, hash: '0x01', [field]: null };
        await expect(
          createExtractor().prepareBlock([tx as any], block),
        ).rejects.toThrow('ImpossibleBehavior');
      },
    );
  });

  describe('processTransactions', () => {
    /**
     * @target EvmTxExtractor.processTransactions should insert all
     * transactions of the address into database using the prepared statuses
     * @dependencies
     * - database
     * @scenario
     * - prepare the block with 3 txs, one of them from another address
     * - run test (call `processTransactions`)
     * @expected
     * - two instances of txId must be inserted into database with expected data
     * - `wait` should not be called while processing
     */
    it('should insert all transactions of the address into database', async () => {
      const extractor = createExtractor();
      const repository = dataSource.getRepository(AddressTxsEntity);
      const waitSpies = mockWait();
      const prepared = await extractor.prepareBlock(txs, block);
      waitSpies.forEach((spy) => spy.mockClear());

      await extractor.processTransactions(txs, block, {
        manager: dataSource.manager,
        afterCommit: vi.fn(),
        prepared,
      });

      waitSpies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
      const elements = await repository.find();
      expect(elements.length).toEqual(expectedExtractedTxs.length);
      for (const { status, tx } of expectedExtractedTxs) {
        const filteredElements = elements.filter(
          (item) => item.signedHash === tx.signedHash,
        );
        expect(filteredElements.length).toEqual(1);
        const element = filteredElements[0];
        expect(element.blockId).toEqual('block 1');
        expect(element.extractor).toEqual('extractor1');
        expect(element.status).toEqual(status);
      }
    });

    /**
     * @target EvmTxExtractor.processTransactions should fail without writing when the block is not prepared
     * @dependencies
     * - database
     * @scenario
     * - run test without prepared data, and with an empty one
     * @expected
     * - should throw in both cases
     * - `wait` should not be called and nothing should be stored
     */
    it.each([undefined, new Map()])(
      'should fail without writing when the block is not prepared',
      async (prepared) => {
        const waitSpies = mockWait();
        await expect(
          createExtractor().processTransactions(txs, block, {
            manager: dataSource.manager,
            afterCommit: vi.fn(),
            prepared,
          }),
        ).rejects.toThrow('prepared');
        waitSpies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
        expect(
          await dataSource.getRepository(AddressTxsEntity).count(),
        ).toEqual(0);
      },
    );
  });

  describe('hasEventInHeightRange', () => {
    let extractor: EvmTxExtractor;
    let repository: Repository<AddressTxsEntity>;

    beforeEach(() => {
      rpcInstance.getTransactionCount.mockReset();
      extractor = new EvmTxExtractor(
        dataSource,
        'extractor1',
        address,
        'https://test.rpc.com',
        undefined,
        false,
      );
      repository = dataSource.getRepository(AddressTxsEntity);
    });

    /**
     * @target hasEventInHeightRange should return false when nonce has not changed
     * @dependencies
     * - getTransactionCount
     * - getNonceUpToHeight
     * @scenario
     * - Insert mock blocks at heights 100 and 101
     * - Insert transactions with nonces up to 5 for the address at height 101
     * - Mock getTransactionCount to return 6 (no new transactions)
     * - Call hasEventInHeightRange with fromHeight=101 and toHeight=200
     * - Check return value
     * @expected
     * - Should return false because network nonce (6) equals nextExpectedNonce (6)
     */
    it('should return false when nonce has not changed', async () => {
      await insertMockBlock(dataSource, 100, 'block100', 'block99');
      await insertMockBlock(dataSource, 101, 'block101', 'block100');

      await insertMockTransactions(repository, address, 'extractor1', [
        { nonce: 1, blockId: 'block101' },
        { nonce: 2, blockId: 'block101' },
        { nonce: 3, blockId: 'block101' },
        { nonce: 4, blockId: 'block101' },
        { nonce: 5, blockId: 'block101' },
      ]);

      rpcInstance.getTransactionCount.mockResolvedValue(6);

      const result = await extractor.hasEventInHeightRange(101, 200);

      expect(result).toBe(false);
    });

    /**
     * @target hasEventInHeightRange should return true when nonce has changed
     * @dependencies
     * - getTransactionCount
     * - getNonceUpToHeight
     * @scenario
     * - Insert mock blocks at heights 100 and 101
     * - Insert transactions with nonces up to 6 for the address at height 101
     * - Mock getTransactionCount to return 10 (new transactions exist)
     * - Call hasEventInHeightRange with fromHeight=101 and toHeight=200
     * - Check return value
     * @expected
     * - Should return true because network nonce (10) is greater than nextExpectedNonce (7)
     */
    it('should return true when nonce has changed', async () => {
      await insertMockBlock(dataSource, 100, 'block100', 'block99');
      await insertMockBlock(dataSource, 101, 'block101', 'block100');

      await insertMockTransactions(repository, address, 'extractor1', [
        { nonce: 1, blockId: 'block101' },
        { nonce: 2, blockId: 'block101' },
        { nonce: 3, blockId: 'block101' },
        { nonce: 4, blockId: 'block101' },
        { nonce: 5, blockId: 'block101' },
        { nonce: 6, blockId: 'block101' },
      ]);

      rpcInstance.getTransactionCount.mockResolvedValue(10);

      const result = await extractor.hasEventInHeightRange(101, 200);

      expect(result).toBe(true);
    });

    /**
     * @target hasEventInHeightRange should get the nonce at to height instead of latest nonce when "checkNonceAtToHeight" is enabled
     * @dependencies
     * - getTransactionCount
     * - getNonceUpToHeight
     * @scenario
     * - Create extractor with checkNonceAtToHeight = true
     * - Insert mock blocks at heights 100 and 101
     * - Insert transactions up to block 100 with nonce 5
     * - Mock getTransactionCount to return different values based on whether height parameter is provided
     *   - When called with toHeight (200): return 6 (no new transactions)
     *   - When called without height (latest): return 10 (new transactions exist)
     * - Call hasEventInHeightRange with fromHeight=101 and toHeight=200
     * - Check if function got called
     * - Check return value
     * @expected
     * - getTransactionCount should be called once with toHeight parameter (200)
     * - getTransactionCount should NOT be called without parameters
     * - Should return false because nonce at toHeight (6) equals lastDbNonce (6)
     */
    it('should get the nonce at to height instead of latest nonce when "checkNonceAtToHeight" is enabled', async () => {
      const extractorWithCheck = new EvmTxExtractor(
        dataSource,
        'extractor1',
        address,
        'https://test.rpc.com',
        undefined,
        true,
      );

      await insertMockBlock(dataSource, 100, 'block100', 'block99');
      await insertMockBlock(dataSource, 101, 'block101', 'block100');

      await insertMockTransactions(repository, address, 'extractor1', [
        { nonce: 5, blockId: 'block100' },
      ]);

      rpcInstance.getTransactionCount.mockImplementation(
        (_: string, height?: number) => {
          if (height === 200) {
            return Promise.resolve(6);
          }
          return Promise.resolve(10);
        },
      );

      const result = await extractorWithCheck.hasEventInHeightRange(101, 200);

      expect(result).toBe(false);
      expect(rpcInstance.getTransactionCount).toHaveBeenCalledTimes(1);
      expect(rpcInstance.getTransactionCount).toHaveBeenCalledWith(
        address,
        200,
      );
      expect(rpcInstance.getTransactionCount).not.toHaveBeenCalledWith(address);
    });

    /**
     * @target hasEventInHeightRange should fallback to latest nonce when toHeight check fails
     * @dependencies
     * - getTransactionCount
     * - getNonceUpToHeight
     * @scenario
     * - Create extractor with checkNonceAtToHeight = true
     * - Insert mock blocks at heights 100 and 101
     * - Insert transactions up to block 100 with nonce 5
     * - Mock getTransactionCount at toHeight to throw an error
     * - Mock getTransactionCount at latest to return 10
     * - Call hasEventInHeightRange with fromHeight=101 and toHeight=200
     * - Check if function got called
     * - Check return value
     * @expected
     * - getTransactionCount should be called twice
     * - First call should be with toHeight parameter (200) and fail
     * - Second call should be without parameters (latest) and succeed
     * - Should return true based on latest nonce (10)
     */
    it('should fallback to latest nonce when toHeight check fails', async () => {
      const extractorWithCheck = new EvmTxExtractor(
        dataSource,
        'extractor1',
        address,
        'https://test.rpc.com',
        undefined,
        true,
      );
      await insertMockBlock(dataSource, 100, 'block100', 'block99');
      await insertMockBlock(dataSource, 101, 'block101', 'block100');

      await insertMockTransactions(repository, address, 'extractor1', [
        { nonce: 5, blockId: 'block100' },
      ]);

      rpcInstance.getTransactionCount
        .mockRejectedValueOnce(new Error('missing trie node'))
        .mockResolvedValueOnce(10);

      const result = await extractorWithCheck.hasEventInHeightRange(101, 200);

      expect(result).toBe(true);
      expect(rpcInstance.getTransactionCount).toHaveBeenCalledTimes(2);
      expect(rpcInstance.getTransactionCount).toHaveBeenNthCalledWith(
        1,
        address,
        200,
      );
      expect(rpcInstance.getTransactionCount).toHaveBeenNthCalledWith(
        2,
        address,
      );
    });
  });
});
