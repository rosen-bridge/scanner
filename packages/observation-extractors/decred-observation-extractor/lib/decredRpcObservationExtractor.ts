import { AbstractLogger } from '@rosen-bridge/abstract-logger';
import { AbstractObservationExtractor } from '@rosen-bridge/abstract-observation-extractor';
import { DecredRpcTransaction } from '@rosen-bridge/decred-scanner';
import { DataSource } from '@rosen-bridge/extended-typeorm';
import { DecredRpcRosenExtractor } from '@rosen-bridge/rosen-extractor';
import { TokenMap } from '@rosen-bridge/tokens';

export class DecredRpcObservationExtractor extends AbstractObservationExtractor<DecredRpcTransaction> {
  readonly FROM_CHAIN = 'decred';

  constructor(
    lockAddress: string,
    dataSource: DataSource,
    tokens: TokenMap,
    logger?: AbstractLogger,
    storeRawData = true,
  ) {
    super(
      dataSource,
      tokens,
      new DecredRpcRosenExtractor(
        lockAddress,
        tokens,
        logger?.child('decredRpcRosenExtractor'),
        storeRawData,
      ),
      logger,
    );
  }

  /**
   * gets Id for current extractor
   */
  getId = () => 'decred-observation-extractor';

  /**
   * gets transaction id from TransactionType
   */
  getTxId = (tx: DecredRpcTransaction) => tx.txid;
}
