import { v4 as uuidv4 } from 'uuid';

import { AbstractLogger, DummyLogger } from '@rosen-bridge/abstract-logger';
import { SelectQueryBuilder } from '@rosen-bridge/extended-typeorm';
import { Transaction } from '@rosen-bridge/scanner-interfaces';
import { Mutex } from '@rosen-bridge/semaphore';

import {
  AbstractExtractor,
  BlockTransactionContext,
} from '../../abstractExtractor';
import { AbstractErgoEntity, AbstractErgoAction } from '../database';
import {
  AbstractEntityData,
  CallbackType,
  CallbackMap,
  CallbackDataMap,
} from '../interfaces';

/**
 * Abstract Ergo-specific extractor that provides common functionality for all Ergo extractors.
 *
 * It provides callback support and blockchain fork handle for all ergo extractors.
 *
 * It triggers callbacks for the `Update` and `Delete` actions on a forked block.
 *
 * @template ExtractedData - The type of data extracted from blockchain
 * @template ExtractorEntity - The database entity type for storing extracted data
 */
export abstract class AbstractErgoExtractor<
  ExtractedData extends AbstractEntityData,
  ExtractorEntity extends AbstractErgoEntity,
> extends AbstractExtractor<Transaction, ExtractorEntity> {
  protected abstract actions: AbstractErgoAction<
    ExtractedData,
    ExtractorEntity
  >;
  protected callbacks: {
    [K in CallbackType]: Map<string, CallbackMap<ExtractedData>[K]>;
  } = {
    [CallbackType.Update]: new Map(),
    [CallbackType.Insert]: new Map(),
    [CallbackType.Delete]: new Map(),
    [CallbackType.Spend]: new Map(),
  };
  private callbackMutex = new Mutex();

  constructor(protected logger: AbstractLogger = new DummyLogger()) {
    super();
  }

  /**
   * hook a new callback on a callback type
   * @param type
   * @param callback
   * @returns callback registered id
   */
  hook = async <T extends CallbackType>(
    type: T,
    callback: CallbackMap<ExtractedData>[T],
  ): Promise<string> => {
    const release = await this.callbackMutex.acquire();
    const callbackMap = this.callbacks[type];
    const id = uuidv4();
    callbackMap.set(id, callback);
    release();
    return id;
  };

  /**
   * unhook a callback on a type
   * returns false if there is no registered callback with the id
   * @param type
   * @param id
   * @returns success status
   */
  unhook = async (type: CallbackType, id: string): Promise<boolean> => {
    const release = await this.callbackMutex.acquire();
    const callbackMap = this.callbacks[type];
    if (!callbackMap.has(id)) {
      this.logger.warn(
        `Callback with Id [${id}] is not registered for type [${type}].`,
      );
      return false;
    }
    callbackMap.delete(id);
    release();
    return true;
  };

  /**
   * trigger all callbacks registered on a specific type with the provided data
   * @param type
   * @param data
   */
  protected triggerCallbacks<T extends CallbackType>(
    type: T,
    data: CallbackDataMap<ExtractedData>[T],
  ): void {
    const callbackMap = this.callbacks[type];
    callbackMap.forEach((callback) => {
      try {
        callback(data);
      } catch (e) {
        this.logger.warn(
          `callback failed for ${type} action on data [${data}] with error: ${e}`,
        );
      }
    });
  }

  /**
   * run a side effect after the block transaction is committed
   * if there is no block transaction (initialization), run it immediately
   * @param fn
   * @param ctx
   */
  protected runAfterCommit(
    fn: () => void | Promise<void>,
    ctx?: BlockTransactionContext,
  ): void {
    if (ctx) ctx.afterCommit(fn);
    else void fn();
  }

  /**
   * fork one block and remove all stored information for this block
   * @param hash block hash
   * @param ctx block transaction context
   */
  forkBlock = async (
    hash: string,
    ctx: BlockTransactionContext,
  ): Promise<void> => {
    const { deletedData, updatedData } = await this.actions.deleteBlockData(
      hash,
      this.getId(),
      ctx.manager,
    );
    if (deletedData.length > 0)
      ctx.afterCommit(() =>
        this.triggerCallbacks(CallbackType.Delete, deletedData),
      );
    if (updatedData.length > 0)
      ctx.afterCommit(() =>
        this.triggerCallbacks(CallbackType.Update, updatedData),
      );
  };

  /**
   * Builds a list of query that returns used blocks by selecting the `block` column from the `ExtractorEntity` repository,
   * filtered by the provided `extractorId`
   *
   * @returns A list of query builder selecting used blocks
   */
  createUsedBlocksQuery = (): SelectQueryBuilder<ExtractorEntity>[] =>
    this.actions.createUsedBlocksQuery(this.getId());
}
