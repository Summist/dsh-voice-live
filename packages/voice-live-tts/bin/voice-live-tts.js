#!/usr/bin/env node
/** Command-line preparation and synthesis check that does not require the DSH UI. */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { LocalTtsRuntime } from '../lib/runtime.js';

const HELP = `Voice Live TTS ${process.env.npm_package_version ?? ''}

Использование:
  voice-live-tts prepare [--cache <папка>] [--offline]
  voice-live-tts synthesize "<русский текст>" [--voice dmitri|denis] [--out <файл.wav>]
                            [--cache <папка>] [--offline]
  voice-live-tts --help

Модели хранятся в пользовательском кэше (по умолчанию ~/.dsh/voice-live/tts).
Первый prepare или synthesize сам скачивает и проверяет голоса. --offline запрещает сеть.
`;

function parse(argv) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--offline') { options.offline = true; continue; }
    if (arg === '--voice' || arg === '--out' || arg === '--cache') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`Для ${arg} нужно значение`);
      options[arg.slice(2)] = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('--')) throw new Error(`Неизвестный параметр: ${arg}`);
    positional.push(arg);
  }
  return { positional, options };
}

function wavFromPcm(pcm, sampleRate) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function reportProgress(preparation) {
  let lastPhase;
  let lastBucket = -1;
  return preparation.subscribe(() => {
    const state = preparation.snapshot();
    const bucket = Math.floor(state.percent / 10);
    if (state.phase === lastPhase && bucket === lastBucket) return;
    lastPhase = state.phase;
    lastBucket = bucket;
    let detail = '';
    if (state.phase === 'downloading') {
      detail = ` ${state.currentVoice}: ${(state.completedBytes / 1048576).toFixed(1)} / ${(state.totalBytes / 1048576).toFixed(1)} МБ (${state.percent}%)`;
    } else if (state.phase === 'extracting' || state.phase === 'loading') {
      detail = ` ${state.currentVoice ?? ''}`;
    } else if (state.error) {
      detail = ` ${state.error.code}: ${state.error.message}`;
    }
    process.stderr.write(`[voice-live-tts] ${state.phase}${detail}\n`);
  });
}

async function main() {
  let parsed;
  try { parsed = parse(process.argv.slice(2)); } catch (error) {
    process.stderr.write(`${error.message}\n\n${HELP}`);
    return 2;
  }
  if (parsed.help || parsed.positional.length === 0) {
    process.stdout.write(HELP);
    return parsed.help ? 0 : 2;
  }
  const { positional, options } = parsed;
  const [command, ...rest] = positional;
  if (!['prepare', 'synthesize'].includes(command)) {
    process.stderr.write(`Неизвестная команда: ${command}\n\n${HELP}`);
    return 2;
  }
  if (command === 'prepare' && rest.length > 0) {
    process.stderr.write('Команда prepare не принимает текст.\n');
    return 2;
  }
  if (command === 'synthesize' && rest.length !== 1) {
    process.stderr.write('Передайте один текст в кавычках для synthesize.\n');
    return 2;
  }

  const runtime = new LocalTtsRuntime({ cacheDir: options.cache, offline: options.offline ?? false });
  const { preparation, manifest } = runtime;
  const voice = options.voice ?? manifest.voices[0].id;
  if (!manifest.voices.some(candidate => candidate.id === voice)) {
    process.stderr.write(`Неизвестный голос: ${voice}. Доступны: ${manifest.voices.map(candidate => candidate.id).join(', ')}\n`);
    await runtime.dispose();
    return 2;
  }
  const unsubscribe = reportProgress(preparation);
  try {
    preparation.start();
    await preparation.waitUntilSettled();
    const state = preparation.snapshot();
    if (state.phase !== 'ready') {
      const reason = state.error ? `${state.error.code}: ${state.error.message}` : state.phase;
      throw new Error(`Подготовка голосов не завершена: ${reason}`);
    }
    if (command === 'prepare') {
      process.stdout.write(`${JSON.stringify({ ok: true, cacheDir: runtime.cacheDir, voices: state.readyVoices, phase: state.phase, bytes: state.totalBytes }, null, 2)}\n`);
      return 0;
    }

    const provider = runtime.createProvider();
    const text = rest[0];
    const controller = new AbortController();
    const onSigint = () => controller.abort();
    process.once('SIGINT', onSigint);
    const pcmChunks = [];
    let firstChunkMs;
    let chunks = 0;
    const started = performance.now();
    try {
      for await (const chunk of provider.synthesize({ text, voice }, controller.signal)) {
        if (firstChunkMs === undefined) firstChunkMs = performance.now() - started;
        chunks += 1;
        pcmChunks.push(Buffer.from(chunk));
      }
    } finally {
      process.removeListener('SIGINT', onSigint);
    }
    const elapsedMs = performance.now() - started;
    const pcm = Buffer.concat(pcmChunks);
    if (pcm.length === 0 || pcm.length % 2 !== 0) throw new Error('Провайдер вернул пустой или некорректный PCM');
    const sampleRate = provider.info.audio.sampleRate;
    const samples = pcm.length / 2;
    let peak = 0;
    for (let offset = 0; offset < pcm.length; offset += 2) {
      const amplitude = Math.abs(pcm.readInt16LE(offset));
      if (amplitude > peak) peak = amplitude;
    }
    if (peak === 1024) throw new Error('Синтез вернул только тишину');
    const outPath = resolve(options.out ?? `voice-live-${voice}.wav`);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, wavFromPcm(pcm, sampleRate));
    const durationSeconds = samples / sampleRate;
    process.stdout.write(`${JSON.stringify({
      ok: true,
      provider: provider.info.id,
      location: provider.info.location,
      format: provider.info.audio.encoding,
      sampleRate,
      voice,
      characters: text.length,
      pcmBytes: pcm.length,
      chunks,
      durationSeconds: Number(durationSeconds.toFixed(3)),
      firstChunkMs: Number(firstChunkMs.toFixed(1)),
      elapsedMs: Number(elapsedMs.toFixed(1)),
      realTimeFactor: Number((elapsedMs / 1000 / durationSeconds).toFixed(3)),
      peakPcm16: peak,
      offline: options.offline ?? false,
      wav: outPath,
      wavBytes: pcm.length + 44,
    }, null, 2)}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`[voice-live-tts] ошибка: ${error.message}\n`);
    return 1;
  } finally {
    unsubscribe();
    await runtime.dispose();
  }
}

process.exitCode = await main();
