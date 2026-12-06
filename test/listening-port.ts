import assert from 'node:assert/strict';
import type { Server } from 'node:net';

export function listeningPort(server: Server): number {
  const address = server.address();
  assert.ok(address && typeof address !== 'string', 'Expected a TCP listen address');
  return address.port;
}
