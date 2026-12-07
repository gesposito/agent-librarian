# Command reference

```
librarian <command> [arguments] [options]
```

Without the install step: `bun run src/cli.ts <command>` from the kit's folder.

## Options every command takes

| Option | Meaning |
| --- | --- |
| `--project <key>` | Which project's memory to work on. The key is the folder name under `~/.claude/projects`, or its ending, or any part of it, such as the repo's name. If several projects match, the one with the most notes is taken. Default: the project with the most notes. |
| `--json` | Print the result as JSON instead of text. Read commands print exactly what the [code API](api.md) returns. |

Errors are one sentence on standard error, and the exit code is 1.

A repeated option collects its values: `--stale "a" --stale "b"`.

## Commands at a glance

| Look | Use | Decide | Other |
| --- | --- | --- | --- |
| [`sources`](#sources) | [`recall`](#recall) | [`decide`](#decide) | [`doctor`](#doctor) |
| [`scan`](#scan), [`schedule`](#schedule) | [`check`](#check) | [`flag`](#flag), [`unflag`](#unflag) | [`mcp`](#mcp) |
| [`status`](#status), [`audit`](#audit) | [`tools`](#tools) | [`apply`](#apply) | [`help`](#help) |
| [`queue`](#queue), [`note`](#note) | | [`restore`](#restore), [`relink`](#relink), [`backup`](#backup) | |
| | | [`backfill`](#backfill) | |
| [`unsaved`](#unsaved) | | | |

---

## Look

### sources

Where knowledge sits on this machine, by layer. Counts files; needs no index.

```
$ librarian sources

INJECTED
  MEMORY.md: -fixture-repo                 1 files      258 B      2026-12-04
      only the first 200 lines or 25 KB are loaded

NOTES
  memory notes: -fixture-repo              10 files     2.3 KB     2026-06-01 to 2026-11-25

EVENT-LOG
  transcripts: -fixture-repo               1 files      1.8 KB     2026-12-04
      deleted by the harness after its retention period (30 days unless cleanupPeriodDays is set)
```

Reads: file names, sizes and dates. Writes: nothing.

### scan

Rebuild the index: digest new transcripts, read every note, run the checks, build the tool catalog.

| Option | Meaning |
| --- | --- |
| `--gh` | Also look up the state of each pull request that notes reference, through the `gh` CLI. `stale.work-landed` and `stale.pr-state` rest on these states. Every state is remembered: a later run with `--gh` asks only about open and new ones, and a run without it reuses what is remembered. |
| `--no-transcripts` | Skip the transcripts. Fast, for when only notes changed. |
| `--project <key>` | Scan one project's notes only. |
| `--scheduled` | For the entry that [`schedule`](#schedule) prints. Prints one dated line, refuses `--gh`, and exits quietly when another scan is running. |

```
$ librarian scan
Reading transcripts (only new or changed files)…
Transcripts: 1 on disk, 1 read now, 0 unchanged, 0 gone since last scan.
Prompts on record: 2. Tools catalogued: 6.
  -fixture-repo                                10 notes    13 findings
```

Reads: `~/.claude/projects/**`, `~/.claude/history.jsonl`, skill folders, MCP config files (server names and transport only), each project's repo (to check paths; `git` is called read-only). Writes: `index.sqlite` in the data folder, and one line in `scans.jsonl`. With `--gh`: calls GitHub through your own `gh`. Without it nothing leaves the machine.

Without `--gh`, a pull request that no lookup has asked about counts as possibly open, so a note is not called finished on a guess. Run `scan --gh` now and then to refresh the states.

Only one scan runs at a time. A second one stops with "Another scan is running".

Run it at least once per transcript retention period, or let the machine do it: see [`schedule`](#schedule) and [Concepts](concepts.md#the-index).

### schedule

Print the entry that makes this machine run a scan every day. Nothing is installed: you install the entry yourself.

```
librarian schedule [--print] [--at HH:MM] [--format launchd|cron]
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--print` | | Print only the entry, so it can be redirected into a file. |
| `--at <HH:MM>` | 12:30 | Local time of day. |
| `--format <name>` | `launchd` on macOS, `cron` elsewhere | Which kind of entry. |

The entry runs `librarian scan --scheduled` with the full paths of Bun and of the kit, the folders on your `PATH` at the moment you print it (the scan calls `git`), and any `AGENT_LIBRARIAN_*` variable that is set.

```
$ librarian schedule
This launchd agent runs `librarian scan --scheduled` once a day. …

<?xml version="1.0" encoding="UTF-8"?>
…
To install it:
  librarian schedule --print > ~/Library/LaunchAgents/agent-librarian.scan.plist
  launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/agent-librarian.scan.plist
  launchctl kickstart gui/$(id -u)/agent-librarian.scan    # optional: run it once now

To remove it:
  launchctl bootout gui/$(id -u)/agent-librarian.scan
  rm ~/Library/LaunchAgents/agent-librarian.scan.plist
```

With `--format cron` the entry is one crontab line, and the install line is `(crontab -l 2>/dev/null; librarian schedule --print --format cron) | crontab -`.

A launchd agent that was due while the machine slept runs when it wakes. A cron job that was due while the machine was off or asleep is skipped until the next day.

The scheduled scan writes one line per run to `scan-schedule.log` in the data folder. `librarian doctor` shows when a scheduled scan last ran. If you move the kit or Bun to another path, print and install the entry again.

### status

The numbers from the last scan: notes by type, provenance grades, how full the memory index is, findings by check, the length of the reading list, decisions logged and pending.

```
$ librarian status
Last scan 2026-12-04 18:35 UTC · 1 transcripts from 1 sessions (2026-11-20 to 2026-11-20)
Pull-request states: never looked up (`librarian scan --gh` does it)

-fixture-repo
  10 notes, 3 index files, 2.8 KB · 1 feedback, 2 project, 7 reference
  provenance grades  A 1 · B 4 · C 4 · D 1   (origin recorded 1, inferred 0)
  MEMORY.md  258 bytes, 5 lines, 1% of load limit · 1 notes unreachable from it
  review queue  6 notes at score 4+
    3     stale.age
    2     duplicate.near
    …

Decisions logged: 0 · pending apply: 0
```

When the last scan is older than half the transcript retention period, a line starting with `!!` comes second. It says how many transcripts have no digest yet and on which day the harness is due to delete the oldest.

The `Pull-request states` line says where the pull-request findings come from: the last scan looked them up, or it reused the states of an earlier lookup, with its date.

`status --checks` prints one row per check instead: of the notes that check had nominated and a reader then ruled on, how many were ruled anything other than `keep`.

```
$ librarian status --checks
| check | notes ruled on | reader acted | share | verdicts | weight |
| --- | --- | --- | --- | --- | --- |
| stale.age | 20 | 5 | 25% | 15 keep, 3 refresh, 2 distill | 1.4 (fixed 2) |
| stale.missing-path | 5 | 5 | 100% | 5 archive | 3 (fixed; 15 more to measure) |
```

The last column is what the check adds to a note's score. It is the fixed weight until twenty of the check's nominations have been ruled on. From then on it is half the fixed weight and half the share on the same 0-to-3 scale, and never less than 0.5. The next scan uses it. See [Concepts](concepts.md#the-reading-list).

### audit

`status`, plus a dated report folder in the data folder.

| Option | Meaning |
| --- | --- |
| `--scan` | Scan first. (A scan also runs if there is no index yet.) |
| `--gh` | Passed to that scan. |

Files written to `<data>/reports/<YYYY-MM-DD>/`:

| File | Holds |
| --- | --- |
| `audit.md` | The summary, the top of the reading list, and how often a reader agreed with each check, for a person. |
| `audit.json` | The same numbers and the source inventory. |
| `queue.jsonl` | Every note with a score, one per line, with its findings. |
| `pending.md` | Every decision waiting for `apply`, with the exact text each note would become. Read this before applying. |
| `CATALOG.md`, `catalog.json` | The tool catalog and its recommendations. |
| `unsaved-lessons.jsonl` | Candidates from [`unsaved`](#unsaved). |

### queue

The reading list: notes most likely to be stale, duplicated or contradicted, most suspect first.

| Option | Default | Meaning |
| --- | --- | --- |
| `--top <n>` | 20 | How many. |
| `--action <name>` | | Only notes with this suggestion: `merge`, `distill-or-archive`, `verify-against-code`, `compare`, `link-or-archive`, `refresh`, `split`, `keep`. |
| `--min <score>` | 1 | Lowest score to show. |

```
$ librarian queue --top 2
7    verify-against-code  reference_flaky_test.md  (reference, 186d, grade B)
       - stale.age: reference note untouched for 186 days (review after 180)
       - stale.missing-path: 2 of 2 referenced path(s) were in the repo once and are gone now: src/gone.ts, src/also-gone.ts
7    distill-or-archive   project_launch.md  (project, 90d, grade C)
       - stale.age: project note untouched for 90 days (review after 45)
       - stale.worktree-gone: 1 worktree(s) it points at have been removed, so that work is over: .claude/worktrees/launch
```

Columns: score, suggestion, file, then type, days since the last edit, provenance grade. The suggestion is a guess; see [Concepts](concepts.md#the-reading-list).

### note

Everything known about one note.

```
librarian note <file-or-name>
```

The argument is the file name, the note's `name`, or a distinctive part of either.

```
$ librarian note reference_retry_limit.md
reference_retry_limit.md  (-fixture-repo)
  reference · 196 bytes · last touched 2026-09-01 (94 days ago) · created 2026-09-01
  Queue retry limit

Provenance: grade B
  origin    unknown
  evidence  2 PRs, 1 tickets, 0 commits, 0 paths, 0 URLs · latest date stated 2026-09-01

Findings (score 2, consider: compare):
  warn  contradiction.candidate: same subject as reference_retry_limit_v2.md (#1410, #1411, ACME-90; 54% similar wording), 85 days apart, neither cites the other: the newer note may supersede this one

Path: ~/.claude/projects/-fixture-repo/memory/reference_retry_limit.md
```

With `--json` you also get the note's full text, its flags, and every decision logged for it.

### unsaved

Standing rules and corrections you gave in past sessions after which no memory note was written.

| Option | Default | Meaning |
| --- | --- | --- |
| `--days <n>` | 30 | How far back. |
| `--top <n>` | 30 | How many. |

```
$ librarian unsaved --days 400
2026-11-20 11:00  durable    sess-a  no, never retry the importer more than once
```

`durable` is a standing rule ("always", "never", "from now on"); `correction` is a prompt that opens by refusing or naming a mistake. These are candidates picked by keyword. Read each before writing a note from it.

---

## Use

### recall

Search memory notes. Each hit carries its age, grade and cautions.

```
librarian recall <words…> [--k <n>] [--sessions]
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--k <n>` | 8 | How many hits (10 with `--sessions`). |
| `--sessions` | | Search what you asked in past sessions instead of notes. Works for sessions whose transcripts are gone. |

Without `--project`, all projects are searched.

```
$ librarian recall retry limit
reference_retry_limit.md  (reference, 94d old, grade B)
    Queue retry limit
    ! contradiction.candidate: same subject as reference_retry_limit_v2.md (…), 85 days apart, neither cites the other: the newer note may supersede this one
reference_retry_limit_v2.md  (reference, 9d old, grade B)
    Queue retry limit after the incident
    ! contradiction.candidate: same subject as reference_retry_limit.md (…): read both; if they disagree, fix the older or flag both

$ librarian recall cache key --sessions
2026-11-20 09:00  sess-a  from now on always check the cache key before blaming the test
```

A line starting with `!` is a caution: a finding or a flag. Treat such a hit as a lead to verify.

### check

Before writing a note: what on file overlaps the draft or may collide with it.

```
librarian check <draft-file>
echo "draft text" | librarian check -
```

```
$ librarian check draft.md
reference_retry_limit_v2.md  (9d old, grade B)
    Queue retry limit after the incident
    similar wording (rank 1); also about #1410, ACME-90
reference_retry_limit.md  (94d old, grade B)
    Queue retry limit
    similar wording (rank 2); also about #1410, ACME-90

reference_retry_limit_v2.md, reference_retry_limit.md already cover this subject. Update the one that fits; do not write a second version. If the draft disagrees with it, say in the old note what changed and why, or flag the contradiction on both.
```

The last paragraph is the advice. With `--json` the result also carries a `verdict`:

| Verdict | Means |
| --- | --- |
| `update-existing` | A note on file names something the draft names and uses at least half of its words, or uses three quarters of them. Update that note. |
| `read-first` | A note names something the draft names, or uses half of its words. Read it before writing. |
| `clear` | Neither. Loosely related notes may still be listed, to link to. |

Ranking first by wording is not a reason by itself: some note always ranks first.

The same check runs by itself when a session writes a memory note, once you have added the [write-time hook](configuration.md#the-write-time-hook).

### tools

The tool catalog. With words, it answers "which tool for this?".

```
librarian tools [task in words…] [--intent <group>] [--kind <kind>] [--status <status>] [--top <n>] [--summary]
```

| Option | Values |
| --- | --- |
| `--intent` | An intent group, such as `build-test`, `version-control`, `observe`, `deploy-cloud`, `docs-lookup`, `understand-code`, `plan-design`, `comms-tracking`, `memory-knowledge`, `security`, `perf`, `data`, `browser`, `shell-utility`, `uncategorized`, or one your config defines. |
| `--kind` | `skill`, `mcp-server`, `cli`, `script`, `hook`, `rule`, `instructions`, `builtin`, `agent` |
| `--status` | `hot` (among the most used), `unused` (installed, never called in the measured window), `error-prone` (at least 10 calls and 20% of them failed), `diverged` (copies with different content that one session can see), `duplicate` (identical copies), `differs-across-repos` |
| `--summary` | Print counts and recommendations instead of the list. |

```
$ librarian tools run the unit tests
  unit-testing                       skill       1 calls      diverged               build-test
      How to write and run unit tests here
      call: /unit-testing or the Skill tool
```

Columns: name, kind, calls in the window, status, then the intent group (with a query) or the scope (without). The scope is `global`, `project:<repo>`, `plugin`, or `observed` for a tool seen in use and defined nowhere. The `call:` line says how an agent invokes it.

Usage counts cover the sessions in the index. `status` shows the window.

---

## Decide

Each of these writes to the decision log. The first three can also write a flag line into a note. Only `apply` moves or rewrites notes.

### decide

Log a verdict for a note.

```
librarian decide <file> <verdict> --reason "<why>" [options]
librarian decide --batch <verdicts.json>
```

Verdicts: `keep`, `refresh`, `contradiction`, `distill`, `merge`, `archive`, `demote`. What each does is in [Concepts](concepts.md#verdicts).

| Option | Meaning |
| --- | --- |
| `--reason "<text>"` | Required. Why. |
| `--evidence "<text>"` | What you checked: a file, a pull request, a query. |
| `--into <other.md>` | For `merge`: the note that receives the content. For `distill`: put the lessons into that note instead of rewriting this one. |
| `--with <other.md>` | For `contradiction`: the other note. |
| `--lessons <file>` | For `distill` and `merge`: the lessons to keep. A text file with one lesson per line, or a JSON array of strings or `{ "text": …, "alreadyIn": "other.md" }`. |
| `--description "<one line>"` | For `distill`: the description the shortened note should carry. Without it the note keeps the description written for the long version. |
| `--stale "<claim>"` | For `refresh`, repeatable: a claim that no longer holds. Each is written into the note as a `stale` flag. |
| `--confidence <high\|medium\|low>` | How sure the reader is. |
| `--by "<who>"` | Who decided. Default `librarian`. |

Rules:

- A decision with no reason is refused.
- `merge` and `contradiction` need the other note, and it must exist.
- `distill` needs at least one lesson that is not already in another note, or `--into`. With neither, use `archive`.
- A `contradiction` writes the same flag line into both notes, so name the notes in the reason. Do not write "this note".
- A later decision for a note replaces an earlier one that has not been applied.

```
$ librarian decide project_launch.md archive --reason "The release shipped; nothing here is still needed." --evidence "#1300 merged"
Logged archive for project_launch.md (50f96b7eda9d). Run `librarian apply` to execute it.

$ librarian decide reference_retry_limit.md contradiction --with reference_retry_limit_v2.md \
    --reason "reference_retry_limit.md says 3 retries; reference_retry_limit_v2.md says 5; src/queue.ts has 5" \
    --evidence "read src/queue.ts on 2026-12-04"
```

**The batch file** is a JSON array, or one JSON object per line:

```json
[
  {
    "file": "project_launch.md",
    "action": "distill",
    "confidence": "high",
    "reason": "The release shipped on 2026-10-08. Two traps are recorded nowhere else.",
    "description": "Lessons from the widget release: retry once, check the cache key first",
    "evidence": "#1300 merged; src/queue.ts:41 still has the retry limit",
    "lessons": [
      { "text": "The queue retries once; a second retry double-charges." },
      { "text": "Check the cache key first.", "alreadyIn": "reference_cache_key.md" }
    ],
    "staleClaims": []
  }
]
```

`action` may be spelled `verdict`, `alreadyIn` may be `already_in`, and `staleClaims` may be `stale_claims`, so an agent's report can be handed in unchanged. `other` names the second note for `merge` and `contradiction`.

### flag

Add a visible warning line to a note.

```
librarian flag <file> <stale|contradiction|unverified> "<text>"
```

The line goes under the frontmatter. The same flag is not added twice. The note keeps its modification time.

### unflag

```
librarian unflag <file> [kind]
```

Removes the note's flags, or only those of one kind.

### apply

Execute the pending `archive`, `demote`, `merge` and `distill` decisions.

```
librarian apply --dry-run
librarian apply [file…]
```

| Option | Meaning |
| --- | --- |
| `--dry-run` | List what would happen. Touches nothing. |
| `file…` or `--only <file>` | Apply only the decisions for these notes. |

What happens, in order:

1. The whole memory folder is copied to `<data>/backups/` as a `.tgz`. If that fails, nothing else is done.
2. For each decision:
   - **archive**: the note moves to `<data>/archive/<project>/`. Its entries are removed from `MEMORY.md` and the `index_*` files, one link at a time. Other notes that link to it are listed and not changed; the next scan marks them with `structure.link-to-archived`.
   - **demote**: only the index entries are removed.
   - **merge**: the lessons are appended to the other note under a heading "Carried over from …", then the note is archived. Links to it in other notes are pointed at the surviving note.
   - **distill**: the full note is copied to the archive, then rewritten in place: same file name, same frontmatter (with the new description, if the decision gave one), existing flags, a line saying when and why it was distilled and where the full text is, then the lessons. Index entries are not touched.
3. Each change is written to the decision log.

A note that was edited after its verdict was logged is skipped, with a message. Read it again and decide again.

```
$ librarian apply --dry-run
would archive project_launch.md: archived · index entries removed from MEMORY.md (1)
```

After a distill, the note's index line still describes the long version, and so does its `description` unless the decision gave a new one. Reword what no longer fits.

Do not run `apply` while another agent session is writing the same memory folder.

### restore

Undo one applied change.

```
librarian restore <file>
```

An archived or merged note moves back into the memory folder. Links that a merge pointed at the surviving note stay there. The command prints the index entries it had; putting them back is up to you, because where they belong is a judgment. For a distilled note, the full text returns and the short version is kept next to the archive copy. `restore` refuses to overwrite a note that someone has recreated. Text that a merge appended to the other note stays there.

### relink

Point the links that still lead to an archived note at another note.

```
librarian relink <archived.md> <target.md> [--dry-run]
```

Use it to clear a `structure.link-to-archived` finding once you know where the links should go. Markdown links and `[[wiki links]]` (by file name or by the note's name) are changed in every note that has one; nothing else in those notes changes, and they keep their age. `apply` does this by itself after a merge. After a plain archive it does not, because only a reader can say where the links belong.

The first note must have left memory, and the second must exist. Each run is written to the decision log.

### backup

```
librarian backup
```

Copy the project's memory folder to `<data>/backups/` now. `apply` does this by itself; use it before editing notes by hand.

### backfill

For decisions logged by a version of the kit that did not yet record which checks had fired.

```
librarian backfill [--dry-run]
```

Every decision now stores the checks that had a finding on the note when it was ruled on. For an older decision, `backfill` takes them from the reading list that `audit` wrote on that day or, failing that, on the latest day before it (`<data>/reports/<date>/queue.jsonl`). A note that list does not hold had nothing counting against it. A decision with no report on or before its day is left as it is and listed.

The decision log is only appended to: each completed decision gets one new `backfill` line. Running it twice changes nothing. `--dry-run` lists what would be recorded.

---

## Other

### doctor

Check the setup: the runtime, helper programs, the harness's home folder, the config in use, the index, the transcript retention period, how long ago the last scan ran and how many transcripts wait for one, when a scheduled scan last ran, and each project with the repo it resolved to. A line starting with `!!` needs fixing.

### mcp

Run the MCP server on standard input and output. See [MCP tools](mcp.md).

### help

Print the command list.
