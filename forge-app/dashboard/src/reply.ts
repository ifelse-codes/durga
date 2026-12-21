// Checks the shape of every resolver reply. Anything that is not exactly
// `{ ok: true, data }` or `{ ok: false, error: { code, message } }` is refused.
import type { Reply } from '../../../contracts/api.ts';

export interface PlainError { code: string; message: string }

function isPlainError(value: unknown): value is PlainError {
  if (typeof value !== 'object' || value === null) return false;
  const e = value as Record<string, unknown>;
  return typeof e.code === 'string' && typeof e.message === 'string';
}

/** True only when the value is a well-formed successful reply. */
export function isOkReply<T>(value: unknown): value is { ok: true; data: T } {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return r.ok === true && r.data !== undefined;
}

/** True only when the value is a well-formed failure reply. */
export function isErrReply(value: unknown): value is { ok: false; error: PlainError } {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return r.ok === false && isPlainError(r.error);
}

/**
 * Normalise anything the bridge returns into a typed `Reply`. A malformed reply
 * becomes a failure whose message is safe to show.
 */
export function checkReply<T>(value: unknown): Reply<T> {
  if (isOkReply<T>(value)) return { ok: true, data: value.data };
  if (isErrReply(value)) return { ok: false, error: value.error };
  return { ok: false, error: { code: 'bad_reply', message: 'Durga sent an unexpected reply.' } };
}

/** Turn a thrown value into a plain, showable error. */
export function errorToMessage(thrown: unknown): string {
  if (thrown instanceof Error && thrown.message) return thrown.message;
  if (typeof thrown === 'string' && thrown) return thrown;
  return 'Something went wrong.';
}
