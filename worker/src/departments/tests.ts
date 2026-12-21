// Tests: turn a specification into a Praman scenario built only from the shop's hooks.
import type { Ask, Result, Scenario, SourceFile, Spec } from '../../../contracts/departments.ts';
import { DATA_RULE, isObj, str } from './common.ts';
import { readJson, runPair } from './pair.ts';

type StepMade =
  | { note: string; action: 'goto'; path: string }
  | { note: string; action: 'click' | 'dblclick' | 'hover'; selector: string }
  | { note: string; action: 'fill'; selector: string; value: string }
  | { note: string; action: 'type'; selector: string; text: string }
  | { note: string; action: 'press'; selector: string; key: string }
  | { note: string; action: 'waitFor'; selector: string; count?: number };

type CheckMade = { id: string; selector: string; afterStep?: number } & (
  | { kind: 'text' | 'value'; equals: string } | { kind: 'visible'; equals: boolean } | { kind: 'count'; equals: number });

interface ScenarioMade {
  title: string; change: string; steps: StepMade[]; checks: CheckMade[];
  requirements: { id: string; text: string; checks: string[]; regressionCheck?: string }[]; regressionCheck: string;
}

const CLICK = new Set(['click', 'dblclick', 'hover']);
const CHECK_KINDS = new Set(['text', 'value', 'visible', 'count']);

/** shop/hooks.json: which hook is on which page. */
interface HookMap { everyPage: string[]; pages: Record<string, { hooks: string[] }>; goesTo: Record<string, string>; onePerProduct: string[]; many: string[]; carriesProductId: string[] }
function hookMap(files: SourceFile[]): HookMap | null {
  const f = files.find((x) => x.path === 'shop/hooks.json');
  if (!f) return null;
  try { const m = JSON.parse(f.content); return m?.pages && m.everyPage && m.goesTo && m.onePerProduct && m.many && m.carriesProductId ? m : null; } catch { return null; }
}
/** "Inside the mug card, the card" matches nothing. For hooks on the card itself, both names go on one element. */
function exact(sel: string, map: HookMap): string {
  const m = /^(\[data-product-id="[\w-]+"\]) (\[data-testid="([\w-]+)"\])$/.exec(sel);
  return m && map.carriesProductId.includes(m[3]) ? m[2] + m[1] : sel;
}
const fixed = (sc: ScenarioMade, map: HookMap | null): ScenarioMade => !map ? sc : { ...sc,
  steps: sc.steps.map((s) => ('selector' in s ? { ...s, selector: exact(s.selector, map) } : s)), checks: sc.checks.map((c) => ({ ...c, selector: exact(c.selector, map) })) };

/** Walks the steps page by page, so a hook used on the wrong page is refused before a browser starts. */
function wrongPages(sc: ScenarioMade, map: HookMap): string[] {
  const out: string[] = [], at: string[] = [];
  let page = '';
  const look = (sel: string, where: string, counting: boolean) => {
    const id = [...sel.matchAll(/data-testid="([\w-]+)"/g)].at(-1)?.[1];
    if (!id) return;
    if (!map.everyPage.includes(id) && !map.pages[page]?.hooks.includes(id)) {
      const home = Object.keys(map.pages).filter((p) => map.pages[p].hooks.includes(id));
      out.push(`${where} uses ${id}, which is not on ${page}. It is on ${home.join(' and ') || 'no page'}.`);
    }
    if (!counting && map.many.includes(id)) out.push(`${where} uses ${id}, which is on the page many times. Only a count check can use it.`);
    if (!counting && map.onePerProduct.includes(id) && !sel.includes('data-product-id')) out.push(`${where} must name the product for ${id}, like [data-product-id="mug"] [data-testid="${id}"].`);
  };
  sc.steps.forEach((s, i) => {
    if (s.action === 'goto') {
      page = s.path.split(/[?#]/)[0];
      if (page === '/') page = '/index.html';
      if (!map.pages[page]) out.push(`step ${i + 1} opens ${page}, which is not a page. The pages are ${Object.keys(map.pages).join(', ')}.`);
      else if (page === '/product.html' && !/[?&]id=/.test(s.path)) out.push(`step ${i + 1} opens a product page without a product, like /product.html?id=mug.`);
    } else {
      look(s.selector, `step ${i + 1}`, s.action === 'waitFor' && s.count !== undefined);
      const id = [...s.selector.matchAll(/data-testid="([\w-]+)"/g)].at(-1)?.[1];
      if (s.action === 'click' && id && map.goesTo[id]) page = map.goesTo[id];
    }
    at[i] = page;
  });
  for (const c of sc.checks) { page = at[c.afterStep ?? sc.steps.length - 1] ?? page; look(c.selector, `check ${c.id}`, c.kind === 'count'); }
  return out;
}

const makerSystem = `You are the Tests maker. Read the specification, the files and the data-testid hooks in DATA and write a Praman scenario.
Reply with ONLY JSON shaped like:
{"title": "...", "change": "...", "steps": [{"note": "...", "action": "goto", "path": "/product.html?id=mug"}, {"note": "...", "action": "click", "selector": "[data-testid=\\"x\\"]", "checks": [{"id": "c1", "requirement": "R1", "selector": "[data-testid=\\"y\\"]", "kind": "text", "equals": "...", "failsToday": true}]}, {"note": "...", "action": "fill", "selector": "[data-testid=\\"x\\"]", "value": "..."}], "regressionCheck": "c1"}
Rules: 1 to 25 steps. The first step is a goto to a path like /index.html. Step actions are only goto, click, dblclick, hover, fill, type, press, waitFor. Check kinds are only text, value, visible, count. Every selector is [data-testid="x"], where x is one of the hooks. To reach something inside one product's card, put the card first: [data-product-id="y"] [data-testid="x"]. Cover every requirement with at least one check, and give every check a unique id. Every step has a note.
shop/hooks.json says which hook is on which page and where each link goes. Follow it. An element without a data-testid cannot be used. To put something in the basket, open its product page and click add-to-basket.
Use the input that fails today, exactly as the customer typed it, not one that already works.
Put a check inside the step it follows: it is read right after that step. A check is never a step of its own. text and value checks compare the whole visible text exactly, so copy labels, symbols and spaces from the files.
The files hold the shop as it is today, with the fault still in it. Every "equals" is what the FIXED shop must show, never what the faulty shop shows now. Work out amounts from products.js: prices are in pence, so 1800 is £18.00. regressionCheck names the check that proves the customer's problem is gone: today's shop shows something else there, so it fails now and passes after the fix.
Mark a check "failsToday": true when today's shop shows something different from its "equals", and leave the mark out when today's shop already shows it. Each requirement may have at most one check marked failsToday, and the regressionCheck is always marked. Do not add a check just to have one marked.
Use as few steps and checks as you can: one or two checks for each requirement, and never a step that only looks at something.
${DATA_RULE}`;

const checkerSystem = `You are the Tests checker. You see the specification, the hooks and a scenario. Accept only if the scenario tests every requirement through the shop's hooks, every expected text is what the page will really show after the fix, and the regressionCheck would fail on the files as they are today. Otherwise reject.
Reply with ONLY JSON: {"accept": true, "reason": "why you accept or reject"}.
${DATA_RULE}`;

function parseSteps(v: unknown): { ok: true; value: StepMade[] } | { ok: false; reason: string } {
  if (!Array.isArray(v)) return { ok: false, reason: 'the reply has no steps list' };
  const steps: StepMade[] = [];
  for (let i = 0; i < v.length; i++) {
    const item = v[i];
    if (!isObj(item)) return { ok: false, reason: `step ${i + 1} is not an object` };
    const note = str(item.note);
    if (note === undefined) return { ok: false, reason: `step ${i + 1} has no string note` };
    const action = str(item.action);
    if (action === undefined) return { ok: false, reason: `step ${i + 1} has no string action` };
    const selector = str(item.selector);
    const path = str(item.path);
    const value = str(item.value);
    const text = str(item.text);
    const key = str(item.key);
    const count = item.count === undefined ? undefined : (typeof item.count === 'number' && Number.isInteger(item.count) ? item.count : undefined);
    if (action === 'goto') {
      if (path === undefined) return { ok: false, reason: `step ${i + 1} goto has no string path` };
      steps.push({ note, action: 'goto', path });
    } else if (CLICK.has(action)) {
      if (selector === undefined) return { ok: false, reason: `step ${i + 1} ${action} has no string selector` };
      steps.push({ note, action: action as 'click' | 'dblclick' | 'hover', selector });
    } else if (action === 'fill') {
      if (selector === undefined) return { ok: false, reason: `step ${i + 1} fill has no string selector` };
      if (value === undefined) return { ok: false, reason: `step ${i + 1} fill has no string value` };
      steps.push({ note, action: 'fill', selector, value });
    } else if (action === 'type') {
      if (selector === undefined) return { ok: false, reason: `step ${i + 1} type has no string selector` };
      if (text === undefined) return { ok: false, reason: `step ${i + 1} type has no string text` };
      steps.push({ note, action: 'type', selector, text });
    } else if (action === 'press') {
      if (selector === undefined) return { ok: false, reason: `step ${i + 1} press has no string selector` };
      if (key === undefined) return { ok: false, reason: `step ${i + 1} press has no string key` };
      steps.push({ note, action: 'press', selector, key });
    } else if (action === 'waitFor') {
      if (selector === undefined) return { ok: false, reason: `step ${i + 1} waitFor has no string selector` };
      if (item.count !== undefined && count === undefined) return { ok: false, reason: `step ${i + 1} waitFor has a non-integer count` };
      steps.push({ note, action: 'waitFor', selector, ...(count === undefined ? {} : { count }) });
    } else {
      return { ok: false, reason: `step ${i + 1} has an unknown action "${action}"` };
    }
  }
  return { ok: true, value: steps };
}

function parseChecks(v: unknown, afterStep: number): { ok: true; value: CheckMade[] } | { ok: false; reason: string } {
  if (!Array.isArray(v)) return { ok: false, reason: 'checks must be a list' };
  const checks: CheckMade[] = [];
  for (let i = 0; i < v.length; i++) {
    const item = v[i];
    if (!isObj(item)) return { ok: false, reason: `check ${i + 1} is not an object` };
    const id = str(item.id);
    if (id === undefined) return { ok: false, reason: `check ${i + 1} has no string id` };
    const selector = str(item.selector);
    if (selector === undefined) return { ok: false, reason: `check ${i + 1} has no string selector` };
    const kind = str(item.kind);
    if (kind === undefined || !CHECK_KINDS.has(kind)) return { ok: false, reason: `check ${i + 1} has an unknown kind` };
    const base = { id, selector, afterStep };
    if (kind === 'text' || kind === 'value') {
      const equals = str(item.equals);
      if (equals === undefined) return { ok: false, reason: `check ${i + 1} ${kind} has no string equals` };
      checks.push({ ...base, kind, equals });
    } else if (kind === 'visible') {
      if (typeof item.equals !== 'boolean') return { ok: false, reason: `check ${i + 1} visible has no boolean equals` };
      checks.push({ ...base, kind: 'visible', equals: item.equals });
    } else {
      // Models often write the number as text ("3") or under "count". Only a whole number is taken.
      const raw = item.equals ?? item.count;
      const equals = typeof raw === 'string' && /^\d{1,4}$/.test(raw.trim()) ? Number(raw.trim()) : raw;
      if (typeof equals !== 'number' || !Number.isInteger(equals) || equals < 0) return { ok: false, reason: `check ${i + 1} count has no whole-number equals, for example "equals": 3` };
      checks.push({ ...base, kind: 'count', equals });
    }
  }
  return { ok: true, value: checks };
}

/** Models write each check inside the step it follows. They miscount step numbers, so code does the counting. */
function parse(text: string, spec: Spec): { ok: true; value: ScenarioMade } | { ok: false; reason: string } {
  const r = readJson(text);
  if (!r.ok) return r;
  const v = r.value;
  if (!isObj(v)) return { ok: false, reason: 'the reply must be a JSON object' };
  const title = str(v.title);
  if (title === undefined) return { ok: false, reason: 'the reply has no string title' };
  const change = str(v.change);
  if (change === undefined) return { ok: false, reason: 'the reply has no string change' };
  const regressionCheck = str(v.regressionCheck);
  if (regressionCheck === undefined) return { ok: false, reason: 'the reply has no string regressionCheck' };
  const steps = parseSteps(v.steps);
  if (!steps.ok) return steps;
  const checks: CheckMade[] = [], owners = new Map<string, string[]>(), failing = new Map<string, string[]>();
  for (const [i, step] of (v.steps as Record<string, unknown>[]).entries()) {
    if (step.checks === undefined) continue;
    const found = parseChecks(step.checks, i);
    if (!found.ok) return { ok: false, reason: `step ${i + 1}: ${found.reason}` };
    for (const [j, c] of found.value.entries()) {
      const owner = str((step.checks as Record<string, unknown>[])[j].requirement);
      if (owner === undefined) return { ok: false, reason: `check ${c.id} does not say which requirement it proves` };
      checks.push(c);
      owners.set(owner, [...(owners.get(owner) ?? []), c.id]);
      if ((step.checks as Record<string, unknown>[])[j].failsToday === true) failing.set(owner, [...(failing.get(owner) ?? []), c.id]);
    }
  }
  for (const [id, ids] of failing) if (ids.length > 1) return { ok: false, reason: `requirement ${id} has more than one check marked failsToday` };
  const owning = [...owners].find(([, ids]) => ids.includes(regressionCheck))?.[0];
  if (owning && !failing.has(owning)) failing.set(owning, [regressionCheck]);
  if (owning && failing.get(owning)![0] !== regressionCheck) return { ok: false, reason: `regressionCheck ${regressionCheck} is not the check marked failsToday in requirement ${owning}` };
  const words = new Map(spec.requirements.map((q) => [q.id, `When ${q.when}, then ${q.then}`]));
  return { ok: true, value: { title, change, steps: steps.value, checks, regressionCheck,
    requirements: [...owners].map(([id, ids]) => ({ id, text: words.get(id) ?? '', checks: ids, ...(failing.has(id) ? { regressionCheck: failing.get(id)![0] } : {}) })) } };
}
const nested = (sc: ScenarioMade) => ({ title: sc.title, change: sc.change, regressionCheck: sc.regressionCheck,
  steps: sc.steps.map((s, i) => ({ ...s, checks: sc.checks.filter((c) => c.afterStep === i).map(({ afterStep: _, ...c }) => { const q = sc.requirements.find((r) => r.checks.includes(c.id)); return { ...c, requirement: q?.id, ...(q?.regressionCheck === c.id ? { failsToday: true } : {}) }; }) })) });

function validPath(p: string): boolean {
  return p.startsWith('/') && !p.includes('//') && !p.includes('..') && !p.includes(':') && !p.includes('\\');
}

function selectorReason(sel: string, hooks: string[], where: string): string | null {
  if (!/^(?:\[data-(?:testid|product-id)="[\w-]+"\] ?){1,3}(?<! )$/.test(sel)) return `${where} selector is not built from [data-testid="x"] and [data-product-id="y"]`;
  const ids = [...sel.matchAll(/data-testid="([\w-]+)"/g)].map((m) => m[1]);
  if (ids.length === 0) return `${where} selector has no data-testid`;
  const unknown = ids.filter((id) => !hooks.includes(id));
  if (unknown.length > 0) return `${where} selector uses a testid that is not in the hooks: ${unknown.join(', ').slice(0, 100)}. The hooks are: ${hooks.join(', ')}.`;
  return null;
}

function check(sc: ScenarioMade, spec: Spec, hooks: string[]): string[] {
  const reasons: string[] = [];
  if (sc.steps.length < 1 || sc.steps.length > 25) reasons.push('there must be 1 to 25 steps');
  if (sc.steps.length >= 1) {
    const first = sc.steps[0];
    if (first.action !== 'goto') reasons.push('the first step must be a goto');
    else if (!validPath(first.path)) reasons.push('the first step path is not like /index.html');
  }
  for (let i = 0; i < sc.steps.length; i++) {
    const step = sc.steps[i];
    if (step.note.length === 0) reasons.push(`step ${i + 1} has an empty note`);
    if ('selector' in step) {
      const r = selectorReason(step.selector, hooks, `step ${i + 1}`);
      if (r) reasons.push(r);
    }
  }
  for (const c of sc.checks) {
    const r = selectorReason(c.selector, hooks, `check ${c.id}`);
    if (r) reasons.push(r);
  }
  const specIds = spec.requirements.map((q) => q.id);
  const checkIds = new Set(sc.checks.map((c) => c.id));
  const madeIds = new Set(sc.requirements.map((q) => q.id));
  for (const id of specIds) {
    const entries = sc.requirements.filter((q) => q.id === id);
    if (entries.length === 0) { reasons.push(`requirement ${id} has no entry in the scenario`); continue; }
    if (entries.length > 1) reasons.push(`requirement ${id} appears more than once`);
    if (entries.reduce((n, q) => n + q.checks.length, 0) === 0) reasons.push(`requirement ${id} has no checks`);
  }
  for (const id of madeIds) if (!specIds.includes(id)) reasons.push(`requirement ${id} is not in the spec`);
  for (const c of sc.checks) {
    if (!sc.requirements.some((q) => q.checks.includes(c.id))) reasons.push(`check ${c.id} does not belong to any requirement`);
  }
  for (const q of sc.requirements) for (const cid of q.checks) if (!checkIds.has(cid)) reasons.push(`requirement ${q.id} names a check that does not exist`);
  const seen = new Set<string>();
  for (const c of sc.checks) {
    if (seen.has(c.id)) reasons.push(`check id ${c.id} is used more than once`);
    else seen.add(c.id);
  }
  if (!checkIds.has(sc.regressionCheck)) reasons.push(`regressionCheck ${sc.regressionCheck} does not name an existing check`);
  for (const c of sc.checks) if (c.afterStep !== undefined && (c.afterStep < 0 || c.afterStep >= sc.steps.length)) reasons.push(`check ${c.id} afterStep is not a valid step index`);
  return reasons;
}

export async function tests(spec: Spec, files: SourceFile[], found: string[], ask: Ask): Promise<Result<Scenario>> {
  const map = hookMap(files);
  // The HTML is left out to save room, so a hook only in HTML (a checkout button) comes from the hook map.
  const hooks = [...new Set([...found, ...(map ? [...map.everyPage, ...Object.values(map.pages).flatMap((p) => p.hooks)] : [])])].sort();
  const r = await runPair<ScenarioMade>({
    makerSystem, checkerSystem, maxTokens: 8000,
    input: { spec, files, hooks },
    parse: (t) => { const p = parse(t, spec); return p.ok ? { ok: true, value: fixed(p.value, map) } : p; },
    show: nested,
    check: (v) => { const plain = check(v, spec, hooks); return plain.length || !map ? plain : wrongPages(v, map); },
  }, ask);
  return { value: r.value as Scenario | null, tries: r.tries };
}
