import { DataSource, Repository } from '@rosen-bridge/extended-typeorm';

import { TxIdEntity } from '../../lib';
import { TxAction } from '../../lib/actions/db';
import { createDatabase, runAndRollback } from '../utils.mock';

let dataSource: DataSource;
let action: TxAction;
let repository: Repository<TxIdEntity>;

describe('TxAction', () => {
  beforeEach(async () => {
    dataSource = await createDatabase();
    action = new TxAction(dataSource);
    repository = dataSource.getRepository(TxIdEntity);
  });

  describe('deleteBlockTxs', () => {
    /**
     * @target TxAction.deleteBlockTxs should delete all stored txs for specific block
     * @dependency
     * @scenario
     * - insert two transaction for a block
     * - call deleteBlockTxs
     * @expected
     * - TxEntities must be empty
     */
    it('should delete all stored txs for specific block', async () => {
      const txs = [
        { txId: 'txid1block1', blockId: 'block1', extractor: 'extractor 1' },
        { txId: 'txid2block1', blockId: 'block1', extractor: 'extractor 1' },
      ];
      for (const tx of txs) await repository.insert(tx);
      await action.deleteBlockTxs('block1', 'extractor 1', dataSource.manager);
      expect(await repository.count()).toEqual(0);
    });

    /**
     * @target TxAction.deleteBlockTxs should delete only expected block txs
     * @dependency
     * @scenario
     * - insert four transaction for two blocks
     * - call deleteBlockTxs
     * @expected
     * - TxEntities elements count must be 2
     */
    it('should delete only expected block txs', async () => {
      const txs = [
        { txId: 'txid1block1', blockId: 'block1', extractor: 'extractor 1' },
        { txId: 'txid2block1', blockId: 'block1', extractor: 'extractor 1' },
        { txId: 'txid1block2', blockId: 'block2', extractor: 'extractor 1' },
        { txId: 'txid2block2', blockId: 'block2', extractor: 'extractor 1' },
      ];
      for (const tx of txs) await repository.insert(tx);
      await action.deleteBlockTxs('block1', 'extractor 1', dataSource.manager);
      expect(await repository.count()).toEqual(2);
    });

    /**
     * @target TxAction.deleteBlockTxs should delete only selected extractor txs
     * @dependency
     * @scenario
     * - insert four transaction for two extractor for same block
     * - call deleteBlockTxs
     * @expected
     * - TxEntities elements count must be 2
     */
    it('should delete only selected extractor txs', async () => {
      const txs = [
        { txId: 'txid1block1', blockId: 'block1', extractor: 'extractor 1' },
        { txId: 'txid2block1', blockId: 'block1', extractor: 'extractor 1' },
        { txId: 'txid1block1', blockId: 'block1', extractor: 'extractor 2' },
        { txId: 'txid2block1', blockId: 'block1', extractor: 'extractor 2' },
      ];
      for (const tx of txs) await repository.insert(tx);
      await action.deleteBlockTxs('block1', 'extractor 1', dataSource.manager);
      expect(await repository.count()).toEqual(2);
    });

    /**
     * @target TxAction.deleteBlockTxs should delete only through the given manager
     * @dependencies
     * - database
     * @scenario
     * - store a tx
     * - run test in a transaction (call `deleteBlockTxs`)
     * - roll back the transaction
     * @expected
     * - the tx should not exist in the transaction
     * - the tx should exist after the rollback
     */
    it('should delete txs only through the given manager', async () => {
      await action.storeTxs(
        ['txid1'],
        { height: 0, hash: 'block1' },
        'extractor1',
        dataSource.manager,
      );
      await runAndRollback(dataSource, async (manager) => {
        await action.deleteBlockTxs('block1', 'extractor1', manager);
        expect(await manager.getRepository(TxIdEntity).count()).toEqual(0);
      });
      expect(await repository.count()).toEqual(1);
    });
  });

  describe('storeTxs', () => {
    /**
     * @target TxAction.storeTxs should insert all block transactions
     * @dependency
     * @scenario
     * - call storeTxs with 2 txs in a block
     * @expected
     * - TxEntities elements count must be 2
     * - for each txId one entity exists with correct block id and extractor
     */
    it('should insert all block transactions', async () => {
      const txIds = ['txid1', 'txid2'];
      await action.storeTxs(
        txIds,
        {
          height: 0,
          hash: 'block 1',
        },
        'extractor 1',
        dataSource.manager,
      );
      const elements = await repository.find();
      expect(elements.length).toEqual(2);
      for (const txId of txIds) {
        const element = elements.filter((item) => item.txId === txId);
        expect(element.length).toEqual(1);
        expect(element[0].blockId).toEqual('block 1');
        expect(element[0].extractor).toEqual('extractor 1');
      }
    });

    /**
     * @target TxAction.storeTxs should write only through the given manager
     * @dependencies
     * - database
     * @scenario
     * - run test in a transaction (call `storeTxs`)
     * - roll back the transaction
     * @expected
     * - the tx should exist in the transaction
     * - the tx should not exist after the rollback
     */
    it('should store txs only through the given manager', async () => {
      await runAndRollback(dataSource, async (manager) => {
        await action.storeTxs(
          ['txid1'],
          { height: 0, hash: 'block1' },
          'extractor1',
          manager,
        );
        expect(await manager.getRepository(TxIdEntity).count()).toEqual(1);
      });
      expect(await repository.count()).toEqual(0);
    });
  });

  describe('createUsedBlocksQuery', () => {
    /**
     * @target createUsedBlocksQuery should return only the used blocks associated with the input `extractorId`
     * @dependencies
     * - Database
     * @scenario
     * - Insert 4 TxIdEntity with two different  `extractorId‍‍` into the table
     * - call `createUsedBlocksQuery` with the specific extractorId
     * @expected
     * - the returned blocks match those associated with the input `extractorId`
     */
    it('should return only the used blocks associated with the input `extractorId`', async () => {
      const sampleTxIdEntities1 = [
        { txId: 'txid1block1', blockId: 'block1', extractor: 'extractor 1' },
        { txId: 'txid2block1', blockId: 'block1', extractor: 'extractor 1' },
      ];

      const sampleTxIdEntities2 = [
        { txId: 'txid1block1', blockId: 'block1', extractor: 'extractor 2' },
        { txId: 'txid2block1', blockId: 'block1', extractor: 'extractor 2' },
      ];

      await repository.insert([...sampleTxIdEntities1, ...sampleTxIdEntities2]);

      const extractorId = sampleTxIdEntities1[0].extractor;

      const executeUsedBlocksQuery =
        await action.createUsedBlocksQuery(extractorId);

      const usedBlocks: string[] = [];
      await Promise.all(
        executeUsedBlocksQuery.map(async (query) =>
          (await query.getRawMany()).map((row) => usedBlocks.push(row.block)),
        ),
      );

      const sampleBlocks = sampleTxIdEntities1.map(
        (sampleEntity) => sampleEntity.blockId,
      );

      expect(sampleBlocks).toEqual(usedBlocks);
    });
  });
});
