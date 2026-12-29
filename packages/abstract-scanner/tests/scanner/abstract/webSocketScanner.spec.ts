import { DataSource, Repository } from '@rosen-bridge/extended-typeorm';

import { BlockEntity } from '../../../lib';
import { BlockCleanupConfig } from '../../../lib';
import {
  createDatabase,
  FailExtractor,
  StoringExtractorTest,
  TestWebSocketScanner,
} from './abstract.mock';

let dataSource: DataSource;
let scanner: TestWebSocketScanner;
let repository: Repository<BlockEntity>;

describe('webSocketScanner', () => {
  beforeEach(async () => {
    const blockCleanupConfig: BlockCleanupConfig = {
      active: true,
      blockCleanupThresholdDuration: 1000,
      blockTrimCountInRound: 5,
    };
    dataSource = await createDatabase();
    scanner = new TestWebSocketScanner(dataSource, blockCleanupConfig);
    repository = dataSource.getRepository(BlockEntity);
    await repository.insert({
      hash: 'block 1',
      parentHash: 'block 0',
      height: 100,
      scanner: scanner.name(),
      timestamp: 1,
    });
  });

  describe('tryRunningFunction', () => {
    /**
     * @target webSocketScanner.tryRunningFunction should call fn once and return true
     * @dependencies
     * @scenario
     * - call tryRunningFunction with call back function which not throw exception
     * @expected
     * - must called callback once
     * - must return true
     */
    it('should call fn once and return true', async () => {
      const mockFn = vi.fn();
      mockFn.mockReturnValue(true);
      const res = await scanner.mockedTryFnCall(mockFn, '');
      expect(res).toBeTruthy();
      expect(mockFn).toHaveBeenCalledTimes(1);
    });
    /**
     * @target webSocketScanner.tryRunningFunction should called fn 10 time if returns false and return false
     * @dependencies
     * @scenario
     * - call tryRunningFunction with call back function which not throw exception
     * @expected
     * - must call callback 10 times
     * - must return false
     */
    it('should called fn 10 time if returns false and return false', async () => {
      const mockFn = vi.fn();
      mockFn.mockReturnValue(false);
      const res = await scanner.mockedTryFnCall(mockFn, '');
      expect(res).toBeFalsy();
      expect(mockFn).toHaveBeenCalledTimes(scanner.maxTryBlock);
    });
  });

  describe('stepForward', () => {
    /**
     * @target webSocketScanner.stepForward should not insert block in database
     * if current block hash not equals last inserted one
     * @dependencies
     * @scenario
     * - insert a block into database
     * - call stepForward with a block with different parent hash of inserted block
     * @expected
     * - no block inserted to database
     * - removeOldUnusedBlocks must be called
     */
    it('should not insert block in database if current block hash not equals last inserted one', async () => {
      const removeOldUnusedBlocksSpy = vi.spyOn(
        scanner,
        'removeOldUnusedBlocks',
      );
      await scanner['stepForward'](
        {
          hash: 'block 2',
          parentHash: 'block 0',
          height: 101,
          extra: '',
          timestamp: 10,
        },
        [],
      );
      expect(removeOldUnusedBlocksSpy).toBeCalled();
      expect((await repository.findBy({ height: 101 })).length).toEqual(0);
    });

    /**
     * @target webSocketScanner.stepForward should not insert block into database
     * if block parent hash is not equals to current block hash
     * @dependencies
     * @scenario
     * - insert a block into database
     * - register fail extractor
     * - call stepForward with a block with a block and no transaction
     * @expected
     * - no block inserted to database
     * - removeOldUnusedBlocks must be called
     */
    it('should not insert block into database if block parent hash is not equals to current block hash', async () => {
      scanner.registerExtractor(new FailExtractor());
      const removeOldUnusedBlocksSpy = vi.spyOn(
        scanner,
        'removeOldUnusedBlocks',
      );

      await scanner['stepForward'](
        {
          hash: 'block 2',
          parentHash: 'block 0',
          height: 101,
          extra: '',
          timestamp: 10,
        },
        [],
      );
      expect(removeOldUnusedBlocksSpy).toBeCalled();
      expect((await repository.findBy({ height: 101 })).length).toEqual(0);
    });
    /**
     * @target webSocketScanner.stepForward should store block into database
     * @dependencies
     * @scenario
     * - insert a block into database
     * - call stepForward with a block
     * @expected
     * - must store a block entity to database with correct values
     * - removeOldUnusedBlocks must be called
     */
    it('should store block into database', async () => {
      const removeOldUnusedBlocksSpy = vi.spyOn(
        scanner,
        'removeOldUnusedBlocks',
      );

      await scanner['stepForward'](
        {
          hash: 'block 2',
          parentHash: 'block 1',
          height: 101,
          extra: '',
          timestamp: 10,
        },
        [],
      );
      const inserted = await repository.findBy({ height: 101 });
      expect(removeOldUnusedBlocksSpy).toBeCalled();
      expect(inserted.length).toBe(1);
      const block = inserted[0];
      expect(block.hash).toEqual('block 2');
      expect(block.parentHash).toEqual('block 1');
      expect(block.scanner).toEqual(scanner.name());
    });

    /**
     * @target webSocketScanner.stepForward should store nothing for a block when an extractor fails
     * @dependencies
     * - database
     * @scenario
     * - register an extractor that stores data and one that always fails
     * - run test (call `stepForward` with a valid block)
     * @expected
     * - the block and the data of the first extractor should not exist
     * - no callback should be called
     */
    it('should store nothing for a block when an extractor fails', async () => {
      const storingExtractor = new StoringExtractorTest('ext1');
      const failingExtractor = new StoringExtractorTest('ext2');
      const processSpy = vi
        .spyOn(failingExtractor, 'processTransactions')
        .mockResolvedValue(false);
      for (const extractor of [storingExtractor, failingExtractor])
        scanner['extractors'].push(
          extractor as unknown as (typeof scanner)['extractors'][number],
        );
      await scanner['stepForward'](
        {
          hash: 'block 2',
          parentHash: 'block 1',
          height: 101,
          extra: '',
          timestamp: 10,
        },
        [],
      );
      expect(processSpy).toHaveBeenCalledTimes(scanner.maxTryBlock);
      expect(await repository.countBy({ height: 101 })).toEqual(0);
      expect(await storingExtractor.getStoredBlocks(dataSource)).toEqual([]);
      expect(storingExtractor.callbacks).toEqual([]);
    });
  });

  describe('stepBackward', () => {
    /**
     * @target webSocketScanner.stepBackward should delete block from database
     * @dependencies
     * @scenario
     * - insert two block into database
     * - call stepBackward
     * @expected
     * - the latest block removed from database
     */
    it('should delete block from database', async () => {
      await repository.insert({
        hash: 'block 2',
        parentHash: 'block 1',
        height: 101,
        scanner: scanner.name(),
        timestamp: 2,
      });
      await scanner['stepBackward']({
        height: 100,
        hash: 'block 1',
        parentHash: 'block 0',
        extra: '',
        timestamp: 10,
      });
      const elements = await repository.findBy({ height: 101 });
      expect(elements.length).toEqual(0);
    });
  });
});
