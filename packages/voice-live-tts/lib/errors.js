/** Stable error categories shared by the loader, runtime and UI. */

const RETRYABLE = new Set(['offline', 'network', 'http', 'timeout', 'integrity', 'storage', 'extraction', 'runtime', 'engine']);

export class VoiceLiveError extends Error {
  /**
   * @param {string} code machine-readable category
   * @param {string} message diagnostic without user text or credentials
   * @param {{cause?: unknown, retryable?: boolean, status?: number}} [options]
   */
  constructor(code, message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'VoiceLiveError';
    this.code = code;
    this.retryable = options.retryable ?? RETRYABLE.has(code);
    if (options.status !== undefined) this.status = options.status;
  }
}

/** Error raised by the synthesis provider with the failure vocabulary DSH consumers understand. */
export class LocalSynthesisError extends Error {
  constructor(code, message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'SpeechSynthesisError';
    this.code = code;
  }
}

export function abortReason(signal) {
  if (signal?.reason !== undefined) return signal.reason;
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

export function throwIfAborted(signal) {
  if (signal?.aborted) throw abortReason(signal);
}

export function isAbort(error, signal) {
  return signal?.aborted === true
    || error?.name === 'AbortError'
    || error?.code === 'ABORT_ERR';
}

export function isStorageCode(code) {
  return code === 'EACCES' || code === 'EPERM' || code === 'ENOSPC' || code === 'EROFS'
    || code === 'ENOTDIR' || code === 'EISDIR' || code === 'ENAMETOOLONG' || code === 'EMFILE'
    || code === 'ENFILE' || code === 'EEXIST';
}

export function storageError(error, action = 'access the model cache') {
  const detail = error?.code ? `${error.code}: ${error.message}` : (error?.message ?? String(error));
  return new VoiceLiveError('storage', `Could not ${action}: ${detail}`, { cause: error });
}

export function errorSummary(error) {
  if (error instanceof VoiceLiveError) {
    return { code: error.code, message: error.message, retryable: error.retryable, ...(error.status === undefined ? {} : { status: error.status }) };
  }
  return { code: 'internal', message: error instanceof Error ? error.message : String(error), retryable: false };
}
