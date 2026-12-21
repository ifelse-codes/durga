// Test-only Worker: lets the runtime test call LiveShop directly. Never deployed.
import worker, { type Env } from '../src/shop-host.ts';
export { LiveShop } from '../src/shop-host.ts';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const u = new URL(request.url);
    if (u.pathname === '/__do') {
      const { slug, calls } = (await request.json()) as { slug: string; calls: [string, ...unknown[]][] };
      const stub: any = env.SHOPS.getByName(slug);
      return Response.json(await Promise.all(calls.map(([name, ...args]) => stub[name](...args))));
    }
    if (u.pathname === '/__try') {
      const { slug, calls } = (await request.json()) as { slug: string; calls: [string, ...unknown[]][] };
      const stub: any = env.SHOPS.getByName(slug);
      const results: { ok: boolean; value?: unknown; error?: string }[] = [];
      for (const [name, ...args] of calls) {
        try {
          results.push({ ok: true, value: await stub[name](...args) });
        } catch (error) {
          results.push({ ok: false, error: error instanceof Error ? error.message : String(error) });
        }
      }
      return Response.json(results);
    }
    return worker.fetch(request as any, env);
  },
};
