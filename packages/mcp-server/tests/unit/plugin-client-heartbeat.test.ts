import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

import WebSocket, { type ServerOptions, WebSocketServer } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';

import { PluginClient } from '../../src/driver/plugin-client.js';

interface TestServer {
   readonly server: WebSocketServer;
   readonly sockets: Set<WebSocket>;
   readonly port: number;
}

describe('PluginClient connections', () => {
   const clients: PluginClient[] = [],
         servers: TestServer[] = [];

   async function createServer(
      onConnection?: (socket: WebSocket) => void,
      verifyClient?: ServerOptions['verifyClient']
   ): Promise<TestServer> {
      const sockets = new Set<WebSocket>(),
            server = new WebSocketServer({ host: '127.0.0.1', port: 0, verifyClient });

      server.on('connection', (socket) => {
         sockets.add(socket);
         socket.on('close', () => { sockets.delete(socket); });
         onConnection?.(socket);
      });

      await new Promise<void>((resolve, reject) => {
         server.once('listening', resolve);
         server.once('error', reject);
      });

      const address = server.address() as AddressInfo,
            testServer = { server, sockets, port: address.port };

      servers.push(testServer);
      return testServer;
   }

   function createClient(port: number, heartbeatIntervalMs = 30000, heartbeatTimeoutMs = 10000): PluginClient {
      const client = new PluginClient('127.0.0.1', port, {
         heartbeatIntervalMs,
         heartbeatTimeoutMs,
      });

      clients.push(client);
      return client;
   }

   afterEach(async () => {
      for (const client of clients.splice(0)) {
         client.disconnect();
      }

      await Promise.all(servers.splice(0).map(async ({ server, sockets }) => {
         for (const socket of sockets) {
            socket.terminate();
         }

         await new Promise<void>((resolve) => {
            server.close(() => { resolve(); });
         });
      }));
   });

   it('shares a pending reconnect between commands and the scheduled retry', async () => {
      let upgrades = 0;

      const { port, sockets, server } = await createServer(undefined, (_info, accept) => {
         upgrades += 1;
         if (upgrades === 1) {
            accept(true);
         } else {
            // Hold the upgrade past the scheduled one-second reconnect.
            setTimeout(() => { accept(true); }, 1100);
         }
      });

      const client = createClient(port);

      server.on('connection', (socket) => {
         socket.on('message', (data) => {
            const { id } = JSON.parse(data.toString()) as { id: string };

            socket.send(JSON.stringify({ id, success: true }));
         });
      });
      await client.connect();
      const disconnected = once(client, 'disconnected');

      for (const socket of sockets) {
         socket.close();
      }
      await disconnected;

      const replies = await Promise.allSettled([
         client.sendCommand({ command: 'first' }),
         client.sendCommand({ command: 'second' }),
      ]);

      expect(replies.map((reply) => { return reply.status; })).toEqual([ 'fulfilled', 'fulfilled' ]);
      expect(upgrades).toBe(2);
   });

   it('keeps requests on the replacement socket when the old socket finishes closing', async () => {
      const peers: WebSocket[] = [],
            { port } = await createServer((socket) => { peers.push(socket); }),
            client = createClient(port);

      await client.connect();
      const [ oldPeer ] = peers,
            oldMessage = once(oldPeer, 'message'),
            oldRequest = Promise.allSettled([ client.sendCommand({ command: 'old' }) ]);

      await oldMessage;
      oldPeer.pause();
      client.disconnect();
      await client.connect();

      const newPeer = peers[1],
            newMessage = once(newPeer, 'message'),
            newRequest = Promise.allSettled([ client.sendCommand({ command: 'new' }) ]),
            [ data ] = await newMessage,
            { id } = JSON.parse(data.toString()) as { id: string };

      oldPeer.resume();
      expect((await oldRequest)[0].status).toBe('rejected');
      newPeer.send(JSON.stringify({ id, success: true }));
      expect((await newRequest)[0].status).toBe('fulfilled');
      expect(client.isConnected()).toBe(true);
   });

   it('accepts a pending response from the old socket during reconnect', async () => {
      const peers: WebSocket[] = [],
            { port } = await createServer((socket) => { peers.push(socket); }),
            client = createClient(port),
            events: unknown[] = [];

      client.on('event', (event: unknown) => { events.push(event); });
      await client.connect();
      const [ oldPeer ] = peers,
            oldMessage = once(oldPeer, 'message'),
            oldRequest = Promise.allSettled([ client.sendCommand({ command: 'old' }) ]),
            [ data ] = await oldMessage,
            { id } = JSON.parse(data.toString()) as { id: string };

      oldPeer.pause();
      client.disconnect();
      await client.connect();

      const response = { id, success: true, data: 'old response' };

      oldPeer.send(JSON.stringify({ event: 'stale' }));
      oldPeer.send(JSON.stringify(response));
      oldPeer.resume();

      expect((await oldRequest)[0]).toEqual({ status: 'fulfilled', value: response });
      expect(events).toEqual([]);
   });

   it('rejects callers of a failed shared upgrade and permits another attempt', async () => {
      let attempts = 0;

      const { port } = await createServer(undefined, () => {
         attempts += 1;
         return attempts > 1;
      });

      const client = createClient(port),
            failed = await Promise.allSettled([ client.connect(), client.connect() ]);

      expect(failed.map((result) => { return result.status; })).toEqual([ 'rejected', 'rejected' ]);
      await client.connect();
      expect(await client.checkConnection()).toBe(true);
      expect(attempts).toBe(2);
   });

   it('keeps automatic reconnect disabled when a command retries after disconnect', async () => {
      let connections = 0;

      const { port } = await createServer((socket) => {
         connections += 1;
         socket.on('message', (data) => {
            const { id } = JSON.parse(data.toString()) as { id: string };

            if (connections === 1) {
               socket.send(JSON.stringify({ id, success: false, error: 'window not found' }));
               socket.send(JSON.stringify({ event: 'retrying' }));
            } else {
               socket.send(JSON.stringify({ id, success: true }));
               socket.close();
            }
         });
      });

      const client = createClient(port),
            retrying = once(client, 'event'),
            request = client.sendCommand({ command: 'get_window_info' });

      await retrying;
      client.disconnect();
      await request;
      await delay(1200);
      expect(connections).toBe(2);
      expect(client.isConnected()).toBe(false);
   });

   it('confirms a healthy OPEN connection with ping/pong', async () => {
      const { port } = await createServer(),
            client = createClient(port);

      await client.connect();

      await expect(client.checkConnection(250)).resolves.toBe(true);
   });

   it('rejects an OPEN connection that does not return a pong', async () => {
      const { port } = await createServer((socket) => { socket.pause(); }),
            client = createClient(port);

      await client.connect();

      expect(client.isConnected()).toBe(true);
      await expect(client.checkConnection(50)).resolves.toBe(false);
      expect(client.isConnected()).toBe(true);
   });

   it('terminates an unresponsive connection after a missed heartbeat', async () => {
      const { port } = await createServer((socket) => { socket.pause(); }),
            client = createClient(port, 20, 25);

      const disconnected = new Promise<void>((resolve) => {
         client.once('disconnected', () => { resolve(); });
      });

      await client.connect();

      await Promise.race([
         disconnected,
         new Promise<void>((_resolve, reject) => {
            setTimeout(() => { reject(new Error('Heartbeat did not close stale connection')); }, 500);
         }),
      ]);
      expect(client.isConnected()).toBe(false);
   });
});
