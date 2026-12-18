/** Non-audible smoke check through the live DSH TextToSpeech registry after preparation becomes ready. */

import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

/**
 * Resolve one fixed diagnostic sentence through ctx.textToSpeech and pull every PCM byte.
 * The result contains no spoken user text and is stored only in the plugin cache for diagnostics.
 * @param {{resolve(request: {text: string}): any, synthesize(spec: any, signal: AbortSignal): AsyncIterable<Uint8Array>}} textToSpeech
 * @param {{cacheDir: string, version: string, signal?: AbortSignal, text?: string}} options
 */
export async function runRegistrySelfCheck(textToSpeech, { cacheDir, version, signal, text = 'Проверка локального голоса.' }) {
  const started = performance.now();
  let result;
  try {
    const spec = textToSpeech.resolve({ text });
    let chunks = 0;
    let pcmBytes = 0;
    let firstChunkMs;
    for await (const chunk of textToSpeech.synthesize(spec, signal ?? new AbortController().signal)) {
      if (!(chunk instanceof Uint8Array)) throw new TypeError('TTS stream yielded a non-byte chunk');
      if (firstChunkMs === undefined) firstChunkMs = performance.now() - started;
      chunks += 1;
      pcmBytes += chunk.byteLength;
    }
    if (pcmBytes === 0 || pcmBytes % 2 !== 0) throw new Error('TTS stream returned empty or misaligned PCM');
    const sampleRate = spec.provider.info.audio.sampleRate;
    result = {
      ok: true,
      provider: spec.provider.info.id,
      location: spec.provider.info.location,
      format: spec.provider.info.audio.encoding,
      sampleRate,
      voice: spec.voice,
      chunks,
      pcmBytes,
      firstChunkMs: Number(firstChunkMs.toFixed(1)),
      elapsedMs: Number((performance.now() - started).toFixed(1)),
      durationSeconds: Number((pcmBytes / 2 / sampleRate).toFixed(3)),
    };
  } catch (error) {
    result = {
      ok: false,
      error: {
        code: error?.code ?? error?.name ?? 'error',
        message: error instanceof Error ? error.message : String(error),
      },
      elapsedMs: Number((performance.now() - started).toFixed(1)),
    };
  }
  const record = { ...result, version, checkedAt: new Date().toISOString() };
  try {
    await mkdir(cacheDir, { recursive: true });
    const destination = join(cacheDir, 'self-check.json');
    const temporary = `${destination}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    await rename(temporary, destination);
  } catch { /* diagnostics are best effort and never change provider readiness */ }
  return record;
}
