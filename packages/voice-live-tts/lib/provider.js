/** Adapter from the local engine to the DSH SynthesisProvider contract. */

import {
  LocalSynthesisError, VoiceLiveError, abortReason, isAbort,
} from './errors.js';

function availabilityOf(state) {
  if (state.phase === 'ready') return { phase: 'ready' };
  if (state.phase === 'failed' || state.phase === 'cancelled') {
    return { phase: 'failed', message: state.error?.message ?? 'Local voice preparation failed' };
  }
  if (state.phase === 'downloading') {
    return { phase: 'failed', message: `Voice Live is preparing local voices: downloading, ${state.percent}%` };
  }
  return { phase: 'failed', message: `Voice Live is preparing local voices: ${state.phase}` };
}

/**
 * @param {{manifest: object, preparation: import('./preparation.js').TtsPreparation, engine: import('./engine.js').LocalTtsEngine}} options
 */
export function createLocalTtsProvider({ manifest, preparation, engine }) {
  const info = Object.freeze({
    id: manifest.providerId,
    name: 'Voice Live (local)',
    location: 'host-local',
    audio: Object.freeze({ encoding: 'pcm-s16le', sampleRate: manifest.sampleRate }),
    maxCharacters: manifest.maxCharacters,
    voices: Object.freeze(manifest.voices.map(voice => voice.id)),
  });
  const availability = {
    snapshot: () => availabilityOf(preparation.snapshot()),
    subscribe: listener => preparation.subscribe(listener),
  };

  return {
    info,
    availability,
    async *synthesize(input, signal) {
      signal?.throwIfAborted();
      const state = preparation.snapshot();
      if (state.phase !== 'ready') {
        throw new LocalSynthesisError('service-unavailable', `Voice Live is not ready yet (${state.phase}). Check preparation progress in the Voice Live plugin.`);
      }
      if (!info.voices.includes(input.voice)) {
        throw new LocalSynthesisError('text-rejected', `Voice Live does not offer the voice ${String(input.voice)}.`);
      }
      if (typeof input.text !== 'string' || input.text.trim().length === 0) {
        throw new LocalSynthesisError('text-rejected', 'Voice Live needs non-empty text to synthesize.');
      }
      if (input.text.length > info.maxCharacters) {
        throw new LocalSynthesisError('text-rejected', `Voice Live accepts at most ${info.maxCharacters} characters per request.`);
      }
      try {
        for await (const chunk of engine.synthesize(input, signal)) {
          signal?.throwIfAborted();
          yield chunk;
        }
      } catch (error) {
        if (signal?.aborted || isAbort(error, signal)) throw abortReason(signal ?? undefined);
        if (error instanceof LocalSynthesisError) throw error;
        if (error instanceof VoiceLiveError) {
          if (error.code === 'text-rejected') throw new LocalSynthesisError('text-rejected', error.message, { cause: error });
          if (error.code === 'runtime-missing' || error.code === 'runtime-version') throw new LocalSynthesisError('service-unavailable', error.message, { cause: error });
          if (error.code === 'timeout') throw new LocalSynthesisError('timeout', error.message, { cause: error });
          throw new LocalSynthesisError('service-error', error.message, { cause: error });
        }
        throw new LocalSynthesisError('service-error', error instanceof Error ? error.message : String(error), { cause: error });
      }
    },
  };
}
