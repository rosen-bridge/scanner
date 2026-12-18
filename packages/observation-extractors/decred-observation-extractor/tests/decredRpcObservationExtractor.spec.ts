import { describe, it, expect, beforeAll, beforeEach } from 'vitest';

import { DummyLogger } from '@rosen-bridge/abstract-logger';
import { ObservationEntity } from '@rosen-bridge/abstract-observation-extractor';
import { chainDecoders, chainValidators } from '@rosen-bridge/address-codec';
import { AddressManager } from '@rosen-bridge/address-manager';
import { DataSource } from '@rosen-bridge/extended-typeorm';
import { TokenMap } from '@rosen-bridge/tokens';

import { DecredRpcObservationExtractor } from '../lib';
import * as testData from './testData';

describe('DecredRpcObservationExtractor', () => {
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
   * @target `DecredRpcObservationExtractor.processTransactions` should persist valid observations and ignore non-zero script versions
   * @dependencies
   * - in-memory SQLite DataSource
   * - DecredRpcRosenExtractor
   * @scenario
   * - process one valid Decred RPC lock tx and one tx with scriptVersion=1 on the lock output
   * @expected
   * - stores exactly one ObservationEntity with fromChain='decred', block=votingBlock.hash, height=100
   */
  it('should persist valid Decred RPC observations and ignore non-zero script versions', async () => {
    const extractor = new DecredRpcObservationExtractor(
      testData.lockAddress,
      dataSource,
      tokenMap,
    );

    const processed = await extractor.processTransactions(
      [testData.validRpcTx, testData.badScriptVersionRpcTx],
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
      sourceTxId: testData.validRpcTx.txid,
      block: testData.votingBlock.hash,
      height: testData.votingBlock.height,
      amount: '10000000',
      sourceChainTokenId: 'dcr',
    });
  });

  /**
   * @target `DecredRpcObservationExtractor.forkBlock` should delete observations belonging to a forked voting block
   * @dependencies
   * - in-memory SQLite DataSource
   * @scenario
   * - persist a valid observation under votingBlock.hash
   * - invoke forkBlock(votingBlock.hash)
   * @expected
   * - removes all observations recorded under the replaced voting block
   */
  it('should remove observations on forkBlock', async () => {
    const extractor = new DecredRpcObservationExtractor(
      testData.lockAddress,
      dataSource,
      tokenMap,
    );

    await extractor.processTransactions(
      [testData.validRpcTx],
      testData.votingBlock,
    );
    expect(await dataSource.getRepository(ObservationEntity).count()).toBe(1);

    await extractor.forkBlock(testData.votingBlock.hash);
    expect(await dataSource.getRepository(ObservationEntity).count()).toBe(0);
  });
});
