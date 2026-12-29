/* eslint-disable @typescript-eslint/no-explicit-any */
import { DataSource } from '@rosen-bridge/extended-typeorm';

import { BlockEntity } from '../../../lib';
import { BlockCleanupConfig } from '../../../lib';
import {
  ExtractorTest,
  insertBlocks,
  StoringExtractorTest,
  NetworkConnectorTest,
  createDatabase,
  TestTransaction,
  TestGeneralScanner,
} from './abstract.mock';

let dataSource: DataSource;

describe('generalScanner', () => {
  let blockCleanupConfig: BlockCleanupConfig;
  beforeEach(async () => {
    dataSource = await createDatabase();
    blockCleanupConfig = {
      active: true,
      blockCleanupThresholdDuration: 2000,
      blockTrimCountInRound: 10,
    };
    vi.restoreAllMocks();
  });

  describe('isForkHappen', () => {
    /**
     * Test when no block in database isForkHappen must return false.
     * Dependency: Nothing
     * Scenario: Calling isForkHappen on empty scanner
     * Expected: return false
     */
    it('should return false when database is empty', async () => {
      const network = new NetworkConnectorTest();
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      expect(await scanner['isForkHappen']()).toBeFalsy();
    });

    /**
     * Test isForkHappen return True in case of changed block
     * Dependency: Some block inserted into database
     * Scenario: Mock getBlockAtHeight to return different block
     *           And insert 3 blocks in database
     * Expected: isForkHappen must return true
     */
    it('should return true when inserted block and network block are not same', async () => {
      const network = new NetworkConnectorTest();
      vi.spyOn(network, 'getBlockAtHeight').mockImplementation(() =>
        Promise.resolve({
          height: 3,
          parentHash: '2',
          hash: '5',
          timestamp: 50,
        }),
      );
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      await insertBlocks(scanner, 3);
      expect(await scanner['isForkHappen']()).toBeTruthy();
    });

    /**
     * Test isForkHappen return false in case of changed block
     * Dependency: Some block inserted into database
     * Scenario: Mock getBlockAtHeight to return same block
     *           And insert 3 blocks in database
     * Expected: isForkHappen must return false
     */
    it('should return false when network and db block are same', async () => {
      const network = new NetworkConnectorTest();
      vi.spyOn(network, 'getBlockAtHeight').mockImplementation(() =>
        Promise.resolve({
          height: 3,
          parentHash: '2',
          hash: '3',
          timestamp: 50,
        }),
      );
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      await insertBlocks(scanner, 3);
      expect(await scanner['isForkHappen']()).toBeFalsy();
    });
  });

  describe('processBlock', () => {
    /**
     * Test processBlock call processBlocKTransaction with transactions in it.
     * Dependency: Nothing
     * Scenario: Mock getBlockTxs and processBlockTransactions.
     *           Then call processBlock
     * Expected: mockedProcessBlockTransaction must be called with block and txs list
     */
    it('should get transaction for specific block and call processBlockTransactions', async () => {
      const network = new NetworkConnectorTest();
      const txs = [{ height: 1, blockHash: '1' }];
      vi.spyOn(network, 'getBlockTxs').mockReturnValue(Promise.resolve(txs));
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      const mockedProcessBlockTransactions = vi
        .spyOn(scanner as any, 'processBlockTransactions')
        .mockImplementation(() => {});
      const block = {
        hash: '1',
        parentHash: ' ',
        height: 1,
        timestamp: 50,
      };
      await scanner['processBlock']({
        hash: '1',
        parentHash: ' ',
        height: 1,
        timestamp: 50,
      });
      expect(mockedProcessBlockTransactions).toBeCalledWith(block, txs);
    });

    /**
     * should a delay occur during test block processing
     * Dependency: Nothing
     * Scenario: Create scanner with one extractor registered in it.
     *           Then call processBlockTransactions
     * Expected: scanner delayBetweenBlocksProcessing method must be called once
     */
    it('should a delay occur during test block processing', async () => {
      const network = new NetworkConnectorTest();
      const scanner = new TestGeneralScanner(
        'retrieveGap',
        dataSource,
        network,
        blockCleanupConfig,
      );
      const delayMock = vi.fn().mockResolvedValue(undefined);
      Object.assign(scanner, { delayBetweenBlocksProcessing: delayMock });

      await scanner['processBlock']({
        hash: '1',
        parentHash: '2',
        height: 1,
        timestamp: 50,
        txCount: 0,
      });

      expect(delayMock).toBeCalledTimes(1);
    });

    /**
     * @target processBlock should return false when could not receive the required transactions
     * @dependencies
     * - NetworkConnector
     * @scenario
     * - Mock getBlockTxs
     * - Then call processBlock
     * @expected
     * - should return false
     */
    it('should return false when could not receive the required transactions', async () => {
      const network = new NetworkConnectorTest();
      const txs: Array<TestTransaction> = [];
      vi.spyOn(network, 'getBlockTxs').mockReturnValue(Promise.resolve(txs));
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      const mockedProcessBlockTransactions = vi.spyOn(
        scanner as any,
        'processBlockTransactions',
      );
      const result = await scanner['processBlock']({
        hash: '1',
        parentHash: '2',
        height: 1,
        timestamp: 50,
        txCount: 10,
      });
      expect(result).toBe(false);
      expect(mockedProcessBlockTransactions).not.toBeCalled();
    });

    /**
     * @target processBlock should call processBlockTransactions when receive the required transactions
     * @dependencies
     * - NetworkConnector
     * @scenario
     * - Mock getBlockTxs
     * - Then call processBlock
     * @expected
     * - should call processBlockTransactions with the block and the received txs
     */
    it('should call processBlockTransactions when receive the required transactions', async () => {
      const network = new NetworkConnectorTest();
      const txs = [{ height: 1, blockHash: '1' }];
      vi.spyOn(network, 'getBlockTxs').mockReturnValue(Promise.resolve(txs));
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      const mockedProcessBlockTransactions = vi
        .spyOn(scanner as any, 'processBlockTransactions')
        .mockImplementation(() => {});
      const block = {
        hash: '1',
        parentHash: '2',
        height: 1,
        timestamp: 50,
        txCount: 1,
      };
      await scanner['processBlock'](block);
      expect(mockedProcessBlockTransactions).toBeCalledWith(block, txs);
    });
  });

  describe('stepForward', () => {
    /**
     * @target stepForward should insert block on stepForward when checkExtractorsForEvents return true
     * @dependencies
     * - checkExtractorsForEvents
     * - getCurrentHeight
     * - getBlockAtHeight
     * - database should be filled with data of another scanner
     * @scenario
     * - Create scanner insert two blocks
     * - Then call stepForward with last inserted block
     * - Mock checkExtractorsForEvents to return true
     * @expected
     * - block at height 3 & 4 must exist for this scanner
     */
    it('should insert block on stepForward when checkExtractorsForEvents return true', async () => {
      const network = new NetworkConnectorTest();
      vi.spyOn(network, 'getCurrentHeight').mockReturnValue(
        new Promise((resolve) => resolve(4)),
      );
      vi.spyOn(network, 'getBlockAtHeight').mockImplementation(
        (height: number) => {
          return new Promise((resolve) => {
            switch (height) {
              case 1: {
                resolve({
                  height: 1,
                  parentHash: ' ',
                  hash: '1',
                  timestamp: 10,
                });
                break;
              }
              case 2: {
                resolve({
                  height: 2,
                  parentHash: '1',
                  hash: '2',
                  timestamp: 20,
                });
                break;
              }
              case 3: {
                resolve({
                  height: 3,
                  parentHash: '2',
                  hash: '3',
                  timestamp: 30,
                });
                break;
              }
              case 4: {
                resolve({
                  height: 4,
                  parentHash: '3',
                  hash: '4',
                  timestamp: 40,
                });
                break;
              }
            }
          });
        },
      );
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
        2,
      );
      await insertBlocks(scanner, 2);
      const lastBlock = await scanner.action.getLastSavedBlock();
      vi.spyOn(scanner as any, 'checkExtractorsForEvents').mockResolvedValue(
        true,
      );
      await scanner['stepForward'](lastBlock!);
      expect(await scanner.action.getBlockAtHeight(3)).toBeDefined();
      expect(await scanner.action.getBlockAtHeight(4)).toBeDefined();
    });
    /**
     * @target stepForward should insert last block on stepForward when no event detected by extractors and fast-forward to the last block
     * @dependencies
     * - checkExtractorsForEvents
     * - getCurrentHeight
     * - getBlockAtHeight
     * - database should be filled with data of another scanner
     * @scenario
     * - Create scanner insert two blocks
     * - Then call stepForward with last inserted block
     * - Mock checkExtractorsForEvents to return false
     * @expected
     * - block at height 4 must exist for this scanner and block at height 3 must NOT exist for this scanner
     */
    it('should insert last block on stepForward when no event detected by extractors and fast-forward to the last block', async () => {
      const network = new NetworkConnectorTest();
      vi.spyOn(network, 'getCurrentHeight').mockReturnValue(
        new Promise((resolve) => resolve(4)),
      );
      vi.spyOn(network, 'getBlockAtHeight').mockImplementation(
        (height: number) => {
          return new Promise((resolve) => {
            resolve({
              height,
              parentHash: height === 1 ? ' ' : (height - 1).toString(),
              hash: height.toString(),
              timestamp: 10 * height,
            });
          });
        },
      );
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
        2,
      );
      await insertBlocks(scanner, 2);
      const lastBlock = await scanner.action.getLastSavedBlock();
      vi.spyOn(scanner as any, 'checkExtractorsForEvents').mockResolvedValue(
        false,
      );
      await scanner['stepForward'](lastBlock!);
      expect(await scanner.action.getBlockAtHeight(3)).toBeUndefined();
      expect(await scanner.action.getBlockAtHeight(4)).toBeDefined();
    });

    /**
     * @target stepForward should process up to the current height when the distance to the current height is less than heightGap
     * @dependencies
     * - getCurrentHeight
     * - getBlockAtHeight
     * - checkExtractorsForEvents
     * @scenario
     * - mock NetworkConnectorTest to return current height 4
     * - mock getBlockAtHeight to return blocks with proper parent-child relationships
     * - create a scanner with heightGap=3 and insert initial blocks 1 and 2
     * - spy on checkExtractorsForEvents and mock it to return false
     * - get last saved block (height 2) from the scanner
     * - call stepForward with the last block
     * - check if function got called
     * @expected
     * - getBlockAtHeight should NOT be called with height 3
     * - getBlockAtHeight should be called with height 4
     * - block at height 4 should be stored in the database
     */
    it('stepForward should process up to the current height when the distance to the current height is less than heightGap', async () => {
      const network = new NetworkConnectorTest();

      vi.spyOn(network, 'getCurrentHeight').mockResolvedValue(4);

      const getBlockSpy = vi
        .spyOn(network, 'getBlockAtHeight')
        .mockImplementation(async (height: number) => ({
          height,
          parentHash: height === 1 ? ' ' : `${height - 1}`,
          hash: `${height}`,
          timestamp: height * 10,
        }));

      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
        3,
      );

      await insertBlocks(scanner, 2);

      const lastBlock = await scanner.action.getLastSavedBlock();

      vi.spyOn(scanner as any, 'checkExtractorsForEvents').mockResolvedValue(
        false,
      );

      await scanner['stepForward'](lastBlock!);

      expect(getBlockSpy).not.toHaveBeenCalledWith(3);
      expect(getBlockSpy).toHaveBeenCalledWith(4);

      expect(await scanner.action.getBlockAtHeight(4)).toBeDefined();
    });

    /**
     * @target stepForward should process all blocks one by one when events are detected continuously
     * @dependencies
     * - checkExtractorsForEvents
     * - getCurrentHeight
     * - getBlockAtHeight
     * @scenario
     * - mock NetworkConnectorTest to return current height 15
     * - mock getBlockAtHeight to return blocks with proper parent-child relationships
     * - create a scanner with heightGap=5 and insert initial blocks 1-5
     * - spy on checkExtractorsForEvents and mock it to return true for all calls
     * - get last saved block (height 5) from the scanner
     * - call stepForward with the last block
     * - check if function got called
     * @expected
     * - all blocks from 6 to 15 should be stored in the database
     * - getBlockAtHeight should NOT be called with any height greater than 15
     */
    it('stepForward should process all blocks one by one when events are detected continuously', async () => {
      const network = new NetworkConnectorTest();

      vi.spyOn(network, 'getCurrentHeight').mockResolvedValue(15);

      const getBlockSpy = vi
        .spyOn(network, 'getBlockAtHeight')
        .mockImplementation(async (height: number) => ({
          height,
          parentHash: height === 1 ? ' ' : `${height - 1}`,
          hash: `${height}`,
          timestamp: height * 10,
        }));

      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
        5,
      );

      await insertBlocks(scanner, 5);

      const lastBlock = await scanner.action.getLastSavedBlock();

      vi.spyOn(scanner as any, 'checkExtractorsForEvents').mockResolvedValue(
        true,
      );

      await scanner['stepForward'](lastBlock!);

      for (let i = 6; i < 16; i++)
        expect(await scanner.action.getBlockAtHeight(i)).toBeDefined();

      const requestedHeights = getBlockSpy.mock.calls.map((call) => call[0]);
      expect(Math.max(...requestedHeights)).toBe(15);
    });
  });

  describe('stepBackward', () => {
    /**
     * @target should call stepBackward when fork is detected
     * @dependencies database should be filled with data of another scanner
     * @scenario
     * - Insert three block to database
     * - Mock getBlockAtHeight to return two forked block
     * - Then call update must fork two of them
     * @expected
     * - extractors size must be 1
     */
    it('should call stepBackward when fork is detected', async () => {
      const network = new NetworkConnectorTest();
      vi.spyOn(network, 'getBlockAtHeight').mockImplementation(
        (height: number) => {
          return new Promise((resolve) => {
            switch (height) {
              case 1: {
                resolve({
                  height: 1,
                  parentHash: ' ',
                  hash: '1',
                  timestamp: 10,
                });
                break;
              }
              case 2: {
                resolve({
                  height: 2,
                  parentHash: '1',
                  hash: '32',
                  timestamp: 20,
                });
                break;
              }
              case 3: {
                resolve({
                  height: 3,
                  parentHash: '32',
                  hash: '42',
                  timestamp: 30,
                });
                break;
              }
            }
          });
        },
      );
      vi.spyOn(network, 'getCurrentHeight').mockReturnValue(
        new Promise((resolve) => resolve(3)),
      );
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      await insertBlocks(scanner, 3);
      await scanner['stepBackward']();
      const blockCount = await dataSource
        .getRepository(BlockEntity)
        .findBy({ scanner: scanner.name() });
      expect(blockCount.length).toEqual(1);
    });
  });

  describe('initialize', () => {
    /**
     * @target initialize should insert first block when database is empty
     * @dependencies
     * @scenario
     * - Create an empty scanner.
     * - Call initialize
     * @expected
     * - must insert first block to database
     */
    it('should insert first block when database is empty', async () => {
      const network = new NetworkConnectorTest();
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      await scanner['initialize']();
      const blocks = await dataSource.getRepository(BlockEntity).find();
      expect(blocks.length).toEqual(1);
      const block = blocks[0];
      expect(block.height).toEqual(2);
      expect(block.hash).toEqual('2');
      expect(block.parentHash).toEqual('1');
    });
  });

  describe('update', () => {
    /**
     * @target update should initialize scanner when no block in database
     * @dependencies
     * @scenario
     * - Create scanner
     * - Mock initialize method
     * - Call update
     * @expected
     * - It must call initialize method
     */
    it('should initialize scanner when no block in database', async () => {
      const network = new NetworkConnectorTest();
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      const mockedInit = vi
        .spyOn(scanner as any, 'initialize')
        .mockImplementation(() =>
          scanner.action.saveBlock(
            {
              height: 2,
              parentHash: 'parent',
              hash: 'hash',
              timestamp: 10,
            },
            dataSource.manager,
          ),
        );
      await scanner.update();
      expect(mockedInit).toBeCalled();
    });

    /**
     * @target update should initialize new extractor and update the extractors list
     * @dependencies
     * @scenario
     * - mock scanner and a new extractor
     * - register the new extractor
     * - spy on extractors initialization
     * - run test (call `update`)
     * @expected
     * - to call new extractor initialization and insert the new extractor id in registered list
     */
    it('should initialize new extractor and update the extractors list', async () => {
      const network = new NetworkConnectorTest();
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      const extractor = new ExtractorTest('test');
      scanner.registerExtractor(extractor);
      const mockedInit = vi
        .spyOn(extractor, 'initializeData')
        .mockImplementation(async () => {});
      await scanner.update();
      expect(mockedInit).toHaveBeenCalledTimes(1);
      expect(scanner.newExtractors.length).toBe(0);
      expect(scanner['extractors'].length).toBe(1);
      expect(scanner['extractors'][0]).toBe(extractor);
    });

    /**
     * @target update should stop processing blocks when extractor initialization fails
     * @dependencies
     * @scenario
     * - mock scanner
     * - spy `processBlock` to check the processing status
     * - mock `verifyExtractorsInitialization` to throw Error
     * - run test (call `update`)
     * @expected
     * - not calling `processBlock` after failed initialization
     */
    it('should stop processing blocks when extractor initialization fails', async () => {
      const network = new NetworkConnectorTest();
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      const processSpy = vi.spyOn(scanner as any, 'processBlock');
      vi.spyOn(scanner as any, 'isForkHappen').mockResolvedValue(false);
      vi.spyOn(
        scanner as any,
        'verifyExtractorsInitialization',
      ).mockImplementation(() => {
        throw Error();
      });
      await scanner.update();
      expect(processSpy).not.toBeCalled();
    });

    /**
     * @target update should call stepForward when block if not forked
     * @dependencies
     * @scenario
     * - create scanner. and mock stepForward method.
     * - mocked network.
     * - call update
     * @expected
     * - it must call stepForward
     * - it must call removeOldUnusedBlocks
     */
    it('should call stepForward when block if not forked', async () => {
      const network = new NetworkConnectorTest();
      vi.spyOn(network, 'getBlockAtHeight').mockImplementation(
        (height: number) => {
          return new Promise((resolve) => {
            switch (height) {
              case 1: {
                resolve({
                  height: 1,
                  parentHash: ' ',
                  hash: '1',
                  timestamp: 10,
                });
                break;
              }
              case 2: {
                resolve({
                  height: 2,
                  parentHash: '1',
                  hash: '2',
                  timestamp: 20,
                });
                break;
              }
              case 3: {
                resolve({
                  height: 3,
                  parentHash: '2',
                  hash: '3',
                  timestamp: 30,
                });
                break;
              }
            }
          });
        },
      );
      vi.spyOn(network, 'getCurrentHeight').mockReturnValue(
        new Promise((resolve) => resolve(3)),
      );
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      const removeOldUnusedBlocksSpy = vi.spyOn(
        scanner as any,
        'removeOldUnusedBlocks',
      );
      await insertBlocks(scanner, 2);
      const mockedStepForward = vi
        .spyOn(scanner as any, 'stepForward')
        .mockImplementation(async () => {});
      await scanner.update();
      expect(mockedStepForward).toBeCalled();
      expect(removeOldUnusedBlocksSpy).toBeCalled();
    });

    /**
     * Test stepBackward when block if forked
     * Dependency: Nothing
     * Scenario: create scanner. and mock stepForward method.
     *           with mocked network. call update
     * Expected: It must call stepBackward
     */
    it('should call stepBackward', async () => {
      const network = new NetworkConnectorTest();
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );

      vi.spyOn(network, 'getBlockAtHeight').mockImplementation(
        (height: number) => {
          return new Promise((resolve) => {
            switch (height) {
              case 1: {
                resolve({
                  height: 1,
                  parentHash: ' ',
                  hash: '1',
                  timestamp: 10,
                });
                break;
              }
              case 2: {
                resolve({
                  height: 2,
                  parentHash: '1',
                  hash: '2',
                  timestamp: 20,
                });
                break;
              }
              case 3: {
                resolve({
                  height: 3,
                  parentHash: '2',
                  hash: '5',
                  timestamp: 30,
                });
                break;
              }
            }
          });
        },
      );
      vi.spyOn(network, 'getCurrentHeight').mockReturnValue(
        new Promise((resolve) => resolve(3)),
      );
      await insertBlocks(scanner, 3);
      const mockedStepBackward = vi
        .spyOn(scanner as any, 'stepBackward')
        .mockImplementation(async () => {});
      const removeOldUnusedBlocksSpy = vi.spyOn(
        scanner as any,
        'removeOldUnusedBlocks',
      );
      await scanner.update();
      expect(removeOldUnusedBlocksSpy).toBeCalled();
      expect(mockedStepBackward).toBeCalled();
    });

    /**
     * @target should update block-chain last height if a newer height is available
     * @scenario
     * - The update method is called when a newer block height is available.
     * @expected
     * - blockChainLastHeight should be updated to 150
     */
    it('should update block-chain last height if a newer height is available', async () => {
      const network = new NetworkConnectorTest();
      vi.spyOn(network, 'getCurrentHeight').mockImplementation(async () => 150);
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      scanner['blockChainLastHeight'] = 100;
      await scanner.update();

      expect(scanner.getBlockChainLastHeight()).toEqual(150);
    });

    /**
     * @target should not update block-chain last height if the new height is not greater
     * @scenario
     * - The update method is called when the new block height is less than the current one.
     * @Expected
     * - blockChainLastHeight should remain unchanged
     */
    it('should not update block-chain last height if the new height is not greater', async () => {
      const network = new NetworkConnectorTest();
      vi.spyOn(network, 'getCurrentHeight').mockImplementation(async () => 180);
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      scanner['blockChainLastHeight'] = 200;
      await scanner.update();

      expect(scanner.getBlockChainLastHeight()).toEqual(200);
    });

    /**
     * @target update should store nothing for a block when an extractor fails, and store it in the next try
     * @dependencies
     * - database
     * - network
     * @scenario
     * - store 2 blocks and register two extractors initialized at the last block
     * - mock network to have one new block
     * - mock the second extractor to fail once
     * - run test twice (call `update`)
     * @expected
     * - after the first call, the new block, the extracted data and the
     *   extractors status of the block should not exist
     * - after the second call, the block and the data of both extractors should
     *   be stored and callbacks should be called once
     */
    it('should store nothing for a block when an extractor fails, and store it in the next try', async () => {
      const network = new NetworkConnectorTest();
      vi.spyOn(network, 'getCurrentHeight').mockResolvedValue(3);
      vi.spyOn(network, 'getBlockAtHeight').mockImplementation(
        async (height) => ({
          height,
          hash: `${height}`,
          parentHash: `${height - 1}`,
          timestamp: height * 10,
        }),
      );
      const scanner = new TestGeneralScanner(
        'first',
        dataSource,
        network,
        blockCleanupConfig,
      );
      await insertBlocks(scanner, 2);
      const extractors = ['ext1', 'ext2'].map(
        (id) => new StoringExtractorTest(id),
      );
      for (const extractor of extractors)
        await scanner.registerExtractor(extractor);
      vi.spyOn(extractors[1], 'processTransactions').mockResolvedValueOnce(
        false,
      );

      await scanner.update();
      expect((await scanner.action.getLastSavedBlock())?.height).toEqual(2);
      expect(await extractors[0].getStoredBlocks(dataSource)).toEqual([]);
      expect(extractors[0].callbacks).toEqual([]);
      for (const status of await scanner.action.getExtractorsStatus([
        'ext1',
        'ext2',
      ]))
        expect(status.updateBlockHash).toEqual('2');

      await scanner.update();
      expect((await scanner.action.getLastSavedBlock())?.height).toEqual(3);
      for (const extractor of extractors) {
        expect(await extractor.getStoredBlocks(dataSource)).toEqual(['3']);
        expect(extractor.callbacks).toEqual(['insert 3']);
      }
    });
  });
});
