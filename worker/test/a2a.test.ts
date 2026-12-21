import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRpc, safePushUrl, type Incoming, type Task } from '../src/a2a.ts';
import { cost, MODELS } from '../src/gateway.ts';

const caller = (accountId: string | null = 'u1') => ({ installationId: 'i', cloudId: null, siteUrl: null, accountId, jiraApiBase: null, environment: 'PRODUCTION', moduleKey: 'm' });
const task: Task = { id: 't1', contextId: 'c1', ownerAccountId: 'u1', issueKey: 'D-1', runId: null, state: 'TASK_STATE_WORKING', message: 'hi', updatedAt: 'now' };
const store = () => {
  const got: Incoming[] = [];
  return { got, receive: async (m: Incoming) => (got.push(m), task), find: async (id: string, a: string) => (id === 't1' && a === 'u1' ? task : null),
    cancel: async (id: string) => (id === 't1' ? { ...task, state: 'TASK_STATE_CANCELED' as const } : id === 'done' ? ('final' as const) : null) };
};
const send = (message: object, extra = {}) => ({ jsonrpc: '2.0', id: 7, method: 'SendMessage', params: { message: { messageId: 'm1', parts: [], ...message }, ...extra } });

test('assignment becomes a task, with the person from the token', async () => {
  const s = store();
  const r: any = await handleRpc(send({ parts: [{ text: 'go' }, { data: { userAccountId: 'u1', invocationType: 'ISSUE_ASSIGNMENT', issue: { fields: { key: 'D-1' } } } }] }), caller(), s);
  assert.equal(r.id, 7); assert.equal(r.result.task.id, 't1'); assert.equal(r.result.task.status.state, 'TASK_STATE_WORKING');
  assert.deepEqual([s.got[0].accountId, s.got[0].issueKey, s.got[0].invocationType], ['u1', 'D-1', 'ISSUE_ASSIGNMENT']);
});
test('a person in the message cannot replace the person in the token', async () => {
  const s = store();
  const r: any = await handleRpc(send({ parts: [{ data: { userAccountId: 'admin' } }] }), caller(), s);
  assert.ok(r.error); assert.equal(s.got.length, 0);
});
test('no person, no work', async () => assert.ok(((await handleRpc(send({}), caller(null), store())) as any).error));
test('a strange ticket key is dropped', async () => {
  const s = store(); await handleRpc(send({ parts: [{ data: { issue: { fields: { key: '../x' } } } }] }), caller(), s);
  assert.equal(s.got[0].issueKey, null);
});
test("someone else's task is not found", async () => {
  const get = { jsonrpc: '2.0', id: 1, method: 'GetTask', params: { id: 't1' } };
  assert.equal(((await handleRpc(get, caller('u2'), store())) as any).error.code, -32001);
  assert.equal(((await handleRpc(get, caller(), store())) as any).result.id, 't1');
});
test('cancel, unknown methods and bad requests', async () => {
  const c = (id: string) => handleRpc({ jsonrpc: '2.0', id: 1, method: 'CancelTask', params: { id } }, caller(), store()) as any;
  assert.equal((await c('t1')).result.status.state, 'TASK_STATE_CANCELED');
  assert.equal((await c('done')).error.code, -32002); assert.equal((await c('x')).error.code, -32001);
  assert.equal(((await handleRpc({ jsonrpc: '2.0', id: 1, method: 'Nope' }, caller(), store())) as any).error.code, -32601);
  for (const b of [null, 5, {}, [], { jsonrpc: '1.0' }]) assert.equal(((await handleRpc(b, caller(), store())) as any).error.code, -32600);
});
test('tokens are only ever pushed to Atlassian', () => {
  assert.ok(safePushUrl('https://api.atlassian.com/x'));
  for (const u of ['http://api.atlassian.com/x', 'https://evil.com', 'https://atlassian.com.evil.com/', 'https://evilatlassian.com', 'https://a@api.atlassian.com/', 'https://api.atlassian.com:8443/', 'x', null]) assert.equal(safePushUrl(u), null);
});
test('maker, checker and retry are different model families; cost rounds up', () => {
  assert.equal(new Set(Object.values(MODELS).map((m) => m.family)).size, 3);
  assert.equal(cost({ input: 0.3, output: 1.2 }, 1, 0), 1);
});
