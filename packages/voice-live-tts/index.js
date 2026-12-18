/** Host half of Voice Live local speech: automatic model preparation and a local DSH TTS provider. */

import { LocalTtsRuntime, packageVersion } from './lib/runtime.js';
import { registerStatusRoutes } from './lib/status-http.js';
import { runRegistrySelfCheck } from './lib/self-check.js';

export const name = 'voice-live-tts';
export const inject = ['textToSpeech'];

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx Host context supplied by DSH
 * @param {{cacheDir?: string, numThreads?: number}} [config]
 */
export function apply(ctx, config = {}) {
  const cacheDir = typeof config.cacheDir === 'string' && config.cacheDir.length > 0 ? config.cacheDir : undefined;
  const numThreads = Number.isInteger(config.numThreads) ? config.numThreads : undefined;
  const runtime = new LocalTtsRuntime({ cacheDir, numThreads });
  const provider = runtime.createProvider();
  const version = packageVersion();
  const selection = {
    current() {
      const snapshot = ctx.textToSpeech.snapshot();
      const registered = snapshot.providers.find(candidate => candidate.id === runtime.manifest.providerId);
      return registered?.voice ?? runtime.manifest.voices[0].id;
    },
    async select(voice) {
      await ctx.textToSpeech.configure({ voice });
    },
  };
  ctx.effect(() => ctx.textToSpeech.register(provider), 'voice-live-tts: provider');
  ctx.effect(() => {
    runtime.preparation.start();
    return () => runtime.dispose();
  }, 'voice-live-tts: preparation');
  ctx.effect(() => {
    let active = true;
    let checking = false;
    let lastReadyRevision = -1;
    const unsubscribe = runtime.preparation.subscribe(() => {
      const state = runtime.preparation.snapshot();
      if (!active || checking || state.phase !== 'ready' || state.revision === lastReadyRevision) return;
      checking = true;
      lastReadyRevision = state.revision;
      const signal = AbortSignal.any([AbortSignal.timeout(15000), runtime.shutdownSignal]);
      void runRegistrySelfCheck(ctx.textToSpeech, { cacheDir: runtime.cacheDir, version, signal })
        .finally(() => { checking = false; });
    });
    return () => {
      active = false;
      unsubscribe();
      runtime.shutdownController.abort(new DOMException('Voice Live plugin disposed', 'AbortError'));
    };
  }, 'voice-live-tts: registered-provider self-check');
  ctx.inject(['webServer'], scope => {
    scope.effect(() => registerStatusRoutes(scope.webServer, {
      manager: runtime.preparation, manifest: runtime.manifest, version, selection,
    }), 'voice-live-tts: status routes');
  });
}
