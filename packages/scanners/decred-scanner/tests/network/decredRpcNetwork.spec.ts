import https from 'https';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import axios from '@rosen-clients/rate-limited-axios';

import { DecredRpcNetwork } from '../../lib';
import * as testData from '../testData';

describe('DecredRpcNetwork', () => {
  let network: DecredRpcNetwork;
  let postMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.restoreAllMocks();
    postMock = vi.fn();
    vi.spyOn(axios, 'create').mockReturnValue({
      post: postMock,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    network = new DecredRpcNetwork('https://127.0.0.1:9109', 5000, {
      username: 'rpcuser',
      password: 'rpcpass',
    });
  });

  const mockRpcSequence = (
    responses: Array<{
      result?: unknown;
      error?: { code: number; message: string } | null;
      overrideId?: string;
    }>,
  ) => {
    let idx = 0;
    postMock.mockImplementation(
      async (_url: string, body: { id: string; method: string }) => {
        const entry = responses[idx++];
        return {
          data: {
            id: entry.overrideId ?? body.id,
            result: entry.result,
            error: entry.error ?? null,
          },
        };
      },
    );
  };

  describe('constructor', () => {
    /**
     * @target `DecredRpcNetwork` should configure httpsAgent with trusted CA cert when provided
     * @dependencies
     * - axios.create
     * @scenario
     * - instantiate DecredRpcNetwork with a PEM CA certificate
     * @expected
     * - passes an https.Agent configured with ca to axios.create
     */
    it('should configure httpsAgent when caCert is provided', () => {
      const createSpy = vi.spyOn(axios, 'create');
      const pem =
        '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----';

      new DecredRpcNetwork(
        'https://127.0.0.1:9109',
        5000,
        { username: 'u', password: 'p' },
        pem,
      );

      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          httpsAgent: expect.any(https.Agent),
        }),
      );
      const passedConfig = createSpy.mock.calls.at(-1)?.[0];
      expect((passedConfig?.httpsAgent as https.Agent)?.options.ca).toBe(pem);
    });
  });

  describe('getCurrentHeight', () => {
    /**
     * @target `DecredRpcNetwork.getCurrentHeight` should return bestHeight - 1 and clamp genesis at 0
     * @dependencies
     * - mocked JSON-RPC post
     * @scenario
     * - mock getblockcount returning 105000 and 0
     * @expected
     * - returns 104999 and 0 respectively
     */
    it('should return bestHeight - 1 and clamp at 0', async () => {
      mockRpcSequence([{ result: 105000 }, { result: 0 }]);

      expect(await network.getCurrentHeight()).toBe(104999);
      expect(await network.getCurrentHeight()).toBe(0);
    });
  });

  describe('getBlockAtHeight', () => {
    /**
     * @target `DecredRpcNetwork.getBlockAtHeight` should return approval-bound bridge block without txCount
     * @dependencies
     * - mocked JSON-RPC post
     * @scenario
     * - request height 99 then height 100
     * @expected
     * - queries height + 1 for each, returns hash = hash(B[h+1]), parentHash = hash(B[h]), height = h, txCount = undefined, and block(100).parentHash === block(99).hash
     */
    it('should map height h to voting block h+1 with linked parentHash and omitted txCount', async () => {
      mockRpcSequence([
        { result: testData.hash100 },
        { result: testData.header100 },
        { result: testData.hash101Approve },
        { result: testData.header101Approve },
      ]);

      const block99 = await network.getBlockAtHeight(99);
      const block100 = await network.getBlockAtHeight(100);

      expect(block99).toStrictEqual({
        hash: testData.hash100,
        parentHash: testData.hash99,
        height: 99,
        timestamp: testData.header100.time,
      });
      expect(block100).toStrictEqual({
        hash: testData.hash101Approve,
        parentHash: testData.hash100,
        height: 100,
        timestamp: testData.header101Approve.time,
      });
      expect(block100.parentHash).toBe(block99.hash);
      expect(block100.txCount).toBeUndefined();
      expect(postMock).toHaveBeenNthCalledWith(1, '', {
        method: 'getblockhash',
        params: [100],
        id: expect.any(String),
      });
      expect(postMock).toHaveBeenNthCalledWith(3, '', {
        method: 'getblockhash',
        params: [101],
        id: expect.any(String),
      });
    });
  });

  describe('getBlockTxs', () => {
    /**
     * @target `DecredRpcNetwork.getBlockTxs` should return non-coinbase regular txs when approved
     * @dependencies
     * - mocked JSON-RPC post
     * @scenario
     * - mock voting block with votebits=0x0001 and votebits=0x0005 (agenda bits set)
     * - mock verbose block containing coinbase, regular tx, and stake rawstx
     * @expected
     * - returns only regular non-coinbase transactions and ignores rawstx
     */
    it('should return regular non-coinbase transactions when votebits bit 0 is set', async () => {
      mockRpcSequence([
        { result: testData.header101Approve },
        { result: testData.verboseBlock100 },
        { result: testData.header101ApproveWithAgenda },
        { result: testData.verboseBlock100 },
      ]);

      const txs1 = await network.getBlockTxs(testData.hash101Approve, 100);
      const txs2 = await network.getBlockTxs(testData.hash101Approve, 100);

      expect(txs1).toStrictEqual([testData.regularRpcTx]);
      expect(txs2).toStrictEqual([testData.regularRpcTx]);
      expect(postMock).toHaveBeenNthCalledWith(2, '', {
        method: 'getblock',
        params: [testData.hash100, true, true],
        id: expect.any(String),
      });
    });

    /**
     * @target `DecredRpcNetwork.getBlockTxs` should return empty array when previous block is disapproved
     * @dependencies
     * - mocked JSON-RPC post
     * @scenario
     * - mock voting blocks with votebits=0x0000 and votebits=0x0004 (bit 0 cleared)
     * @expected
     * - returns [] and does not fetch the disapproved block's transactions
     */
    it('should return empty array when votebits bit 0 is 0 (disapproved)', async () => {
      mockRpcSequence([
        { result: testData.header101Disapprove },
        { result: testData.header101DisapproveWithAgenda },
      ]);

      expect(
        await network.getBlockTxs(testData.hash101Disapprove, 100),
      ).toStrictEqual([]);
      expect(
        await network.getBlockTxs(testData.hash101Disapprove, 100),
      ).toStrictEqual([]);
      expect(postMock).toHaveBeenCalledTimes(2);
    });

    /**
     * @target `DecredRpcNetwork.getBlockTxs` should throw when voting block is orphaned (confirmations < 1)
     * @dependencies
     * - mocked JSON-RPC post
     * @scenario
     * - mock voting block header with confirmations=-1
     * @expected
     * - rejects with retryable error
     */
    it('should throw when voting block is orphaned (confirmations < 1)', async () => {
      mockRpcSequence([{ result: testData.header101Orphan }]);

      await expect(
        network.getBlockTxs(testData.hash101Orphan, 100),
      ).rejects.toThrow('not on the main chain');
    });

    /**
     * @target `DecredRpcNetwork` should reject JSON-RPC ID mismatches and HTTP-200 error payloads
     * @dependencies
     * - mocked JSON-RPC post
     * @scenario
     * - return mismatched response id, then HTTP-200 JSON-RPC error object
     * @expected
     * - rejects in both cases
     */
    it('should reject mismatched JSON-RPC id and HTTP-200 RPC error payload', async () => {
      mockRpcSequence([
        { result: 100, overrideId: 'wrong-id' },
        { result: undefined, error: { code: -5, message: 'Block not found' } },
      ]);

      await expect(network.getCurrentHeight()).rejects.toThrow(
        'Request and response id are different',
      );
      await expect(network.getCurrentHeight()).rejects.toThrow(
        'RPC error [-5]: Block not found',
      );
    });

    it('should reject null RPC result and missing or empty rawtx arrays instead of silently dropping lock txs', async () => {
      mockRpcSequence([
        { result: null },
        { result: testData.header101Approve },
        { result: { ...testData.verboseBlock100, rawtx: undefined } },
        { result: testData.header101Approve },
        { result: { ...testData.verboseBlock100, rawtx: [] } },
      ]);

      await expect(network.getCurrentHeight()).rejects.toThrow(
        'missing result',
      );
      await expect(
        network.getBlockTxs(testData.hash101Approve, 100),
      ).rejects.toThrow('missing or empty rawtx');
      await expect(
        network.getBlockTxs(testData.hash101Approve, 100),
      ).rejects.toThrow('missing or empty rawtx');

      // Target block lost approval mid-scan (confirmations < 2, including 1, -1, or missing)
      mockRpcSequence([
        { result: testData.header101Approve },
        { result: { ...testData.verboseBlock100, confirmations: 1 } },
        { result: testData.header101Approve },
        { result: { ...testData.verboseBlock100, confirmations: -1 } },
        { result: testData.header101Approve },
        { result: { ...testData.verboseBlock100, confirmations: undefined } },
      ]);
      await expect(
        network.getBlockTxs(testData.hash101Approve, 100),
      ).rejects.toThrow('lost main-chain approval mid-scan');
      await expect(
        network.getBlockTxs(testData.hash101Approve, 100),
      ).rejects.toThrow('lost main-chain approval mid-scan');
      await expect(
        network.getBlockTxs(testData.hash101Approve, 100),
      ).rejects.toThrow('lost main-chain approval mid-scan');
    });
  });
});
