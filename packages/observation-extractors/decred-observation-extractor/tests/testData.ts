import {
  migrations as observationMigrations,
  ObservationEntity,
} from '@rosen-bridge/abstract-observation-extractor';
import {
  BlockEntity,
  ExtractorStatusEntity,
  migrations as scannerMigrations,
} from '@rosen-bridge/abstract-scanner';
import {
  DecredDcrdataTransaction,
  DecredRpcTransaction,
} from '@rosen-bridge/decred-scanner';
import { DataSource } from '@rosen-bridge/extended-typeorm';
import { BlockInfo } from '@rosen-bridge/scanner-interfaces';
import { RosenTokens } from '@rosen-bridge/tokens';

export const lockAddress = 'DsXq4M3jwnjrRtpnaCrVjqcxyGZKgdmv4Yf';
export const lockScriptPubKey =
  '76a9144b4cf1e999b585d811a77846f8fda6d3f643b0a288ac';
export const ergoOpReturnScript =
  '6a3300000000000098968000000000009896802103f999da8e6e42660e4464d17d29e63bc006734a6710a24eb489b466323d3a9339';

export const votingBlock: BlockInfo = {
  hash: '00'.repeat(31) + 'a1',
  height: 100,
};

export const tokens: RosenTokens = [
  {
    decred: {
      tokenId: 'dcr',
      name: 'dcr',
      decimals: 8,
      type: 'native',
      residency: 'native',
      extra: {},
    },
    ergo: {
      tokenId:
        'aa11223344556677889900aabbccddeeff00112233445566778899aabbccddee',
      name: 'rsDCR',
      decimals: 8,
      type: 'EIP-004',
      residency: 'wrapped',
      extra: {},
    },
  },
];

export const validRpcTx: DecredRpcTransaction = {
  txid: '835b8bfb12b7e9b9d3d946458e38c628a2df8ba8059ac9c664360836157b994e',
  version: 1,
  locktime: 0,
  expiry: 0,
  vin: [
    {
      txid: '7f1a2e3d4c5b6a9e8f7d6c5b4a3e2d1c9b8a7f6e5d4c3b2a1f0e9d8c7b6a5f40',
      vout: 0,
      tree: 0,
      sequence: 0xffffffff,
    },
  ],
  vout: [
    {
      value: 0,
      n: 0,
      version: 0,
      scriptPubKey: {
        hex: ergoOpReturnScript,
        type: 'nulldata',
      },
    },
    {
      value: 0.1,
      n: 1,
      version: 0,
      scriptPubKey: {
        hex: lockScriptPubKey,
        type: 'pubkeyhash',
      },
    },
  ],
};

export const badScriptVersionRpcTx: DecredRpcTransaction = {
  ...validRpcTx,
  txid: '935b8bfb12b7e9b9d3d946458e38c628a2df8ba8059ac9c664360836157b994f',
  vout: [validRpcTx.vout[0], { ...validRpcTx.vout[1], version: 1 }],
};

export const validDcrdataTx: DecredDcrdataTransaction = {
  ...validRpcTx,
  tree: 0,
  type: 'regular',
};

export const stakeTreeDcrdataTx: DecredDcrdataTransaction = {
  ...validRpcTx,
  txid: 'a35b8bfb12b7e9b9d3d946458e38c628a2df8ba8059ac9c664360836157b9950',
  tree: 1,
  type: 'ticket',
};

export const badScriptVersionDcrdataTx: DecredDcrdataTransaction = {
  ...badScriptVersionRpcTx,
  tree: 0,
  type: 'regular',
};

export const createDatabase = async (): Promise<DataSource> => {
  const dataSource = new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [BlockEntity, ExtractorStatusEntity, ObservationEntity],
    migrations: [...observationMigrations.sqlite, ...scannerMigrations.sqlite],
    synchronize: false,
    logging: false,
  });
  await dataSource.initialize();
  await dataSource.runMigrations();
  return dataSource;
};
