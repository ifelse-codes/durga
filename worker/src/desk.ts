// Holds one job's details until its workflow collects them. One object per job ID.
import { DurableObject } from 'cloudflare:workers';
import type { Scenario } from '../../contracts/departments.ts';
import type { Requirement } from '../../contracts/types.ts';
import type { WorkshopRun } from './github.ts';
import type { Env } from './index.ts';
import type { Job } from './jobs.ts';

/** What a verify job needs to know. */
export interface VerifySpec { repoUrl: string; commit: string; beforeCommit: string; scenarioPath: string; testsSha: string }
/** What a build job needs to know. `commit` already holds Quality's tests. */
export interface BuildSpec { repoUrl: string; commit: string; attempt: number; allowedFiles: string[]; requirements: Requirement[]; approach: string; lastReason: string | null; scenario: Scenario }
export type Parcel = { job: Job; spec: VerifySpec | BuildSpec };
type Held = Parcel & { takenBy: string | null };

export class JobDesk extends DurableObject<Env> {
  async leave(parcel: Parcel): Promise<void> {
    if (await this.ctx.storage.get('held')) throw new Error('This job ID is already used.');
    await this.ctx.storage.put<Held>('held', { ...parcel, takenBy: null });
    await this.ctx.storage.setAlarm(parcel.job.expiresAt);
  }
  /** The first run to ask gets it. The same run may ask again, in case its connection dropped. */
  async take(run: WorkshopRun): Promise<Parcel | null> {
    const held = await this.ctx.storage.get<Held>('held');
    const who = `${run.runId}/${run.runAttempt}`;
    if (!held || held.job.kind !== run.kind || held.job.expiresAt <= Date.now() || (held.takenBy && held.takenBy !== who)) return null;
    if (!held.takenBy) await this.ctx.storage.put<Held>('held', { ...held, takenBy: who });
    return { job: held.job, spec: held.spec };
  }
  async alarm(): Promise<void> { await this.ctx.storage.deleteAll(); }
}
