// A tiny hash router. Pages are `#/floor`, `#/decisions`, `#/work`, `#/work/<id>`,
// `#/proof/<id>`, `#/memory`, `#/costs`, `#/setup`, `#/recorded`. No router library.
import { useEffect, useState } from 'react';

export type Page =
  | 'floor' | 'decisions' | 'work' | 'proof' | 'memory' | 'costs' | 'setup' | 'recorded';

export interface Route { page: Page; id: string | null }

const PAGES: Page[] = ['floor', 'decisions', 'work', 'proof', 'memory', 'costs', 'setup', 'recorded'];

function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const parts = raw.split('/');
  const head = parts[0] ?? '';
  const page: Page = (PAGES as string[]).includes(head) ? (head as Page) : 'floor';
  const id = parts.slice(1).filter(Boolean).join('/') || null;
  if ((page === 'work' || page === 'proof') && id) return { page, id };
  return { page, id: null };
}

export function currentRoute(): Route {
  return parseHash(window.location.hash);
}

export function navigate(hash: string): void {
  window.location.hash = hash;
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => currentRoute());
  useEffect(() => {
    const onHash = () => setRoute(currentRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}
