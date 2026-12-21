// The thinking parts of the departments. They run in the Worker, call models only through `Ask`, and change nothing.
import type { Complaint, ModelUse, Problem, Requirement, Review } from './types.ts';

/** maker, checker and retry are three different model families. */
export type Ask = (q: { role: 'maker' | 'checker' | 'retry'; system: string; user: string; maxTokens: number }) => Promise<{ text: string; use: ModelUse }>;

export interface Result<T> {
  /** Null unless the code checks passed AND the checker accepted. */
  value: T | null;
  /** One entry per try, at most 2. `reason` is null when accepted. */
  tries: { made: string; reason: string | null; refusedBy: 'code' | 'checker' | 'error' | null; uses: ModelUse[] }[];
}

export interface Spec { title: string; summary: string; requirements: Requirement[]; notDoing: string[] }
export interface SourceFile { path: string; content: string }
export interface Design { approach: string; why: string; rejected: { option: string; why: string }[]; allowedFiles: string[] }

type Step = { note: string } & (
  | { action: 'goto'; path: string } | { action: 'click' | 'dblclick' | 'hover'; selector: string }
  | { action: 'fill'; selector: string; value: string } | { action: 'type'; selector: string; text: string }
  | { action: 'press'; selector: string; key: string } | { action: 'waitFor'; selector: string; count?: number });
type Check = { id: string; selector: string; afterStep?: number } & (
  | { kind: 'text' | 'value'; equals: string } | { kind: 'visible'; equals: boolean } | { kind: 'count'; equals: number });
/** A Praman scenario without its addresses: the verify job adds those. */
export interface Scenario { title: string; change: string; steps: Step[]; checks: Check[]; requirements: { id: string; text: string; checks: string[]; regressionCheck?: string }[]; regressionCheck: string }

export interface Departments {
  support(complaints: Complaint[], ask: Ask): Promise<Result<Problem[]>>;
  product(problem: Problem, complaints: Complaint[], ask: Ask): Promise<Result<Spec>>;
  design(spec: Spec, files: SourceFile[], ask: Ask): Promise<Result<Design>>;
  /** `hooks` are the data-testid values that exist in the shop now. */
  tests(spec: Spec, files: SourceFile[], hooks: string[], ask: Ask): Promise<Result<Scenario>>;
  /** Checker only. Sees the request, the diff and the proof, nothing else. */
  review(input: { commit: string; requirements: Requirement[]; diff: string; proof: string; inputsSha: string }, ask: Ask): Promise<Result<Pick<Review, 'verdict' | 'defects' | 'requirements' | 'inputsSha'>>>;
  reply(input: { complaint: Complaint; spec: Spec; isLive: boolean }, ask: Ask): Promise<Result<{ text: string }>>;
  helpPage(input: { spec: Spec; current: { id: string; question: string; answer: string }[] }, ask: Ask): Promise<Result<{ id: string; question: string; answer: string }>>;
  lesson(input: { title: string; whatHappened: string[]; undone: boolean }, ask: Ask): Promise<Result<{ title: string; body: string }>>;
}
