# Configuration

The kit runs with no configuration. You add some when a project's repo is not found, when you want in-house tools in the catalog, or when the defaults do not fit.

## Where things are

| What | Default | Override |
| --- | --- | --- |
| Machine config | `~/.config/agent-librarian/config.json` | `AGENT_LIBRARIAN_CONFIG` |
| Data folder | `~/.local/share/agent-librarian` | `dataDir` in the config, or `AGENT_LIBRARIAN_DATA` |
| Harness home | `~/.claude` | `claudeHome` in the config, or `AGENT_LIBRARIAN_CLAUDE_HOME` |
| Home folder | your home | `AGENT_LIBRARIAN_HOME` (the tests use this to stay out of your real home) |

Environment variables win over the config file.

## The config file

JSON. Every key is optional.

```json
{
  "projects": {
    "-Users-me-work-shop": { "repo": "~/work/shop" }
  },
  "scriptDirs": [
    { "scope": "shop", "path": "~/work/shop/tools/bin" }
  ],
  "localDirs": [".local"],
  "intents": [
    { "intent": "build-test", "kind": "cli", "match": "^acme(?:\\s|$)" },
    { "intent": "observe", "match": "acme-logs|acme-trace" }
  ],
  "staleDays": { "project": 30, "reference": 180, "feedback": 365 },
  "indexBudget": { "bytes": 25000, "lines": 200 },
  "oversizedBytes": 12000,
  "nearDuplicate": 0.6,
  "toolHelp": { "acme": ["acme --help", "acme test --help"] },
  "ticketCommand": "acme-tracker state {id}"
}
```

| Key | Default | Meaning |
| --- | --- | --- |
| `projects` | found by itself | Maps a project key (the folder name under `~/.claude/projects`) to its repo. Needed only when `librarian doctor` cannot resolve a project: the folder name turns both `/` and `.` into `-`, so a few paths are ambiguous. |
| `scriptDirs` | none | Folders of executables to list in the tool catalog as scripts. `scope` is a label of your choice. |
| `localDirs` | none | Folders inside a repo, relative to its root, where you keep machine-local files out of git. For each one a repo has, `librarian sources` lists its `docs/` as local docs, its `bin/` as local scripts, and its `*.log` files and `tmp/` as scratch. |
| `intents` | built-in rules | Extra rules that put tools into intent groups. See below. |
| `staleDays` | project 45, reference 180, feedback 365, user 365, default 180 | Days without an edit before a note of that type gets a `stale.age` finding. |
| `indexBudget` | 25,000 bytes, 200 lines | What your harness loads of `MEMORY.md`. A warning starts at 70% of the size. |
| `oversizedBytes` | 12,000 | Notes larger than this get `structure.oversized`. |
| `nearDuplicate` | 0.6 | Text similarity (0 to 1) from which two notes count as near-duplicates. |
| `toolHelp` | none | For each tool named, the command or commands that print its help. See [Checks that ask a command](#checks-that-ask-a-command). |
| `ticketCommand` | none | A command that prints the state of one ticket. Used only by `scan --tickets`. |
| `ticketClosed` | `done`, `closed`, `resolved`, `completed`, `cancelled`, `shipped`, `released`, `merged`, `duplicate`, `won't do`, `won't fix`, `rejected`, `obsolete` | A regular expression, tested ignoring case against the state the command printed. A match means the ticket is closed. |
| `dataDir`, `claudeHome` | see above | Paths; `~` is expanded. |

After changing the config, run `librarian scan --no-transcripts`.

## Checks that ask a command

Two checks compare notes with something only your machine can answer. No tracker and no tool is built in: you name a command.

**Options of a tool.** `toolHelp` maps a tool's name to the command that prints its help, or to a list of commands when subcommands have their own help. A scan run by hand executes each one, keeps the text, and reads the long options (`--like-this`) out of it. A note that quotes another long option for that tool, in a command that runs it or in a sentence that names it, gets `stale.tool-option`. The scheduled scan runs no command and uses the text the last hand-run scan kept.

**Ticket states.** `ticketCommand` is run once per ticket, with `{id}` replaced by the ticket's id (without `{id}` the id is added as the last argument). The first line it prints is the state; a failing command means "no answer" and nothing is recorded. Nothing runs unless you ask: `librarian scan --tickets`. A closed state is remembered and not asked for again; later scans reuse the states without running anything. One lookup asks about 200 tickets at most, and stops after three calls in a row with no answer.

Both kinds of command are split on spaces and run without a shell: no quoting, no pipes, no variables. If you need those, put them in a script and name the script. A command can read whatever your account can, so name only commands you would run yourself.

A ticket id is what notes write as `ABC-123`.

## Intent rules

The catalog puts each tool into one group named for what a user is trying to do. A rule is:

```json
{ "intent": "<group>", "match": "<regular expression>", "kind": "<optional kind>" }
```

- `match` is tested, ignoring case, against the tool's name followed by its description.
- `kind` limits the rule to `skill`, `mcp-server`, `cli`, `script`, `hook`, `rule`, `instructions`, `builtin` or `agent`.
- Rules are tried in order and the first match wins. Your rules run before the built-in ones, so you can claim an in-house name before a generic rule does.
- You may invent group names.

To find what needs a rule:

```
librarian tools --intent uncategorized
```

To anchor a rule to a command name, start it with `^name(?:\\s|$)`. Without the anchor, `go` also matches "google".

The built-in groups: `build-test`, `version-control`, `observe`, `deploy-cloud`, `data`, `security`, `env-secrets`, `perf`, `docs-lookup`, `understand-code`, `change-code`, `plan-design`, `comms-tracking`, `ui-design`, `browser`, `flags-experiments`, `incident`, `memory-knowledge`, `meta-agent`, `network`, `media`, `project-rules`, `shell-utility`.

## The data folder

Everything the kit derives from your machine. It holds private text. Keep it out of any repo.

| Path | Holds | Safe to delete? |
| --- | --- | --- |
| `index.sqlite` | The index. | Notes and the catalog are rebuilt by `scan`. Session digests of transcripts that no longer exist are not: deleting the index loses them. |
| `decisions.jsonl` | The decision log, one event per line, append-only: decisions, what `apply` did, flags, and each accepted or rejected proposal. | No. It is the record of every change and what `restore` reads. |
| `hook.jsonl` | One line per firing of the write-time hook on a memory file: time, project, file name, verdict, notes named, milliseconds. No note text. | Yes. |
| `scans.jsonl` | One line per scan: when, scheduled or not, transcripts read, digests added and marked as deleted. | Yes. `doctor` then no longer knows when a scheduled scan last ran. |
| `scan-schedule.log` | What the scheduled scan printed: one line per run, and any error. | Yes. |
| `scan.lock` | Present while a scan runs. | Only when no scan is running. A lock whose process is gone is cleared by the next scan. |
| `proposals/` | Notes proposed by the reflection pass and not yet ruled on, one file each. `proposals/accepted/` and `proposals/rejected/` keep the ones that were. | The waiting ones: only if you mean to drop them without a record; their candidates are then listed again. The other two folders: yes. |
| `archive/<project>/` | Notes moved out by `apply`, and the full text of distilled notes. | Only when you are sure you will not restore them. |
| `backups/` | A `.tgz` of the memory folder before each `apply` and each `accept`. | Old ones, yes. |
| `reports/<date>/` | Reports written by `audit`. | Yes. |

To take everything back from a backup by hand:

```
mkdir /tmp/restore && tar -xzf <backup>.tgz -C /tmp/restore
```

and copy what you need from `/tmp/restore/memory/`.

## The write-time hook

A hook is a command your harness runs at a set moment. This one runs before a `Write` or `Edit` of a file in a memory folder. It runs the [draft check](cli.md#check) on the new text and hands the agent the result with the result of the write:

- a note on the subject is already on file: the agent is told which, with its age, grade and flags, and to keep one note;
- a note names the same pull request, ticket or file: the agent is told to read it;
- nothing overlaps: the hook says nothing.

It changes no file and makes no decision about the write. If it fails for any reason, it exits quietly and the write goes ahead. An index (`MEMORY.md`, `index_*`), a file outside a memory folder, and an edit that only adds or removes a flag line are skipped. A rewrite of an existing note is compared with the other notes.

**Turn it on.** `bun bin/install.ts` prints the entries with your paths filled in. Merge them into the `hooks` object of `~/.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [
          { "type": "command", "if": "Write(~/.claude/projects/*/memory/*.md)", "command": "/path/to/bun run /path/to/agent-librarian/bin/hook-memory-write.ts", "timeout": 10 },
          { "type": "command", "if": "Edit(~/.claude/projects/*/memory/*.md)", "command": "/path/to/bun run /path/to/agent-librarian/bin/hook-memory-write.ts", "timeout": 10 }
        ]
      }
    ]
  }
}
```

There are two entries because an `if` filter names one tool. The filter keeps the harness from starting the script for any other file. If your settings already have a `PreToolUse` list, add the group to it.

**Turn it off.** Remove the two entries. Nothing else depends on them.

**See what it did.** Each firing on a memory file is a line in `hook.jsonl` in the data folder. The hook needs an index: run `librarian scan` first, and keep it fresh with [`librarian schedule`](cli.md#schedule), because the hook compares a draft with the notes as they were at the last scan.

## Moving to another machine

Copy the kit's folder. Do not copy the data folder or the config: both describe the old machine. Then follow `methods/M12-bootstrap-a-new-machine.md`.
