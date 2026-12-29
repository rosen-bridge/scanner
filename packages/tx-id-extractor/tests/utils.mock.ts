import { DataSource, EntityManager } from '@rosen-bridge/extended-typeorm';

import { TxIdEntity } from '../lib';
import { migrations } from '../lib';

const createDatabase = async (): Promise<DataSource> => {
  return new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [TxIdEntity],
    migrations: migrations.sqlite,
    synchronize: false,
    logging: false,
  })
    .initialize()
    .then(async (dataSource) => {
      await dataSource.runMigrations();
      return dataSource;
    });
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

export { createDatabase };
