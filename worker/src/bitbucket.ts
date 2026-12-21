// Bitbucket calls. The token lives only in the Worker: no agent and no workshop job ever gets it.
import type { FileChange } from './patch.ts';

/** Who Durga's commits are from. Pull requests show the access token's own name, set when the token is made. */
export const COMMIT_AUTHOR = 'Durga Engineer <durga-engineer@noreply.invalid>';
export interface Repo { workspace: string; slug: string; token: string }
export class BitbucketError extends Error {
  readonly status: number;
  constructor(what: string, status: number) { super(`${what} failed (${status}).`); this.status = status; }
}
const HASH = /^[0-9a-f]{40}$/;

export class Bitbucket {
  private repo: Repo;
  private http: typeof fetch;
  constructor(repo: Repo, http: typeof fetch = (...a) => fetch(...a)) { this.repo = repo; this.http = http; }
  private async call(what: string, path: string, init: RequestInit = {}): Promise<Response> {
    const { workspace, slug, token } = this.repo;
    const r = await this.http(`https://api.bitbucket.org/2.0/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(slug)}${path}`,
      { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
    if (!r.ok) {
      // The reply may quote what we sent, so only the status is kept.
      await r.body?.cancel();
      throw new BitbucketError(what, r.status);
    }
    return r;
  }
  private json(what: string, path: string, body: unknown) {
    return this.call(what, path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }
  private hash(what: string, value: unknown): string {
    if (typeof value !== 'string' || !HASH.test(value)) throw new BitbucketError(what, 0);
    return value;
  }

  async head(branch: string): Promise<string> {
    const r: any = await (await this.call('Reading the branch', `/refs/branches/${encodeURIComponent(branch)}`)).json();
    return this.hash('Reading the branch', r.target?.hash);
  }
  async createBranch(name: string, commit: string): Promise<void> {
    await (await this.json('Creating the branch', '/refs/branches', { name, target: { hash: commit } })).body?.cancel();
  }
  async readFile(commit: string, path: string): Promise<string | null> {
    try {
      return await (await this.call('Reading a file', `/src/${this.hash('Reading a file', commit)}/${path.split('/').map(encodeURIComponent).join('/')}`)).text();
    } catch (e) {
      if (e instanceof BitbucketError && e.status === 404) return null;
      throw e;
    }
  }
  /** Every file path under one folder. */
  async list(commit: string, folder: string): Promise<string[]> {
    const paths: string[] = [], at = `/src/${this.hash('Listing files', commit)}/${encodeURIComponent(folder)}/`;
    // Bitbucket refuses a page number here, so we follow its own "next" link. Only one inside this listing is followed, so the token goes nowhere else.
    const base = `https://api.bitbucket.org/2.0/repositories/${encodeURIComponent(this.repo.workspace)}/${encodeURIComponent(this.repo.slug)}`;
    let path = `${at}?max_depth=6&pagelen=100`;
    for (let page = 1; page <= 5; page++) {
      const r: any = await (await this.call('Listing files', path)).json();
      for (const v of r.values ?? []) if (v.type === 'commit_file' && typeof v.path === 'string') paths.push(v.path);
      if (!r.next) return paths;
      if (typeof r.next !== 'string' || !r.next.startsWith(base + at)) throw new BitbucketError('Listing files', 0);
      path = r.next.slice(base.length);
    }
    throw new BitbucketError('Listing files', 0); // too many files: never work on half a shop
  }
  /** Refused by Bitbucket if the branch is no longer at `parent`. Returns the new commit. */
  async commit(branch: string, parent: string, message: string, changes: FileChange[]): Promise<string> {
    const form = new FormData();
    form.set('branch', branch); form.set('parents', parent); form.set('message', message);
    form.set('author', COMMIT_AUTHOR);
    for (const c of changes) c.content === null ? form.append('files', c.path) : form.set(`/${c.path}`, c.content);
    await (await this.call('Saving the code', '/src', { method: 'POST', body: form })).body?.cancel();
    return this.head(branch);
  }
  async openPullRequest(title: string, description: string, source: string, destination: string): Promise<{ id: number; url: string }> {
    const r: any = await (await this.json('Opening the pull request', '/pullrequests', {
      title, description, source: { branch: { name: source } }, destination: { branch: { name: destination } }, close_source_branch: false,
    })).json();
    if (!Number.isInteger(r.id) || typeof r.links?.html?.href !== 'string') throw new BitbucketError('Opening the pull request', 0);
    return { id: r.id, url: r.links.html.href };
  }
  async merge(id: number, message: string): Promise<string> {
    const r: any = await (await this.json('Merging', `/pullrequests/${id}/merge`, { type: 'pullrequest', message, merge_strategy: 'merge_commit' })).json();
    return this.hash('Merging', r.merge_commit?.hash);
  }
  /** Shows a result on the commit, and so on its pull request. */
  async setStatus(commit: string, key: string, state: 'INPROGRESS' | 'SUCCESSFUL' | 'FAILED', name: string, description: string, url: string): Promise<void> {
    await (await this.json('Showing the result', `/commit/${this.hash('Showing the result', commit)}/statuses/build`, { key, state, name, description: description.slice(0, 250), url })).body?.cancel();
  }
}
