# The console from the source

For people who work on the code, with a copy of this repository. This file is not part of the package: the package's
README (`README.md`) covers installing with apt.

## Try it (sample mode, no cloud)

You need [uv](https://docs.astral.sh/uv/) and Node.js 22 with npm. Build the pages once:

<!-- fresh-install: console-pages -->

    (cd web && npm ci && npm run build)

Then start it (it stays running):

<!-- fresh-install: console-sample background mode=sample wait=21090 -->

    uv run --no-project --with-requirements requirements-dev.txt python -m tidewater_console

One of its Python packages, the toolkit, comes from its own repository on GitHub. If git asks you to sign in there, and you use a key for
GitHub, run `. scripts/beside.sh` in the same terminal first.

Open http://127.0.0.1:21090/ . Sample mode signs you in as a made-up person and plugs in a stand-in tool,
"Lamps", so every part shows: a list, a detail in a pop-up card, a form, plan, confirm and apply, a Needs you
question, a Now line and an agent row. Switch person from the card at the foot of the menu.

Or as a container:

    docker build -t tidewater-console:local .
    docker run --rm --stop-timeout 90 -p 127.0.0.1:21090:21090 tidewater-console:local


## Checks

    scripts/check.sh --quick   # before each save: it builds, then private details and secrets; no tests, seconds
    scripts/check.sh     # before a release: server tests, web licences, tests and build, browser tests, then private details and secrets
    scripts/web-e2e.sh   # only the browser tests (web/e2e): the pages in sample mode, in the pinned Playwright image, up to six side by side (TIDEWATER_E2E_WORKERS)
    scripts/tool-look.sh http://127.0.0.1:21150 redshift   # one real tool's offline sample in a throwaway console, with screenshots
    scripts/tool-look.sh http://127.0.0.1:21150 redshift shots whole-words   # only: no word or number broken in the middle, four widths
    TOOL_TOKEN_FILE=catalog.token scripts/tool-look.sh http://127.0.0.1:21107 catalog "" tool/catalog.spec.ts   # the Catalog tool, started with the same --token-file: every card pressed, and somebody who only looks
    uv run --no-project --with-requirements requirements-dev.txt python scripts/long-run.py   # a sample console under 100,000 mixed requests: does anything grow? (2 minutes)

The browser tests drive the console as a person does (menu, each tool's section, settings, plain failure messages)
in sample mode with a second made-up tool that fails on purpose (`web/e2e/stub-tool.mjs`). They need Docker and
reach nothing but the console on this machine. `TIDEWATER_CHECK_E2E=off scripts/check.sh` skips them.

Main may be untested between releases, so work on a release starts with a full run. To run the quick check before
every commit, turn on the repository's hook once:

    git config core.hooksPath hooks

`tests/test_readme_commands.py` keeps these commands true: the scripts, folders, options, images and pins they name.
