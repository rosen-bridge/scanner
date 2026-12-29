import { DataSource, Repository } from '@rosen-bridge/extended-typeorm';

import { BlockEntity } from '../../lib/entities/blockEntity';
import { ExtractorStatusEntity } from '../../lib/entities/extractorStatusEntity';
import { BlockDbAction } from '../../lib/scanner/action';
import { createDatabase, runAndRollback } from './abstract/abstract.mock';
import { sampleBlocks1, sampleBlocks2, testBlock } from './scannerActionData';

let dataSource: DataSource;
let action: BlockDbAction;

describe('BlockDbAction', () => {
  beforeEach(async () => {
    dataSource = await createDatabase();
    action = new BlockDbAction(dataSource, 'testScannerName');
  });

  describe('getLastSavedBlock', () => {
    /**
     * Test return latest block from database when exists
     * Dependency: some blocks inserted into database
     * Scenario: call getLastSavedBlock from database
     * Expected: must return block with the highest height
     */
    it('should return latest block', async () => {
      for (let index = 0; index <= 10; index++) {
        await dataSource.getRepository(BlockEntity).insert({
          height: index,
          scanner: action.name(),
          hash: `${index}`,
          parentHash: `${index - 1}`,
          timestamp: index * 10,
        });
      }
      const block = await action.getLastSavedBlock();
      expect(block).toBeDefined();
      const height = block ? block.height : -1;
      expect(height).toEqual(10);
    });

    /**
     * Test return undefined when no block in database
     * Dependency: Nothing
     * Scenario: call getLastSavedBlock from database
     * Expected: return undefined
     */
    it('should return undefined when no block in db', async () => {
      const block = await action.getLastSavedBlock();
      expect(block).toBeUndefined();
    });

    /**
     * Test ignore other scanner blocks
     * Dependency: some blocks inserted into database
     * Scenario: call getLastSavedBlock from database
     * Expected: return last height for my scanner
     */
    it('should return latest block and ignore other scanner blocks', async () => {
      for (let index = 0; index < 10; index++) {
        await dataSource.getRepository(BlockEntity).insert({
          height: index,
          scanner: index <= 5 ? action.name() : 'anotherOne',
          hash: `${index}`,
          parentHash: `${index - 1}`,
          timestamp: index * 10,
        });
      }
      const block = await action.getLastSavedBlock();
      expect(block).toBeDefined();
      const height = block ? block.height : -1;
      expect(height).toEqual(5);
    });
  });

  describe('getLastSavedBlocks', () => {
    /**
     * Test return latest blocks from database when exists
     * Dependency: some blocks inserted into database
     * Scenario: Insert 10 blocks into database then call getLastSavedBlocks with skip=2 and count=5
     * Expected: must return block for heights [8-4]
     */
    it('should return latest blocks', async () => {
      for (let index = 0; index <= 10; index++) {
        await dataSource.getRepository(BlockEntity).insert({
          height: index,
          scanner: action.name(),
          hash: `${index}`,
          parentHash: `${index - 1}`,
          timestamp: index * 10,
        });
      }
      const blocks = await action.getLastSavedBlocks(2, 5);
      expect(blocks.map((item) => item.height)).toEqual([8, 7, 6, 5, 4]);
    });

    /**
     * Test ignore other scanner blocks
     * Dependency: some blocks inserted into database
     * Scenario: Insert 10 blocks 5 for first scanner and  5 for second
     *          into database then call getLastSavedBlocks with skip=2 and count=2
     * Expected: must return block for heights [3,2]
     */
    it('should return latest blocks and ignore other scanner blocks', async () => {
      for (let index = 0; index < 10; index++) {
        await dataSource.getRepository(BlockEntity).insert({
          height: index,
          scanner: index <= 5 ? action.name() : 'anotherOne',
          hash: `${index}`,
          parentHash: `${index - 1}`,
          timestamp: index * 10,
        });
      }
      const blocks = await action.getLastSavedBlocks(2, 2);
      expect(blocks.map((item) => item.height)).toEqual([3, 2]);
    });
  });

  describe('getFirstSavedBlock', () => {
    /**
     * Test return first block from database when exists
     * Dependency: some blocks inserted into database
     * Scenario: call getFirstSavedBlock from database
     * Expected: must return block with the lowest height
     */
    it('should return first block', async () => {
      for (let index = 0; index <= 10; index++) {
        await dataSource.getRepository(BlockEntity).insert({
          height: index,
          scanner: action.name(),
          hash: `${index}`,
          parentHash: `${index - 1}`,
          timestamp: index * 10,
        });
      }
      const block = await action.getFirstSavedBlock();
      expect(block).toBeDefined();
      const height = block ? block.height : -1;
      expect(height).toEqual(0);
    });

    /**
     * Test return undefined when no block in database
     * Dependency: Nothing
     * Scenario: call getFirstSavedBlock from database
     * Expected: return undefined
     */
    it('should return undefined for first block when no block in db', async () => {
      const block = await action.getFirstSavedBlock();
      expect(block).toBeUndefined();
    });

    /**
     * Test ignore other scanner blocks
     * Dependency: some blocks inserted into database
     * Scenario: call getFirstSavedBlock from database
     * Expected: return last height for my scanner
     */
    it('should return first block and ignore other scanner blocks', async () => {
      for (let index = 0; index < 10; index++) {
        await dataSource.getRepository(BlockEntity).insert({
          height: index,
          scanner: index <= 5 ? 'anotherOne' : action.name(),
          hash: `${index}`,
          parentHash: `${index - 1}`,
          timestamp: index * 10,
        });
      }
      const block = await action.getFirstSavedBlock();
      expect(block).toBeDefined();
      const height = block ? block.height : -1;
      expect(height).toEqual(6);
    });
  });

  describe('getBlockAtHeight', () => {
    /**
     * Test getBlockAtHeight must return block hash if exists on database
     * Dependency: Nothing
     * Scenario: Insert one block into database. then call expected block
     * Expected: Must return block with correct hash
     */
    it('should return block with correct hash when calling getBlockAtHeight', async () => {
      const hash =
        '27143b3ad6607ca59fc6b5208318feb882a96d999c6ef761147dbedb4caa3c94';
      await dataSource.getRepository(BlockEntity).insert({
        height: 123,
        scanner: action.name(),
        hash: hash,
        parentHash: ` `,
        timestamp: 123,
      });
      const block = await action.getBlockAtHeight(123);
      expect(block ? block.hash : '').toEqual(hash);
    });

    /**
     * Test getBlockAtHeight must return undefined if scanner name is different
     * Dependency: Nothing
     * Scenario: Insert one block of another scanner into database. then call expected block
     * Expected: Must return undefined
     */
    it('should return undefined when calling getBlockAtHeight with different scanner name', async () => {
      const hash =
        '27143b3ad6607ca59fc6b5208318feb882a96d999c6ef761147dbedb4caa3c94';
      await dataSource.getRepository(BlockEntity).insert({
        height: 123,
        scanner: 'anotherScanner',
        hash: hash,
        parentHash: ` `,
        timestamp: 123,
      });
      const block = await action.getBlockAtHeight(123);
      expect(block).toBeUndefined();
    });
  });

  describe('getBlockWithHash', () => {
    /**
     * Test getBlockWithHash must return block height if exists on database
     * Dependency: Nothing
     * Scenario: Insert one block into database. then call expected block
     * Expected: Must return block with correct height
     */
    it('should return block with correct hash when calling getBlockWithHash', async () => {
      const hash =
        '27143b3ad6607ca59fc6b5208318feb882a96d999c6ef761147dbedb4caa3c94';
      await dataSource.getRepository(BlockEntity).insert({
        height: 123,
        scanner: action.name(),
        hash: hash,
        parentHash: ` `,
        timestamp: 123,
      });
      const block = await action.getBlockWithHash(hash);
      expect(block ? block.height : 0).toEqual(123);
    });

    /**
     * Test getBlockWithHash must return undefined if scanner name is different
     * Dependency: Nothing
     * Scenario: Insert one block of another scanner into database. then call expected block
     * Expected: Must return undefined
     */
    it('should return undefined when calling getBlockWithHash with different scanner name', async () => {
      const hash =
        '27143b3ad6607ca59fc6b5208318feb882a96d999c6ef761147dbedb4caa3c94';
      await dataSource.getRepository(BlockEntity).insert({
        height: 123,
        scanner: 'anotherScanner',
        hash: hash,
        parentHash: ` `,
        timestamp: 123,
      });
      const block = await action.getBlockWithHash(hash);
      expect(block).toBeNull();
    });
  });

  describe('removeBlocksFromHeight', () => {
    /**
     * Test removeBlocksFromHeight must remove only my blocks with height >= expected
     * Dependency: Nothing
     * Scenario: Insert Some block into database for two scanners.
     *           Then fork from height 5
     * Expected: Second scanner blocks must exists
     *           Also my blocks with height lower than 5 must exists
     */
    it('should remove my own blocks from height', async () => {
      const repository = dataSource.getRepository(BlockEntity);
      for (let index = 0; index < 10; index++) {
        await repository.insert({
          height: index,
          scanner: action.name(),
          hash: `hash${index - 1}`,
          parentHash: `hash${index - 1}`,
          timestamp: 123,
        });
        await repository.insert({
          height: index,
          scanner: 'Second Scanner',
          hash: `hash${index - 1}`,
          parentHash: `hash${index - 1}`,
          timestamp: 123,
        });
      }
      await action.removeBlocksFromHeight(5);
      const mineBlocks = await repository.findBy({ scanner: action.name() });
      expect(mineBlocks.map((item) => item.height).sort()).toEqual([
        0, 1, 2, 3, 4,
      ]);
      const otherBlocks = await repository.findBy({
        scanner: 'Second Scanner',
      });
      expect(otherBlocks.map((item) => item.height).sort()).toEqual([
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
      ]);
    });

    /**
     * @target removeBlocksFromHeight should be rolled back with the given manager
     * @dependencies
     * - database
     * @scenario
     * - insert a block
     * - run test in a transaction (call `removeBlocksFromHeight`)
     * - roll back the transaction
     * @expected
     * - the block should not exist in the transaction
     * - the block should exist after the rollback
     */
    it('should be rolled back with the given manager', async () => {
      await action.saveBlock(testBlock, dataSource.manager);
      await runAndRollback(dataSource, async (manager) => {
        await action.removeBlocksFromHeight(12, manager);
        expect(await manager.getRepository(BlockEntity).count()).toEqual(0);
      });
      expect(await dataSource.getRepository(BlockEntity).count()).toEqual(1);
    });
  });

  describe('saveBlock', () => {
    /**
     * @target saveBlock should insert new block into database
     * @dependencies
     * - database
     * @scenario
     * - run test (call `saveBlock`)
     * @expected
     * - should return the inserted block
     * - the block should exist in database
     */
    it('should insert new block into database', async () => {
      const res = await action.saveBlock(testBlock, dataSource.manager);
      expect(res).toMatchObject({ ...testBlock, scanner: action.name() });
      expect(await dataSource.getRepository(BlockEntity).find()).toEqual([res]);
    });

    /**
     * @target saveBlock should be rolled back with the given manager
     * @dependencies
     * - database
     * @scenario
     * - run test in a transaction (call `saveBlock`)
     * - roll back the transaction
     * @expected
     * - the block should not exist in database
     */
    it('should be rolled back with the given manager', async () => {
      await runAndRollback(dataSource, (manager) =>
        action.saveBlock(testBlock, manager),
      );
      expect(await dataSource.getRepository(BlockEntity).count()).toEqual(0);
    });

    /**
     * @target saveBlock should throw when a block is already stored at the same height
     * @dependencies
     * - database
     * @scenario
     * - insert a block
     * - run test (call `saveBlock` with another block at the same height)
     * @expected
     * - should throw
     * - the first block should remain unchanged
     */
    it('should throw when a block is already stored at the same height', async () => {
      await action.saveBlock(testBlock, dataSource.manager);
      await expect(
        action.saveBlock(
          { ...testBlock, hash: 'otherHash', parentHash: 'otherParent' },
          dataSource.manager,
        ),
      ).rejects.toThrow();
      const blocks = await dataSource.getRepository(BlockEntity).find();
      expect(blocks.map((block) => block.hash)).toEqual([testBlock.hash]);
    });
  });

  describe('updateExtractorsStatus', () => {
    /**
     * @target updateExtractorsStatus should update only the specified extractors of the scanner
     * @dependencies
     * - database
     * @scenario
     * - insert status of two extractors and one extractor of another scanner
     * - run test (call `updateExtractorsStatus` for the first one)
     * @expected
     * - only status of the first extractor should be updated
     */
    it('should update only the specified extractors of the scanner', async () => {
      const repository = dataSource.getRepository(ExtractorStatusEntity);
      const status = { updateHeight: 11, updateBlockHash: 'parenthash' };
      await repository.insert([
        { scannerId: action.name(), extractorId: 'ext1', ...status },
        { scannerId: action.name(), extractorId: 'ext2', ...status },
        { scannerId: 'other', extractorId: 'ext1', ...status },
      ]);
      await action.updateExtractorsStatus(
        12,
        'blockhash',
        ['ext1'],
        dataSource.manager,
      );
      expect(await repository.findBy({ updateHeight: 12 })).toEqual([
        {
          scannerId: action.name(),
          extractorId: 'ext1',
          updateHeight: 12,
          updateBlockHash: 'blockhash',
        },
      ]);
      expect(await repository.countBy(status)).toEqual(2);
    });

    /**
     * @target updateExtractorsStatus should be rolled back with the given manager
     * @dependencies
     * - database
     * @scenario
     * - insert status of an extractor
     * - run test in a transaction (call `updateExtractorsStatus`)
     * - roll back the transaction
     * @expected
     * - the status should remain unchanged
     */
    it('should be rolled back with the given manager', async () => {
      await action.updateOrInsertExtractorStatus('ext1', 11, 'parenthash');
      await runAndRollback(dataSource, (manager) =>
        action.updateExtractorsStatus(12, 'blockhash', ['ext1'], manager),
      );
      const [status] = await action.getExtractorsStatus(['ext1']);
      expect(status.updateHeight).toEqual(11);
      expect(status.updateBlockHash).toEqual('parenthash');
    });
  });

  describe('revertExtractorsStatus', () => {
    /**
     * @target revertExtractorsStatus should set the status to the parent block
     * @dependencies
     * - database
     * @scenario
     * - insert status of an extractor
     * - run test (call `revertExtractorsStatus`)
     * @expected
     * - the status should point to the parent block
     */
    it('should set the status to the parent block', async () => {
      await action.updateOrInsertExtractorStatus('ext1', 12, 'blockhash');
      await action.revertExtractorsStatus(
        12,
        'parenthash',
        ['ext1'],
        dataSource.manager,
      );
      const [status] = await action.getExtractorsStatus(['ext1']);
      expect(status.updateHeight).toEqual(11);
      expect(status.updateBlockHash).toEqual('parenthash');
    });

    /**
     * @target revertExtractorsStatus should be rolled back with the given manager
     * @dependencies
     * - database
     * @scenario
     * - insert status of an extractor
     * - run test in a transaction (call `revertExtractorsStatus`)
     * - roll back the transaction
     * @expected
     * - the status should remain unchanged
     */
    it('should be rolled back with the given manager', async () => {
      await action.updateOrInsertExtractorStatus('ext1', 12, 'blockhash');
      await runAndRollback(dataSource, (manager) =>
        action.revertExtractorsStatus(12, 'parenthash', ['ext1'], manager),
      );
      const [status] = await action.getExtractorsStatus(['ext1']);
      expect(status.updateHeight).toEqual(12);
      expect(status.updateBlockHash).toEqual('blockhash');
    });
  });

  describe('runInBlockTransaction', () => {
    /**
     * @target runInBlockTransaction should commit and then run the hooks in order
     * @dependencies
     * - database
     * @scenario
     * - run test with a function that saves a block and registers two hooks
     * @expected
     * - should return result of the function
     * - no hook should run before the end of the function
     * - hooks should run once, in registration order, after the commit
     * - the runner should be released
     */
    it('should commit and then run the hooks in order', async () => {
      const runner = dataSource.createQueryRunner();
      const releaseSpy = vi.spyOn(runner, 'release');
      const calls: string[] = [];
      const res = await action.runInBlockTransaction(async (ctx) => {
        const block = await action.saveBlock(testBlock, ctx.manager);
        ctx.afterCommit(async () => {
          expect(runner.isTransactionActive).toEqual(false);
          calls.push('first');
        });
        ctx.afterCommit(() => {
          calls.push('second');
        });
        calls.push('end');
        return block;
      });
      expect(releaseSpy).toHaveBeenCalledTimes(1);
      expect(res).toMatchObject(testBlock);
      expect(calls).toEqual(['end', 'first', 'second']);
      expect(await dataSource.getRepository(BlockEntity).count()).toEqual(1);
    });

    /**
     * @target runInBlockTransaction should roll back and drop the hooks when the function returns false
     * @dependencies
     * - database
     * @scenario
     * - run test with a function that saves a block, registers a hook and
     *   returns false
     * @expected
     * - should return false
     * - the block should not be stored and the hook should not run
     * - the runner should be released
     */
    it('should roll back and drop the hooks when the function returns false', async () => {
      const releaseSpy = vi.spyOn(dataSource.createQueryRunner(), 'release');
      const hook = vi.fn();
      const res = await action.runInBlockTransaction(async (ctx) => {
        await action.saveBlock(testBlock, ctx.manager);
        ctx.afterCommit(hook);
        return false;
      });
      expect(releaseSpy).toHaveBeenCalledTimes(1);
      expect(res).toEqual(false);
      expect(hook).not.toHaveBeenCalled();
      expect(await dataSource.getRepository(BlockEntity).count()).toEqual(0);
    });

    /**
     * @target runInBlockTransaction should roll back, drop the hooks and rethrow when the function throws
     * @dependencies
     * - database
     * @scenario
     * - run test with a function that saves a block, registers a hook and throws
     * - run it again with a successful function
     * @expected
     * - should throw the same error
     * - the block should not be stored and the hook should not run
     * - the runner should be released
     * - the second run should store the block
     */
    it('should roll back, drop the hooks and rethrow when the function throws', async () => {
      const releaseSpy = vi.spyOn(dataSource.createQueryRunner(), 'release');
      const hook = vi.fn();
      await expect(
        action.runInBlockTransaction(async (ctx) => {
          await action.saveBlock(testBlock, ctx.manager);
          ctx.afterCommit(hook);
          throw Error('failed');
        }),
      ).rejects.toThrow('failed');
      expect(releaseSpy).toHaveBeenCalledTimes(1);
      expect(hook).not.toHaveBeenCalled();
      expect(await dataSource.getRepository(BlockEntity).count()).toEqual(0);

      await action.runInBlockTransaction((ctx) =>
        action.saveBlock(testBlock, ctx.manager),
      );
      expect(await dataSource.getRepository(BlockEntity).count()).toEqual(1);
    });

    /**
     * @target runInBlockTransaction should log error of a hook and run the other hooks
     * @dependencies
     * - database
     * @scenario
     * - run test with a function that saves a block and registers three hooks,
     *   the first one throwing and the second one rejecting
     * @expected
     * - should not throw
     * - both errors should be logged
     * - the last hook should run and the block should be stored
     */
    it('should log error of a hook and run the other hooks', async () => {
      const errorSpy = vi.spyOn(action.logger, 'error');
      const hook = vi.fn();
      await action.runInBlockTransaction(async (ctx) => {
        ctx.afterCommit(() => {
          throw Error('sync hook error');
        });
        ctx.afterCommit(() => Promise.reject(Error('async hook error')));
        ctx.afterCommit(hook);
        return await action.saveBlock(testBlock, ctx.manager);
      });
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('sync hook error'),
      );
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('async hook error'),
      );
      expect(hook).toHaveBeenCalledTimes(1);
      expect(await dataSource.getRepository(BlockEntity).count()).toEqual(1);
    });
  });

  describe('getExtractorsStatus', () => {
    /**
     * @target getExtractorsStatus should return specified extractor status
     * @dependencies
     * @scenario
     * - insert mocked extractors status to db
     * - run test
     * @expected
     * - return 1 element out of 2 with correct details
     */
    it('should return specified extractor status', async () => {
      const esRepository = dataSource.getRepository(ExtractorStatusEntity);
      await esRepository.insert([
        {
          scannerId: action.name(),
          extractorId: 'extractorId',
          updateHeight: 12,
          updateBlockHash: 'blockHash2',
        },
        {
          scannerId: action.name(),
          extractorId: 'extractorId2',
          updateHeight: 10,
          updateBlockHash: 'blockHash1',
        },
      ]);
      const extractorStatus = await action.getExtractorsStatus(['extractorId']);
      expect(extractorStatus.length).toBe(1);
      expect(extractorStatus[0].extractorId).toBe('extractorId');
      expect(extractorStatus[0].updateHeight).toBe(12);
    });
  });

  describe('generateQueriesWithUniqueParams', () => {
    /**
     * @target generateQueriesWithUniqueParams should generates unique parameters for the input queries
     *  and returns both the queries and the generated parameters
     * @dependencies
     * - Database
     * @scenario
     * - Creates two queries with the same parameters
     * - Run test (call `generateQueriesWithUniqueParams`)
     * @expected
     * - Ensures that the parameters inside the queries are unique
     */
    it('should generates unique parameters for the input queries and returns both the queries and the generated parameters', async () => {
      const repository = dataSource.getRepository(BlockEntity);

      const query1 = repository
        .createQueryBuilder('block')
        .select('block.height', 'height')
        .where('height = :height', { height: 200 });

      const query2 = repository
        .createQueryBuilder('block')
        .select('block.height', 'height')
        .where('height = :height', { height: 250 });

      const { queryParts, parameters } = action.generateQueriesWithUniqueParams(
        [query1, query2],
      );

      // the parameter names are generated by a global counter, so their exact
      // values depend on the previously executed tests
      const names = queryParts.map((part) => part.split(':')[1]);
      for (const name of names) expect(name).toMatch(/^query\d+height$/);
      expect(names[0]).not.toEqual(names[1]);
      expect(queryParts).toEqual(
        names.map(
          (name) =>
            `SELECT "block"."height" AS "height" FROM "block_entity" "block" WHERE height = :${name}`,
        ),
      );
      expect(parameters).toEqual({ [names[0]]: 200, [names[1]]: 250 });
    });
  });

  describe('removeUnusedBlocksInBatches', () => {
    let blockRepository: Repository<BlockEntity>;
    beforeEach(async () => {
      blockRepository = dataSource.getRepository(BlockEntity);
    });

    /**
     * @target
     * removeUnusedBlocksInBatches should remove every unused block that belongs to the specified scanner
     *
     * @dependencies
     * - Database
     * - BlockEntity Repository
     *
     * @scenario
     * - Insert two groups of BlockEntity records into the database.
     * - The first group belongs to `scanner1`.
     * - The second group belongs to another scanner.
     * - No blocks are marked as used.
     * - Execute `removeUnusedBlocksInBatches` for `scanner1`.
     *
     * @expected
     * - ‌Blocks associated with `scanner1` are deleted.
     * - Blocks associated with `scanner2` remain in the database.
     */
    it('should remove every unused block that belongs to the specified scanner', async () => {
      const sampleBlocks = [...sampleBlocks1, ...sampleBlocks2];
      await blockRepository.insert(sampleBlocks);
      const blocks = await blockRepository.find();
      const lastBlock = blocks[blocks.length - 1];
      const blockAgeThreshold = 1;

      const thresholdTimestamp = lastBlock
        ? lastBlock.timestamp - blockAgeThreshold
        : 0;

      await action.removeUnusedBlocksInBatches(
        [],
        10,
        sampleBlocks1[0].scanner,
        thresholdTimestamp,
      );

      const expectedRemain = sampleBlocks
        .filter(
          (sampleBlock) => sampleBlock.scanner !== sampleBlocks1[0].scanner,
        )
        .map((block) => block.hash)
        .sort();

      const remain = (await blockRepository.find())
        .map((item) => item.hash)
        .sort();
      expect(remain).toEqual(expectedRemain);
    });

    /**
     * @target
     * removeUnusedBlocksInBatches should delete only blocks older than the provided lifetime threshold
     *
     * @dependencies
     * - Database
     * - BlockEntity Repository
     *
     * @scenario
     * - Insert several BlockEntity records with different timestamps.
     * - Set a specific threshold timestamp.
     * - Execute `removeUnusedBlocksInBatches`.
     *
     * @expected
     * - Blocks with timestamp >= 3 remain in the database.
     * - Blocks with timestamp < 3 are deleted.
     */
    it('should delete only blocks older than the provided lifetime threshold', async () => {
      await blockRepository.insert(sampleBlocks1);
      const thresholdTimestamp = 3;

      await action.removeUnusedBlocksInBatches(
        [],
        10,
        sampleBlocks1[0].scanner,
        thresholdTimestamp,
      );

      const remainingBlocksInDb = await blockRepository.find();
      const remainingHashesInDb = remainingBlocksInDb.map((b) => b.hash);
      const expectBlockHashesInDb = sampleBlocks1
        .sort((block1, block2) => block1.height - block2.height)
        .filter((sampleBlock) => sampleBlock.timestamp >= thresholdTimestamp)
        .map((block) => block.hash);
      expect(remainingHashesInDb).toEqual(expectBlockHashesInDb);
    });

    /**
     * @target
     * removeUnusedBlocksInBatches should exclude blocks referenced by extractor-used block queries
     *
     * @dependencies
     * - Database
     * - BlockEntity Repository
     * - QueryBuilder
     *
     * @scenario
     * - Insert BlockEntity records into the database.
     * - Create a query representing a block currently referenced by an extractor.
     * - Pass this query as `extractorUsedBlocksQueries`.
     * - Execute `removeUnusedBlocksInBatches`.
     *
     * @expected
     * - The database contains only the hash of the block referenced by the extractor query.
     * - Only referenced blocks must remain in database.
     */
    it('should exclude blocks referenced by extractor-used block queries', async () => {
      await blockRepository.insert(sampleBlocks1);
      const protectedBlock = sampleBlocks1[0];
      const usedBlocksQuery = blockRepository
        .createQueryBuilder()
        .select('BlockEntity.hash')
        .where('BlockEntity.hash = :blockHash', {
          blockHash: protectedBlock.hash,
        });
      const blocks = await blockRepository.find();
      const lastBlock = blocks[blocks.length - 1];
      const thresholdTimestamp = lastBlock.timestamp + 1;
      await action.removeUnusedBlocksInBatches(
        [usedBlocksQuery],
        20,
        sampleBlocks1[0].scanner,
        thresholdTimestamp,
      );
      const remainingBlocks = await blockRepository.find();
      const remainingHashes = remainingBlocks.map((b) => b.hash);
      expect(remainingHashes).toEqual([protectedBlock.hash]);
    });

    /**
     * @target
     * removeUnusedBlocksInBatches should respect the maximum deletion batch size
     *
     * @dependencies
     * - Database
     * - BlockEntity Repository
     *
     * @scenario
     * - Insert 5 blocks with multiple timestamp in  BlockEntity.
     * - Set a thresholdTimestamp 4 that qualifies 3 blocks for deletion.
     * - Execute `removeUnusedBlocksInBatches` with `deletedBlockCount` set to 1.
     *
     * @expected
     * - Exactly 1 block (the oldest block) is removed from the database.
     * - The remaining block count equals `initialCount - 1`.
     */
    it('should respect the maximum deletion batch size', async () => {
      await blockRepository.insert(sampleBlocks1);
      const thresholdTimestamp = 4;

      await action.removeUnusedBlocksInBatches(
        [],
        1,
        sampleBlocks1[0].scanner,
        thresholdTimestamp,
      );
      const remainingBlocks = await blockRepository.find();
      const oldestBlock = [...sampleBlocks1].sort(
        (a, b) => a.height - b.height,
      )[0];
      const isOldestBlockInDb = remainingBlocks.some(
        (b) => b.hash === oldestBlock.hash,
      );

      expect(isOldestBlockInDb).toBe(false);
      expect(remainingBlocks.length).toBe(sampleBlocks1.length - 1);
    });
  });
});
