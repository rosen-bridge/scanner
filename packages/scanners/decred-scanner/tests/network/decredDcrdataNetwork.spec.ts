import { describe, it, expect, beforeEach, vi } from 'vitest';

import axios from '@rosen-clients/rate-limited-axios';

import { DecredDcrdataNetwork } from '../../lib';
import * as testData from '../testData';

describe('DecredDcrdataNetwork', () => {
  let network: DecredDcrdataNetwork;
  let getMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.restoreAllMocks();
    getMock = vi.fn();
    vi.spyOn(axios, 'create').mockReturnValue({
      get: getMock,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    network = new DecredDcrdataNetwork('https://data.dcr.pw', 5000);
  });

  describe('getCurrentHeight', () => {
    /**
     * @target `DecredDcrdataNetwork.getCurrentHeight` should parse numeric and text heights and return bestHeight - 1
     * @dependencies
     * - mocked axios get
     * @scenario
     * - return 105000, '105000', 0, and invalid text
     * @expected
     * - returns 104999, 104999, 0, and rejects on invalid text
     */
    it('should parse numeric and plain-text best height and subtract 1', async () => {
      getMock
        .mockResolvedValueOnce({ data: 105000 })
        .mockResolvedValueOnce({ data: '105000' })
        .mockResolvedValueOnce({ data: 0 })
        .mockResolvedValueOnce({ data: 'not-a-height' })
        .mockResolvedValueOnce({ data: '' })
        .mockResolvedValueOnce({ data: null });

      expect(await network.getCurrentHeight()).toBe(104999);
      expect(await network.getCurrentHeight()).toBe(104999);
      expect(await network.getCurrentHeight()).toBe(0);
      await expect(network.getCurrentHeight()).rejects.toThrow(
        'Invalid best height response',
      );
      await expect(network.getCurrentHeight()).rejects.toThrow(
        'Invalid best height response',
      );
      await expect(network.getCurrentHeight()).rejects.toThrow(
        'Invalid best height response',
      );
    });
  });

  describe('getBlockAtHeight', () => {
    /**
     * @target `DecredDcrdataNetwork.getBlockAtHeight` should fetch /api/block/{h+1}/header and omit txCount
     * @dependencies
     * - mocked axios get
     * @scenario
     * - request height 100
     * @expected
     * - calls /api/block/101/header and maps hash, parentHash, height=100, timestamp with txCount=undefined
     */
    it('should map height h to voting block h+1 via /api/block/{h+1}/header', async () => {
      getMock.mockResolvedValueOnce({ data: testData.header101Approve });

      const block = await network.getBlockAtHeight(100);

      expect(getMock).toHaveBeenCalledWith('/api/block/101/header');
      expect(block).toStrictEqual({
        hash: testData.hash101Approve,
        parentHash: testData.hash100,
        height: 100,
        timestamp: testData.header101Approve.time,
      });
      expect(block.txCount).toBeUndefined();
    });
  });

  describe('getBlockTxs', () => {
    /**
     * @target `DecredDcrdataNetwork.getBlockTxs` should query /verbose, skip coinbase and stx, and return regular txs
     * @dependencies
     * - mocked axios get
     * @scenario
     * - mock /api/block/hash/{hash}/verbose with votebits=1, /tx with coinbase+regular+stx, and /api/tx/{regularTxId}
     * @expected
     * - calls /verbose (never /header), skips coinbase and stx, and returns regularDcrdataTx
     */
    it('should query /verbose and return regular non-coinbase transactions when approved', async () => {
      getMock.mockImplementation(async (path: string) => {
        if (path === `/api/block/hash/${testData.hash101Approve}/verbose`) {
          return { data: testData.header101Approve };
        }
        if (path === `/api/block/hash/${testData.hash100}/tx`) {
          return { data: testData.dcrdataBlock100Txs };
        }
        if (path === `/api/tx/${testData.regularTxId}`) {
          return { data: testData.regularDcrdataTx };
        }
        throw new Error(`Unexpected path: ${path}`);
      });

      const txs = await network.getBlockTxs(testData.hash101Approve, 100);

      expect(txs).toStrictEqual([testData.regularDcrdataTx]);
      expect(getMock).toHaveBeenCalledWith(
        `/api/block/hash/${testData.hash101Approve}/verbose`,
      );
      expect(getMock).not.toHaveBeenCalledWith(
        `/api/block/hash/${testData.hash101Approve}/header`,
      );
      expect(getMock).not.toHaveBeenCalledWith(
        `/api/tx/${testData.coinbaseTxId}`,
      );
      expect(getMock).not.toHaveBeenCalledWith(`/api/tx/${testData.stakeTxId}`);
    });

    /**
     * @target `DecredDcrdataNetwork.getBlockTxs` should return empty array on disapproved block
     * @dependencies
     * - mocked axios get
     * @scenario
     * - mock /verbose returning votebits=0x0000 and votebits=0x0004
     * @expected
     * - returns [] without requesting /tx
     */
    it('should return empty array when voting block disapproves previous block', async () => {
      getMock
        .mockResolvedValueOnce({ data: testData.header101Disapprove })
        .mockResolvedValueOnce({
          data: testData.header101DisapproveWithAgenda,
        });

      expect(
        await network.getBlockTxs(testData.hash101Disapprove, 100),
      ).toStrictEqual([]);
      expect(
        await network.getBlockTxs(testData.hash101Disapprove, 100),
      ).toStrictEqual([]);
      expect(getMock).toHaveBeenCalledTimes(2);
    });

    /**
     * @target `DecredDcrdataNetwork.getBlockTxs` must use /verbose (not /header) and throw for orphaned voting blocks
     * @dependencies
     * - mocked axios get
     * @scenario
     * - mock /verbose returning confirmations=-1 while /header returns a positive-confirmation main-chain block
     * @expected
     * - rejects because /verbose reports confirmations=-1 (fails if /header were mistakenly queried)
     */
    it('should use /verbose and throw on orphaned voting block even if /header returns positive confirmations', async () => {
      getMock.mockImplementation(async (path: string) => {
        if (path === `/api/block/hash/${testData.hash101Orphan}/verbose`) {
          return { data: testData.header101Orphan };
        }
        if (path === `/api/block/hash/${testData.hash101Orphan}/header`) {
          return { data: testData.header101Approve };
        }
        throw new Error(`Unexpected path: ${path}`);
      });

      await expect(
        network.getBlockTxs(testData.hash101Orphan, 100),
      ).rejects.toThrow('not on the main chain');
      expect(getMock).toHaveBeenCalledWith(
        `/api/block/hash/${testData.hash101Orphan}/verbose`,
      );
      expect(getMock).not.toHaveBeenCalledWith(
        `/api/block/hash/${testData.hash101Orphan}/header`,
      );
    });

    it('should throw on HTTP 404 orphan lookup, empty tx list, or mid-scan tx disapproval', async () => {
      getMock.mockRejectedValueOnce({
        response: { status: 404, data: { error: 'block not found' } },
      });
      await expect(
        network.getBlockTxs(testData.hash101Orphan, 100),
      ).rejects.toThrow('Failed to get Decred block transactions');

      getMock
        .mockResolvedValueOnce({ data: testData.header101Approve })
        .mockResolvedValueOnce({ data: {} });
      await expect(
        network.getBlockTxs(testData.hash101Approve, 100),
      ).rejects.toThrow('missing or empty regular tx list');

      getMock
        .mockResolvedValueOnce({ data: testData.header101Approve })
        .mockResolvedValueOnce({ data: testData.dcrdataBlock100Txs })
        .mockResolvedValueOnce({
          data: { ...testData.regularDcrdataTx, confirmations: -1 },
        });
      await expect(
        network.getBlockTxs(testData.hash101Approve, 100),
      ).rejects.toThrow('lost confirmation mid-scan');

      getMock.mockResolvedValueOnce({
        data: { ...testData.header101Approve, votebits: undefined },
      });
      await expect(
        network.getBlockTxs(testData.hash101Approve, 100),
      ).rejects.toThrow('missing or non-integer votebits');

      // Target block tx with confirmations === 1 (unvoted tip / reorged) must reject
      getMock
        .mockResolvedValueOnce({ data: testData.header101Approve })
        .mockResolvedValueOnce({ data: testData.dcrdataBlock100Txs })
        .mockResolvedValueOnce({
          data: { ...testData.regularDcrdataTx, confirmations: 1 },
        });
      await expect(
        network.getBlockTxs(testData.hash101Approve, 100),
      ).rejects.toThrow('lost confirmation mid-scan');

      // Non-hex / path-traversal blockHash or txId must fail before hitting client.get
      getMock.mockClear();
      await expect(network.getBlockTxs('../best', 100)).rejects.toThrow(
        'Invalid Decred voting block hash',
      );
      expect(getMock).not.toHaveBeenCalled();

      getMock
        .mockResolvedValueOnce({ data: testData.header101Approve })
        .mockResolvedValueOnce({
          data: { tx: [testData.coinbaseTxId, '../bad-txid'] },
        });
      await expect(
        network.getBlockTxs(testData.hash101Approve, 100),
      ).rejects.toThrow('contained invalid txId');
      expect(getMock).toHaveBeenCalledTimes(2);
    });

    /**
     * @target `DecredDcrdataNetwork.getBlockTxs` should stop issuing further tx fetches after the first worker fails
     * @dependencies
     * - mocked axios get
     * @scenario
     * - return 20 regular tx ids where the first tx request fails immediately
     * @expected
     * - rejects and sibling workers cancel before fetching the remaining queued tx ids
     */
    it('should short-circuit worker pool after the first tx fetch fails', async () => {
      const regularIds = Array.from({ length: 20 }, (_, i) =>
        i.toString(16).padStart(64, 'a'),
      );
      getMock.mockImplementation(async (path: string) => {
        if (path === `/api/block/hash/${testData.hash101Approve}/verbose`) {
          return { data: testData.header101Approve };
        }
        if (path === `/api/block/hash/${testData.hash100}/tx`) {
          return { data: { tx: [testData.coinbaseTxId, ...regularIds] } };
        }
        if (path === `/api/tx/${regularIds[0]}`) {
          throw new Error('boom');
        }
        await Promise.resolve();
        const txId = path.replace('/api/tx/', '');
        return {
          data: { ...testData.regularDcrdataTx, txid: txId },
        };
      });

      await expect(
        network.getBlockTxs(testData.hash101Approve, 100),
      ).rejects.toThrow('boom');
      const txCalls = getMock.mock.calls.filter(([path]) =>
        String(path).startsWith('/api/tx/'),
      );
      expect(txCalls.length).toBeLessThanOrEqual(8);
    });
  });
});
