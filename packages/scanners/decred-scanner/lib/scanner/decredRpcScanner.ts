import { GeneralScanner, ScannerConfig } from '@rosen-bridge/abstract-scanner';

import { DecredRpcTransaction } from '../types';

export class DecredRpcScanner extends GeneralScanner<DecredRpcTransaction> {
  constructor(config: ScannerConfig<DecredRpcTransaction>) {
    super(
      'decred',
      config.dataSource,
      config.initialHeight,
      config.network,
      config.blockRetrieveGap,
      config.blockCleanupConfig,
      config.logger,
      config.suffix,
      config.heightGap,
    );
  }
}
