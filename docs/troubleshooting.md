# Troubleshooting

## Messages

**`No index at … Run \`librarian scan\` first.`**
Nothing has been scanned on this machine, or the data folder moved. Run `librarian scan`.

**`Unknown project "x". Known: …`**
`--project` matched no project. The keys are the folder names under `~/.claude/projects`; the message lists the ones with notes.

**`No notes indexed yet.`**
The scan found no memory notes. Check `librarian doctor` and `librarian sources`: is the harness home right?

**`Cannot parse config at …`**
The config file is not valid JSON. A common cause is a single backslash in a `match` pattern; in JSON a backslash is written twice.

**`Another scan is running (process …, started …).`**
Only one scan runs at a time. Wait for the other one. If that process is gone and the message persists, delete `scan.lock` in the data folder. A scheduled scan that meets a running one exits quietly and records `skipped` in `scans.jsonl`.

**`A scheduled scan stays offline: leave out the pull-request lookup.`**
`scan --scheduled` was given `--gh`. The schedule must work with no network. Run `librarian scan --gh` by hand when you want fresh pull-request states.

**`A scheduled scan stays offline: leave out the ticket lookup.`**
`scan --scheduled` was given `--tickets`. Run `librarian scan --tickets` by hand; the scheduled scan reuses the states it remembers.

**`No ticket lookup is configured: set ticketCommand in the machine config.`**
`scan --tickets` needs a command that prints a ticket's state. See [Configuration](configuration.md#checks-that-ask-a-command).

**`Cannot read the time "…". Give it as HH:MM, for example 12:30.`**
`schedule --at` takes a 24-hour time.

**`Unknown schedule format "…". Use launchd or cron.`**
`schedule --format` takes one of those two.

**`A decision needs a reason: it is the provenance of the change.`**
Add `--reason "…"`.

**`"merge" needs the other note (--into or --with).`**
Name the note that receives the content: `--into other.md`.

**`"distill" needs the lessons to keep (--lessons) or the note that already holds them (--into). With neither, it is an archive.`**
A distill with nothing to keep is an archive. Use `archive`, or pass the lessons.

**`A note cannot be merged into itself.`**
`--into` names the same file as the note being merged. Name the note that should survive.

**`No such note: … in …`**
The file name is wrong, or the note is in another project. `librarian note <part of the name>` finds it.

**`apply` prints `skipped, edited … after it was ruled on`**
Someone changed the note after the verdict was logged. The verdict was about the older text, so nothing was done. Read the note again and log a new decision.

**`apply` prints `skipped, <other> no longer exists; nothing was moved`**
A merge's target is gone. Decide again.

**`Backup failed, nothing was changed: …`**
`tar` could not write to `<data>/backups`. Check the disk and the folder's permissions. No note was touched.

**`… exists again in memory; not overwriting it.`**
`restore` found a note with that name in the memory folder. The archived copy is at the path in the message; compare the two by hand.

**`Archived copy is missing at … The backup is at …`**
The archive file was removed. Take the note from the backup named in the message (see [Configuration](configuration.md#the-data-folder)).

**`… is still in memory. Links to a live note are not redirected; merge or archive it first.`**
`relink` only redirects links to a note that has left memory. To fold one live note into another, log a `merge` decision.

**`No archive record for …`**
The note was never archived, merged or distilled by this tool.

**`No such candidate: …`**
`propose` was given an id that `reflect` does not know. Ids come from the first column of `librarian reflect`; they change only if the session's transcript is digested again with a different timestamp.

**`A proposal needs a name, a description and a body.`**
One entry of the file given to `propose` lacks one of them. To drop a candidate instead, give `"reject": "<reason>"` in its entry.

**`A proposal's type is one of user, feedback, project, reference.`**
The entry's `type` is missing or misspelt.

**`Not a usable note file name: …`**
The entry's `file` must be a plain `.md` file name with no folder, and not `MEMORY.md` or an `index_` file.

**`No such proposal: …`** or **`"…" matches 2 proposals. Give more of the id.`**
`accept` and `reject` take the id from `librarian proposals`, or its first characters, or the proposal's file name.

**`… exists in memory already. Accept with --into … to add to it, or reject the proposal.`**
A note with the proposal's file name was written since the proposal was staged, or the reader chose a name in use. `--into <note.md>` appends the proposal to that note under a dated heading.

**`Rejecting needs a reason: it is what keeps the candidate from coming back unexplained.`**
Add `--reason "…"`.

**`No proposal or candidate matches "…".`**
`reject` takes a proposal's id or a candidate's id. `librarian proposals` and `librarian reflect` list them. A candidate that was already accepted or rejected is no longer listed.

**Install prints `STOP … exists and is not this kit's link`**
Something else is at `~/.claude/skills/librarian` or `~/.local/bin/librarian`. Move it away and run the install again. The script never overwrites.

## Numbers that look wrong

**A project has no repo in `doctor`, or no path findings at all.**
The repo could not be found from the project's folder name. Add it under `projects` in the config.

**`scan --gh` finds no merged pull requests.**
`gh` is missing or not signed in (`gh auth status`), or the notes reference pull requests of a different repo than the project's. The lookup asks only the project's own repo.

**`status` or `doctor` says the last scan is late.**
The last scan is older than half the harness's transcript retention period. Run `librarian scan`. The message gives the day the oldest undigested transcript is due to be deleted; a scan before that day loses nothing.

**I installed the schedule and `doctor` says no scheduled scan is on record.**
The entry has not fired yet, or it failed. Look at `scan-schedule.log` in the data folder. On macOS, `launchctl print gui/$(id -u)/agent-librarian.scan` shows the agent's state and last exit code, and `launchctl kickstart gui/$(id -u)/agent-librarian.scan` runs it now. The entry holds the full paths of Bun and the kit as they were when it was printed: after moving either, print and install it again. An upgrade of Bun counts as a move when the path in the entry holds a version number: the log then shows the scheduler could not find the program, or shows nothing new at all. `librarian schedule` picks a path without a version number when one leads to the same file, and says so when it finds none. macOS may also ask for permission the first time a background program reads a repo kept in Documents, Desktop or Downloads.

**The pull-request findings are out of date.**
A scan without `--gh` reuses the states of the last lookup. `librarian status` shows its date. Run `librarian scan --gh`.

**A tool I use shows as `unused`.**
Usage is counted from the sessions in the index. Look at the window in `librarian status`. Sessions older than the harness's retention period that were never scanned are gone.

**The counts did not change after I edited notes.**
The index is a snapshot. Run `librarian scan --no-transcripts`.

**A note I fixed is still on the reading list.**
Editing puts a note back on the list for a fresh look, and notes edited in the last seven days are capped at a low score. If it is fine now, log `keep` with a reason.

**A note shows `structure.no-frontmatter` or `structure.no-type` but has frontmatter.**
The frontmatter must start on the first line with `---` and end with `---`. `librarian note <file> --json` shows what was parsed.

**Many tools are `uncategorized`.**
They match no intent rule. Add rules for your own tools; see [Configuration](configuration.md#intent-rules).

**Two skills are reported as `diverged`.**
Two copies with different text are visible to one session: a project copy and a global one, or two in the same scope. Which one runs depends on load order. Keep one and link the other to it.

## The checks on trial

**No `stale.symbol-…` finding anywhere.** The check reads only two shapes: a quoted name next to a quoted path with a file extension ("`` `retryLimit` in `src/queue.ts` ``", "`` `src/queue.ts` exports `retryLimit` ``"), and a quoted `path:line`. Notes that speak of code more loosely are not read. The file must exist in the project's repo; a missing file is `stale.missing-path`.

**No `stale.tool-option` finding.** Check that `toolHelp` names the tool exactly as notes write it, and that the command prints long options: run it yourself. A scan logs `tool help: … listed no option` when it does not. Short options (`-v`) are never checked.

**No `stale.ticket-state` finding after `scan --tickets`.** Run the command by hand with one id: the first line it prints must be the state, and `ticketClosed` must match it for a closed ticket. The finding needs both a closed ticket and words of open work on the same line of the note.

**A finding on trial does not show in `queue`.** By design: it has no weight yet. `librarian queue --check stale.symbol` lists the notes it names.

**`sources` says a store is `not read: format not recognised`.** The other harness changed how it keeps memory, or the file is not what its name suggests. Nothing is wrong with your index; those notes are just not searched.

## The write-time hook

**The agent never mentions the hook's advice.**
The hook says nothing when the check is clear. Look at `hook.jsonl` in the data folder: a line per memory write means it runs. No lines: check that the entries are in the `hooks` object of the harness settings, that the paths in `command` exist, and that the `if` pattern matches where your memory folders are. A path to Bun that holds a version number stops existing when that version is removed: run `bun bin/install.ts --dry-run` and copy the entries again. Starting the harness with its debug option shows which hooks matched.

**A note was written and `hook.jsonl` has no line for it.**
The hook runs for the harness's file tools. A note written by a shell command (a heredoc, a script) does not pass it. The next scan still records the write in the session's digest, when the command names the note as the target of a write.

**The hook says "this machine has no index yet".**
Run `librarian scan`.

**The hook names a note that was archived, or misses one written today.**
It compares the draft with the index, which is as old as the last scan. Run `librarian scan --no-transcripts`, or install the schedule.

**The advice is wrong too often.**
The thresholds are first guesses. Read the lines in `hook.jsonl`, and turn the hook off by removing its entries if it costs more attention than it saves.

## The MCP server

**The tools do not appear in my client.**
Check the path in the registration command, that `bun` is on the client's PATH, and that the server starts by hand: `bun run <kit>/src/cli.ts mcp` should wait silently for input. In Claude Code, `claude mcp list` shows whether it connected.

**Every tool answers "No index …".**
Run `librarian scan` in a shell. The server never scans.

## Speed

The first scan reads every transcript, so on a machine with months of history it takes the longest. Later scans read only new or changed files and take seconds. `--no-transcripts` skips them entirely.

## Starting over

Deleting the data folder resets everything the kit knows. Your notes are not in it, unless you archived some: the archive lives there. Check `archive/` and `decisions.jsonl` first.

## Still stuck

`librarian doctor` and `librarian status --json` together show what the kit sees. `bun test` in the kit's folder shows whether the kit itself works on your machine.
