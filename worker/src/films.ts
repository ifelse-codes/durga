// Where finished films go. The Worker owns the storage credentials; workshop jobs never see them.
export interface Films {
  upload(o: { name: string; bytes: ArrayBuffer; type: string }): Promise<{ url: string } | null>;
}

/** Nothing is stored while Loom is not connected. A missing film is reported as missing. */
export const noFilms: Films = { upload: async () => null };

/** One film, before or after, may not be larger than this. */
export const MAX_FILM_BYTES = 40 * 1024 * 1024;

export type FilmWhich = 'before' | 'after';
export const isFilmWhich = (value: unknown): value is FilmWhich => value === 'before' || value === 'after';

/** Films kept in Workers KV under a long random name. Only someone given the link can watch it. */
export const KV_MAX = 25 * 1024 * 1024;
export const FILM_DAYS = 90;
export const FILM_PATH = /^\/films\/([0-9a-f]{32})\.(webm|mp4)$/;
export function kvFilms(kv: KVNamespace, publicUrl: string, id = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')): Films {
  return {
    async upload({ bytes, type }) {
      if (bytes.byteLength > KV_MAX || !/^video\/(webm|mp4)$/.test(type)) return null;
      const key = id(), ext = type === 'video/webm' ? 'webm' : 'mp4';
      await kv.put(`film:${key}`, bytes, { expirationTtl: FILM_DAYS * 86_400, metadata: { type } });
      return { url: `${publicUrl}/films/${key}.${ext}` };
    },
  };
}
/** Serves one film. Anything not exactly a stored film is a plain 404.
 * Opened directly, the browser plays it inside a page made for it, which the CSP also covers: media must be allowed from here. */
export async function serveFilm(kv: KVNamespace, pathname: string): Promise<Response> {
  const m = FILM_PATH.exec(pathname);
  if (!m) return new Response(null, { status: 404 });
  const { value, metadata } = await kv.getWithMetadata<{ type: string }>(`film:${m[1]}`, 'arrayBuffer');
  const type = metadata?.type;
  if (!value || (type !== 'video/webm' && type !== 'video/mp4') || type.slice(6) !== m[2]) return new Response(null, { status: 404 });
  return new Response(value, { headers: { 'content-type': type, 'cache-control': 'public, max-age=86400, immutable', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline', 'content-security-policy': "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'", 'accept-ranges': 'none' } });
}
