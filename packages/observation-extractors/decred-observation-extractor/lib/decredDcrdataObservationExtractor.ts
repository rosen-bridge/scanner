import { AbstractLogger } from '@rosen-bridge/abstract-logger';
import { AbstractObservationExtractor } from '@rosen-bridge/abstract-observation-extractor';
import { DecredDcrdataTransaction } from '@rosen-bridge/decred-scanner';
import { DataSource } from '@rosen-bridge/extended-typeorm';
import { DecredDcrdataRosenExtractor } from '@rosen-bridge/rosen-extractor';
import { TokenMap } from '@rosen-bridge/tokens';

export class DecredDcrdataObservationExtractor extends AbstractObservationExtractor<DecredDcrdataTransaction> {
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
      new DecredDcrdataRosenExtractor(
        lockAddress,
        tokens,
        logger?.child('decredDcrdataRosenExtractor'),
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
  getTxId = (tx: DecredDcrdataTransaction) => tx.txid;
}
