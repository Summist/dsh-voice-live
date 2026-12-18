/** Accurate local Russian+English tech STT: verified CT2 model + plugin-owned Python worker. */

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { constants as fsConstants, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadVerifiedFile } from 'dsh-voice-live-tts/lib/download.js';
import { matchesFile } from 'dsh-voice-live-tts/lib/hash.js';
import { VoiceLiveError, errorSummary, throwIfAborted, isAbort } from 'dsh-voice-live-tts/lib/errors.js';

const manifest = JSON.parse(readFileSync(new URL('../assets/codeswitch-models.json', import.meta.url), 'utf8'));
const workerScript = fileURLToPath(new URL('../python/stt_worker.py', import.meta.url));
const WORKER_READY_TIMEOUT_MS = 120000;
const INSTALL_TIMEOUT_MS = 900000;
const MAX_DIAGNOSTIC = 6000;

function abortError(signal) {
  const reason = signal?.reason;
  return reason instanceof Error && reason.name === 'AbortError' ? reason : new DOMException('Voice Live STT aborted', 'AbortError');
}

function tail(text, maximum = MAX_DIAGNOSTIC) {
  return text.length > maximum ? text.slice(-maximum) : text;
}

/** Run a short-lived setup process without ever using a shell or blocking the Host event loop. */
function runProcess(command, args, { signal, timeoutMs, label }) {
  return new Promise((resolvePromise, reject) => {
    if (signal?.aborted) { reject(abortError(signal)); return; }
    let child;
    try {
      child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    } catch (cause) { reject(cause); return; }
    let stdout = '', stderr = '', settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      callback(value);
    };
    const onAbort = () => { try { child.kill(); } catch { /* already gone */ } finish(reject, abortError(signal)); };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* already gone */ }
      finish(reject, new VoiceLiveError('python-timeout', `${label} не завершилась за ${Math.round(timeoutMs / 1000)} с.`, { retryable: true }));
    }, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout?.on('data', chunk => { stdout = tail(stdout + chunk.toString('utf8')); });
    child.stderr?.on('data', chunk => { stderr = tail(stderr + chunk.toString('utf8')); });
    child.on('error', error => finish(reject, error));
    child.on('exit', (code, exitSignal) => {
      if (code === 0) { finish(resolvePromise, { stdout, stderr }); return; }
      const detail = tail(stderr.trim() || stdout.trim(), 1800);
      finish(reject, new VoiceLiveError('python-runtime', `${label} завершилась с кодом ${code ?? exitSignal}${detail ? `: ${detail}` : ''}`, { retryable: true }));
    });
  });
}

function modelFileUrl(repo, revision, path) {
  return `https://huggingface.co/${repo}/resolve/${revision}/ct2_int8_float16/${path}?download=true`;
}

/**
 * Exposes the same start/preparation/transcribe interface as LocalSttRuntime, but owns a pinned Python
 * environment in its cache and a persistent worker process. The system Python is only a bootstrapper;
 * users never run pip manually.
 */
export class CodeSwitchSttRuntime {
  constructor({ cacheDir = undefined, numThreads = manifest.python.threads } = {}) {
    this.cacheDir = resolve(cacheDir ?? join(process.env.USERPROFILE ?? process.cwd(), '.dsh', 'voice-live', 'stt'));
    this.modelDir = join(this.cacheDir, 'models', 'codeswitch');
    this.runtimeDir = join(this.cacheDir, 'runtime');
    this.venvDir = join(this.runtimeDir, 'venv');
    this.venvPython = join(this.venvDir, 'Scripts', 'python.exe');
    this.marker = join(this.runtimeDir, 'runtime.json');
    this.numThreads = numThreads;
    this.phase = 'idle';
    this.percent = 0;
    this.completedBytes = 0;
    this.totalBytes = manifest.totalBytes;
    this.error = null;
    this.controller = undefined;
    this.listeners = new Set();
    this.worker = undefined;
    this.workerStarting = undefined;
    this.workerStderr = '';
    this.pending = new Map();
    this.nextRequestId = 1;
    this.lastLoggedPhase = undefined;
    this.modelId = manifest.modelId;
  }

  get preparation() { return this; }
  get ready() { return this.phase === 'ready'; }

  snapshot() {
    return {
      phase: this.phase, percent: this.percent, completedBytes: this.completedBytes, totalBytes: this.totalBytes,
      currentVoice: null, readyVoices: this.phase === 'ready' ? [manifest.modelId] : [], error: this.error === null ? null : { ...this.error },
      canCancel: ['checking', 'downloading', 'loading'].includes(this.phase), retryable: ['failed', 'cancelled'].includes(this.phase),
      updatedAt: Date.now(), revision: (this.revision ?? 0),
    };
  }

  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }

  set(patch) {
    Object.assign(this, patch);
    this.revision = (this.revision ?? 0) + 1;
    if (this.phase !== this.lastLoggedPhase) {
      this.lastLoggedPhase = this.phase;
      this.writeDiagnostic();
    }
    const state = this.snapshot();
    for (const listener of this.listeners) { try { listener(state); } catch { /* diagnostics must not block STT */ } }
  }

  writeDiagnostic() {
    try {
      const destination = join(this.cacheDir, 'preparation-state.json');
      const temporary = `${destination}.${process.pid}.tmp`;
      // Synchronous tiny diagnostic mirror of the same file written by the GigaAM runtime.
      mkdirSync(this.cacheDir, { recursive: true });
      writeFileSync(temporary, `${JSON.stringify({
        phase: this.phase, percent: this.percent, readyVoices: this.phase === 'ready' ? [manifest.modelId] : [], error: this.error,
        modelId: manifest.modelId, engine: 'codeswitch', version: '0.1.0', updatedAt: new Date().toISOString(),
      }, null, 2)}\n`, 'utf8');
      renameSync(temporary, destination);
    } catch { /* diagnostics never block preparation */ }
  }

  start() {
    if (['checking', 'downloading', 'loading', 'ready'].includes(this.phase)) return false;
    const controller = new AbortController();
    this.controller = controller;
    void this.prepare(controller.signal);
    return true;
  }

  retry() { if (this.phase === 'ready' || ['checking', 'downloading', 'loading'].includes(this.phase)) return false; return this.start(); }
  cancel() {
    if (this.controller === undefined) return false;
    const controller = this.controller;
    this.controller = undefined;
    controller.abort(new DOMException('Voice Live STT preparation cancelled', 'AbortError'));
    this.set({ phase: 'cancelled', error: null });
    return true;
  }

  async prepare(signal) {
    this.set({ phase: 'checking', percent: 0, completedBytes: 0, error: null });
    try {
      let verifiedBytes = 0;
      let allPresent = true;
      for (const file of manifest.files) {
        const present = await matchesFile(join(this.modelDir, file.path), file, signal);
        if (present) verifiedBytes += file.bytes;
        else allPresent = false;
      }
      if (signal.aborted) return;
      if (allPresent) {
        this.set({ phase: 'downloading', percent: 100, completedBytes: manifest.totalBytes });
      } else {
        this.set({ phase: 'downloading', percent: Math.floor(verifiedBytes / manifest.totalBytes * 100), completedBytes: verifiedBytes });
        let completed = 0;
        const { repo, revision } = { repo: manifest.upstream.repository, revision: manifest.upstream.revision };
        for (const file of manifest.files) {
          const destination = join(this.modelDir, file.path);
          await mkdir(this.modelDir, { recursive: true });
          await downloadVerifiedFile({
            url: modelFileUrl(repo, revision, file.path), destination, bytes: file.bytes, sha256: file.sha256, signal,
            onProgress: progress => {
              const done = Math.min(file.bytes, progress.completedBytes ?? 0);
              this.set({ phase: 'downloading', completedBytes: completed + done, percent: Math.min(100, Math.floor((completed + done) / manifest.totalBytes * 100)) });
            },
          });
          completed += file.bytes;
          this.set({ phase: 'downloading', completedBytes: completed, percent: Math.min(100, Math.floor(completed / manifest.totalBytes * 100)) });
        }
      }
      throwIfAborted(signal);
      this.set({ phase: 'loading', percent: 100, completedBytes: manifest.totalBytes, error: null });
      await this.startWorker(signal);
      if (signal.aborted) return;
      this.set({ phase: 'ready', percent: 100, completedBytes: manifest.totalBytes, error: null });
    } catch (error) {
      if (this.controller?.signal !== signal) return;
      if (signal.aborted || isAbort(error)) { this.set({ phase: 'cancelled', error: null }); return; }
      this.set({ phase: 'failed', error: errorSummary(error) });
    } finally {
      if (this.controller?.signal === signal) this.controller = undefined;
    }
  }

  async findSystemPython(signal) {
    const candidates = [process.env.DSH_VOICE_LIVE_PYTHON, 'python', 'py'].filter(Boolean);
    let last;
    for (const command of candidates) {
      try {
        await runProcess(command, ['--version'], { signal, timeoutMs: 8000, label: 'Проверка Python' });
        return command;
      } catch (error) { if (signal?.aborted) throw error; last = error; }
    }
    throw new VoiceLiveError('python-missing', `Точной двуязычной модели нужен Python 3.12, но запустить Python не удалось. Установите Python или укажите DSH_VOICE_LIVE_PYTHON. ${last?.message ?? ''}`.trim(), { retryable: true });
  }

  async ensureVenv(signal) {
    const expected = { modelId: manifest.modelId, packages: manifest.python.packages };
    try {
      const existing = JSON.parse(await readFile(this.marker, 'utf8'));
      await access(this.venvPython, fsConstants.F_OK);
      if (existing.modelId === expected.modelId && JSON.stringify(existing.packages) === JSON.stringify(expected.packages)) return this.venvPython;
    } catch { /* first run, changed pins or incomplete earlier install */ }
    await mkdir(this.runtimeDir, { recursive: true });
    let venvExists = false;
    try { await access(this.venvPython, fsConstants.F_OK); venvExists = true; } catch { /* create below */ }
    if (!venvExists) {
      const base = await this.findSystemPython(signal);
      await runProcess(base, ['-m', 'venv', this.venvDir], { signal, timeoutMs: 120000, label: 'Создание изолированного окружения Python' });
    }
    let pipOutput;
    try {
      pipOutput = await runProcess(this.venvPython, [
        '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--quiet',
        ...manifest.python.packages,
      ], { signal, timeoutMs: INSTALL_TIMEOUT_MS, label: 'Установка faster-whisper в окружение плагина' });
      await writeFile(this.marker, `${JSON.stringify({ ...expected, python: manifest.python.minimum, installedAt: new Date().toISOString() }, null, 2)}\n`, 'utf8');
    } catch (error) {
      const detail = error?.message ?? String(error);
      throw new VoiceLiveError('python-deps', `Не удалось автоматически установить faster-whisper: ${tail(detail, 1500)}`, { cause: error, retryable: true });
    }
    return this.venvPython;
  }

  async startWorker(signal) {
    if (this.worker !== undefined && this.worker.exitCode === null) return;
    if (this.workerStarting !== undefined) return await this.workerStarting;
    const starting = (async () => {
      const python = await this.ensureVenv(signal);
      throwIfAborted(signal);
      let child;
      let readySettled = false;
      let readyResolve, readyReject;
      const ready = new Promise((resolvePromise, reject) => { readyResolve = resolvePromise; readyReject = reject; });
      let readyTimer;
      const settleReady = (error) => {
        if (readySettled) return;
        readySettled = true;
        clearTimeout(readyTimer);
        signal?.removeEventListener('abort', onAbort);
        if (error) readyReject(error); else readyResolve();
      };
      const onAbort = () => {
        try { child?.kill(); } catch { /* gone */ }
        settleReady(abortError(signal));
      };
      try {
        child = spawn(python, ['-u', workerScript, this.modelDir], {
          cwd: this.cacheDir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
          env: {
            ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', VOICE_LIVE_FW_COMPUTE: manifest.python.computeType,
            VOICE_LIVE_FW_THREADS: String(this.numThreads), VOICE_LIVE_FW_PROMPT: manifest.python.initialPrompt ?? '',
          },
        });
      } catch (error) { throw new VoiceLiveError('python-runtime', `Не удалось запустить процесс распознавания: ${error?.message ?? error}`, { retryable: true }); }
      this.worker = child;
      this.workerStderr = '';
      signal?.addEventListener('abort', onAbort, { once: true });
      readyTimer = setTimeout(() => {
        try { child.kill(); } catch { /* gone */ }
        settleReady(new VoiceLiveError('python-timeout', 'Модель Whisper code-switch не загрузилась за 120 секунд.', { retryable: true }));
      }, WORKER_READY_TIMEOUT_MS);
      createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', line => {
        let message;
        try { message = JSON.parse(line); } catch { return; }
        if (message.ready === true) { settleReady(); return; }
        const pending = this.pending.get(message.id);
        if (pending === undefined) return;
        this.pending.delete(message.id);
        if (message.ok === true) pending.resolve(String(message.text ?? '').replace(/\s+/g, ' ').trim());
        else pending.reject(new VoiceLiveError('engine', `Whisper code-switch: ${message.error ?? 'unknown error'}`, { retryable: true }));
      });
      child.stderr.on('data', chunk => { this.workerStderr = tail(this.workerStderr + chunk.toString('utf8')); });
      child.on('error', error => {
        settleReady(new VoiceLiveError('python-runtime', `Процесс распознавания не запустился: ${error.message}`, { retryable: true }));
      });
      child.on('exit', (code, exitSignal) => {
        if (this.worker === child) this.worker = undefined;
        const detail = tail(this.workerStderr.trim(), 1800);
        const error = new VoiceLiveError('python-runtime', `Процесс распознавания завершился (${code ?? exitSignal})${detail ? `: ${detail}` : ''}`, { retryable: true });
        settleReady(error);
        for (const pending of this.pending.values()) pending.reject(error);
        this.pending.clear();
      });
      try { await ready; } catch (error) {
        if (this.worker === child) this.worker = undefined;
        try { child.kill(); } catch { /* gone */ }
        throw error;
      }
    })();
    this.workerStarting = starting;
    try { await starting; } finally { if (this.workerStarting === starting) this.workerStarting = undefined; }
  }

  /**
   * @param {Buffer} pcm signed 16-bit little-endian mono 16 kHz
   * @param {AbortSignal} [signal]
   */
  async transcribe(pcm, signal) {
    throwIfAborted(signal);
    if (!this.ready) throw new VoiceLiveError('stt-unavailable', 'Whisper code-switch is still being prepared', { retryable: true });
    await this.startWorker(signal);
    throwIfAborted(signal);
    const id = this.nextRequestId++;
    const worker = this.worker;
    if (worker === undefined) throw new VoiceLiveError('python-runtime', 'Процесс распознавания недоступен.', { retryable: true });
    return await new Promise((resolvePromise, reject) => {
      const cleanup = () => { signal?.removeEventListener('abort', onAbort); this.pending.delete(id); };
      const onAbort = () => { cleanup(); reject(abortError(signal)); };
      this.pending.set(id, {
        resolve: value => { cleanup(); resolvePromise(value); },
        reject: error => { cleanup(); reject(error); },
      });
      signal?.addEventListener('abort', onAbort, { once: true });
      try { worker.stdin.write(`${JSON.stringify({ id, pcm: pcm.toString('base64') })}\n`); }
      catch (error) { cleanup(); reject(new VoiceLiveError('python-runtime', `Не удалось передать звук распознавателю: ${error?.message ?? error}`, { retryable: true })); }
    });
  }

  async dispose() {
    this.cancel();
    for (const pending of this.pending.values()) pending.reject(new DOMException('Voice Live STT disposed', 'AbortError'));
    this.pending.clear();
    const worker = this.worker;
    this.worker = undefined;
    if (worker !== undefined) { try { worker.kill(); } catch { /* already gone */ } }
    this.listeners.clear();
  }
}
