// Gets one installation ready: its own branch of the demo shop, and its own live copy. Safe to run again after a crash.
import type { FileChange } from './patch.ts';
import type { Shop } from './steps.ts';
import SEED from './seed.json' with { type: 'json' };

export interface SetupCode {
  head(branch: string): Promise<string>;
  readFile(commit: string, path: string): Promise<string | null>;
  createBranch(name: string, commit: string): Promise<void>;
  commit(branch: string, parent: string, message: string, changes: FileChange[]): Promise<string>;
}
const MARK = 'installation.json';
/** Lower case letters and digits only, and long enough that nobody can guess another site's shop. */
export function newSlug(): string {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => abc[b % 32]).join('');
}
export async function prepareShop(code: SetupCode, shop: Pick<Shop, 'live' | 'save' | 'goLive'>, slug: string, seed: Record<string, string> = SEED): Promise<string> {
  const files = Object.entries(seed).map(([path, content]) => ({ path, content })), branch = `shop/${slug}`;
  const at = (b: string) => code.head(b).catch((e) => { if (e?.status === 404) return null; throw e; });
  let head = await at(branch);
  if (head === null) {
    let main = await code.head('main');
    if ((await code.readFile(main, 'shop/index.html')) === null) main = await code.commit('main', main, 'Add the Fernhill Pottery demo shop', files);
    await code.createBranch(branch, main);
    head = main;
  }
  // The branch starts from exactly the files that go live, whatever happened on main since.
  if ((await code.readFile(head, MARK)) === null) head = await code.commit(branch, head, 'Start a shop for a new installation', [...files, { path: MARK, content: JSON.stringify({ shop: slug }) + '\n' }]);
  if ((await shop.live()) === null) {
    await shop.save(head, Object.fromEntries(files.filter((f) => !f.path.startsWith('shop/test/')).map((f) => [f.path.slice(5), f.content])));
    await shop.goLive(head);
  }
  return head;
}
