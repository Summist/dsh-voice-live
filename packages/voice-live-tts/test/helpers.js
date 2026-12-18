import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export async function tempDir(prefix = 'voice-live-test-') {
  return await mkdtemp(join(tmpdir(), prefix));
}

export async function removeDir(path) {
  await rm(path, { recursive: true, force: true, maxRetries: 3 });
}

export async function withServer(handler, run) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

export function fixturePayload(size = 262144) {
  const buffer = Buffer.allocUnsafe(size);
  let state = 0x12345678;
  for (let i = 0; i < size; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    buffer[i] = state & 0xff;
  }
  return buffer;
}
