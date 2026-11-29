import { vi } from 'vitest';

import { ElectrumXSocket } from '../../lib/network/electrumXSocket';
import {
  mockedSocket,
  mockSocketResult,
  resetSocketMock,
} from '../mocked/electrumxSocket.mock';

vi.mock('tls', () => ({
  connect: vi.fn(() => mockedSocket),
}));
vi.mock('net', () => ({
  connect: vi.fn(() => mockedSocket),
}));

describe('ElectrumXSocket', () => {
  let socket: ElectrumXSocket;

  const notification = {
    jsonrpc: '2.0',
    method: 'blockchain.headers.subscribe',
    params: [{ hex: 'abcd', height: 10 }],
  };

  beforeEach(() => {
    vi.useFakeTimers();
    resetSocketMock();
    mockSocketResult('server.version', ['FiroElectrumXSocket', '1.4']);
    socket = new ElectrumXSocket('address', 50002, 1, 10);
    socket.setupSocket();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('registerNotificationCallback', () => {
    /**
     * @target ElectrumXSocket.registerNotificationCallback should call the callback with notification params
     * @dependencies
     * @scenario
     * - register a callback
     * - push a notification
     * @expected
     * - callback should be called once with the notification params
     */
    it('should call the callback with notification params', () => {
      const callback = vi.fn();
      socket.registerNotificationCallback('id', notification.method, callback);

      mockedSocket.push(notification);

      expect(callback).toHaveBeenCalledExactlyOnceWith(notification.params);
    });

    /**
     * @target ElectrumXSocket.registerNotificationCallback should not call callbacks of other methods
     * @dependencies
     * @scenario
     * - register a callback for another method
     * - push a notification
     * @expected
     * - callback should not be called
     */
    it('should not call callbacks of other methods', () => {
      const callback = vi.fn();
      socket.registerNotificationCallback(
        'id',
        'blockchain.scripthash.subscribe',
        callback,
      );

      mockedSocket.push(notification);

      expect(callback).not.toHaveBeenCalled();
    });

    /**
     * @target ElectrumXSocket.registerNotificationCallback should call all callbacks registered by different ids
     * @dependencies
     * @scenario
     * - register two callbacks by different ids
     * - push a notification
     * @expected
     * - both callbacks should be called once
     */
    it('should call all callbacks registered by different ids', () => {
      const callback1 = vi.fn();
      const callback2 = vi.fn();
      socket.registerNotificationCallback(
        'id1',
        notification.method,
        callback1,
      );
      socket.registerNotificationCallback(
        'id2',
        notification.method,
        callback2,
      );

      mockedSocket.push(notification);

      expect(callback1).toHaveBeenCalledOnce();
      expect(callback2).toHaveBeenCalledOnce();
    });

    /**
     * @target ElectrumXSocket.registerNotificationCallback should replace the callback registered by the same id
     * @dependencies
     * @scenario
     * - register two callbacks by the same id
     * - push a notification
     * @expected
     * - only the second callback should be called
     */
    it('should replace the callback registered by the same id', () => {
      const callback1 = vi.fn();
      const callback2 = vi.fn();
      socket.registerNotificationCallback('id', notification.method, callback1);
      socket.registerNotificationCallback('id', notification.method, callback2);

      mockedSocket.push(notification);

      expect(callback1).not.toHaveBeenCalled();
      expect(callback2).toHaveBeenCalledOnce();
    });

    /**
     * @target ElectrumXSocket.unregisterNotificationCallback should stop calling the callback
     * @dependencies
     * @scenario
     * - register a callback and unregister it
     * - push a notification
     * @expected
     * - callback should not be called
     */
    it('should stop calling the callback after unregistering', () => {
      const callback = vi.fn();
      socket.registerNotificationCallback('id', notification.method, callback);
      socket.unregisterNotificationCallback('id');

      mockedSocket.push(notification);

      expect(callback).not.toHaveBeenCalled();
    });

    /**
     * @target ElectrumXSocket.registerNotificationCallback should call other callbacks when one throws
     * @dependencies
     * @scenario
     * - register a throwing callback and a normal one
     * - push a notification
     * @expected
     * - the normal callback should be called
     */
    it('should call other callbacks when one throws', () => {
      const callback = vi.fn();
      socket.registerNotificationCallback(
        'failing',
        notification.method,
        () => {
          throw new Error('failure');
        },
      );
      socket.registerNotificationCallback(
        'normal',
        notification.method,
        callback,
      );

      mockedSocket.push(notification);

      expect(callback).toHaveBeenCalledOnce();
    });
  });

  describe('registerReconnectCallback', () => {
    const reconnect = async () => {
      mockSocketResult('server.version', ['FiroElectrumXSocket', '1.4']);
      mockedSocket.emit('close');
      await vi.advanceTimersByTimeAsync(1001);
      await vi.advanceTimersByTimeAsync(0);
    };

    /**
     * @target ElectrumXSocket.registerReconnectCallback should not call the reconnect callback on first connection
     * @dependencies
     * @scenario
     * - register a callback
     * - wait for the first handshake
     * @expected
     * - callback should not be called
     */
    it('should not call the callback on first connection', async () => {
      const callback = vi.fn();
      socket.registerReconnectCallback('id', callback);

      await vi.advanceTimersByTimeAsync(0);

      expect(callback).not.toHaveBeenCalled();
    });

    /**
     * @target ElectrumXSocket.registerReconnectCallback should call the reconnect callback on each reconnect attempt
     * @dependencies
     * @scenario
     * - register a callback
     * - wait for the first handshake
     * - close the socket and wait for reconnect, twice
     * @expected
     * - callback should be called once per reconnect
     */
    it('should call the callback on each reconnect attempt', async () => {
      const callback = vi.fn();
      socket.registerReconnectCallback('id', callback);
      await vi.advanceTimersByTimeAsync(0);

      await reconnect();
      expect(callback).toHaveBeenCalledTimes(1);

      await reconnect();
      expect(callback).toHaveBeenCalledTimes(2);
    });

    /**
     * @target ElectrumXSocket.unregisterReconnectCallback should stop calling the reconnect callback
     * @dependencies
     * @scenario
     * - register a callback
     * - wait for the first handshake
     * - unregister the callback
     * - close the socket and wait for reconnect
     * @expected
     * - callback should not be called
     */
    it('should stop calling the callback after unregistering', async () => {
      const callback = vi.fn();
      socket.registerReconnectCallback('id', callback);
      await vi.advanceTimersByTimeAsync(0);
      socket.unregisterReconnectCallback('id');

      await reconnect();

      expect(callback).not.toHaveBeenCalled();
    });
  });
});
