# Durga for Jira: privacy

Durga for Jira is a Codegeist 2026 hackathon app by ifelse. This page says what it reads, where it keeps it and
who it sends it to.

## What Durga reads
- The text of Jira Service Management requests and Jira work items on the site where it is installed, read with
  the permission of the person who starts a run. This text can contain names or other details that a customer
  typed.
- Atlassian account IDs of the people who start a run, answer a decision card or press Stop. These are used to
  check permissions and to record who decided.
- Confluence handbook pages that Durga itself created on the site.

Durga does not ask for or store passwords, email addresses or payment details.

## Where it is kept
- Run records (steps, decisions, costs, what was learned) are kept in a Cloudflare Worker storage object for that
  one installation. Installations are never mixed.
- Proof films of the demo shop are kept in Cloudflare storage for 90 days.
- Code changes go to the connected Bitbucket repository; proof jobs run on GitHub Actions without access to any
  Atlassian, Loom or model key.

## Who it is sent to
- To write specs, tests and fixes, Durga sends request text to AI models through OpenCode Go (DeepSeek and other
  models offered there) and, as a backup, Cloudflare Workers AI.
- Durga posts its reply on the request in Jira. Nothing is sold or shared for advertising.

## Removal and contact
To have an installation's data removed, or for any question, open an issue at
https://github.com/ifelse-codes/durga/issues.

This is a hackathon build. Use test data, not real customer data.
