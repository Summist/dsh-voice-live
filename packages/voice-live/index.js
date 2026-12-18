/** Host half of Voice Live: selectable local STT (bilingual Whisper or fast GigaAM), steering and local TTS. */

import { join } from 'node:path';
import { homedir } from 'node:os';
import { LocalSttRuntime, UnconfiguredSttRuntime } from './lib/stt.js';
import { CodeSwitchSttRuntime } from './lib/codeswitch-stt.js';
import { LocalWakeRuntime, DEFAULT_KEYWORD, DEFAULT_ALIASES } from './lib/wake-word.js';
import { SileroVadRuntime } from './lib/vad.js';
import { VoiceLiveService, normalizePreferences, TTS_VOICE_IDS, STT_ENGINE_IDS } from './lib/service.js';
import { registerVoiceLiveRoutes } from './lib/http.js';

export const name = 'voice-live';
export const inject = ['textToSpeech', 'sessionController'];

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{sttCacheDir?: string, wakeCacheDir?: string, vadCacheDir?: string, wakeKeyword?: string, wakeAliases?: string[], outputVolume?: number, speechRate?: number, microphoneId?: string, sttEngine?: 'codeswitch'|'gigaam'}} [config]
 */
export function apply(ctx, config = {}) {
  const cacheDir = typeof config.sttCacheDir === 'string' && config.sttCacheDir.length ? config.sttCacheDir : join(homedir(), '.dsh', 'voice-live', 'stt');
  const sttEngine = STT_ENGINE_IDS.includes(config.sttEngine) ? config.sttEngine : null;
  const stt = sttEngine === 'codeswitch' ? new CodeSwitchSttRuntime({ cacheDir })
    : sttEngine === 'gigaam' ? new LocalSttRuntime({ cacheDir })
      : new UnconfiguredSttRuntime();
  const wakeDir = typeof config.wakeCacheDir === 'string' && config.wakeCacheDir.length ? config.wakeCacheDir : join(homedir(), '.dsh', 'voice-live', 'wake');
  const wake = new LocalWakeRuntime({ cacheDir: wakeDir });
  const vad = new SileroVadRuntime({ cacheDir: typeof config.vadCacheDir === 'string' && config.vadCacheDir.length ? config.vadCacheDir : join(homedir(), '.dsh', 'voice-live', 'vad') });
  const keyword = typeof config.wakeKeyword === 'string' && config.wakeKeyword.trim().length >= 3 ? config.wakeKeyword.trim() : DEFAULT_KEYWORD;
  const aliases = Array.isArray(config.wakeAliases) && config.wakeAliases.every(value => typeof value === 'string') ? config.wakeAliases : [...DEFAULT_ALIASES];
  const activeTts = ctx.textToSpeech.snapshot().providers.find(provider => provider.id === 'voice-live-local');
  const audioPrefs = normalizePreferences({
    volume: config.outputVolume, rate: config.speechRate, microphoneId: config.microphoneId, ttsVoice: config.ttsVoice,
    phraseEndDelayMs: config.phraseEndDelayMs, vadThreshold: config.vadThreshold, vadMinSpeechMs: config.vadMinSpeechMs,
    vadMaxPhraseSec: config.vadMaxPhraseSec, wakeFeedMs: config.wakeFeedMs, sttEngine,
  });
  if (TTS_VOICE_IDS.includes(activeTts?.voice)) audioPrefs.ttsVoice = activeTts.voice;
  const persistSettings = async (next, preferences) => {
    const editor = ctx.get('configEditor');
    const entry = ctx.fiber?.entry;
    if (editor === undefined || entry === undefined) throw new Error('DSH configEditor is unavailable');
    await editor.edit(entry, current => ({
      ...current, wakeKeyword: next.keyword, wakeAliases: [...next.aliases],
      outputVolume: preferences.volume, speechRate: preferences.rate, microphoneId: preferences.microphoneId, ttsVoice: preferences.ttsVoice,
      phraseEndDelayMs: preferences.phraseEndDelayMs, vadThreshold: preferences.vadThreshold, vadMinSpeechMs: preferences.vadMinSpeechMs,
      vadMaxPhraseSec: preferences.vadMaxPhraseSec, wakeFeedMs: preferences.wakeFeedMs, sttEngine: preferences.sttEngine,
    }));
  };
  const service = new VoiceLiveService({ ctx, stt, wake, vad, wakeConfig: { keyword, aliases }, audioPrefs, persistSettings });
  ctx.on('session/event', (session, event) => { service.onSessionEvent(session, event); });
  // Observe only: both continuations still return DSH's own answer/outcome. Voice never grants approval.
  // prepend makes this the outermost waterfall observer; next() still reaches every DSH answerer.
  ctx.on('user-questions/request', async (request, next) => {
    const pending = next();
    const id = service.observeQuestion(request, pending);
    try { return await service.awaitInteraction(id, pending); } finally { service.finishInteraction(id); }
  }, { prepend: true });
  ctx.on('approval/request', async (request, next) => {
    const pending = next();
    const id = service.observeApproval(request, pending);
    try { return await pending; } finally { service.finishInteraction(id); }
  }, { prepend: true });
  ctx.effect(() => {
    stt.preparation.start();
    wake.preparation.start();
    vad.start();
    return () => service.dispose();
  }, 'voice-live: transcription, wake-word preparation and routing');
  ctx.inject(['webServer'], scope => {
    scope.effect(() => registerVoiceLiveRoutes(scope.webServer, service), 'voice-live: local status and audio routes');
  });
}
