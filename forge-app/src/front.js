// The one door from this Forge app to the front door. Every resolver and every
// Rovo tool goes through `ask`. Nothing here logs payloads or answers, and no
// account ID is ever sent: the front door reads who is calling from the
// Forge Invocation Token, not from the body.
const { invokeRemote } = require('@forge/api');

/** The answer when the front door cannot be reached or sends nothing sensible. */
const OFFLINE = { ok: false, error: { code: 'offline', message: 'Durga did not answer. Please try again.' } };

/** True only for a well-formed reply: `{ ok: true, data }` or `{ ok: false, error: { code, message } }`. */
function isReply(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  if (value.ok === true && Object.prototype.hasOwnProperty.call(value, 'data')) return true;
  if (value.ok === false && value.error && typeof value.error === 'object' &&
    typeof value.error.code === 'string' && typeof value.error.message === 'string') return true;
  return false;
}

async function askWith(remote, name, payload) {
  try {
    const response = await remote('front-door', {
      path: '/forge/api',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, payload }),
    });
    if (!response || !response.ok) return OFFLINE;
    const value = await response.json();
    return isReply(value) ? value : OFFLINE;
  } catch {
    return OFFLINE;
  }
}

/** Call the front door. `name` is an Api key; `payload` holds only its declared fields. */
const ask = (name, payload) => askWith(invokeRemote, name, payload);

module.exports = { ask, askWith, OFFLINE };
