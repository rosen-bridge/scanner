import { describe, it, expect, beforeAll, beforeEach } from 'vitest';

import { DummyLogger } from '@rosen-bridge/abstract-logger';
import { ObservationEntity } from '@rosen-bridge/abstract-observation-extractor';
import { chainDecoders, chainValidators } from '@rosen-bridge/address-codec';
import { AddressManager } from '@rosen-bridge/address-manager';
import { DataSource } from '@rosen-bridge/extended-typeorm';
import { TokenMap } from '@rosen-bridge/tokens';

import { DecredDcrdataObservationExtractor } from '../lib';
import * as testData from './testData';

describe('DecredDcrdataObservationExtractor', () => {
  let dataSource: DataSource;
  let tokenMap: TokenMap;

  beforeAll(async () => {
    AddressManager.init(chainValidators, chainDecoders, new DummyLogger());
    tokenMap = new TokenMap();
    await tokenMap.updateConfigByJson(testData.tokens);
  });

  beforeEach(async () => {
    dataSource = await testData.createDatabase();
  });

  /**
   * @target `DecredDcrdataObservationExtractor.processTransactions` should persist valid regular-tree observations and ignore stake-tree or non-zero scriptVersion txs
   * @dependencies
   * - in-memory SQLite DataSource
   * - DecredDcrdataRosenExtractor
   * @scenario
   * - process a valid regular-tree dcrdata tx alongside a tree=1 stake tx and a version=1 output tx
   * @expected
   * - persists only the valid regular-tree observation
   */
  it('should persist valid dcrdata observations and ignore stake-tree and non-zero scriptVersion txs', async () => {
    const extractor = new DecredDcrdataObservationExtractor(
      testData.lockAddress,
      dataSource,
      tokenMap,
    );

    const processed = await extractor.processTransactions(
      [
        testData.validDcrdataTx,
        testData.stakeTreeDcrdataTx,
        testData.badScriptVersionDcrdataTx,
      ],
      testData.votingBlock,
    );
    expect(processed).toBe(true);

    const observations = await dataSource
      .getRepository(ObservationEntity)
      .find();
    expect(observations).toHaveLength(1);
    expect(observations[0]).toMatchObject({
      fromChain: 'decred',
      toChain: 'ergo',
      sourceTxId: testData.validDcrdataTx.txid,
      block: testData.votingBlock.hash,
      height: testData.votingBlock.height,
      amount: '10000000',
      sourceChainTokenId: 'dcr',
    });
  });

  /**
   * @target `DecredDcrdataObservationExtractor.forkBlock` should delete observations belonging to a forked voting block
   * @dependencies
   * - in-memory SQLite DataSource
   * @scenario
   * - persist a valid observation under votingBlock.hash
   * - invoke forkBlock(votingBlock.hash)
   * @expected
   * - deletes the observation from SQLite
   */
  it('should remove observations on forkBlock', async () => {
    const extractor = new DecredDcrdataObservationExtractor(
      testData.lockAddress,
      dataSource,
      tokenMap,
    );

    await extractor.processTransactions(
      [testData.validDcrdataTx],
      testData.votingBlock,
    );
    expect(await dataSource.getRepository(ObservationEntity).count()).toBe(1);

    await extractor.forkBlock(testData.votingBlock.hash);
    expect(await dataSource.getRepository(ObservationEntity).count()).toBe(0);
  });
});
