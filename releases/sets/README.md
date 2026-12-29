# Release sets

One UTF-8 JSON object per set, at most 64 KiB. Name real files
`YYYY.MM.N.json`. [example.json](example.json) uses invented pins and checksums.
Exclude it from publication and selection. There is no default release here.

- `set` is a year, two-digit month and positive counter without leading zeros.
  Compare these as numbers. `channel` is `stable` or `edge`.
- `min_upgrade_from` is the earliest supported source set, or null for no lower
  bound. The checker verifies the floor precedes the target.
- `parts` maps each part name to a three-component numeric version without leading
  zeros. Include tidewater-console, tidewater-toolkit and each selected plug-in.
  Names start with a lowercase letter and contain up to 80 lowercase letters,
  digits and hyphens in total.
- `sha256` maps exactly those names to 64 lowercase hex digits each, computed
  over the shipped asset bytes before unpacking. A format check cannot establish
  that the bytes match.
- `contract` selects the plug-in protocol (currently v1). `requires` contains
  the declarations from the selected releases. The console lists `contracts`
  and may constrain `toolkit`. Each plug-in specifies its `contract` and
  `toolkit` range. All comma-separated comparisons must hold. Use <, <=, ==,
  !=, >= or > and one to three numeric components (missing components are zero).
  The toolkit has no entry in `requires`. Repeated or extra fields are errors.

From a console checkout with its dependencies installed, check a candidate offline.

```bash
python -m tidewater_console check-set releases/sets/example.json
```

Exit zero means the file and declared requirements agree. Failure exits two.
The toolkit's `tw-release check-set` checks the same requirements subset.
Neither check runs release gates or installs anything.

## Update available

The console reads one published list, `sets.json`, an asset of the console's latest GitHub release (the release job
publishes it, see below; until then the check finds nothing and says so on Settings → Updates). At most 20 sets and 512 KiB:

    {"sets": [{"set": { one release set, as above },
               "notes": {"tidewater-s3": "Fixed: what changed, for people"},
               "security": true}]}

`notes` (at most 600 characters a part) and `security` are optional. Every set is checked like a set file. One bad
entry refuses the whole list, and the last good list stays in use. Stable offers the newest stable set above the
running one; Edge offers the newest set of either channel. List every set people may still need, not only the last.

## How a set is published

[releases/candidate.py](../candidate.py) picks the newest release of every part ([parts.json](../parts.json)), runs
its gates and, only when all pass, writes two files here: `<set>.json` and
`<set>.notes.json` (what changed for people, the security mark, what each gate saw). Pushing them to main publishes:
the workflow `release-set` builds `sets.json` from this folder and attaches it to the console's GitHub release.
The steps, the gates and the undo: the release candidate plan.

A changelog entry that starts "Security fix:" gives the set its security mark.

## About

Point `TIDEWATER_CONSOLE_RELEASE_SET_FILE` at the installed set file, mounted
read-only inside the console if containerized. Restart after switching sets.
Operate → About shows the running console version and the selected
set's channel and pins. An absent setting, or a set file that is not there yet, means no
selected set. An invalid
file or a different console pin gives a warning. The console never guesses
from the newest file. Registered tools report their actual versions separately.

A set cannot offer a new tool
or override the catalog. A separately installed tool can differ from a set pin.
