// The one typed door to the Forge resolvers. `invoke` comes from @forge/bridge
// (the real bridge in production, a fake one in `npm run dev:fake`).
import { invoke } from '@forge/bridge';
import type { Api, Reply } from '../../../contracts/api.ts';
import { checkReply, errorToMessage } from './reply.ts';

export type ApiKey = keyof Api;

/** Call a resolver. Returns `{ ok: true, data }` or `{ ok: false, error }`, never throws. */
export async function call<K extends ApiKey>(
  key: K,
  payload: Api[K]['in'],
): Promise<Reply<Api[K]['out']>> {
  try {
    const value: unknown = await invoke(key, payload);
    return checkReply<Api[K]['out']>(value);
  } catch (thrown) {
    return { ok: false, error: { code: 'error', message: errorToMessage(thrown) } };
  }
}
