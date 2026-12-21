# Durga: claims and their evidence

Every sentence in the video, the Devpost text and the bonus write-ups must match a row here. If a claim is not in
the "Proven live" table, it may not be said as if it happened. Last checked Mon 21 Dec 2026, 19:00 IST, on the test
site `one-atlas-o7r8m.atlassian.net`, Bitbucket `idurga/durga-shop` and GitHub `ifelse-codes/durga-workshop`.

## Proven live

| Claim | Evidence |
| --- | --- |
| A run goes from customer complaints to a customer reply in Jira. | Runs 5, 7, 9, 10, 11 and 12 are Done: complaints grouped, swipe 1, departments, proof, swipe 2, merge, live, public replies. Run 5: replies on CLSD-8 and CLSD-9 (21 Dec 11:23). Run 7: CLSD-16 and CLSD-17 (15:42). Run 9: CLSD-25, PR #4 (18:26). Run 10: CLSD-14 and CLSD-15, PR #5 (19:18). Run 11: CLSD-6, PR #6 (19:34). Run 12: CLSD-7, PR #7 (19:45). |
| Support groups open service desk requests into problems and a person picks one. | Every run's first card, "Which problem should we fix first?", answered in Jira (runs 5 to 9). |
| A person approves twice: the problem, then the ship card for one exact commit. | Ship card shows "Approving <commit>". Merge refused without it (code: `contracts/gate.ts`, tests). Runs 5, 7, 9 shipped only after the second swipe. |
| Quality writes a browser test before the fix, and it must fail on the old version. | Proof line on every ship card: "Praman passed 2 checks. The old version failed the same test." Verify job logs on GitHub (runs 50737779517, 50772926404, 50804960079). |
| Proof runs in a separate, clean GitHub job after the builder is gone. | Public workflow `verify.yml` in `ifelse-codes/durga-workshop`; build and verify are separate workflow runs. |
| The proof is filmed: old and new versions recorded. | Run 9's verify job (GitHub run 50804960079, 21 Dec 18:25 IST): "Film: before: recorded at 6 s", "Film: after: recorded at 12 s", "Filming finished." |
| Pull requests and merges are made by Durga in Bitbucket. | `idurga/durga-shop` PRs #2, #3, #4 merged; #3 and #4 authored and closed by "durga engineer". |
| A filmed proof is stored and watchable by link. | Run 10 (21 Dec 19:06): the verify job filmed before and after; both are in KV; the after film downloaded through its public link is a 10.6 s, 1280x720 H.264 video; the before film shows the checkout refusing "BA11AA" with "Enter a valid postcode". |
| The Durga agent works inside Jira. | 21 Dec 19:29: on request CLSD-6, Agent sessions > Start work > Durga (Jira marked it Recommended) showed "Durga has CLSD-6 and is getting started" and started run 11 on the Worker; run 11 shipped (PR #6) and Durga replied publicly on CLSD-6 (19:34). In Rovo chat, @Durga answered from the Worker. Run 11's session stayed "Needs input" after it shipped; fixed at 19:40 (the task stays working while a person decides). Run 12, also started from Agent sessions on CLSD-7, shipped (PR #7), replied publicly (19:45), and its Jira session showed "Finished". |
| Durga's read-only tools work in Rovo. | 21 Dec 19:55: a Rovo Studio agent "Ask Durga" (published v1 on the test site) uses the four `rovo:mcp` durga-tools. Asked about costs, it answered from What did it cost ("$0.33 across 12 runs", "$0.35 of $0.50", "11 of 12 runs") with the cost report link; asked why the last change shipped, it described run 12 (CLSD-7: proof passed, security scan, approved by a person) with the run card link. At 20:55, in plain Rovo chat, @Ask Durga answered "what is Durga working on, and what has it learned": run 13 in the choose stage, waiting, plus the recorded lessons (trim spaces, normalise codes, postcode rules, a refused try) with links. All four tools used live. Not tried: external MCP clients. |
| "Break it" puts the customer's bug back and Quality refuses it. | Run 10, 21 Dec 19:11: Break it on the waiting ship card planted 4baa29d; GitHub verify run 50813489436: both checks failed, "Verdict: failed"; Durga asked a person "Two tries did not work. Should Durga try once more?". |
| The ship card links to the filmed proof and the film plays. | Run 10 ship card "Watch the proof" opened the film through Jira's external-link dialog; it played in Chrome (10 s, the shop). |
| A bad release is undone without a person. | Run 9, 21 Dec 18:29: "Bad release" put a86e8d4 live; Operations marked it Sent back; Setup shows the approved 68020bc live again. |
| Every department has a maker and a checker from a different model family. | Floor and Work pages show Maker and Checker models per department (for example iceman-contributor-free and subq-savant-1.4-free on Quality). Code: `worker/src/departments/*`, `pair` tests. |
| Model answers that break rules are refused by code, not by trust. | Run 8: a test using an unknown hook was refused; run 9: a count without a number was refused. Both shown on the Floor as "Why it stopped". |
| A stuck or blocked run is shown honestly and can be resumed. | Runs 5 and 9 blocked with a reason, then Resume carried on and finished (21 Dec 11:35 and 18:21). |
| Stop works without AI. | Run 8 stopped with the Stop button at 18:14; status Stopped. Code path has no model call. |
| Runs are capped per installation per day, and so is AI spend. | Costs page: "Runs today 8 / 8", "AI spend today $0.26 / $0.50"; Setup refuses a ninth run with the reason. |
| A labelled recorded run can be watched when runs are used up. | Setup step 4, `#/recorded`: replay of run 7 with "Recorded run" label and no action buttons (21 Dec 17:35). |
| The dashboard is a Jira page in the Atlassian Design System, light and dark. | Jira global page "Durga" with Atlaskit components and tokens; screenshots in `docs/screens/after/`. Dark mode checked in fake mode only. |
| A work item panel shows the run inside the Jira ticket. | CLSD-21 panel: Run #5, Done, Proof Passed (2 checks), pull request link, Open Durga. |
| Durga keeps a Confluence handbook that Rovo can use. | Setup: "The handbook page is up to date" (checked 18:27). Rovo in Jira answered "what is Durga working on" from the handbook and Bitbucket (21 Dec 19:00). |
| Teamwork Graph supplies the owner and teams of a run. | Floor Memory desk and Work page: owner Alana Grant, five teams, read as the person (21 Dec). Goal shows "Not linked" because none is linked on the site. |
| Durga uses free or low-cost models only. | Gateway models: DeepSeek V4.1 Flash and free models on OpenCode Go; Workers AI only as backup. Costs page: about $0.03 to $0.04 per run. |
| New runs skip complaints already fixed and answered. | Run 7 no longer offered the £40 problem fixed by run 5 (21 Dec 15:10). |

## Proven by tests only (not yet seen live)

| Claim | Evidence | What is missing |
| --- | --- | --- |
| Callbacks are signed, expiring and single-use; tokens never reach GitHub logs. | `worker/test/jobs.test.ts`, `films.test.ts`, runtime tests. | Not an observable demo; state as design, with tests. |
| Installations never mix; a person sees only runs on tickets they can see. | `worker/test/api.test.ts` ("missing even one ticket hides the run"). | Needs a second user to show live. |

## Attack tests (all pass, `worker/test`)

| Attack | Test |
| --- | --- |
| Instructions hidden in a ticket | departments: "instructions hidden in a ticket stay inside DATA for every department that reads customer text" |
| Forged and repeated callbacks | jobs/runtime: "a write is signed, expires, and carries a key that makes repeats harmless", "a key from another run, installation, attempt or nonce does not work", "the film door checks signature, expiry, kind, hash, type and method", "a repeat film upload returns the first answer" |
| A stale approval | "Break it twice is refused, and a stale ship card cannot be answered", "a new commit after the yes blocks the merge" |
| Two installations | runtime: "one run at a time, a daily limit, and no mixing between installations"; api: "missing even one ticket hides the run" |
| Two runs at once | runtime: same test (two starts at once give one run) |
| An empty site | runtime: same test ("no open" requests refused) |
| A spent budget | gateway: "ten calls at once cannot pass the budget together", "a spent free allowance is said plainly" |
| A model outage | gateway: "every department asks Go first; Workers AI is only ever a backup"; "an empty model answer ... so the retries can deal with it" |

## Do not claim

- Loom: films are not in Loom. Say "filmed proof", never "Loom proof".
- JSM incident for a bad release, the Bitbucket merge check and a Pipelines check: not built.
- "First", "only", 100 or 1,000 tasks, or any rival comparison.
- That the basket bug (lost on tab close) is fixed. Run 13 stopped on it: Praman's browser steps cannot close and reopen a tab, so no test can fail on today's shop, and Quality's checker refused the test (21 Dec 21:17). It was stopped; nothing shipped.
- That every run succeeds: runs 1 to 4, 6 and 8 blocked or stopped. Say how many finished (6 of 13 so far) if asked.
- Speed numbers beyond what logs show (proof 20 to 30 s; a full run about 10 to 15 minutes plus waiting for swipes).

## Test counts (21 Dec, 19:00 IST)

Worker 277, Worker runtime 27, Forge app 66, dashboard 118, workshop 33, shop 24, shop host 13. All pass.

## Built before this hackathon

Praman (the proof tool, pinned at `81732f2`), Indra and Vajra existed before. Durga runs Praman as a pinned outside
tool; no Indra or Vajra code is in this repository. Durga, its Forge app, Worker, workshop and shop were built for
Codegeist 2026.
