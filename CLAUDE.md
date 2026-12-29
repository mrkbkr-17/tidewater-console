# CLAUDE.md

Rules for coding agents in this repository: the Tidewater console, the open framework that Tidewater's tools plug into.

## Rules

- **Clean-room work.** Never use, ask for, recall or reproduce any employer's code, data, names, schemas, documents or
  examples. Design from first principles and public AWS reference patterns only.
- **Private details.** No names of real people, email addresses, account IDs, network addresses, machine names or home
  folders. Examples and tests use made-up values (example-project, worker-1).
- **No secrets**, printed, logged or committed. Commits use a GitHub noreply address.
- **Tests are offline**, with made-up data. Anything that touches a real AWS account waits for the owner's yes.

## Before each save

Run scripts/check.sh --quick: it builds, then looks for private details and secrets. To run it by itself at each save:

    git config core.hooksPath hooks

The full scripts/check.sh, with every test and the pages in a browser, runs before a release.

## Where things are

- The guides: docs/ (what a tool builds to is docs/console-plugins.md; installing is README.md).
- What changed for people: CHANGELOG.md.
