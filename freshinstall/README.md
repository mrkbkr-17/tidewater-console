# Fresh-install test

A clean machine installs the console and the S3 tool exactly as their READMEs say, then a browser drives the
console through the common ways teams use S3. It follows the fresh install test plan.

    freshinstall/run.sh                 # sample mode: no AWS; needs Docker, git and python3
    freshinstall/run.sh --mode live     # the sandbox account (sandbox/README.md)
    freshinstall/run.sh --env TW_S3_PLUGIN_ID=s3-sample   # try a workaround; the report lists it as a doc gap

Exit 0 = passed, 1 = a scenario failed, 2 = the install failed (or wrong options or live settings, said
before anything starts). Every run leaves a summary, also when a copy, the docs' steps, Docker or a needed tool
failed; the summary says why. `--out` must be a new or empty folder. The report: `summary.md`, `install.log`,
`doc-gaps.txt` (what the docs did not say), `check/report.md` and the numbered screenshots.

Copies are made on the host (the read token over HTTPS when it can read the repo, else the machine's SSH key).
The clean machine gets no GitHub credentials: private repos fetched during the install (the toolkit) come from a
local mirror through a git rewrite of its SSH and HTTPS addresses (with or without `.git`), listed as a doc gap. Base image pinned by digest in `run.sh`.

## Marking a step in a README

Put a marker line right before a code block (fenced, or indented by four spaces):

    <!-- fresh-install: NAME -->                          every run
    <!-- fresh-install: NAME mode=sample -->              sample runs only (mode=live: live runs only)
    <!-- fresh-install: NAME background wait=PORT -->     a server: run in the background; wait for the port

Steps run in the order of the files `run.sh` gives (console, then S3), each in its own repo's folder.
`python3 freshinstall/docsteps.py docs/from-source.md --list` shows them (the steps from the source are in that file; the
README is the package's own and has none).

## The browser check on its own

Against any console already running on this machine (sample mode shown, with the S3 tool's sample plugged in as
`s3-sample`), in the same pinned Playwright image `run.sh` uses (it has the browser and its system libraries):

    docker run --rm --network host -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD/freshinstall/check:/check" -w /check mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27 sh -c 'npm ci && node check.mjs --out report'

Or on the host, which then needs the browser's system libraries (`npx playwright install-deps chromium`, as root):

    cd freshinstall/check && npm ci && npx playwright install chromium && node check.mjs --out report
    node check.mjs --only workspace,backups --out report

The report goes to `freshinstall/check/report` (not saved to Git). With no S3 tool plugged in, the check stops at
once with exit 2 and says the console does not list the plug-in.

A plug-in adds its scenarios as `check/scenarios/<plugin>.mjs` (an array of `{id, title, run(r, s)}`), using the
helpers in `lib.mjs`: `newBucket`, `planAndApply` (fills any "Type NAME to confirm"), `grant`, `revokeAll`,
`deleteBucket` (fails when a refusal is not shown on the page), `expectRefused`, `shot`. Every bucket a scenario
makes is removed at its end, or by `check.mjs` after a failure, or by `sandbox/cleanup.sh`.

## Files

| File | What |
|---|---|
| `run.sh` | The runner (Docker): fresh copies, steps from the docs, clean container, check, summary; tests in `tests/test_freshinstall_run.py` (stand-in docker, git and aws) |
| `summary.py` | Writes `summary.md` and `summary.json` from what a run left, also from a broken or missing check report: scenarios passed out of all, seconds, steps that timed out, what the check left behind, page errors; its exit code is the run's; tests in `tests/test_freshinstall_summary.py` |
| `docsteps.py` | Reads the markers; tests in `tests/test_freshinstall_docsteps.py` |
| `check/` | The browser check (`check.mjs`, `lib.mjs`, `signin.mjs`, `scenarios/`) |
| `apt-repo.sh` | The apt repository, built, signed and read by apt on four systems ([docs/apt-repository.md](../docs/apt-repository.md#test-it)) |
| `sandbox/` | Sandbox account scripts, dry run unless `--apply` (README there) |
