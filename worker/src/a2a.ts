// Jira's remote-agent protocol: the A2A 1.0 JSON-RPC subset that Jira calls.
import type { Caller } from './fit.ts';

export type TaskState = 'TASK_STATE_WORKING' | 'TASK_STATE_INPUT_REQUIRED' | 'TASK_STATE_COMPLETED' | 'TASK_STATE_FAILED' | 'TASK_STATE_CANCELED' | 'TASK_STATE_REJECTED';
export const FINAL: readonly TaskState[] = ['TASK_STATE_COMPLETED', 'TASK_STATE_FAILED', 'TASK_STATE_CANCELED', 'TASK_STATE_REJECTED'];

export interface Task {
  id: string; contextId: string; ownerAccountId: string; issueKey: string | null; runId: string | null;
  state: TaskState; message: string; updatedAt: string;
}
export interface Incoming {
  accountId: string; messageId: string; contextId: string | null; taskId: string | null; text: string;
  issueKey: string | null; invocationType: string | null; pushUrl: string | null;
}
export interface TaskStore {
  /** Must return the same task when the same messageId arrives twice. */
  receive(message: Incoming): Promise<Task>;
  find(taskId: string, accountId: string): Promise<Task | null>;
  cancel(taskId: string, accountId: string): Promise<Task | 'final' | null>;
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,15}-\d{1,9}$/;
const PUSH_HOSTS = ['.atlassian.com', '.atlassian.net', '.atl-paas.net'];

/** Only Atlassian addresses: we send an Atlassian token to this URL. */
export function safePushUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  let u: URL;
  try { u = new URL(value); } catch { return null; }
  return u.protocol === 'https:' && !u.port && !u.username && PUSH_HOSTS.some((h) => u.hostname.endsWith(h)) ? value : null;
}

export function present(t: Task) {
  return {
    id: t.id, contextId: t.contextId,
    status: {
      state: t.state, timestamp: t.updatedAt,
      message: { role: 'ROLE_AGENT', messageId: `${t.id}:${t.updatedAt}`, taskId: t.id, contextId: t.contextId, parts: [{ text: t.message }] },
    },
  };
}

const fail = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

export async function handleRpc(body: any, caller: Caller, store: TaskStore): Promise<object> {
  const id = body?.id;
  if (body?.jsonrpc !== '2.0' || typeof body.method !== 'string') return fail(id, -32600, 'Invalid request');
  const ok = (result: object) => ({ jsonrpc: '2.0', id, result });
  const p = body.params ?? {};
  const parts: any[] = Array.isArray(p.message?.parts) ? p.message.parts : [];
  const data = parts.find((x) => x?.data)?.data;
  // The signed token decides who the person is. The message may only confirm it.
  const accountId = caller.accountId;
  if (!accountId) return fail(id, -32602, 'This request has no person attached.');

  switch (body.method) {
    case 'SendMessage': {
      if (typeof p.message?.messageId !== 'string' || !p.message.messageId) return fail(id, -32602, 'messageId is required');
      if (data?.userAccountId && data.userAccountId !== accountId) return fail(id, -32602, 'The person does not match the token.');
      const key = data?.issue?.fields?.key;
      const task = await store.receive({
        accountId, messageId: p.message.messageId,
        contextId: typeof p.message.contextId === 'string' ? p.message.contextId : null,
        taskId: typeof p.message.taskId === 'string' ? p.message.taskId : null,
        text: parts.map((x) => (typeof x?.text === 'string' ? x.text : '')).join('\n').slice(0, 8000),
        issueKey: typeof key === 'string' && ISSUE_KEY.test(key) ? key : null,
        invocationType: typeof data?.invocationType === 'string' ? data.invocationType : null,
        pushUrl: safePushUrl(p.configuration?.taskPushNotificationConfig?.url),
      });
      return ok({ task: present(task) });
    }
    case 'GetTask': {
      const task = typeof p.id === 'string' ? await store.find(p.id, accountId) : null;
      return task ? ok(present(task)) : fail(id, -32001, 'Task not found');
    }
    case 'CancelTask': {
      const task = typeof p.id === 'string' ? await store.cancel(p.id, accountId) : null;
      if (task === 'final') return fail(id, -32002, 'Task cannot be canceled');
      return task ? ok(present(task)) : fail(id, -32001, 'Task not found');
    }
    default: return fail(id, -32601, 'Method not found');
  }
}
