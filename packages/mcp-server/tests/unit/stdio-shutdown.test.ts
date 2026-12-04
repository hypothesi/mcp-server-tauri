import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';
import { WebSocketServer } from 'ws';

const entry = fileURLToPath(new URL('../../src/index.ts', import.meta.url));

async function verifyShutdown(trigger: 'EOF' | 'SIGINT' | 'SIGTERM' | 'EOF during metadata'): Promise<void> {
   const holdMetadata = trigger === 'EOF during metadata',
         host = '127.0.0.1',
         server = new WebSocketServer({ host, port: 0 }),
         closeCodes: Promise<number>[] = [];

   server.on('connection', (socket) => {
      closeCodes.push(new Promise((resolve) => { socket.once('close', resolve); }));
      socket.on('message', (message) => {
         const { id, command } = JSON.parse(message.toString()) as { id: string; command: string };

         if (holdMetadata) {
            server.emit('metadata-request', command);
            return;
         }

         socket.send(JSON.stringify({ id, success: true, data: { app: { name: 'Shutdown Test' } } }));
      });
   });
   await once(server, 'listening');

   const child = spawn(process.execPath, [ '--import', 'tsx', entry ], { stdio: [ 'pipe', 'pipe', 'inherit' ] }),
         lines = createInterface({ input: child.stdout }),
         { port } = server.address() as AddressInfo;

   try {
      const options = { signal: AbortSignal.timeout(4000) },
            ready = holdMetadata ? once(server, 'metadata-request', options) : once(lines, 'line', options);

      child.stdin.write(JSON.stringify({
         jsonrpc: '2.0',
         id: 1,
         method: 'tools/call',
         params: { name: 'driver_session', arguments: { action: 'start', host, port } },
      }) + '\n');
      expect((await ready)[0]).toContain(holdMetadata ? 'get_backend_state' : 'Session started with app: Shutdown Test');
      expect(closeCodes.length).toBeGreaterThan(0);

      const exited = once(child, 'exit', { signal: AbortSignal.timeout(4000) });

      if (trigger === 'SIGINT' || trigger === 'SIGTERM') {
         child.kill(trigger);
      } else {
         child.stdin.end();
      }
      expect.soft(await exited).toEqual([ 0, null ]);
      expect(await Promise.all(closeCodes)).not.toContain(1006);
   } finally {
      lines.close();
      if (child.exitCode === null && child.signalCode === null) {
         const killed = once(child, 'exit');

         child.kill('SIGKILL');
         await killed;
      }
      for (const socket of server.clients) {
         socket.terminate();
      }
      await new Promise<void>((resolve) => {
         server.close(() => { resolve(); });
      });
   }
}

it('closes all bridge sockets and exits when stdin ends', async () => {
   await verifyShutdown('EOF');
});

it.skipIf(process.platform === 'win32').each([ 'SIGINT', 'SIGTERM' ] as const)(
   'closes all bridge sockets on %s',
   async (signal) => { await verifyShutdown(signal); }
);

it('closes a bridge socket while session startup is waiting for metadata', async () => {
   await verifyShutdown('EOF during metadata');
});
