# Durga for Jira

*Ten hands for your software team.*

## Inspiration

Small teams get the same complaints all day: a discount code that refuses lower case, free delivery that charges at £40, a basket that empties when the tab closes. Each is quick to fix, yet waits in a queue. We wanted a software team inside Jira: eight AI departments, and a person who swipes twice to pick the problem and approve the fix.

## What it does

Durga reads open requests in Jira Service Management and groups them by cause. A person picks the problem. Product writes testable requirements, Design names the files that may change, Quality writes a browser test before any fix exists, and Engineering makes the change. A clean GitHub job then runs Praman on the old and new versions and films both. Security and Release review it. A person approves the ship card for one exact commit. Durga merges in Bitbucket, ships, replies to each customer, and undoes a bad release without a person.

Of 13 live runs so far, 6 went all the way to a customer reply (runs 5, 7, 9, 10, 11 and 12). When Durga cannot prove a fix, it stops: in run 13 the checker refused a test for "basket lost when the tab closes" because the test never really closed the tab and so could not fail on today's shop. Each blocked run showed a plain reason and led to a fix, such as the unknown hook in run 8 and the count without a number in run 9.

The dashboard is a Jira page in the Atlassian Design System. Rovo in Jira answered "what is Durga working on" from the Confluence handbook on 21 Dec. On a service desk request, Start work > Durga starts a run straight from Jira's Agent sessions. A Rovo Studio agent, "Ask Durga", answers "what did it cost" and "why was this shipped" from Durga's own records through its read-only tools. Teamwork Graph supplies the run owner and teams.

## How we built it

The Forge app holds the dashboard, ticket panel, Rovo integration and a signed-write endpoint. A Worker is the front door; one Durable Object per installation moves a run through its stages with SQL state and repeatable steps. Models run through a gateway with a daily budget: DeepSeek V4.1 Flash and free models on OpenCode Go, Workers AI as backup, about $0.03 to $0.04 per run. Worker code refuses rule-breaking answers, and every maker has a checker from a different model family.

The public repo ifelse-codes/durga-workshop has build and verify jobs on GitHub Actions. The builder gets allowed files and returns exact edits; verify starts clean, runs Praman on old and new, and marks an odd result "not proven".

## Challenges we ran into

**The film that never finished.** Every proof passed, but every film timed out after 150 seconds. The film code imported the proof code, which was still running and waiting for the film, so neither could finish. Moving the shared parts into their own file fixed it: run 9 filmed the old and new shop in 13 seconds.

**The button the checker could not see.** Durga refuses a browser test that uses an element the shop does not have. Run 8's test correctly pressed "Place order", but the list of allowed elements was built only from code files, and that button lives in the HTML. Durga refused a valid test four times. The list now also comes from the shop's own map of page elements.

**The budget that counted bytes as tokens.** Before each model call, Durga holds the worst-case cost. It counted every byte of input as a token, about three to four times too many, so run 9 was refused after spending only $0.03 of its $0.06. The per-run limit is now $0.10; the daily limit stays at $0.50.

## Accomplishments

- Runs 5, 7, 9, 10, 11 and 12 reached public Jira replies: CLSD-8 and CLSD-9 (11:23), CLSD-16 and CLSD-17 (15:42), CLSD-25 with PR #4 (18:26), CLSD-14 and CLSD-15 with PR #5 (19:18), CLSD-6 with PR #6 (19:34) and CLSD-7 with PR #7 (19:45), both started from Jira's Agent sessions; run 12's session ended as "Finished" in Jira.
- Run 10 used every safeguard: its first proof was not proven and went back to Engineering; the second passed and was filmed; "Break it" put the customer's bug back and Quality refused it (verdict failed); the third try passed, shipped and replied.
- The ship card's "Watch the proof" button opens the film of the old and new shop; the old one shows the checkout refusing "BA11AA".
- Support grouped requests into problems; a person picked one in Jira on runs 5 to 9.
- A person approved twice: the problem, then the ship card for one exact commit ("Approving <commit>").
- Quality's browser test failed on the old version before the fix: "Praman passed 2 checks. The old version failed the same test."
- Durga made Bitbucket PRs #2, #3 and #4 merged in idurga/durga-shop; #3 and #4 were authored and closed by "durga engineer".
- A bad release was undone without a person: in run 9, "Bad release" put a86e8d4 live, Operations marked it Sent back, and Setup showed approved 68020bc live again.
- Every department has a maker and a checker from a different model family, such as iceman-contributor-free and subq-savant-1.4-free on Quality.
- Code refused an unknown hook in run 8 and a count without a number in run 9, shown on the Floor as "Why it stopped".
- Stop worked without AI: run 8 stopped at 18:14.
- Runs 5 and 9 blocked with a reason; Resume finished them (11:35, 18:21).
- Caps held: "Runs today 8 / 8" and "AI spend today $0.26 / $0.50"; Setup refused a ninth run with the reason.
- Setup step 4 (#/recorded) replays run 7 labelled "Recorded run" with no action buttons.

## What we learned

Separate makers and checkers catch mistakes. Code checks beat prompt promises: refusing an unknown hook beats asking a model to be careful. A fresh proof job makes the verdict trustworthy. "Not proven" must differ from "passed", and a blocked run with a plain reason beats one that looks alive.

## What's next

Play the film inside Jira instead of opening it in a new tab. Add the Bitbucket merge check and a Jira Service Management incident ticket for a bad release, both unbuilt.

## Built with

Forge, Jira Service Management, Confluence, Rovo, Teamwork Graph, Bitbucket, Cloudflare Workers and Durable Objects, GitHub Actions, Praman, DeepSeek V4.1 Flash and free models on OpenCode Go.

## Earlier work

Praman (the proof tool, pinned at 81732f2), Indra and Vajra existed before this hackathon; Durga runs Praman as an outside tool, and Durga, its Forge app, Worker, workshop and shop were built for Codegeist 2026.
