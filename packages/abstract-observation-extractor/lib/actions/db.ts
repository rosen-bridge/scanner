import { AbstractLogger, DummyLogger } from '@rosen-bridge/abstract-logger';
import {
  DataSource,
  EntityManager,
  In,
  Repository,
  SelectQueryBuilder,
} from '@rosen-bridge/extended-typeorm';
import { BlockInfo } from '@rosen-bridge/scanner-interfaces';

import { ObservationEntity } from '../entities/observationEntity';
import { ExtractedObservation } from '../interfaces/extractedObservation';

export class ObservationEntityAction {
  readonly logger: AbstractLogger;
  private readonly observationRepository: Repository<ObservationEntity>;

  constructor(dataSource: DataSource, logger?: AbstractLogger) {
    this.observationRepository = dataSource.getRepository(ObservationEntity);
    this.logger = logger ? logger : new DummyLogger();
  }

  /**
   * It stores list of observations in the dataSource with block id
   * new observations are inserted and the ones already stored are updated
   * in case of any problem, the error is thrown to roll back the transaction
   * @param observations
   * @param block
   * @param extractor
   * @param manager entity manager of the block transaction
   * @returns true if the observations are stored successfully
   */
  storeObservations = async (
    observations: Array<ExtractedObservation>,
    block: BlockInfo,
    extractor: string,
    manager: EntityManager,
  ): Promise<boolean> => {
    if (observations.length === 0) return true;
    const repository = manager.getRepository(ObservationEntity);
    const savedObservations = await repository.findBy({
      requestId: In(observations.map((item) => item.requestId)),
      extractor: extractor,
    });
    for (const observation of observations) {
      const saved = savedObservations.some((entity) => {
        return entity.requestId === observation.requestId;
      });
      const entity = {
        block: block.hash,
        height: block.height,
        bridgeFee: observation.bridgeFee,
        amount: observation.amount,
        fromAddress: observation.fromAddress,
        fromChain: observation.fromChain,
        networkFee: observation.networkFee,
        requestId: observation.requestId,
        sourceBlockId: observation.sourceBlockId,
        sourceTxId: observation.sourceTxId,
        toChain: observation.toChain,
        sourceChainTokenId: observation.sourceChainTokenId,
        targetChainTokenId: observation.targetChainTokenId,
        toAddress: observation.toAddress,
        extractor: extractor,
        rawData: observation.rawData,
      };
      if (!saved) {
        this.logger.info(
          `Storing observation for event ${observation.requestId} in blockHeight ${block.height} and extractor ${extractor}`,
        );
        await repository.insert(entity);
      } else {
        this.logger.info(
          `Updating observation for event ${observation.requestId} in blockHeight ${block.height} and extractor ${extractor}`,
        );
        await repository.update(
          {
            requestId: observation.requestId,
            extractor: extractor,
          },
          entity,
        );
      }
      this.logger.debug(`Entity ${JSON.stringify(entity)}`);
    }
    return true;
  };

  /**
   * remove all observations of a block
   * @param block
   * @param extractor
   * @param manager entity manager of the block transaction
   */
  deleteBlockObservation = async (
    block: string,
    extractor: string,
    manager: EntityManager,
  ) => {
    this.logger.info(
      `Deleting observations in block ${block} and extractor ${extractor}`,
    );
    await manager.getRepository(ObservationEntity).delete({
      block: block,
      extractor: extractor,
    });
  };

  /**
   * Builds a list of query that returns used blocks by selecting the `block` column from the `ObservationEntity` repository,
   * filtered by the provided `extractorId`
   *
   * @param extractorId - Identifier of the extractor
   * @returns A list of query builder selecting used blocks
   */
  createUsedBlocksQuery = (
    extractorId: string,
  ): SelectQueryBuilder<ObservationEntity>[] => {
    return [
      this.observationRepository
        .createQueryBuilder('observationEntity')
        .select('observationEntity.block', 'block')
        .where('observationEntity.extractor = :extractorId', { extractorId }),
    ];
  };
}
