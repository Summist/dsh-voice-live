import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { downloadVerifiedFile } from '../lib/download.js';
import { fixturePayload, removeDir, sha256, tempDir, withServer } from './helpers.js';

const payload = fixturePayload();
const bytes = payload.length;
const sha256Pin = sha256(payload);

async function exists(path) {
  try { await stat(path); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

test('fresh download verifies, publishes, then is reused without another request', async () => {
  const dir = await tempDir();
  try {
    let requests = 0;
    await withServer((req, res) => {
      requests += 1;
      res.writeHead(200, { 'content-length': String(bytes), 'content-type': 'application/octet-stream' });
      res.end(payload);
    }, async origin => {
      const destination = join(dir, 'archives', 'voice.tar.bz2');
      const events = [];
      const first = await downloadVerifiedFile({
        url: `${origin}/voice`, destination, bytes, sha256: sha256Pin, allowHttp: true,
        onProgress: event => events.push(event.completedBytes),
      });
      assert.equal(first.downloaded, true);
      assert.equal(first.resumedFrom, 0);
      assert.equal(events.at(-1), bytes);
      assert.ok(events.length > 2);
      assert.deepEqual(await readFile(destination), payload);
      assert.equal(await exists(`${destination}.part`), false);

      const second = await downloadVerifiedFile({ url: `${origin}/voice`, destination, bytes, sha256: sha256Pin, allowHttp: true });
      assert.equal(second.downloaded, false);
      assert.equal(second.resumedFrom, bytes);
      assert.equal(requests, 1);
    });
  } finally { await removeDir(dir); }
});

test('interrupted download keeps its partial bytes and resumes with a verified Range request', async () => {
  const dir = await tempDir();
  try {
    let phase = 'cut';
    const ranges = [];
    const cutAt = 70000;
    await withServer((req, res) => {
      const range = req.headers.range;
      if (phase === 'cut') {
        res.writeHead(200, { 'content-length': String(bytes) });
        res.write(payload.subarray(0, cutAt), () => { res.destroy(); });
        return;
      }
      const match = /^bytes=(\d+)-$/.exec(range ?? '');
      assert.ok(match, `expected a resume Range header, got ${range}`);
      const start = Number(match[1]);
      ranges.push(start);
      res.writeHead(206, {
        'content-length': String(bytes - start),
        'content-range': `bytes ${start}-${bytes - 1}/${bytes}`,
      });
      res.end(payload.subarray(start));
    }, async origin => {
      const destination = join(dir, 'voice.tar.bz2');
      const partial = `${destination}.part`;
      await assert.rejects(
        downloadVerifiedFile({ url: `${origin}/voice`, destination, bytes, sha256: sha256Pin, allowHttp: true }),
        error => error.code === 'network',
      );
      assert.equal(await exists(destination), false);
      const kept = (await stat(partial)).size;
      assert.ok(kept > 0 && kept <= cutAt);
      phase = 'range';
      const result = await downloadVerifiedFile({ url: `${origin}/voice`, destination, bytes, sha256: sha256Pin, allowHttp: true });
      assert.equal(result.downloaded, true);
      assert.equal(result.resumedFrom, kept);
      assert.deepEqual(ranges, [kept]);
      assert.deepEqual(await readFile(destination), payload);
      assert.equal(await exists(partial), false);
    });
  } finally { await removeDir(dir); }
});

test('a server that ignores Range restarts from byte zero without corrupting the result', async () => {
  const dir = await tempDir();
  try {
    const destination = join(dir, 'voice.tar.bz2');
    await mkdir(dir, { recursive: true });
    await writeFile(`${destination}.part`, Buffer.alloc(1234, 0xEE));
    let sawRange;
    await withServer((req, res) => {
      sawRange = req.headers.range;
      res.writeHead(200, { 'content-length': String(bytes) });
      res.end(payload);
    }, async origin => {
      const result = await downloadVerifiedFile({ url: `${origin}/voice`, destination, bytes, sha256: sha256Pin, allowHttp: true });
      assert.equal(sawRange, 'bytes=1234-');
      assert.equal(result.resumedFrom, 0);
      assert.deepEqual(await readFile(destination), payload);
    });
  } finally { await removeDir(dir); }
});

test('SHA-256 mismatch rejects the download and deletes the unverified partial', async () => {
  const dir = await tempDir();
  try {
    const corrupted = Buffer.from(payload);
    corrupted[100] ^= 0xff;
    await withServer((req, res) => {
      res.writeHead(200, { 'content-length': String(bytes) });
      res.end(corrupted);
    }, async origin => {
      const destination = join(dir, 'voice.tar.bz2');
      await assert.rejects(
        downloadVerifiedFile({ url: `${origin}/voice`, destination, bytes, sha256: sha256Pin, allowHttp: true }),
        error => error.code === 'integrity',
      );
      assert.equal(await exists(destination), false);
      assert.equal(await exists(`${destination}.part`), false);
    });
  } finally { await removeDir(dir); }
});

test('a corrupted published file is never accepted and is replaced online', async () => {
  const dir = await tempDir();
  try {
    let requests = 0;
    await withServer((req, res) => {
      requests += 1;
      res.writeHead(200, { 'content-length': String(bytes) });
      res.end(payload);
    }, async origin => {
      const destination = join(dir, 'voice.tar.bz2');
      await writeFile(destination, Buffer.alloc(bytes, 0xAA));
      await assert.rejects(
        downloadVerifiedFile({ url: `${origin}/voice`, destination, bytes, sha256: sha256Pin, allowHttp: true, offline: true }),
        error => error.code === 'offline',
      );
      assert.equal(requests, 0);
      const result = await downloadVerifiedFile({ url: `${origin}/voice`, destination, bytes, sha256: sha256Pin, allowHttp: true });
      assert.equal(result.downloaded, true);
      assert.deepEqual(await readFile(destination), payload);
      assert.equal(requests, 1);
    });
  } finally { await removeDir(dir); }
});

test('cancellation keeps verified-progress bytes and a new attempt continues', async () => {
  const dir = await tempDir();
  try {
    let ranges = [];
    await withServer(async (req, res) => {
      const range = /^bytes=(\d+)-$/.exec(req.headers.range ?? '');
      const start = range ? Number(range[1]) : 0;
      if (!range) ranges.push('fresh'); else ranges.push(start);
      if (range) {
        res.writeHead(206, {
          'content-length': String(bytes - start),
          'content-range': `bytes ${start}-${bytes - 1}/${bytes}`,
        });
        res.end(payload.subarray(start));
        return;
      }
      res.writeHead(200, { 'content-length': String(bytes) });
      for (let offset = 0; offset < bytes; offset += 16384) {
        if (res.destroyed) return;
        res.write(payload.subarray(offset, Math.min(bytes, offset + 16384)));
        await new Promise(resolve => setTimeout(resolve, 12));
      }
      res.end();
    }, async origin => {
      const destination = join(dir, 'voice.tar.bz2');
      const partial = `${destination}.part`;
      const controller = new AbortController();
      let aborted = false;
      await assert.rejects(downloadVerifiedFile({
        url: `${origin}/voice`, destination, bytes, sha256: sha256Pin, allowHttp: true, signal: controller.signal,
        onProgress: progress => {
          if (!aborted && progress.completedBytes > 0) { aborted = true; controller.abort(); }
        },
      }), error => error.name === 'AbortError');
      assert.equal(await exists(destination), false);
      const kept = (await stat(partial)).size;
      assert.ok(kept > 0 && kept < bytes, `partial size ${kept}`);
      const result = await downloadVerifiedFile({ url: `${origin}/voice`, destination, bytes, sha256: sha256Pin, allowHttp: true });
      assert.equal(result.downloaded, true);
      assert.equal(result.resumedFrom, kept);
      assert.equal(ranges[0], 'fresh');
      assert.equal(ranges[1], kept);
      assert.deepEqual(await readFile(destination), payload);
    });
  } finally { await removeDir(dir); }
});

test('HTTP failures are classified and never leave a destination', async () => {
  const dir = await tempDir();
  try {
    await withServer((req, res) => { res.writeHead(404); res.end('missing'); }, async origin => {
      const destination = join(dir, 'voice.tar.bz2');
      await assert.rejects(
        downloadVerifiedFile({ url: `${origin}/missing`, destination, bytes, sha256: sha256Pin, allowHttp: true }),
        error => error.code === 'http' && error.status === 404 && error.retryable === false,
      );
      assert.equal(await exists(destination), false);
    });
  } finally { await removeDir(dir); }
});
