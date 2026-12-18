import { describe, it, expect, beforeEach, vi } from 'vitest';

import { AbstractExtractor } from '@rosen-bridge/abstract-extractor';
import {
  BlockEntity,
  ExtractorStatusEntity,
  migrations as scannerMigrations,
} from '@rosen-bridge/abstract-scanner';
import {
  DataSource,
  ObjectLiteral,
  SelectQueryBuilder,
} from '@rosen-bridge/extended-typeorm';
import { BlockInfo } from '@rosen-bridge/scanner-interfaces';
import axios from '@rosen-clients/rate-limited-axios';

import {
  DecredDcrdataNetwork,
  DecredDcrdataScanner,
  DecredDcrdataTransaction,
  DecredRpcNetwork,
  DecredRpcScanner,
  DecredRpcTransaction,
} from '../../lib';
import * as testData from '../testData';

class SpyExtractor<T = DecredRpcTransaction> extends AbstractExtractor<
  T,
  ObjectLiteral
> {
  processed: Array<{ txs: Array<T>; block: BlockInfo }> = [];
  forked: Array<string> = [];

  processTransactions = async (
    txs: Array<T>,
    block: BlockInfo,
  ): Promise<boolean> => {
    this.processed.push({ txs, block });
    return true;
  };

  getId = (): string => 'spy-decred-extractor';

  forkBlock = async (hash: string): Promise<void> => {
    this.forked.push(hash);
  };

  initializeData = async (): Promise<void> => {
    return;
  };

  createUsedBlocksQuery = (): Array<SelectQueryBuilder<ObjectLiteral>> => [];
}

const createDatabase = async (): Promise<DataSource> => {
  const dataSource = new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [BlockEntity, ExtractorStatusEntity],
    migrations: [...scannerMigrations.sqlite],
    synchronize: false,
    logging: false,
  });
  await dataSource.initialize();
  await dataSource.runMigrations();
  return dataSource;
};

describe('DecredRpcScanner', () => {
  let dataSource: DataSource;

  beforeEach(async () => {
    vi.restoreAllMocks();
    dataSource = await createDatabase();
  });

  /**
   * @target `DecredRpcScanner.update` should detect a voting-block flip from approve to disapprove as a fork and drop invalidated transactions
   * @dependencies
   * - in-memory SQLite DataSource
   * - mocked dcrd JSON-RPC responses
   * @scenario
   * - scan height 100 while voting block B[101] approves B[100] (votebits=1)
   * - replace voting block B[101] with disapproving B'[101] (different hash, same parentHash=hash100, votebits=0)
   * - run update() twice (rollback then rescan)
   * @expected
   * - initial scan persists bridge block with hash=hash101Approve and emits B[100]'s regular tx
   * - fork triggers forkBlock(hash101Approve) on the extractor
   * - rescan persists hash101Disapprove at height 100 with 0 transactions
   */
  it('should roll back and rescan height 100 with 0 txs when approving voting block is replaced by a disapproving one', async () => {
    let votingHeader = testData.header101Approve;

    const postMock = vi.fn(
      async (
        _url: string,
        body: { id: string; method: string; params: Array<unknown> },
      ) => {
        let result: unknown;
        if (body.method === 'getblockcount') {
          result = 101;
        } else if (body.method === 'getblockhash') {
          const h = body.params[0] as number;
          result = h === 100 ? testData.hash100 : votingHeader.hash;
        } else if (body.method === 'getblockheader') {
          const hash = body.params[0] as string;
          if (hash === testData.hash100) {
            result = testData.header100;
          } else if (hash === votingHeader.hash) {
            result = votingHeader;
          } else {
            result = testData.header101Orphan;
          }
        } else if (body.method === 'getblock') {
          const hash = body.params[0] as string;
          if (hash === testData.hash99) {
            result = {
              ...testData.verboseBlock100,
              hash: testData.hash99,
              height: 99,
              previousblockhash: '00'.repeat(31) + '98',
              nextblockhash: testData.hash100,
              rawtx: [testData.coinbaseRpcTx],
              rawstx: [],
            };
          } else {
            result = testData.verboseBlock100;
          }
        }
        return { data: { id: body.id, result, error: null } };
      },
    );

    vi.spyOn(axios, 'create').mockReturnValue({
      post: postMock,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const network = new DecredRpcNetwork('https://127.0.0.1:9109', 5000);
    // initialHeight=98 -> GeneralScanner starts at initialHeight + 1 = 99, then steps forward to 100
    const scanner = new DecredRpcScanner({
      dataSource,
      initialHeight: 98,
      network,
    });
    const spyExtractor = new SpyExtractor();
    await scanner.registerExtractor(spyExtractor);

    // 1. Initial scan under approving voting block B[101]
    await scanner.update();

    const blocksAfterApprove = await dataSource
      .getRepository(BlockEntity)
      .find({
        order: { height: 'ASC' },
      });
    expect(blocksAfterApprove.map((b) => [b.height, b.hash])).toStrictEqual([
      [99, testData.hash100],
      [100, testData.hash101Approve],
    ]);
    const height100Approve = spyExtractor.processed.find(
      (p) => p.block.height === 100,
    );
    expect(height100Approve?.block.hash).toBe(testData.hash101Approve);
    expect(height100Approve?.txs).toStrictEqual([testData.regularRpcTx]);

    // 2. Replace voting block B[101] with disapproving B'[101]
    votingHeader = testData.header101Disapprove;

    // First update detects fork at height 100 and calls stepBackward -> forkBlock(hash101Approve)
    await scanner.update();
    expect(spyExtractor.forked).toContain(testData.hash101Approve);

    // Second update steps forward to height 100 under B'[101] (votebits=0 -> [])
    await scanner.update();
    const blocksAfterDisapprove = await dataSource
      .getRepository(BlockEntity)
      .find({ order: { height: 'ASC' } });
    expect(blocksAfterDisapprove.map((b) => [b.height, b.hash])).toStrictEqual([
      [99, testData.hash100],
      [100, testData.hash101Disapprove],
    ]);
    const height100Disapprove = spyExtractor.processed.find(
      (p) => p.block.hash === testData.hash101Disapprove,
    );
    expect(height100Disapprove?.block.height).toBe(100);
    expect(height100Disapprove?.txs).toStrictEqual([]);
  });

  it('should roll back and rescan height 100 on DecredDcrdataScanner when voting block flips to disapprove', async () => {
    let votingHeader = testData.header101Approve;

    const getMock = vi.fn(async (path: string) => {
      if (path === '/api/block/best/height') {
        return { data: 101 };
      }
      if (path === '/api/block/100/header') {
        return { data: testData.header100 };
      }
      if (path === '/api/block/101/header') {
        return { data: votingHeader };
      }
      if (path === `/api/block/hash/${testData.hash100}/verbose`) {
        return { data: testData.header100 };
      }
      if (path === `/api/block/hash/${votingHeader.hash}/verbose`) {
        return { data: votingHeader };
      }
      if (path === `/api/block/hash/${testData.hash99}/tx`) {
        return { data: { tx: [testData.coinbaseTxId], stx: [] } };
      }
      if (path === `/api/block/hash/${testData.hash100}/tx`) {
        return { data: testData.dcrdataBlock100Txs };
      }
      if (path === `/api/tx/${testData.regularTxId}`) {
        return { data: testData.regularDcrdataTx };
      }
      const err = new Error('not found') as Error & {
        response?: { status: number };
      };
      err.response = { status: 404 };
      throw err;
    });

    vi.spyOn(axios, 'create').mockReturnValue({
      get: getMock,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const network = new DecredDcrdataNetwork('https://data.dcr.pw', 5000);
    const scanner = new DecredDcrdataScanner({
      dataSource,
      initialHeight: 98,
      network,
    });
    const spyExtractor = new SpyExtractor<DecredDcrdataTransaction>();
    await scanner.registerExtractor(spyExtractor);

    await scanner.update();
    expect(
      spyExtractor.processed.find((p) => p.block.height === 100)?.txs,
    ).toStrictEqual([testData.regularDcrdataTx]);

    votingHeader = testData.header101Disapprove;
    await scanner.update();
    expect(spyExtractor.forked).toContain(testData.hash101Approve);

    await scanner.update();
    const rescanned = spyExtractor.processed.find(
      (p) => p.block.hash === testData.hash101Disapprove,
    );
    expect(rescanned?.txs).toStrictEqual([]);
  });
});
