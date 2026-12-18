import { GeneralScanner, ScannerConfig } from '@rosen-bridge/abstract-scanner';

import { DecredDcrdataTransaction } from '../types';

export class DecredDcrdataScanner extends GeneralScanner<DecredDcrdataTransaction> {
  constructor(config: ScannerConfig<DecredDcrdataTransaction>) {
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
