export interface DecredRpcScriptPubKey {
  asm?: string;
  hex: string;
  reqSigs?: number;
  type?: string;
  addresses?: Array<string>;
  version?: number;
}

export interface DecredRpcTxInput {
  coinbase?: string;
  stakebase?: string;
  treasurybase?: boolean;
  treasuryspend?: string;
  txid?: string;
  vout?: number;
  tree?: number;
  sequence: number;
  amountin?: number;
  blockheight?: number;
  blockindex?: number;
  scriptSig?: {
    asm: string;
    hex: string;
  };
}

export interface DecredRpcTxOutput {
  value: number;
  n: number;
  version: number;
  scriptPubKey: DecredRpcScriptPubKey;
}

export interface DecredRpcTransaction {
  hex?: string;
  txid: string;
  version: number;
  locktime: number;
  expiry: number;
  vin: Array<DecredRpcTxInput>;
  vout: Array<DecredRpcTxOutput>;
  blockhash?: string;
  blockheight?: number;
  blockindex?: number;
  confirmations?: number;
  time?: number;
  blocktime?: number;
}

export interface DecredDcrdataBlockId {
  blockhash: string;
  blockheight: number;
  blockindex: number;
  time: number;
  blocktime: number;
}

export interface DecredDcrdataTransaction {
  txid: string;
  size?: number;
  version: number;
  locktime: number;
  expiry: number;
  vin: Array<DecredRpcTxInput>;
  vout: Array<DecredRpcTxOutput>;
  tree: number;
  type?: string;
  confirmations?: number;
  block?: DecredDcrdataBlockId;
}

export interface DecredBlockHeader {
  hash: string;
  confirmations: number;
  votebits: number;
  height: number;
  time: number;
  previousblockhash?: string;
  nextblockhash?: string;
}

export interface DecredRpcVerboseBlock {
  hash: string;
  confirmations: number;
  height: number;
  votebits: number;
  time: number;
  previousblockhash?: string;
  nextblockhash?: string;
  rawtx?: Array<DecredRpcTransaction>;
  rawstx?: Array<DecredRpcTransaction>;
}

export interface DecredDcrdataBlockTxs {
  tx: Array<string>;
  stx?: Array<string>;
}

export interface JsonRpcError {
  code: number;
  message: string;
}

export interface JsonRpcResult<T> {
  id: string;
  result?: T;
  error?: JsonRpcError | null;
}

export interface DecredRpcAuth {
  username: string;
  password: string;
}
