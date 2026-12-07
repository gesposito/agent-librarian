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

| Look | Use | Decide | Add | Other |
| --- | --- | --- | --- | --- |
| [`sources`](#sources) | [`recall`](#recall) | [`decide`](#decide) | [`reflect`](#reflect) | [`doctor`](#doctor) |
| [`scan`](#scan), [`schedule`](#schedule) | [`check`](#check) | [`flag`](#flag), [`unflag`](#unflag) | [`propose`](#propose) | [`mcp`](#mcp) |
| [`status`](#status), [`audit`](#audit) | [`tools`](#tools) | [`apply`](#apply) | [`proposals`](#proposals) | [`help`](#help) |
| [`queue`](#queue), [`note`](#note) | | [`restore`](#restore), [`relink`](#relink), [`backup`](#backup) | [`accept`](#accept), [`reject`](#reject) | |
| | | [`backfill`](#backfill) | | |
| [`unsaved`](#unsaved) | | | | |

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
| `--tickets` | Also look up the state of each ticket that notes reference, with the command the config names in `ticketCommand`. `stale.ticket-state` rests on these states. Closed states are remembered and not asked for again. Without the config key the option is refused. |
| `--no-transcripts` | Skip the transcripts. Fast, for when only notes changed. |
| `--project <key>` | Scan one project's notes only. |
| `--scheduled` | For the entry that [`schedule`](#schedule) prints. Prints one dated line, refuses `--gh` and `--tickets`, runs no command from the config, and exits quietly when another scan is running. |

```
$ librarian scan
Reading transcripts (only new or changed files)…
Transcripts: 1 on disk, 1 read now, 0 unchanged, 0 gone since last scan.
Prompts on record: 2. Tools catalogued: 6.
  -fixture-repo                                10 notes    13 findings
```

Reads: `~/.claude/projects/**`, `~/.claude/history.jsonl`, skill folders, MCP config files (server names and transport only), each project's repo (to check paths, names and line numbers; `git` and `grep` are called read-only), and another harness's memory store where one is found (read-only; a line `other store: …` says how many notes were read). Writes: `index.sqlite` in the data folder, and one line in `scans.jsonl`. With `--gh`: calls GitHub through your own `gh`. With `--tickets`: runs your ticket command. A scan run by hand also runs the help commands named in `toolHelp`. With none of these configured or asked for, nothing leaves the machine and no command of yours is run.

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

A version manager keeps Bun in a folder named after its version, and removes that folder on an upgrade. When Bun runs from such a folder, the entry names it by a path that has no version number and leads to the same file: a link named `latest` or `current` beside the version's folder, or the `bun` on your `PATH`. When no such path exists the entry keeps the version's path, and the command says that the entry stops working when that version is removed.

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

The scheduled scan writes one line per run to `scan-schedule.log` in the data folder. `librarian doctor` shows when a scheduled scan last ran. If you move the kit or Bun to another path, print and install the entry again. The same holds after an upgrade of Bun when the command said the path names a version.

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

When proposals of the [reflection pass](#add) wait for a ruling, the last line also says how many. Once ticket states were looked up, a `Ticket states` line gives the day. For each memory store of another harness, an `Other store` line says how many notes were read from it.

The `Pull-request states` line says where the pull-request findings come from: the last scan looked them up, or it reused the states of an earlier lookup, with its date.

`status --checks` prints one row per check instead: of the notes that check had nominated and a reader then ruled on, how many the reader acted on. That is a note ruled anything other than `keep`, unless the verdict names the check as a false alarm on that note.

```
$ librarian status --checks
| check | notes ruled on | reader acted | share | false alarms | verdicts | weight |
| --- | --- | --- | --- | --- | --- | --- |
| stale.age | 20 | 5 | 25% | 0 | 15 keep, 3 refresh, 2 distill | 1.4 (fixed 2) |
| stale.missing-path | 5 | 3 | 60% | 2 | 5 archive | 3 (fixed; 15 more to measure) |
```

In the second row a reader archived all five notes, and said of two that the path finding was not the reason: the path was there, in another repo. A verdict follows the note, not each finding, so without `false alarms` a check gets the credit for every note that was acted on for another reason.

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
| `--check <finding>` | | Only notes this check names, whatever their score. `--check stale.symbol` takes both symbol checks. This is how a [check on trial](concepts.md#checks-on-trial) is sampled. |
| `--min <score>` | 1 | Lowest score to show. With `--check`: 0. |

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

`durable` is a standing rule ("always", "never", "from now on"); `correction` is a prompt that opens by refusing or naming a mistake. These are candidates picked by keyword. Read each before writing a note from it. [`reflect`](#reflect) lists the same candidates with the prompts around them and takes them through proposals.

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

Notes that another harness holds are searched too, and listed after this harness's own, three at most:

```
[codex] zeppelin-deploy  (4d old, held by another harness)
    Zeppelin deploy
    ! held by codex, not by this harness: no check has run on it, and this kit cannot change it
```

See [Concepts](concepts.md#other-stores).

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
| `update-existing` | A note on file names something the draft names and the wording matches, or the wording matches closely with no shared name. Update that note. |
| `read-first` | A note names something the draft names, or the wording matches. Read it before writing. |
| `clear` | Neither. Loosely related notes may still be listed, to link to. |

Wording matches when it does so both ways. The note has to use the draft's words: half of them to match, three quarters to match closely. And those words have to be a real share of the note: a tenth of its own words to match, a quarter to match closely. The second half is what keeps a very long note out: a running log uses most words of any short draft, whatever it is about.

Ranking first by wording is not a reason by itself: some note always ranks first. A note the draft links to is listed with the reason `the draft links to it`, and that link decides nothing: notes link to their neighbours all the time.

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
| `--false-alarm <check>` | Repeatable, or a comma-separated list: a check whose finding on this note was wrong. It counts against that check in [`status --checks`](#status), whatever the verdict. A check with no finding on the note is left out, with a line saying so. |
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
    "staleClaims": [],
    "falseAlarms": ["stale.missing-path"]
  }
]
```

`falseAlarms` names the checks whose finding on that note was wrong: here the reader distilled the note because the work was over, and found the path it was flagged for in the repo the note names. `action` may be spelled `verdict`, `alreadyIn` may be `already_in`, `staleClaims` may be `stale_claims` and `falseAlarms` may be `false_alarms`, so an agent's report can be handed in unchanged. `other` names the second note for `merge` and `contradiction`.

### flag

Add a visible warning line to a note.

```
librarian flag <file> <stale|contradiction|unverified> "<text>"
```

The line goes under the frontmatter. The same flag is not added twice. The note keeps its modification time.

### unflag

```
librarian unflag <file> [kind] [--text "<part of one flag>"]
```

Removes the note's flags, or only those of one kind. With `--text`, only the flags whose text contains it: after a refresh, each stale claim is its own flag, and each is removed when that claim is fixed.

```
$ librarian unflag reference_retry_limit.md stale --text "moved to"
Removed 1 flag(s).
```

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

## Add

The reflection pass: the half of memory upkeep that adds notes. `reflect` lists what sessions left unsaved, a reader judges each candidate and stages proposed notes with `propose`, and you rule on them with `accept` and `reject`. Only `accept` writes to a memory folder. The method is in [M13](../methods/M13-reflect-on-what-sessions-left-unsaved.md).

### reflect

Candidates for new notes, each with enough of its session to judge it.

| Option | Default | Meaning |
| --- | --- | --- |
| `--days <n>` | 30 | How far back. |
| `--top <n>` | 40 | How many. |
| `--project <key>` | all projects | Only candidates of this project. |

```
$ librarian reflect --days 400
b466e0b8331d  durable       2026-11-20 11:00  session sess-a  "Trace the cache key"
      from now on always check the cache key before blaming the test
    > no, never retry the importer more than once
      transcript: ~/.claude/projects/-fixture-repo/sess-a.jsonl

1 candidate(s). A reader judges each and stages a note with `librarian propose`, or drops it with `librarian reject <id> --reason`. Nothing here has been written to memory.
```

Three kinds of candidate:

| Kind | What it is |
| --- | --- |
| `durable` | A standing rule you gave ("always", "never", "from now on") with no memory write in the hour after it. The same list as [`unsaved`](#unsaved). |
| `correction` | A prompt that opens by refusing or naming a mistake, with no memory write after it. |
| `investigation` | A session that made 40 or more reading, searching and shell calls, at most a quarter as many edits, and wrote no note at all. Its line shows the counts, and the prompts shown are the last ones of the session. |

A prompt is listed once. When a session is an investigation and its last prompt also reads as a rule or a correction, the line of the investigation says so and stands for both: its transcript holds the prompt, and one reader judges them together.

The first column is the candidate's id. The prompt marked `>` is the candidate; the others are the prompts around it in the same session. When the transcript is still on disk its path is shown, and the reader should open it. `--json` gives the full prompts.

A candidate leaves the list when it has a proposal waiting, or when it was accepted or rejected. Reads: the index. Writes: nothing.

### propose

Stage the notes a reader proposes. Takes a JSON array, or one JSON object per line, from a file or from standard input (`-`).

```
librarian propose <notes.json | -> [--by <who>]
```

| Field | Meaning |
| --- | --- |
| `candidate` | The id from `reflect`. Required. |
| `name`, `description`, `type`, `body` | The note, as it would be written: `type` is `user`, `feedback`, `project` or `reference`. |
| `file` | The file name in the memory folder. Default: `<type>_<name>.md`. |
| `by` | Who proposes it. Default: `--by`, or `reader`. |
| `reject` | Instead of a note: the reason this candidate is not worth one. It is logged, as with [`reject`](#reject). |

```
$ librarian propose notes.json
1b6c1b234c15  clear            feedback_importer_retry_once.md
Staged 1 proposal(s) in ~/.local/share/agent-librarian/proposals. Memory is unchanged: `librarian accept <proposal>` writes one.
```

Each proposal is one file in `<data>/proposals/`: the note as it would be written, plus a `proposal:` block in its frontmatter holding the candidate, the project, the target file, the prompt it came from and when that was said, who proposed it and when, and what the draft check said. The session is in `metadata.originSessionId`.

The second column is the verdict of the [draft check](#check) run on the proposal: `clear`, `read-first`, or `update-existing`. With `update-existing`, the proposal is staged as an addition to the note that already covers the subject, named after `->`.

Reads: the index. Writes: files in `<data>/proposals/`, and one log line per `reject` entry. Never a memory folder.

### proposals

The proposals waiting for your ruling, oldest first.

```
$ librarian proposals
1b6c1b234c15  clear            feedback_importer_retry_once.md  (feedback, proposed 2026-12-07 by reader)
    Retry the importer at most once
    from session sess-a, 2026-11-20: "no, never retry the importer more than once"
```

A proposal that would update a note says `would be added to <note>`. One whose check said `read-first` lists the notes to read. To read a proposal in full, open its file: the id is the file name. [`status`](#status) shows how many are waiting.

### accept

Put one proposal into memory. The proposal is named by its id, the first characters of it, or its file name.

```
librarian accept <proposal> [--into <note.md>] [--new]
```

| Case | What is written |
| --- | --- |
| A new note | The note, ending with a quoted line that names the session, the date and the prompt it came from; and one line at the end of `MEMORY.md`: `- [name](file.md) — description`. Move the line under the right heading if your index has headings. |
| An update (`update-existing`, or `--into <note.md>`) | A section `## Added <date>` at the end of the existing note, with the same quoted line and the proposal's body. Nothing else in that note changes, and no index line is added. |

`--new` writes a proposal staged as an update as its own note instead. A proposal whose file already exists in memory is refused unless `--into` says to add to it.

```
$ librarian accept 1b6c1b
Backup: ~/.local/share/agent-librarian/backups/-fixture-repo-2026-12-07T09-32-54-089Z.tgz
Wrote feedback_importer_retry_once.md and its line in MEMORY.md.
```

The memory folder is backed up first. The action is logged in `decisions.jsonl` as an `accept` line with the proposal's provenance, and the proposal's file moves to `<data>/proposals/accepted/`. To undo: delete the note and its index line, or restore the backup.

### reject

Drop a proposal, or a candidate nobody proposed a note for. `--reason` is required.

```
$ librarian reject 1b6c1b --reason "applied to that task only"
Rejected feedback_importer_retry_once.md: candidate b466e0b8331d will not be listed again.
```

The reason is logged in `decisions.jsonl` as a `reject` line, and the proposal's file moves to `<data>/proposals/rejected/`. The candidate does not come back in a later `reflect`.

---

## Other

### doctor

Check the setup: the runtime, helper programs, the harness's home folder, the config in use, the index, the transcript retention period, how long ago the last scan ran and how many transcripts wait for one, when a scheduled scan last ran, and each project with the repo it resolved to. A line starting with `!!` needs fixing.

### mcp

Run the MCP server on standard input and output. See [MCP tools](mcp.md).

### help

Print the command list.
