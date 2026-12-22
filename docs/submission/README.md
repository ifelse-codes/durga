# Durga for Jira

A customer complains. Eight AI departments fix it, film the proof, ship it and reply. A person swipes twice.

Durga is a Codegeist 2026 entry in Software Teams. It runs inside Jira and Jira Service Management.

**Videos:** [pitch, 4:17](https://youtu.be/LAMZCnUNJrY) · [full walkthrough of one real run, 11:47](https://youtu.be/YsvadL3a0YI)

## What it does

- Durga reads open customer requests and groups them into problems. A person picks which problem to fix.
- Eight AI departments plan, test, build and check the fix. Each has a maker and a checker from a different model family.
- Quality writes a browser test before the fix. A separate, clean GitHub job runs Praman proof on the old and new versions and films both.
- A person approves twice: the problem, then the ship card for one exact commit.
- Durga merges in Bitbucket, goes live in the demo shop, replies to customers in Jira, and undoes a bad release without a person.

## Try it as a judge

1. Your site needs a Jira Service Management space. If it has none, create one first: **Create › Space**, pick a **Service management** template, any name.
2. Open the Durga app from Jira's **Apps** menu, then open **Setup**. The Connections table shows each service.
3. Press **Add sample complaints**. Ten requests from made-up customers appear in the service space.
4. Press **Start a run**. Open **Decisions** and pick a problem. Watch the **Floor** until the ship card arrives.
5. On the ship card, open **Watch the proof**, then press **Ship**. The change goes live and Durga replies on each request.
6. On the **Floor**, press **Bad release**. Operations puts the approved version back without a person.
7. If a run blocks, read why on the Floor and press **Resume**, or watch the [walkthrough of one real run](https://youtu.be/YsvadL3a0YI). **Setup › Watch the recorded run** fills in after the first run on your site finishes.

## The departments

Each department has a maker and a checker from a different model family. The Floor and Work pages show the maker and checker models for each department; on Quality, for example, iceman-contributor-free and subq-savant-1.4-free.

- **Support**: groups open requests into problems and later writes customer replies.
- **Product**: turns the chosen problem into testable requirements.
- **Design**: chooses the approach and names the files to change.
- **Quality**: writes the browser test before the fix and checks the proof verdict.
- **Engineering**: writes the change.
- **Security**: scans the changed files for secrets, unsafe HTML, code injection and outside calls.
- **Release**: reviews the diff, proof and requirements, then gates the release.
- **Operations**: sends the release live, watches the live shop and undoes a bad release.

## Safety rules the code enforces

- A person approves twice: the problem, then the ship card for one exact commit. Merge is refused without the second approval (code: `contracts/gate.ts`, tests). Runs 5, 7, 9, 10, 11 and 12 shipped after the second swipe.
- Quality writes a browser test before the fix, and the old version must fail the same test. Every ship card shows the proof line: "Praman passed 2 checks. The old version failed the same test."
- Proof runs in a separate, clean GitHub job after the builder is gone. The public workflow `verify.yml` in `ifelse-codes/durga-workshop` keeps build and verify as separate runs.
- Model answers that break rules are refused by code, not by trust. Run 8: a test using an unknown hook was refused. Run 9: a count without a number was refused. Both show on the Floor as "Why it stopped".
- Each department has a maker and a checker from a different model family.
- Stop works without AI. The Stop button stopped run 8 at 18:14, and the code path has no model call.
- Runs and AI spend are capped per installation per day. Setup refuses a run over the daily cap with the reason.
- A bad release is undone without a person. In run 9, "Bad release" put a86e8d4 live, Operations marked it Sent back, and Setup showed the approved 68020bc live again.
- A recorded run is labelled "Recorded run" and has no action buttons.

## Install

- **App ID**: `ari:cloud:ecosystem::app/cf97a443-09c8-4353-943f-879c535933fc`
- **Install link**: shared with the judges on the Devpost entry (Forge distribution link, sharing with anyone).
- **App source**: https://github.com/ifelse-codes/durga
- **Public workshop**: https://github.com/ifelse-codes/durga-workshop
- **Demo shop**: https://bitbucket.org/idurga/durga-shop

On install, the Forge app connects itself to the front door, and the site gets its own branch of the demo shop and its own live shop. A scheduler trigger keeps the connection fresh.

## Running cost and health

- Hosting runs on Cloudflare Workers, Durable Objects and KV on the free plan.
- GitHub Actions is free for a public repository.
- AI costs about $0.03 to $0.04 per run. Each run is capped at $0.10, and each installation at $1.00 per day (estimates on a flat-price plan).
- Each installation gets 25 runs and $1.00 of estimated AI use per day; whichever runs out first stops new runs.
- Durga must stay running until 3 Feb 2027.
- Health: `https://durga-front-door.ifelse-codes.workers.dev/health` returns `{"ok":true}`. The Setup page's Connections table shows each service.

## What it can't do yet

- Not every run succeeds: 6 of 13 runs finished so far; the others blocked or stopped. Runs 5 and 9 blocked with a reason, and Resume carried on to finish.
- Films open in a new browser tab (after Jira's external-link warning); they do not play inside Jira.
- Signed, expiring, single-use callbacks and tokens kept out of GitHub logs are design points with tests, not an observable demo.
- Installations not mixing, and a person seeing runs on tickets they can see, are covered by tests. This needs a second user to show live.
- Durga's Rovo tools reach Rovo chat through a Rovo Studio agent ("Ask Durga"), not plain Rovo chat. All four were used live on 21 Dec.
- The basket lost on tab close is not fixed: Praman's browser steps cannot close and reopen a tab, so Durga cannot prove it fails today, and it refuses to ship without that proof (run 13).
- Jira waits at most 1 hour for an agent session. If a person takes longer to swipe, the Jira session shows a timeout, though the run still ships from the dashboard.
- Dark mode was checked in fake mode, not live.
- Not built: a JSM incident for a bad release, a Bitbucket merge check and a Pipelines check.
- Films are not uploaded to a video service; the proof is filmed in the verify job.
- Timings backed by logs: proof 20 to 30 s, and a full run about 10 to 15 minutes plus waiting for swipes. Faster numbers are not claimed.

## Built before this hackathon

Praman (the proof tool, pinned at `81732f2`), Indra and Vajra existed before this hackathon. Durga runs Praman as a pinned outside tool; no Indra or Vajra code is in this repository. Durga, its Forge app, Worker, workshop and shop were built for Codegeist 2026.
