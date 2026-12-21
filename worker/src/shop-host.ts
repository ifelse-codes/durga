// Serves one live shop per slug. Each shop is a Durable Object with its own versions and file rows.
import { DurableObject } from 'cloudflare:workers';

export interface Env {
  SHOPS: DurableObjectNamespace<LiveShop>;
}

type Row = Record<string, SqlStorageValue>;

const COMMIT_PATTERN = /^[0-9a-fA-F]{40}$/;
const PATH_PATTERN = /^[A-Za-z0-9_.\/-]+$/;
const EXTENSION_PATTERN = /\.(html|css|js|json|svg)$/;
const SLUG_PATTERN = /^[a-z0-9]{20,40}$/;

const MAX_FILES = 80;
const MAX_FILE_CHARS = 300_000;
const MAX_TOTAL_CHARS = 1_500_000;
const KEEP_VERSIONS = 20;

const SECURITY_HEADERS: Record<string, string> = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

const NOT_FOUND_PAGE = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Not found</title>\n</head>\n<body>\n<p>This page is not here.</p>\n</body>\n</html>\n';

function securityHeaders(extra: Record<string, string> = {}): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  for (const [name, value] of Object.entries(extra)) headers.set(name, value);
  return headers;
}

function checkCommit(commit: string): void {
  if (typeof commit !== 'string' || !COMMIT_PATTERN.test(commit)) {
    throw new Error('A commit must be 40 hex characters.');
  }
}

function checkPath(path: string): void {
  if (typeof path !== 'string' || path.length < 1 || path.length > 120) {
    throw new Error('A file path must be between 1 and 120 characters.');
  }
  if (!PATH_PATTERN.test(path) || path.startsWith('/') || path.includes('..') || path.includes('//')) {
    throw new Error('That file path is not allowed.');
  }
  for (const part of path.split('/')) {
    if (!part || part.startsWith('.')) throw new Error('That file path is not allowed.');
  }
  if (!EXTENSION_PATTERN.test(path)) {
    throw new Error('That file ending is not allowed.');
  }
}

function contentType(path: string): string {
  if (path.endsWith('.html')) return 'text/html; charset=utf-8';
  if (path.endsWith('.css')) return 'text/css';
  if (path.endsWith('.js')) return 'text/javascript';
  if (path.endsWith('.json')) return 'application/json';
  if (path.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

function notFound(head: boolean): Response {
  return new Response(head ? null : NOT_FOUND_PAGE, {
    status: 404,
    headers: securityHeaders({ 'content-type': 'text/html; charset=utf-8' }),
  });
}

export class LiveShop extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS versions (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        commit_sha TEXT NOT NULL UNIQUE,
        saved_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS files (
        commit_sha TEXT NOT NULL,
        path TEXT NOT NULL,
        content TEXT NOT NULL,
        PRIMARY KEY (commit_sha, path)
      );
      CREATE TABLE IF NOT EXISTS pointer (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        live TEXT,
        previous TEXT,
        changed_at TEXT,
        undo_from TEXT,
        undo_to TEXT
      );
      CREATE TABLE IF NOT EXISTS history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        action TEXT NOT NULL,
        commit_sha TEXT NOT NULL,
        previous TEXT
      );
    `);
  }

  private one(sql: string, ...args: SqlStorageValue[]): Row | undefined {
    return this.ctx.storage.sql.exec<Row>(sql, ...args).toArray()[0];
  }

  async save(commit: string, files: Record<string, string>): Promise<void> {
    checkCommit(commit);
    if (!files || typeof files !== 'object' || Array.isArray(files)) {
      throw new Error('Files must be an object.');
    }
    const paths = Object.keys(files);
    if (paths.length < 1 || paths.length > MAX_FILES) {
      throw new Error(`A version must have between 1 and ${MAX_FILES} files.`);
    }
    let total = 0;
    for (const path of paths) {
      checkPath(path);
      const content = files[path];
      if (typeof content !== 'string') throw new Error('File content must be text.');
      if (content.length > MAX_FILE_CHARS) throw new Error('A file is too large.');
      total += content.length;
    }
    if (total > MAX_TOTAL_CHARS) throw new Error('The version is too large.');
    if (!Object.prototype.hasOwnProperty.call(files, 'index.html')) {
      throw new Error('A version must include index.html.');
    }

    const existing = this.one('SELECT commit_sha FROM versions WHERE commit_sha = ?', commit);
    if (existing) {
      const rows = this.ctx.storage.sql.exec<Row>('SELECT path, content FROM files WHERE commit_sha = ?', commit).toArray();
      if (rows.length !== paths.length) throw new Error('This commit is already saved with different content.');
      for (const row of rows) {
        const path = row.path as string;
        if (!Object.prototype.hasOwnProperty.call(files, path) || files[path] !== row.content) {
          throw new Error('This commit is already saved with different content.');
        }
      }
      return;
    }

    this.ctx.storage.transactionSync(() => {
      const now = new Date().toISOString();
      this.ctx.storage.sql.exec('INSERT INTO versions (commit_sha, saved_at) VALUES (?, ?)', commit, now);
      for (const path of paths) {
        this.ctx.storage.sql.exec('INSERT INTO files (commit_sha, path, content) VALUES (?, ?, ?)', commit, path, files[path]);
      }
      const pointer = this.one('SELECT live, previous FROM pointer WHERE id = 1');
      const keep = new Set<string>();
      if (pointer?.live) keep.add(pointer.live as string);
      if (pointer?.previous) keep.add(pointer.previous as string);
      const all = this.ctx.storage.sql.exec<Row>('SELECT commit_sha FROM versions ORDER BY seq DESC').toArray();
      for (const row of all.slice(0, KEEP_VERSIONS)) keep.add(row.commit_sha as string);
      for (const row of all) {
        const old = row.commit_sha as string;
        if (keep.has(old)) continue;
        this.ctx.storage.sql.exec('DELETE FROM files WHERE commit_sha = ?', old);
        this.ctx.storage.sql.exec('DELETE FROM versions WHERE commit_sha = ?', old);
      }
    });
  }

  async goLive(commit: string): Promise<{ commit: string; previous: string | null }> {
    checkCommit(commit);
    return this.ctx.storage.transactionSync(() => {
      if (!this.one('SELECT commit_sha FROM versions WHERE commit_sha = ?', commit)) {
        throw new Error('That version has not been saved.');
      }
      const current = this.one('SELECT live, previous FROM pointer WHERE id = 1');
      if (current && current.live === commit) {
        return { commit, previous: (current.previous as string | null) ?? null };
      }
      const previous = current ? ((current.live as string | null) ?? null) : null;
      const now = new Date().toISOString();
      if (current) {
        this.ctx.storage.sql.exec('UPDATE pointer SET live = ?, previous = ?, changed_at = ?, undo_from = NULL, undo_to = NULL WHERE id = 1', commit, previous, now);
      } else {
        this.ctx.storage.sql.exec('INSERT INTO pointer (id, live, previous, changed_at) VALUES (1, ?, ?, ?)', commit, previous, now);
      }
      this.ctx.storage.sql.exec('INSERT INTO history (at, action, commit_sha, previous) VALUES (?, ?, ?, ?)', now, 'goLive', commit, previous);
      return { commit, previous };
    });
  }

  async undo(from: string): Promise<{ commit: string; undone: string }> {
    checkCommit(from);
    return this.ctx.storage.transactionSync(() => {
      const current = this.one('SELECT live, previous, undo_from, undo_to FROM pointer WHERE id = 1');
      if (!current) throw new Error('There is no live version to undo.');
      if (current.undo_from === from && current.undo_to && current.live === current.undo_to) {
        return { commit: current.undo_to as string, undone: from };
      }
      if (current.live !== from) throw new Error('That is not the live version.');
      const previous = (current.previous as string | null) ?? null;
      if (!previous) throw new Error('There is no previous version to undo to.');
      const now = new Date().toISOString();
      this.ctx.storage.sql.exec('UPDATE pointer SET live = ?, previous = NULL, changed_at = ?, undo_from = ?, undo_to = ? WHERE id = 1', previous, now, from, previous);
      this.ctx.storage.sql.exec('INSERT INTO history (at, action, commit_sha, previous) VALUES (?, ?, ?, ?)', now, 'undo', previous, from);
      return { commit: previous, undone: from };
    });
  }

  async state(): Promise<{ live: string | null; previous: string | null; changedAt: string | null }> {
    const row = this.one('SELECT live, previous, changed_at FROM pointer WHERE id = 1');
    return {
      live: (row?.live as string | null) ?? null,
      previous: (row?.previous as string | null) ?? null,
      changedAt: (row?.changed_at as string | null) ?? null,
    };
  }

  async read(path: string): Promise<{ commit: string; content: string; type: string } | null> {
    const pointer = this.one('SELECT live FROM pointer WHERE id = 1');
    const live = (pointer?.live as string | null) ?? null;
    if (!live) return null;
    if (path === 'version.json') {
      return {
        commit: live,
        content: JSON.stringify({ version: live.slice(0, 7), commit: live }),
        type: 'application/json',
      };
    }
    if (typeof path !== 'string') return null;
    const row = this.one('SELECT content FROM files WHERE commit_sha = ? AND path = ?', live, path);
    if (!row) return null;
    return { commit: live, content: row.content as string, type: contentType(path) };
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const method = request.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response(null, { status: 405, headers: securityHeaders() });
    }
    const head = method === 'HEAD';
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === '/health') {
      return new Response(head ? null : '{"ok":true}', {
        status: 200,
        headers: securityHeaders({ 'content-type': 'application/json' }),
      });
    }

    const match = /^\/s\/([^/]+)(\/.*)?$/.exec(pathname);
    if (!match) return notFound(head);
    const slug = match[1];
    if (!SLUG_PATTERN.test(slug)) return notFound(head);

    const tail = match[2];
    if (tail === undefined) {
      return new Response(null, {
        status: 308,
        headers: securityHeaders({ location: `/s/${slug}/` }),
      });
    }

    let path: string;
    try {
      path = decodeURIComponent(tail.slice(1));
    } catch {
      return notFound(head);
    }
    if (path === '' || path.endsWith('/')) path += 'index.html';

    const file = await env.SHOPS.getByName(slug).read(path);
    if (!file) return notFound(head);
    return new Response(head ? null : file.content, {
      status: 200,
      headers: securityHeaders({ 'content-type': file.type, 'x-shop-version': file.commit }),
    });
  },
} satisfies ExportedHandler<Env>;
