import {
  DataSource,
  Entity,
  EntityManager,
} from '@rosen-bridge/extended-typeorm';

import {
  AbstractErgoBoxEntity,
  AbstractErgoEntity,
  BlockTransactionContext,
} from '../lib';

@Entity('test_entity')
export class TestEntity extends AbstractErgoEntity {}

@Entity('test_box_entity')
export class TestBoxEntity extends AbstractErgoBoxEntity {}

/**
 * generates a dataSource with in memory database for testing
 */
export const createDatabase = async (
  boxEntity = false,
): Promise<DataSource> => {
  const dataSource = new DataSource({
    type: 'sqlite',
    database: `:memory:`,
    entities: [boxEntity ? TestBoxEntity : TestEntity],
    migrations: [],
    synchronize: true,
    logging: false,
  });
  await dataSource.initialize();
  await dataSource.runMigrations();
  return dataSource;
};

/**
 * creates a block transaction context using the manager. after commit hooks are
 * collected, to be run by `runHooks`
 */
export const createContext = (manager: EntityManager, prepared?: unknown) => {
  const hooks: Array<() => void | Promise<void>> = [];
  const ctx: BlockTransactionContext = {
    manager,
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

/**
 * runs the function in a transaction and rolls it back
 */
export const runAndRollback = async (
  dataSource: DataSource,
  fn: (manager: EntityManager) => Promise<unknown>,
) => {
  const runner = dataSource.createQueryRunner();
  await runner.startTransaction();
  try {
    await fn(runner.manager);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
};
