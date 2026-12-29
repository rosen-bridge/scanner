import { BlockTransactionContext } from '@rosen-bridge/abstract-extractor';
import { DataSource } from '@rosen-bridge/extended-typeorm';
import { OutputBox } from '@rosen-bridge/scanner-interfaces';

import { ErgoBox } from '../lib';

export const createMockBox = (boxId: string, value = 100n): OutputBox => ({
  boxId,
  value,
  ergoTree: 'mockTree',
  creationHeight: 0,
  assets: [],
  additionalRegisters: {},
  transactionId: 'tx-' + boxId,
  index: 0,
});

export const createMockErgoBox = (
  boxId: string,
  blockId: string = 'block-1',
): ErgoBox => ({
  boxId,
  value: 1n,
  ergoTree: 'mockTree',
  creationHeight: 0,
  assets: [],
  additionalRegisters: {},
  transactionId: 'tx-' + boxId,
  index: 0,
  blockId: blockId,
});

/**
 * creates a block transaction context, backed by an in-memory database. after
 * commit hooks are collected, to be run by `runHooks`
 */
export const createContext = async (prepared?: unknown) => {
  const dataSource = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [],
  }).initialize();
  const hooks: Array<() => void | Promise<void>> = [];
  const ctx: BlockTransactionContext = {
    manager: dataSource.manager,
    afterCommit: (fn) => {
      hooks.push(fn);
    },
    prepared,
  };
  const runHooks = async () => {
    for (const hook of hooks) await hook();
  };
  return { ctx, runHooks };
};
