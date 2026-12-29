import { CallbackType } from '../../lib';
import { TestErgoBoxAction } from '../database/actions/abstractErgoBoxAction.mock';
import { block } from '../testData';
import { createContext, createDatabase, TestBoxEntity } from '../testUtils';
import { MockedErgoExtractor } from './abstractErgoExtractor.mock';

describe('AbstractErgoExtractor', () => {
  describe('forkBlock', () => {
    /**
     * @target forkBlock should remove all data extracted from the specified block
     * @dependencies
     * - database
     * @scenario
     * - insert a box created in the block and a box spent in it
     * - hook callbacks for delete and update
     * - run test (call `forkBlock`)
     * - run the after commit hooks
     * @expected
     * - the created box should be removed and the spent one should be unspent
     * - no callback should be called before running the hooks
     * - `DELETE` callback should be called for the created box
     * - `UPDATE` callback should be called for the spent box
     */
    it('should remove all data extracted from the specified block', async () => {
      const dataSource = await createDatabase(true);
      const repository = dataSource.getRepository(TestBoxEntity);
      const extractor = new MockedErgoExtractor();
      extractor.actions = new TestErgoBoxAction(dataSource);
      const box = {
        extractor: extractor.getId(),
        serialized: 'serialized',
        height: 1,
      };
      await repository.insert([
        { ...box, identifier: 'box1', block: block.hash },
        {
          ...box,
          identifier: 'box2',
          block: 'other-block',
          spendBlock: block.hash,
        },
      ]);
      const deleteCallback = vitest.fn();
      const updateCallback = vitest.fn();
      await extractor.hook(CallbackType.Delete, deleteCallback);
      await extractor.hook(CallbackType.Update, updateCallback);
      const { ctx, runHooks } = createContext(dataSource.manager);

      await extractor.forkBlock(block.hash, ctx);

      const rows = await repository.find();
      expect(rows.map((row) => [row.identifier, row.spendBlock])).toEqual([
        ['box2', null],
      ]);
      expect(deleteCallback).not.toBeCalled();
      expect(updateCallback).not.toBeCalled();

      await runHooks();
      expect(deleteCallback).toHaveBeenCalledExactlyOnceWith([
        { identifier: 'box1', serialized: 'serialized' },
      ]);
      expect(updateCallback).toHaveBeenCalledExactlyOnceWith([
        { identifier: 'box2' },
      ]);
    });
  });

  describe('hook', () => {
    /**
     * @target hook should hook a new callback on insert with the new id
     * @dependencies
     * @scenario
     * - mock extractor
     * - mock a callback for insert
     * - run test (call `hook`)
     * @expected
     * - hook the callback with the specified id
     * - return true
     */
    it('should hook a new callback on insert with the new id', async () => {
      const extractor = new MockedErgoExtractor();
      const insertCallback = vitest.fn();
      const id = await extractor.hook(CallbackType.Insert, insertCallback);
      expect(extractor['callbacks'][CallbackType.Insert]).toEqual(
        new Map().set(id, insertCallback),
      );
    });
  });

  describe('unhook', () => {
    /**
     * @target unhook should unhook the callback on insert with the specified id
     * @dependencies
     * @scenario
     * - mock extractor
     * - mock a callback for insert
     * - hook the callback
     * - run test (call `unhook`)
     * @expected
     * - unhook the callback with the specified id
     * - return true
     */
    it('should unhook the callback on insert with the specified id', async () => {
      const extractor = new MockedErgoExtractor();
      const insertCallback = vitest.fn();
      const id = await extractor.hook(CallbackType.Insert, insertCallback);
      const result = await extractor.unhook(CallbackType.Insert, id);
      expect(result).toBeTruthy();
      expect(extractor['callbacks'][CallbackType.Insert].get(id)).toEqual(
        undefined,
      );
    });

    /**
     * @target unhook should not unhook callbacks with the same id on other types
     * @dependencies
     * @scenario
     * - mock extractor
     * - mock two callbacks for insert
     * - hook the first callback
     * - run test (call `unhook` with the same id for second callback)
     * @expected
     * - not to change hooked callbacks when the callback with the id
     * doesn't exists on the specified type
     * - return false
     */
    it('should not unhook callbacks with the same id on other types', async () => {
      const extractor = new MockedErgoExtractor();
      const insertCallback = vitest.fn();
      const id = await extractor.hook(CallbackType.Insert, insertCallback);
      const result = await extractor.unhook(CallbackType.Update, id);
      expect(result).toBeFalsy();
      expect(extractor['callbacks'][CallbackType.Insert].get(id)).toEqual(
        insertCallback,
      );
      expect(extractor['callbacks'][CallbackType.Update].get(id)).toEqual(
        undefined,
      );
    });
  });

  describe('triggerCallbacks', () => {
    /**
     * @target triggerCallbacks should trigger all callbacks hooked on a type
     * @dependencies
     * @scenario
     * - mock extractor
     * - mock a callback for insert
     * - hook the callback
     * - run test (call `triggerCallbacks` for insert type)
     * @expected
     * - trigger all callbacks with the specified id
     */
    it('should trigger all callbacks hooked on a type', async () => {
      const extractor = new MockedErgoExtractor();
      const insertCallback = vitest.fn();
      await extractor.hook(CallbackType.Insert, insertCallback);
      const insertedData = [{ identifier: 'boxId', serialized: 'serialized' }];
      await extractor['triggerCallbacks'](CallbackType.Insert, insertedData);
      expect(insertCallback).toBeCalledWith(insertedData);
    });
  });
});
