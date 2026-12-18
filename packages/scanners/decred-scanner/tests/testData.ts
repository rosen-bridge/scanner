import {
  DecredBlockHeader,
  DecredDcrdataBlockTxs,
  DecredDcrdataTransaction,
  DecredRpcTransaction,
  DecredRpcVerboseBlock,
} from '../lib';

export const hash99 = '00'.repeat(31) + '99';
export const hash100 = '00'.repeat(31) + 'a0';
export const hash101Approve = '00'.repeat(31) + 'a1';
export const hash101Disapprove = '00'.repeat(31) + 'b1';
export const hash101Orphan = '00'.repeat(31) + 'c1';

export const coinbaseTxId = '11'.repeat(32);
export const regularTxId = '22'.repeat(32);
export const stakeTxId = '33'.repeat(32);
export const prevTxId = '44'.repeat(32);

export const coinbaseRpcTx: DecredRpcTransaction = {
  txid: coinbaseTxId,
  version: 1,
  locktime: 0,
  expiry: 0,
  vin: [{ coinbase: '04640000', sequence: 0xffffffff }],
  vout: [
    {
      value: 1.5,
      n: 0,
      version: 0,
      scriptPubKey: {
        hex: '76a9144b4cf1e999b585d811a77846f8fda6d3f643b0a288ac',
        type: 'pubkeyhash',
      },
    },
  ],
};

export const regularRpcTx: DecredRpcTransaction = {
  txid: regularTxId,
  version: 1,
  locktime: 0,
  expiry: 0,
  vin: [{ txid: prevTxId, vout: 0, tree: 0, sequence: 0xffffffff }],
  vout: [
    {
      value: 0,
      n: 0,
      version: 0,
      scriptPubKey: {
        hex: '6a3300000000000098968000000000009896802103f999da8e6e42660e4464d17d29e63bc006734a6710a24eb489b466323d3a9339',
        type: 'nulldata',
      },
    },
    {
      value: 0.1,
      n: 1,
      version: 0,
      scriptPubKey: {
        hex: '76a9144b4cf1e999b585d811a77846f8fda6d3f643b0a288ac',
        type: 'pubkeyhash',
      },
    },
  ],
};

export const stakeRpcTx: DecredRpcTransaction = {
  txid: stakeTxId,
  version: 1,
  locktime: 0,
  expiry: 0,
  vin: [{ stakebase: '0000', sequence: 0xffffffff }],
  vout: [
    {
      value: 0,
      n: 0,
      version: 0,
      scriptPubKey: {
        hex: '6a24000000000000000000000000000000000000000000000000000000000000000064000000',
        type: 'nulldata',
      },
    },
  ],
};

export const regularDcrdataTx: DecredDcrdataTransaction = {
  ...regularRpcTx,
  tree: 0,
  type: 'regular',
  confirmations: 3,
  block: {
    blockhash: hash100,
    blockheight: 100,
    blockindex: 1,
    time: 1700000000,
    blocktime: 1700000000,
  },
};

export const header100: DecredBlockHeader = {
  hash: hash100,
  confirmations: 3,
  votebits: 0x0001,
  height: 100,
  time: 1700000000,
  previousblockhash: hash99,
  nextblockhash: hash101Approve,
};

export const header101Approve: DecredBlockHeader = {
  hash: hash101Approve,
  confirmations: 2,
  votebits: 0x0001,
  height: 101,
  time: 1700000300,
  previousblockhash: hash100,
};

export const header101ApproveWithAgenda: DecredBlockHeader = {
  ...header101Approve,
  votebits: 0x0005,
};

export const header101Disapprove: DecredBlockHeader = {
  hash: hash101Disapprove,
  confirmations: 2,
  votebits: 0x0000,
  height: 101,
  time: 1700000310,
  previousblockhash: hash100,
};

export const header101DisapproveWithAgenda: DecredBlockHeader = {
  ...header101Disapprove,
  votebits: 0x0004,
};

export const header101Orphan: DecredBlockHeader = {
  hash: hash101Orphan,
  confirmations: -1,
  votebits: 0x0001,
  height: 101,
  time: 1700000305,
  previousblockhash: hash100,
};

export const verboseBlock100: DecredRpcVerboseBlock = {
  hash: hash100,
  confirmations: 3,
  height: 100,
  votebits: 0x0001,
  time: 1700000000,
  previousblockhash: hash99,
  nextblockhash: hash101Approve,
  rawtx: [coinbaseRpcTx, regularRpcTx],
  rawstx: [stakeRpcTx],
};

export const dcrdataBlock100Txs: DecredDcrdataBlockTxs = {
  tx: [coinbaseTxId, regularTxId],
  stx: [stakeTxId],
};
