import { expect } from 'vitest';

import {
  DataSource,
  ObjectLiteral,
  SelectQueryBuilder,
} from '@rosen-bridge/extended-typeorm';
import { BlockInfo } from '@rosen-bridge/scanner-interfaces';

import {
  BlockEntity,
  ExtractorStatusEntity,
  BlockCleanupConfig,
} from '../../../lib';
import {
  ExtractorTest,
  StoringExtractorTest,
  TestAbstractScanner,
  insertBlocks,
  createDatabase,
} from './abstract.mock';

let dataSource: DataSource;

describe('AbstractScanner', () => {
  let blockCleanupConfig: BlockCleanupConfig;
  beforeEach(async () => {
    dataSource = await createDatabase();
  });
  blockCleanupConfig = {
    active: true,
    blockCleanupThresholdDuration: 1000,
    blockTrimCountInRound: 5,
  };

  const nextBlock = { height: 4, parentHash: '3', hash: '4', timestamp: 40 };

  /**
   * creates a scanner with two extractors and 3 processed blocks
   */
  const createScannerWithExtractors = async () => {
    const scanner = new TestAbstractScanner(
      'first',
      dataSource,
      blockCleanupConfig,
    );
    const extractors = ['ext1', 'ext2'].map(
      (id) => new StoringExtractorTest(id),
    );
    for (const extractor of extractors)
      await scanner.action.updateOrInsertExtractorStatus(extractor.id, 0, '0');
    scanner['extractors'].push(...extractors);
    for (let height = 1; height <= 3; height++)
      await scanner['processBlockTransactions'](
        {
          height,
          parentHash: `${height - 1}`,
          hash: `${height}`,
          timestamp: height * 10,
        },
        [],
      );
    for (const extractor of extractors) {
      extractor.callbacks = [];
      extractor.contexts = [];
    }
    return { scanner, extractors };
  };

  /**
   * checks that status of both extractors points to the block
   */
  const expectStatus = async (
    scanner: TestAbstractScanner,
    height: number,
    hash: string,
  ) => {
    const statuses = await scanner.action.getExtractorsStatus(['ext1', 'ext2']);
    expect(statuses.map((s) => [s.updateHeight, s.updateBlockHash])).toEqual([
      [height, hash],
      [height, hash],
    ]);
  };

  /**
   * checks that database has only the 3 initial blocks with their data, and no
   * callback is called
   */
  const expectUnchanged = async (
    scanner: TestAbstractScanner,
    extractors: StoringExtractorTest[],
  ) => {
    const blocks = await scanner.action.getLastSavedBlocks(0, 10);
    expect(blocks.map((block) => block.hash)).toEqual(['3', '2', '1']);
    for (const extractor of extractors) {
      expect(await extractor.getStoredBlocks(dataSource)).toEqual([
        '1',
        '2',
        '3',
      ]);
      expect(extractor.callbacks).toEqual([]);
    }
    await expectStatus(scanner, 3, '3');
  };

  describe('registerExtractor', () => {
    /**
     * Test register new extractor must insert extractor to scanner
     * Dependency: Nothing
     * Scenario: Register new extractor twice
     * Expected: extractors length must be 1
     */
    it('should register extractor', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('1');
      const extractor2 = new ExtractorTest('2');
      await scanner.registerExtractor(extractor);
      await scanner.registerExtractor(extractor);
      await scanner.registerExtractor(extractor2);
      expect(scanner.newExtractors.length).toEqual(2);
      expect(scanner['extractors'].length).toEqual(0);
    });
  });

  describe('removeExtractor', () => {
    /**
     * Test calling remove extractor must remove only that extractor
     * Dependency: Nothing
     * Scenario: Insert two extractor into scanner
     *           Then call remove one of them
     * Expected: extractors size must be 1
     */
    it('remove registered extractor', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor1 = new ExtractorTest('1');
      const extractor2 = new ExtractorTest('2');
      await scanner.registerExtractor(extractor1);
      await scanner.registerExtractor(extractor2);
      await scanner.removeExtractor(extractor1);
      expect(scanner.newExtractors.length).toEqual(1);
    });
  });

  describe('forkBlock', () => {
    /**
     * Test blocks to be removed from database when fork called.
     * Dependency: Some block inserted into database
     * Scenario: insert 10 block in database. then call forkBlock(3)
     * Expected: It must 2 block available in database
     */
    it('should remove all blocks to fork point for specific scanner', async () => {
      const scanner1 = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      await insertBlocks(scanner1, 10);
      await scanner1['forkBlock'](3);
      expect(await dataSource.getRepository(BlockEntity).count()).toEqual(2);
    });

    /**
     * Test each extractor only fork its owned blocks from database
     * Dependency: Two scanner with some inserted block in database.
     * Scenario: Create two scanner. insert 10 block for each scanner. Then call forkBlock(3) for first scanner
     * Expected: It must 2 block available for first scanner and 10 block for second scanner in database.
     */
    it('should delete only its own blocks when forked', async () => {
      const scanner1 = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const scanner2 = new TestAbstractScanner(
        'second',
        dataSource,
        blockCleanupConfig,
      );
      await insertBlocks(scanner1, 10);
      await insertBlocks(scanner2, 10);
      await scanner1['forkBlock'](3);
      expect(
        (
          await dataSource
            .getRepository(BlockEntity)
            .findBy({ scanner: scanner1.name() })
        ).length,
      ).toEqual(2);
      expect(
        (
          await dataSource
            .getRepository(BlockEntity)
            .findBy({ scanner: scanner2.name() })
        ).length,
      ).toEqual(10);
    });

    /**
     * Test forking block must call extractor fork function
     * Dependency: One scanner with some block inserted in database
     * Scenario: Create one scanner and insert 10 block into database. also, an extractor registered in it.
     *           Then call forkBlock(10)
     * Expected: It must call extractor fork function with blockId = 10
     */
    it('should call extractor fork function for forking block', async () => {
      const scanner1 = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('extractor');
      scanner1['extractors'].push(extractor);
      await insertBlocks(scanner1, 10);
      await scanner1['forkBlock'](10);
      expect(extractor.forked.length).toEqual(1);
      expect(extractor.forked[0]).toEqual('10');
    });

    /**
     * @target forkBlock should change nothing when an extractor throws
     * @dependencies
     * - database
     * @scenario
     * - store 3 blocks with data of two extractors
     * - mock the second extractor to throw on fork
     * - run test (call `forkBlock` for the last block)
     * @expected
     * - should throw
     * - all blocks and data should still exist, with unchanged status
     * - no callback should be called
     */
    it('should change nothing when an extractor throws', async () => {
      const { scanner, extractors } = await createScannerWithExtractors();
      vi.spyOn(extractors[1], 'forkBlock').mockRejectedValue(Error('failed'));

      await expect(scanner['forkBlock'](3)).rejects.toThrow('failed');

      await expectUnchanged(scanner, extractors);
    });

    /**
     * @target forkBlock should keep the reverted blocks reverted when a lower block fails
     * @dependencies
     * - database
     * @scenario
     * - store 3 blocks with data of two extractors
     * - mock the second extractor to throw on fork of the second block
     * - run test (call `forkBlock` for all blocks)
     * @expected
     * - should throw
     * - only the last block should be reverted, with its data and status
     * - callbacks should be called only for the last block
     */
    it('should keep the reverted blocks reverted when a lower block fails', async () => {
      const { scanner, extractors } = await createScannerWithExtractors();
      const originalFork = extractors[1].forkBlock;
      vi.spyOn(extractors[1], 'forkBlock').mockImplementation(
        async (hash, ctx) => {
          if (hash === '2') throw Error('failed');
          await originalFork(hash, ctx);
        },
      );

      await expect(scanner['forkBlock'](1)).rejects.toThrow('failed');

      const blocks = await scanner.action.getLastSavedBlocks(0, 10);
      expect(blocks.map((block) => block.hash)).toEqual(['2', '1']);
      for (const extractor of extractors) {
        expect(await extractor.getStoredBlocks(dataSource)).toEqual(['1', '2']);
        expect(extractor.callbacks).toEqual(['delete 3']);
      }
      await expectStatus(scanner, 2, '2');
    });
  });

  describe('processBlockTransactions', () => {
    /**
     * Test block saved into database
     * Dependency: Nothing
     * Scenario: Calling once with one block and empty list of txs
     * Expected: must insert a block in database
     */
    it('should insert block into database', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      await scanner['processBlockTransactions'](
        { height: 1, parentHash: ' ', hash: '1', timestamp: 10 },
        [],
      );
      const instances = await dataSource.getRepository(BlockEntity).find();
      expect(instances.length).toEqual(1);
      const instance = instances[0];
      expect(instance.scanner).toEqual(scanner.name());
      expect(instance.height).toEqual(1);
      expect(instance.hash).toEqual('1');
      expect(instance.timestamp).toEqual(10);
      expect(instance.parentHash).toEqual(' ');
    });

    /**
     * Test extractor must be called for scanner
     * Dependency: Nothing
     * Scenario: Create scanner with one extractor registered in it.
     *           Then call processBlockTransactions
     * Expected: extractor processTransaction function must be called once
     */
    it('should call extractor processTransactionFunction', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('test');
      scanner['extractors'].push(extractor);
      await scanner['processBlockTransactions'](
        { height: 1, parentHash: ' ', hash: '1', timestamp: 10 },
        [{ height: 1, blockHash: '1' }],
      );
      expect(extractor.txs.length).toEqual(1);
    });

    /**
     * @target processBlockTransactions should store the block, data of all extractors and their status
     * @dependencies
     * - database
     * @scenario
     * - set two extractors with status of the parent block
     * - run test (call `processBlockTransactions`)
     * @expected
     * - should return the saved block
     * - block, extracted data and extractors status should be stored
     * - callbacks should be called once, in registration order
     */
    it('should store the block, data of all extractors and their status', async () => {
      const { scanner, extractors } = await createScannerWithExtractors();
      const calls: string[] = [];
      for (const extractor of extractors)
        extractor.callbacks.push = (item) => calls.push(extractor.id + item);

      const result = await scanner['processBlockTransactions'](nextBlock, []);

      expect(result).toMatchObject(nextBlock);
      expect(await scanner.action.getLastSavedBlock()).toEqual(result);
      for (const extractor of extractors)
        expect(await extractor.getStoredBlocks(dataSource)).toContain('4');
      await expectStatus(scanner, 4, '4');
      expect(calls).toEqual(['ext1insert 4', 'ext2insert 4']);
    });

    /**
     * @target processBlockTransactions should store nothing when an extractor returns false
     * @dependencies
     * - database
     * @scenario
     * - set two extractors and mock the second one to return false
     * - run test (call `processBlockTransactions`)
     * @expected
     * - should return false
     * - block and data of the first extractor should not be stored
     * - extractors status should not change
     * - no callback should be called
     */
    it('should store nothing when an extractor returns false', async () => {
      const { scanner, extractors } = await createScannerWithExtractors();
      vi.spyOn(extractors[1], 'processTransactions').mockResolvedValue(false);

      const result = await scanner['processBlockTransactions'](nextBlock, []);

      expect(result).toEqual(false);
      await expectUnchanged(scanner, extractors);
    });

    /**
     * @target processBlockTransactions should store nothing and return false when an extractor throws
     * @dependencies
     * - database
     * @scenario
     * - set two extractors and mock the second one to throw once
     * - run test twice (call `processBlockTransactions`)
     * @expected
     * - the first call should return false, store nothing and call no callback
     * - the runner should be released
     * - the second call should store the block
     */
    it('should store nothing and return false when an extractor throws', async () => {
      const { scanner, extractors } = await createScannerWithExtractors();
      vi.spyOn(extractors[1], 'processTransactions').mockRejectedValueOnce(
        Error('failed'),
      );
      const releaseSpy = vi.spyOn(dataSource.createQueryRunner(), 'release');

      const result = await scanner['processBlockTransactions'](nextBlock, []);

      expect(result).toEqual(false);
      expect(releaseSpy).toHaveBeenCalledTimes(1);
      await expectUnchanged(scanner, extractors);
      expect(
        await scanner['processBlockTransactions'](nextBlock, []),
      ).toMatchObject(nextBlock);
    });

    /**
     * @target processBlockTransactions should prepare all extractors before the transaction and pass each one its own result
     * @dependencies
     * - database
     * @scenario
     * - set two extractors, only the first one overriding `prepareBlock`
     * - run test (call `processBlockTransactions`)
     * @expected
     * - no transaction should be active in `prepareBlock`
     * - the first extractor should get its prepared data
     * - the second extractor should get undefined
     */
    it('should prepare all extractors before the transaction and pass each one its own result', async () => {
      const { scanner, extractors } = await createScannerWithExtractors();
      const runner = dataSource.createQueryRunner();
      const startSpy = vi.spyOn(runner, 'startTransaction');
      const txs = [{ height: 4, blockHash: '4' }];
      const prepareSpy = vi
        .spyOn(extractors[0], 'prepareBlock')
        .mockImplementation(async () => {
          expect(startSpy).not.toHaveBeenCalled();
          return 'prepared data';
        });
      const defaultPrepareSpy = vi.spyOn(extractors[1], 'prepareBlock');

      await scanner['processBlockTransactions'](nextBlock, txs);

      expect(prepareSpy).toHaveBeenCalledExactlyOnceWith(txs, nextBlock);
      expect(defaultPrepareSpy.mock.invocationCallOrder[0]).toBeLessThan(
        startSpy.mock.invocationCallOrder[0],
      );
      expect(extractors[0].contexts[0].prepared).toEqual('prepared data');
      expect(extractors[1].contexts[0].prepared).toBeUndefined();
    });

    /**
     * @target processBlockTransactions should not open a transaction when preparing an extractor fails
     * @dependencies
     * - database
     * @scenario
     * - set two extractors and mock `prepareBlock` of the second one to throw
     * - run test (call `processBlockTransactions`)
     * @expected
     * - should return false
     * - no transaction should be started and no extractor should process the block
     * - nothing should be stored and no callback should be called
     */
    it('should not open a transaction when preparing an extractor fails', async () => {
      const { scanner, extractors } = await createScannerWithExtractors();
      vi.spyOn(extractors[1], 'prepareBlock').mockRejectedValue(
        Error('rpc is down'),
      );
      const startSpy = vi.spyOn(
        dataSource.createQueryRunner(),
        'startTransaction',
      );

      const result = await scanner['processBlockTransactions'](nextBlock, []);

      expect(result).toEqual(false);
      expect(startSpy).not.toHaveBeenCalled();
      for (const extractor of extractors)
        expect(extractor.contexts).toEqual([]);
      await expectUnchanged(scanner, extractors);
    });
  });

  describe('verifyExtractorsInitialization', () => {
    /**
     * @target verifyExtractorsInitialization should initialize new registered extractors with no status in database
     * @dependencies
     * - database
     * @scenario
     * - mock scanner and a new extractor
     * - register new extractor in scanner
     * - run test (call `verifyExtractorsInitialization`)
     * @expected
     * - call `initializeExtractors` with new extractor id
     * - add new extractor to extractors list
     * - empty the new extractors list
     */
    it('should initialize new registered extractors with no status in database', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('test');
      scanner.registerExtractor(extractor);
      const mockedInitFn = vi.fn();
      scanner['initializeExtractors'] = mockedInitFn;
      const initInfo = { height: 100, hash: 'hash2' } as BlockInfo;
      await scanner['verifyExtractorsInitialization'](initInfo);
      expect(mockedInitFn).toHaveBeenCalledWith(['test'], initInfo);
      expect(scanner['extractors'][0]).toBe(extractor);
      expect(scanner.newExtractors.length).toBe(0);
    });

    /**
     * @target verifyExtractorsInitialization should not initialize new registered extractors with updated db information
     * @dependencies
     * - database
     * @scenario
     * - mock scanner and a new extractor
     * - insert extractor information to database (with updated updateHeight)
     * - register new extractor in scanner
     * - run test (call `verifyExtractorsInitialization`)
     * @expected
     * - not to call `initializeExtractors`
     */
    it('should not initialize new registered extractors with updated db information', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('test');
      await dataSource.getRepository(ExtractorStatusEntity).insert({
        scannerId: scanner.name(),
        extractorId: 'test',
        updateHeight: 100,
        updateBlockHash: 'hash',
      });
      scanner.registerExtractor(extractor);
      const mockedInitFn = vi.fn();
      scanner['initializeExtractors'] = mockedInitFn;
      const initInfo = { height: 100, hash: 'hash' } as BlockInfo;
      await scanner['verifyExtractorsInitialization'](initInfo);
      expect(mockedInitFn).not.toHaveBeenCalled();
    });

    /**
     * @target verifyExtractorsInitialization should initialize new registered extractors with old db information
     * @dependencies
     * - database
     * @scenario
     * - mock scanner and a new extractor
     * - insert extractor information to database (with older updateHeight)
     * - register new extractor in scanner
     * - run test (call `verifyExtractorsInitialization`)
     * @expected
     * - call `initializeExtractors` with extractor id
     */
    it('should initialize new registered extractors with old db information', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('test');
      await dataSource.getRepository(ExtractorStatusEntity).insert({
        scannerId: scanner.name(),
        extractorId: 'test',
        updateHeight: 100,
        updateBlockHash: 'hash',
      });
      scanner.registerExtractor(extractor);
      const mockedInitFn = vi.fn();
      scanner['initializeExtractors'] = mockedInitFn;
      const initInfo = { height: 100, hash: 'hash2' } as BlockInfo;
      await scanner['verifyExtractorsInitialization'](initInfo);
      expect(mockedInitFn).toHaveBeenCalledWith(['test'], initInfo);
    });

    /**
     * @target verifyExtractorsInitialization should initialize old registered extractors with old db information
     * @dependencies
     * - database
     * @scenario
     * - mock scanner and extractor
     * - insert extractor information to database (with older updateHeight)
     * - mock scanner extractors to include the mocked extractor
     * - run test (call `verifyExtractorsInitialization`)
     * @expected
     * - call `initializeExtractors` with extractor id
     */
    it('should initialize old registered extractors with old db information', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('test');
      await dataSource.getRepository(ExtractorStatusEntity).insert({
        scannerId: scanner.name(),
        extractorId: 'test',
        updateHeight: 100,
        updateBlockHash: 'hash',
      });
      scanner['extractors'] = [extractor];
      const mockedInitFn = vi.fn();
      scanner['initializeExtractors'] = mockedInitFn;
      const initInfo = { height: 100, hash: 'hash2' } as BlockInfo;
      await scanner['verifyExtractorsInitialization'](initInfo);
      expect(mockedInitFn).toHaveBeenCalledWith(['test'], initInfo);
    });

    /**
     * @target verifyExtractorsInitialization should not initialize old registered extractor with updated db information
     * @dependencies
     * - database
     * @scenario
     * - mock scanner and extractor
     * - insert extractor information to database (with correct updateHeight)
     * - mock scanner extractors to include the mocked extractor
     * - run test (call `verifyExtractorsInitialization`)
     * @expected
     * - not to call `initializeExtractors`
     */
    it('should not initialize old registered extractor with updated db information', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('test');
      await dataSource.getRepository(ExtractorStatusEntity).insert({
        scannerId: scanner.name(),
        extractorId: 'test',
        updateHeight: 100,
        updateBlockHash: 'hash',
      });
      scanner['extractors'] = [extractor];
      const mockedInitFn = vi.fn();
      scanner['initializeExtractors'] = mockedInitFn;
      await scanner['verifyExtractorsInitialization']({
        height: 100,
        hash: 'hash',
      } as BlockInfo);
      expect(mockedInitFn).not.toHaveBeenCalled();
    });
  });

  describe('initializeExtractors', () => {
    /**
     * @target initializeExtractors should initialize extractor with specified id and insert status into db
     * @dependencies
     * - database
     * @scenario
     * - mock scanner and extractor
     * - register extractor
     * - run test (call `initializeExtractors`)
     * @expected
     * - initialize the registered extractor and update its status
     */
    it('should initialize extractor with specified id and insert status into db', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('test');
      await scanner.registerExtractor(extractor);
      const mockedInit = vi
        .spyOn(extractor, 'initializeData')
        .mockImplementation(vi.fn());
      await scanner['initializeExtractors'](['test'], {
        height: 100,
        hash: 'hash',
      });
      const extractorStatus = await dataSource
        .getRepository(ExtractorStatusEntity)
        .findOneBy({ extractorId: 'test' });
      expect(mockedInit).toHaveBeenCalled();
      expect(extractorStatus?.updateHeight).toBe(100);
      expect(extractorStatus?.updateBlockHash).toBe('hash');
    });

    /**
     * @target initializeExtractors should not initialize other not specified extractors
     * @dependencies
     * - database
     * @scenario
     * - mock scanner and extractor
     * - register extractor
     * - run test (call `initializeExtractors`)
     * @expected
     * - not to initialize extractors
     */
    it('should not initialize other not specified extractors', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('test');
      await scanner.registerExtractor(extractor);
      const mockedInit = vi
        .spyOn(extractor, 'initializeData')
        .mockImplementation(vi.fn());
      await scanner['initializeExtractors'](['test2'], {
        height: 100,
        hash: 'hash',
      });
      expect(mockedInit).not.toHaveBeenCalled();
    });
  });

  describe('removeOldUnusedBlocks', () => {
    /**
     * @target removeOldUnusedBlocks should call database action with correct parameters
     * @scenario
     * - Create a scanner instance with specific blockCleanupConfig
     * - Mock extractors to return custom queries via `createUsedBlocksQuery`
     * - Spy on action's `removeUnusedBlocksInBatches` method
     * - Call `removeOldUnusedBlocks` with a mock lastSavedBlock
     * - Verify parameters passed to database action
     * @expected
     * - call removeUnusedBlocksInBatches with expected queries and parameters
     */
    it('should call database action with correct parameters', async () => {
      const customBlockCleanupConfig: BlockCleanupConfig = {
        active: true,
        blockCleanupThresholdDuration: 3600,
        blockTrimCountInRound: 50,
      };
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        customBlockCleanupConfig,
      );

      const extractor1 = new ExtractorTest('ext-1');
      const extractor2 = new ExtractorTest('ext-2');

      const query1 = {
        text: 'query for extractor 1',
      } as unknown as SelectQueryBuilder<ObjectLiteral>;
      const query2 = {
        text: 'query for extractor 2',
      } as unknown as SelectQueryBuilder<ObjectLiteral>;
      vi.spyOn(extractor1, 'createUsedBlocksQuery').mockReturnValue([query1]);
      vi.spyOn(extractor2, 'createUsedBlocksQuery').mockReturnValue([query2]);

      scanner['extractors'] = [extractor1, extractor2];

      const mockLastSavedBlock = {
        id: 1,
        height: 100,
        hash: 'hash',
      } as BlockEntity;
      const removeUnusedBlocksSpy = vi.spyOn(
        scanner.action,
        'removeUnusedBlocksInBatches',
      );

      await scanner['removeOldUnusedBlocks'](mockLastSavedBlock);

      expect(removeUnusedBlocksSpy).toHaveBeenCalledWith(
        [query1, query2],
        50,
        scanner.name(),
        mockLastSavedBlock.timestamp - 3600,
      );
    });

    /**
     * @target removeOldUnusedBlocks should pass empty queries to database action from extractors
     * @scenario
     * - Setup an extractor that returns undefined for its used blocks query
     * - Call removeOldUnusedBlocks
     * @expected
     * - call removeUnusedBlocksInBatches with empty list of extractor's queries
     */
    it('should pass empty queries to database action from extractors', async () => {
      const scanner = new TestAbstractScanner(
        'first',
        dataSource,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('ext-1');
      vi.spyOn(extractor, 'createUsedBlocksQuery').mockReturnValue([]);
      scanner['extractors'] = [extractor];

      const removeUnusedBlocksSpy = vi.spyOn(
        scanner.action,
        'removeUnusedBlocksInBatches',
      );

      await scanner['removeOldUnusedBlocks']({
        timestamp: 1000,
      } as BlockEntity);
      expect(removeUnusedBlocksSpy).toBeCalledWith([], 5, 'first', 0);
    });
  });
});
