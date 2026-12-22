import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke, router } from '@forge/bridge';

const POLL_MS = 10_000;
const OFFLINE_MESSAGE = 'Durga did not answer. Please try again.';
const DURGA_MODULE_KEY = 'durga-dashboard';

// Copied from dashboard/src/lozenge.ts so the ticket panel matches every other Durga screen.
const RUN_LOZENGES = {
  running: { appearance: 'inprogress', text: 'In progress' },
  waiting: { appearance: 'new', text: 'Waiting for you' },
  blocked: { appearance: 'moved', text: 'Blocked' },
  done: { appearance: 'success', text: 'Done' },
  stopped: { appearance: 'default', text: 'Stopped' },
  failed: { appearance: 'removed', text: 'Failed' },
  undone: { appearance: 'removed', text: 'Undone' },
};
const VERDICT_LOZENGES = {
  passed: { appearance: 'success', text: 'Passed' },
  failed: { appearance: 'removed', text: 'Failed' },
  not_proven: { appearance: 'moved', text: 'Not proven' },
};
const runLozenge = (status) => RUN_LOZENGES[status] || { appearance: 'default', text: String(status) };
const verdictLozenge = (verdict) => VERDICT_LOZENGES[verdict] || { appearance: 'default', text: String(verdict) };

/** Call a resolver key and always get a Reply shape back. */
async function ask(name, payload) {
  try {
    const reply = await invoke(name, payload);
    if (reply && typeof reply === 'object' && typeof reply.ok === 'boolean') return reply;
    return { ok: false, error: { code: 'offline', message: OFFLINE_MESSAGE } };
  } catch {
    return { ok: false, error: { code: 'offline', message: OFFLINE_MESSAGE } };
  }
}

/** Find this ticket's run through listRuns, then getRun once for its full detail. */
async function findRun(issueKey) {
  if (!issueKey) return { ok: true, data: null };
  const listed = await ask('listRuns', {});
  if (!listed.ok) return listed;
  // The list is newest first, and each summary names every ticket its run works on.
  const summaries = Array.isArray(listed.data) ? listed.data : [];
  const match = summaries.find(
    (s) => s && typeof s.id === 'string' && (
      (Array.isArray(s.tickets) && s.tickets.includes(issueKey)) || s.issueKey === issueKey
    ),
  );
  if (!match) return { ok: true, data: null };
  const got = await ask('getRun', { runId: match.id });
  if (!got.ok) return got;
  return { ok: true, data: got.data || null };
}

function currentDepartment(run) {
  const handoffs = Array.isArray(run.handoffs) ? run.handoffs.slice() : [];
  if (!handoffs.length) return null;
  handoffs.sort((a, b) => String(a.startedAt || '').localeCompare(String(b.startedAt || '')));
  const open = handoffs.find((h) => h && !h.endedAt && h.outcome === 'working');
  const handoff = open || handoffs[handoffs.length - 1];
  if (!handoff) return null;
  return { name: handoff.department, role: handoff.role, working: Boolean(open) };
}

function latestProof(run) {
  const proofs = Array.isArray(run.proofs) ? run.proofs.slice() : [];
  if (!proofs.length) return { label: 'Proof: not run yet.', proof: null };
  proofs.sort((a, b) => String(a.provedAt || '').localeCompare(String(b.provedAt || '')));
  const proof = proofs[proofs.length - 1];
  const label = proof.verdict === 'passed' ? 'Proof passed' : proof.verdict === 'failed' ? 'Proof failed' : 'Proof: not proven';
  return { label, proof };
}

function linkList(run, proof) {
  const prs = [];
  const films = [];
  const add = (list, label, url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url) && !list.some((x) => x.url === url)) list.push({ label, url });
  };
  add(prs, 'Pull request', run.pullRequestUrl);
  for (const link of Array.isArray(run.links) ? run.links : []) {
    if (!link || !link.url) continue;
    if (link.product === 'bitbucket') add(prs, link.label || 'Pull request', link.url);
    if (link.product === 'loom') add(films, link.label || 'Film', link.url);
  }
  if (proof) {
    add(films, 'Film (before)', proof.beforeVideoUrl);
    add(films, 'Film (after)', proof.afterVideoUrl);
  }
  return { prs, films };
}

const LinkLine = ({ label, url }) => (
  <Inline space="space.050" alignBlock="center">
    <Text>{label}:</Text>
    <Text><Link href={url} openNewTab>{url}</Link></Text>
  </Inline>
);

const OpenDurgaButton = () => (
  <Button
    appearance="primary"
    onClick={() => { void router.navigate({ target: 'module', moduleKey: DURGA_MODULE_KEY }); }}
  >
    Open Durga
  </Button>
);

const Panel = () => {
  const context = useProductContext();
  const ready = context !== undefined;
  const ext = context?.extension || {};
  const issueKey = ext.issueKey || ext.issue?.key || context?.issueKey || null;
  const [state, setState] = useState({ phase: 'loading', run: null, error: null });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!ready) return undefined;
    let alive = true;
    setState((prev) => (prev.phase === 'ready' && prev.run ? prev : { phase: 'loading', run: null, error: null }));
    findRun(issueKey).then((reply) => {
      if (!alive) return;
      if (!reply.ok) setState({ phase: 'error', run: null, error: reply.error.message });
      else setState({ phase: 'ready', run: reply.data, error: null });
    });
    return () => { alive = false; };
  }, [ready, issueKey, reload]);

  const run = state.phase === 'ready' ? state.run : null;
  const runId = run && typeof run.id === 'string' ? run.id : null;
  const going = Boolean(run && (run.status === 'running' || run.status === 'waiting'));
  // While a run is going, refresh only that run, and only then.
  useEffect(() => {
    if (!going || !runId) return undefined;
    let alive = true;
    const timer = setInterval(async () => {
      const got = await ask('getRun', { runId });
      if (!alive) return;
      if (!got.ok) setState({ phase: 'error', run: null, error: got.error.message });
      else setState({ phase: 'ready', run: got.data, error: null });
    }, POLL_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [going, runId]);

  if (state.phase === 'loading') {
    return (
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Loading Durga for this ticket…</Text>
        </Inline>
      </Stack>
    );
  }

  if (state.phase === 'error') {
    return (
      <Stack space="space.150">
        <SectionMessage appearance="error" title="Durga could not load this ticket">
          <Text>{state.error}</Text>
        </SectionMessage>
        <Inline space="space.100">
          <Button appearance="default" onClick={() => { setState({ phase: 'loading', run: null, error: null }); setReload((n) => n + 1); }}>
            Try again
          </Button>
          <OpenDurgaButton />
        </Inline>
      </Stack>
    );
  }

  if (!run) {
    return (
      <Stack space="space.150">
        <Text>Durga has not worked on this ticket yet. To start, open the Durga app and press Start a run on Setup, or choose Start work and pick Durga under Agent sessions if this ticket shows them.</Text>
        <Inline space="space.100">
          <OpenDurgaButton />
        </Inline>
      </Stack>
    );
  }

  const department = currentDepartment(run);
  const { label: proofLabel, proof } = latestProof(run);
  const { prs, films } = linkList(run, proof);
  const status = runLozenge(run.status);
  const proofSpec = proof ? verdictLozenge(proof.verdict) : null;

  return (
    <Stack space="space.200">
      <Stack space="space.050">
        <Heading size="small">Run #{run.number}: {run.title}</Heading>
        {run.recorded ? <Text>Recorded run.</Text> : null}
      </Stack>
      <Stack space="space.100">
        <Text>Stage: {run.stage}.</Text>
        <Inline space="space.050" alignBlock="center">
          <Text>Status:</Text>
          <Lozenge appearance={status.appearance}>{status.text}</Lozenge>
        </Inline>
        <Inline space="space.050" alignBlock="center">
          <Text>Department:</Text>
          <Text>{department ? `${department.name}${department.working ? ' (working now)' : ''}.` : 'not started yet.'}</Text>
        </Inline>
        {proofSpec ? (
          <Inline space="space.050" alignBlock="center">
            <Text>Proof:</Text>
            <Lozenge appearance={proofSpec.appearance}>{proofSpec.text}</Lozenge>
            {proof && proof.checks ? <Text>({proof.checks.length} checks).</Text> : null}
          </Inline>
        ) : (
          <Text>{proofLabel}</Text>
        )}
      </Stack>
      {prs.length > 0 && (
        <Stack space="space.050">
          {prs.map((link) => <LinkLine key={link.url} {...link} />)}
        </Stack>
      )}
      {films.length > 0 && (
        <Stack space="space.050">
          {films.map((link) => <LinkLine key={link.url} {...link} />)}
        </Stack>
      )}
      <Inline space="space.100">
        <OpenDurgaButton />
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <Panel />
  </React.StrictMode>,
);
