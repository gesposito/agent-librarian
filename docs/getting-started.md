# Getting started

## What you need

- [Bun](https://bun.sh). The kit was built and tested on Bun 1.4.
- Claude Code's home folder (`~/.claude`) with some history in it. Other harnesses are counted in the inventory but not read yet.
- Optional: the GitHub CLI `gh`, signed in, if you want pull-request states checked.
- Optional: the `openspec` CLI, only if you change the kit itself.

## Install

In the kit's folder:

```
bun install
bun test
bun bin/install.ts --dry-run
bun bin/install.ts
```

The install script does three things and tells you each one:

1. links the skill into `~/.claude/skills/librarian`, so your agent knows the procedure;
2. links a `librarian` command into `~/.local/bin`;
3. writes an empty config at `~/.config/agent-librarian/config.json` if you have none.

It does not register the MCP server or the write-time hook; it prints what to add for each. `bun bin/install.ts --uninstall` removes the two links and keeps your config and data.

You can skip the install step. Every command works from the kit's folder as `bun run src/cli.ts <command>`.

## First run

```
librarian doctor
```

Read every line. A line starting with `!!` is something to fix. The `note` line tells you how long your harness keeps transcripts; run a scan more often than that, or the record of which session wrote what is lost with them.

```
librarian sources
```

This lists where knowledge sits on your machine, by layer. Nothing has been indexed yet; it only counts files.

```
librarian scan --gh
```

The first scan reads every transcript, so it takes the longest. Later scans read only what changed. Leave out `--gh` to stay offline; the findings about merged or closed pull requests then rest on the states the last `--gh` scan remembered, and there are none until one has run.

```
librarian audit
```

This prints the summary and writes a dated report folder. Open two files in it:

- `audit.md`: the state of your memory and the top of the reading list.
- `CATALOG.md`: your tools by intent, with usage and recommendations.

## Let the machine scan

A scan that depends on someone remembering it is the one that gets missed, and a transcript deleted before a scan leaves nothing behind.

```
librarian schedule
```

This prints an entry for the machine's scheduler (launchd on macOS, cron elsewhere) and the two commands that install it. The entry runs an offline scan once a day. Nothing is installed until you run those commands. From then on `librarian doctor` shows when a scheduled scan last ran, and `status` warns if scans stop.

The entry names Bun by its full path. If a version manager installed Bun, that path may hold a version number and disappear on the next upgrade. The command then uses a path without a version number that leads to the same file, and tells you when it finds none: in that case print and install the entry again after each upgrade.

## Check notes as they are written

`librarian check` tells a session what is already on file before it writes a note, when the session thinks of running it. The write-time hook runs the same check each time a session writes a file in a memory folder, and tells the agent when a note on the subject exists. It never blocks a write.

The install script prints two entries for the `hooks` object of `~/.claude/settings.json`. Add them when you want the hook, and take them out to turn it off. The entries name Bun the same way the schedule entry does, with the same warning when only a path with a version number exists. See [Configuration](configuration.md#the-write-time-hook).

## What to do with the report

Start small. Take the first few notes in the reading list:

```
librarian queue --top 5
librarian note <file>
```

Read each note yourself. For each, decide one thing and log it with a reason:

```
librarian decide <file> keep --reason "Still true: checked src/queue.ts on 2026-12-04."
librarian decide <file> archive --reason "The release shipped; nothing here is still needed." --evidence "#1300 merged"
```

`keep` takes the note off the reading list. `archive` waits until you run `apply`:

```
librarian apply --dry-run
librarian apply
```

If you regret it: `librarian restore <file>`.

The verdicts, and what each one does, are in [Concepts](concepts.md#verdicts). The full routine, including how to hand a batch of notes to an agent, is in `skills/librarian/SKILL.md`.

## Day to day

| You want to | Run |
| --- | --- |
| find what is on file about a subject | `librarian recall "<words>"` |
| find what you asked in an old session | `librarian recall "<words>" --sessions` |
| check a note before writing it | `librarian check draft.md` |
| know which tool fits a task | `librarian tools "<task>"` |
| see whether a pruning pass is due | `librarian status` |
| see what past sessions taught that nobody wrote down | `librarian reflect`, then [the reflection pass](cli.md#add) |
| keep the record complete | install the entry from `librarian schedule` once; or `librarian scan`, at least once per retention period |
| refresh pull-request states | `librarian scan --gh` |

## Using it with an agent

Once the skill is linked, an agent in Claude Code loads it when it is about to write a memory note, when you ask it to prune or audit memory, or when you ask which tool to use. You can also say "run a librarian pass on the top 12 notes".

The agent may log decisions and add flags. It should run `apply` only after you have read `pending.md` in the report folder and said so. The same holds for the reflection pass: the agent may stage proposals, and runs `accept` only on your word. The skill tells it this.
