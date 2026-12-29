import {
  Block,
  ErgoNetworkType,
  Transaction,
} from '@rosen-bridge/scanner-interfaces';

import { ErgoBox } from '../../lib';
import * as boxHandler from '../../lib/boxHandler';
import { MAX_BOX_LENGTH } from '../../lib/const';
import { BoxExtractor } from '../../lib/extractor/boxExtractor';
import { createContext, createMockErgoBox } from '../testUtils';

describe('MockBoxTracker', () => {
  let boxExtractor: BoxExtractor;
  const mockBlock: Block = {
    height: 100,
    parentHash: 'parent-hash-1',
    timestamp: 1234567890,
    hash: 'block-hash-1',
  };
  beforeEach(() => {
    boxExtractor = new BoxExtractor(
      ErgoNetworkType.Node,
      'http',
      'address',
      [],
    );
    vi.clearAllMocks();
  });

  /**
   * Returns the internal `boxes` array from the `BoxExtractor` instance.
   * Since the property is private, it’s accessed via type casting.
   *
   * @returns Current box list.
   */
  const getBoxes = (): ErgoBox[] =>
    (boxExtractor as unknown as { boxes: ErgoBox[] }).boxes ?? undefined;

  /**
   * Forces the internal `boxes` array of the `BoxExtractor` instance
   * to a specific value for test setup purposes.
   *
   * @param boxes - Array of boxes to inject.
   */
  const setBoxes = (boxes: ErgoBox[]): void => {
    (boxExtractor as unknown as { boxes: ErgoBox[] }).boxes = boxes;
  };

  describe('processTransactions', () => {
    /**
     * @target processTransactions should not modify boxes when no matching transaction is tracked
     *
     * @scenario
     * - One box is already stored
     * - Process a transaction that doesn’t produce or spend any tracked box
     * - Verifies that if no transaction matches the tracker,
     * - the box array remains unchanged.
     *
     * @expected
     * - The stored boxes remain identical to the original array
     */
    it('should not modify boxes when no matching transaction is tracked', async () => {
      const initialBoxes: ErgoBox[] = [createMockErgoBox('boxA')];
      setBoxes([...initialBoxes]);
      vi.spyOn(boxHandler, 'generateTracker').mockReturnValue(() => false);
      const box1 = createMockErgoBox('b1');
      const box2 = createMockErgoBox('b2');

      const txs: Transaction[] = [
        { id: 'tx1', inputs: [box1], outputs: [box2], dataInputs: [] },
      ];
      const { ctx, runHooks } = await createContext();
      await boxExtractor.processTransactions(txs, mockBlock, ctx);
      await runHooks();

      expect(getBoxes()).toEqual(initialBoxes);
    });

    /**
     * @target processTransactions should track last unspent box in chained transactions
     *
     * @scenario
     * - Ensures that when transactions form a spending chain,
     * - only the last unspent output is kept in the tracked boxes.
     * - tx1 creates box1
     * - tx2 spends box1 → creates box2
     * - tx3 spends box2 → creates box3
     *
     * @expected
     * - All elements in list except last one must equal to previous list
     * - Latest element must be new tracked box in list
     */
    it('should track last unspent box in chained transactions', async () => {
      const initialBoxes: ErgoBox[] = [createMockErgoBox('boxA', 'block-0')];
      setBoxes([...initialBoxes]);
      vi.spyOn(boxHandler, 'generateTracker').mockReturnValue(() => true);

      const box1 = createMockErgoBox('b1');
      const box2 = createMockErgoBox('b2');
      const box3 = createMockErgoBox('b3');

      const txs: Transaction[] = [
        { id: 'tx1', inputs: [], outputs: [box1], dataInputs: [] },
        { id: 'tx2', inputs: [box1], outputs: [box2], dataInputs: [] },
        { id: 'tx3', inputs: [box2], outputs: [box3], dataInputs: [] },
      ];
      const before = getBoxes()?.map((b) => b.boxId) ?? [];

      const { ctx, runHooks } = await createContext();
      await boxExtractor.processTransactions(txs, mockBlock, ctx);
      await runHooks();
      const after = getBoxes()?.map((b) => b.boxId) ?? [];
      expect(after.slice(0, -1)).toEqual(before);
      expect(after.at(-1)).toBe('b3');
    });

    /**
     * @target processTransactions should remove oldest box when max capacity reached
     *
     * @scenario
     * - Fill the list with 10 boxes
     * - Add one more transaction creating a new box
     *
     * @expected
     * - Removes the oldest box when max capacity is reached
     * - Appends the new unspent box at the end of the list
     * - Keeps total length equal to MAX_BOX_LENGTH
     * - Preserves the order of existing boxes except the removed first one
     */
    it('should remove oldest box when max capacity reached', async () => {
      const filledBoxes: ErgoBox[] = Array.from({
        length: MAX_BOX_LENGTH,
      }).map((_, i) => createMockErgoBox(`box${i}`, `block-${i}`));
      setBoxes(filledBoxes);
      vi.spyOn(boxHandler, 'generateTracker').mockReturnValue(() => true);
      const before = getBoxes().map((b) => b.boxId);
      const newSpentBox = createMockErgoBox('newSpentBox');
      const newUnSpentBox = createMockErgoBox('newUnspentBox');
      const txs: Transaction[] = [
        {
          id: 'txX',
          inputs: [newSpentBox],
          outputs: [newUnSpentBox],
          dataInputs: [],
        },
      ];
      const { ctx, runHooks } = await createContext();
      const result = await boxExtractor.processTransactions(
        txs,
        mockBlock,
        ctx,
      );
      expect(result).toBe(true);
      await runHooks();
      const after = getBoxes().map((b) => b.boxId);
      expect(after).not.toContain(before.at(0));
      expect(after.at(-1)).toBe('newUnspentBox');
      expect(after).toHaveLength(MAX_BOX_LENGTH);
      expect(after.slice(0, -1)).toEqual(before.slice(1));
    });

    /**
     * @target processTransactions should use the prepared box when no boxes exist
     *
     * @scenario
     * - No box is stored
     * - Call processTransactions with a prepared box and an empty list of transactions
     *
     * @expected
     * - The prepared box is tracked after the commit
     * - The network is not called
     */
    it('should use the prepared box when no boxes exist', async () => {
      const getBoxSpy = vi.spyOn(boxExtractor['network'], 'getBox');
      const { ctx, runHooks } = await createContext(createMockErgoBox('b1'));

      const result = await boxExtractor.processTransactions([], mockBlock, ctx);
      await runHooks();

      expect(result).toBe(true);
      expect(getBoxes()).toEqual([createMockErgoBox('b1')]);
      expect(getBoxSpy).not.toHaveBeenCalled();
    });

    /**
     * @target processTransactions should not change the boxes before the commit
     *
     * @scenario
     * - One box is stored
     * - Process a transaction creating a new tracked box, without running the hooks
     *
     * @expected
     * - The boxes remain unchanged
     */
    it('should not change the boxes before the commit', async () => {
      setBoxes([createMockErgoBox('b1')]);
      vi.spyOn(boxHandler, 'generateTracker').mockReturnValue(() => true);
      const { ctx } = await createContext();

      const result = await boxExtractor.processTransactions(
        [
          {
            id: 'tx1',
            inputs: [],
            outputs: [createMockErgoBox('b2')],
            dataInputs: [],
          },
        ],
        mockBlock,
        ctx,
      );

      expect(result).toBe(true);
      expect(getBoxes()).toEqual([createMockErgoBox('b1')]);
    });
  });

  describe('prepareBlock', () => {
    /**
     * @target prepareBlock should return box of the network when no boxes exist
     *
     * @scenario
     * - No box is stored
     * - Mock getBox of the network
     * - Call prepareBlock
     *
     * @expected
     * - The network is called once and its box is returned
     * - The boxes remain unchanged
     */
    it('should return box of the network when no boxes exist', async () => {
      const box = createMockErgoBox('b1');
      const getBoxSpy = vi
        .spyOn(boxExtractor['network'], 'getBox')
        .mockResolvedValue(box);

      expect(await boxExtractor.prepareBlock()).toEqual(box);
      expect(getBoxSpy).toHaveBeenCalledTimes(1);
      expect(getBoxes()).toEqual([]);
    });

    /**
     * @target prepareBlock should not call the network when boxes exist
     *
     * @scenario
     * - One box is stored
     * - Call prepareBlock
     *
     * @expected
     * - The network is not called and undefined is returned
     */
    it('should not call the network when boxes exist', async () => {
      setBoxes([createMockErgoBox('b1')]);
      const getBoxSpy = vi.spyOn(boxExtractor['network'], 'getBox');

      expect(await boxExtractor.prepareBlock()).toBeUndefined();
      expect(getBoxSpy).not.toHaveBeenCalled();
    });
  });

  describe('forkBlock', () => {
    /**
     * @target forkBlock should not change boxes when forked block has no matching boxes
     *
     * @scenario
     * - Boxes exist with unrelated hashes
     * - forkBlock called with unknown hash
     *
     * @expected
     * - No boxes are removed
     */
    it('should not change boxes when forked block has no matching boxes', async () => {
      const boxes: ErgoBox[] = [createMockErgoBox('b1', 'H1')];
      setBoxes(boxes);

      const { ctx, runHooks } = await createContext();
      await boxExtractor.forkBlock('UNKNOWN_HASH', ctx);
      await runHooks();
      const after = getBoxes().map((b) => b.boxId);
      expect(after).toHaveLength(1);
      expect(after.at(0)).toBe('b1');
    });

    /**
     * @target forkBlock should remove boxes from forked block
     * @scenario
     * - Two boxes with hashes H1 and H2 exist
     * - forkBlock is called with H2
     * @expected
     * - Box with H2 is removed
     * - Only box with H1 remains
     */
    it('should remove boxes from forked block', async () => {
      const boxes: ErgoBox[] = [
        createMockErgoBox('b1', 'H1'),
        createMockErgoBox('b2', 'H2'),
      ];
      setBoxes(boxes);

      const { ctx, runHooks } = await createContext();
      await boxExtractor.forkBlock('H2', ctx);
      await runHooks();

      expect(getBoxes()).toHaveLength(1);
      expect(getBoxes()[0].boxId).toBe('b1');
    });

    /**
     * @target forkBlock should not change the boxes before the commit
     *
     * @scenario
     * - One box is stored
     * - Fork its block, without running the hooks
     *
     * @expected
     * - The boxes remain unchanged
     */
    it('should not change the boxes before the commit', async () => {
      setBoxes([createMockErgoBox('b1', 'H1')]);
      const { ctx } = await createContext();
      await boxExtractor.forkBlock('H1', ctx);
      expect(getBoxes()).toEqual([createMockErgoBox('b1', 'H1')]);
    });
  });

  describe('getRecentBoxes', () => {
    /**
     * @target getRecentBoxes should return undefined when boxes list is empty
     * @scenario
     * - Call getRecentBox
     *
     * @expected
     * - getRecentBoxes must return undefined
     */
    it('should return undefined when boxes list is empty', () => {
      setBoxes([]);
      const result = boxExtractor.getRecentBox();
      expect(result).toBeUndefined();
    });

    /**
     * @target getRecentBoxes should return the latest box when boxes exist
     *
     * @scenario
     * - Two boxes exist in the list
     * - recently added one is returned.
     *
     * @expected
     * - Returns the last box in the array
     */
    it('should return the latest box when boxes exist', () => {
      const boxList: ErgoBox[] = [
        createMockErgoBox('b1', 'H1'),
        createMockErgoBox('b2', 'H2'),
      ];
      setBoxes(boxList);
      const result = boxExtractor.getRecentBox();
      expect(result?.boxId).toBe('b2');
    });
  });
});
