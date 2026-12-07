# Concepts

## Layers

Knowledge on a working machine sits in six places. `librarian sources` lists them.

| Layer | What it is | Why it matters |
| --- | --- | --- |
| Injected | Instruction files, rule files, the memory index (`MEMORY.md`) | Loaded into every session. It has a size limit: only the first 200 lines or 25 KB of the index are read. |
| Pages | Sub-indexes, saved plans, local docs | Read on demand through links. |
| Notes | One file per fact in a project's `memory/` folder; and what another harness on the machine keeps as memory | What recall searches. Another harness's store is read, never written: see [Other stores](#other-stores). |
| Event log | Session transcripts, the prompt history | The only record of where a note came from. Transcripts are deleted after a retention period. |
| Procedures | Skills, hooks, scripts | What the agent knows how to do. |
| Scratch | Working folders, listed when the config names them (`localDirs`) | Notes cite files here as evidence. |

## The index

`librarian scan` builds an index in the data folder. Everything in it can be rebuilt from your files, except one table: session digests. A digest is a small record of one session (tools called, notes written, the openings of your prompts) that is kept after the transcript is deleted. That is why scanning regularly matters.

A digest never holds tool output or command arguments.

A note counts as written when a file tool wrote it, or when a shell command names it as the target of a write: a redirection, a copy or move, an edit in place, or a file opened for writing in an inline script. That second rule is a guess that errs toward silence. A note a script writes through its own variable is not seen, and a command that only reads a note never counts. When the reduction learns to see more, a transcript still on disk is read again on the next scan; a session whose transcript is gone keeps the digest it has.

Sessions can keep working while a scan runs. A project's notes are replaced in the index in one step, after its checks have finished, so `recall` and the write-time hook answer from the last scan until the new one is in.

A scan run by hand is a scan that gets forgotten. `librarian schedule` prints an entry for the machine's own scheduler that runs one every day, offline. `status` and `doctor` warn when the last scan is older than half the retention period, and say how many transcripts have no digest yet and when the oldest of them is due to be deleted.

## Provenance and grades

For every note the index records where it came from:

- **origin**: the session that wrote it. *Recorded* when the note's frontmatter or a transcript says so; *inferred* when the only clue is a session active in that project shortly before the note was written; otherwise unknown.
- **trigger**: the last thing you asked before the note was written. For a note that began as an accepted proposal, it is the prompt the proposal came from, which may be weeks older than the note.
- **evidence**: what the note cites: pull requests, tickets, commits, paths, URLs, or a stated reason.
- **date**: an absolute date in the text, or a modification time in the frontmatter.

The grade counts three things: a recorded origin, cited evidence, a date.

| Grade | Means |
| --- | --- |
| A | all three |
| B | two |
| C | one |
| D | none: nothing to trace |

A grade says how well a note can be traced. It does not say the note is true.

## Findings

A finding is a suspicion with its evidence. Checks never change a file. Severity is `info`, `warn` or `high`.

### Staleness

| Finding | It means | What to do |
| --- | --- | --- |
| `stale.missing-path` | The note cites code that git once tracked and that no longer exists. When one tracked file still has the name, the finding says where it is. | Check the claim against the code as it is now. A path with a new place is a line to correct. |
| `stale.worktree-gone` | The note points at a worktree that has been removed. | The work is probably over. See if the note is still needed. |
| `stale.missing-evidence` | A local or ignored file the note cites is gone. | The claim may still hold, but it can no longer be checked from that file. |
| `stale.work-landed` | Every pull request a project note references is merged or closed. | Read it: usually a few lessons are worth keeping and the rest is history. |
| `stale.pr-state` | The note speaks of open work, and its pull requests are closed. | Update the wording or the note. |
| `stale.age` | Untouched past the review age for its type (project 45 days, reference 180, feedback 365). | Read it again. |
| `stale.volatile-language` | An old note still says "in progress", "pending", "next step". | The state it describes has probably passed. |

A path is not reported when it exists under another repo or folder the note names (`../tools`, `~/code/tools`), or when every line citing it says it was deleted, moved or renamed. A note about tools that moved to a neighbouring repo is right to cite them.

Four more staleness checks are on trial (see [Checks on trial](#checks-on-trial)):

| Finding | It means | What to do |
| --- | --- | --- |
| `stale.symbol-moved` | The note places a name in a file ("`retryLimit` in `src/queue.ts`"), the file no longer has it, and the name occurs elsewhere in the code. | Correct the file the note names. |
| `stale.symbol-gone` | The name is in no file of the repo any more, or the note cites a line past the end of the file. | The code changed under the note. Check what the note claims about it. |
| `stale.ticket-state` | A line speaks of open work ("blocked on", "waiting for") and names a ticket that the tracker reports as closed. | Update the wording or the note. |
| `stale.tool-option` | The note quotes an option for a tool, and the tool's own help does not list it. | The option was renamed or removed. Fix the command. |

The symbol checks read the repo and need no setup. A line that itself says the thing was renamed, moved or removed is skipped. The ticket and option checks do nothing until the machine config names a command for them ([Configuration](configuration.md#checks-that-ask-a-command)). Ticket states are looked up only by `scan --tickets` and then remembered, as with pull requests.

The two pull-request findings rest on states that `scan --gh` looks up and remembers. A scan without `--gh` reuses them and asks nothing, so the reading list does not change with the way the scan was started. A pull request that no lookup has asked about counts as possibly open. `status` says how old the states are.

### Contradiction and duplication

| Finding | It means | What to do |
| --- | --- | --- |
| `contradiction.candidate` | Two notes treat the same subject and neither cites the other. | Read both. Most pairs agree. |
| `contradiction.self-correction` | The note says an earlier belief was wrong or superseded. | Check that the old claim is not still stated in another note. |
| `duplicate.near` | Nearly the same text as another note. | Merge them, or say how they differ. |

### Structure

| Finding | It means |
| --- | --- |
| `structure.index-budget` | `MEMORY.md` is near or over what the harness loads. Lines past the limit are never seen. |
| `structure.index-dense` | `MEMORY.md` has very long lines. |
| `structure.no-index` | Notes exist and there is no `MEMORY.md`. |
| `structure.orphan` | No index or link leads to the note. Only a search finds it. |
| `structure.dangling-link` | The note links to a file that does not exist. |
| `structure.link-to-archived` | The note links to a note the librarian archived. The finding says when, and where its content went if it was merged. Point the link there, or drop it. |
| `structure.oversized` | Larger than one fact should need. |
| `structure.no-frontmatter`, `structure.no-description`, `structure.no-type` | The note lacks what the harness uses to decide when to recall it. |
| `structure.legacy-type` | The type is in the old place in the frontmatter. |
| `structure.type-mismatch` | The file name and the frontmatter disagree on the type. |
| `structure.name-collision` | Two notes share a name. |

## The reading list

`librarian queue` ranks notes by a score: the sum of the weights of their findings (1 to 3 each), plus 1 for grade C and 2 for grade D. Each entry carries a suggestion:

| Suggestion | Because |
| --- | --- |
| `merge` | there is a near-duplicate |
| `distill-or-archive` | a project note whose work has landed or whose worktree is gone |
| `verify-against-code` | it cites code that left the repo |
| `compare` | another note treats the same subject |
| `link-or-archive` | nothing links to it |
| `refresh` | old, or worded as if a passing state still held |
| `split` | oversized |
| `keep` | nothing against it, or it was edited in the last seven days |

A suggestion is a guess from the findings. Read the note before acting on it.

A note leaves the list when you log a decision for it, and comes back when someone edits it.

### Weights that follow the readers

A check's weight starts as a guess. Each decision records which checks had a finding on the note, so the log shows how often a reader who read the note agreed that it needed something: the share of a check's nominations ruled anything other than `keep`. A verdict is about the note, though, and a reader may act on a note while finding one of its checks wrong; the verdict can name such a check as a false alarm, and that decision then counts against it. `librarian status --checks` and `audit.md` show the share and the false alarms for every check.

Once twenty of a check's nominations have been ruled on, its weight becomes half the fixed weight and half the share on the same 0-to-3 scale. A check readers follow every time rises towards 3. A check they always overrule sinks, but never below 0.5: at zero its notes would stop being read and it could never be seen to improve.

The share says whether the check was right that the note needed attention. It does not say what to do: the verdicts column shows that a check can be right every time about the fact and still never justify an archive.

A ruling that was replaced before `apply` ran counts once, as its last form.

### Checks on trial

A new check has no weight. Its findings are reported with severity `info`: they show in `note`, in the counts of `status` and in `audit.md`, and they neither add to a note's score nor appear as cautions in `recall`. A check nobody has tested on real notes should not move the reading list, and should not make an agent distrust a good note.

`librarian queue --check <finding>` lists every note a check names, whatever its score. That is how a check on trial is sampled: read twenty of its findings, tighten the check where it was wrong, and give it a weight in the code when most were right. A check whose sample is mostly false alarms is removed. The steps are in `methods/M11`.

On trial now: `stale.symbol-moved`, `stale.symbol-gone`, `stale.ticket-state`, `stale.tool-option`.

## Verdicts

A verdict is what a reader decides after reading a note. Log it with `librarian decide`. Every verdict needs a reason.

| Verdict | When | What happens |
| --- | --- | --- |
| `keep` | Still true and useful. | Nothing changes. The note leaves the reading list. |
| `refresh` | Worth keeping, but some claims no longer hold. | Each stale claim you name is written into the note as a flag. |
| `contradiction` | It disagrees with another note. | Both notes are flagged with your reason. Neither is edited. |
| `distill` | The work is over; a few lessons in a long note are worth keeping. | On `apply`: the note is rewritten under the same file name with those lessons, and the full text is archived. |
| `merge` | Another note covers the same thing. | On `apply`: what is unique is appended to the other note, and this one is archived. |
| `archive` | Nothing here is still needed. | On `apply`: the note moves to the archive and its index entries are removed. |
| `demote` | Keep the note, but it does not deserve an index line. | On `apply`: its index entries are removed. |

A lesson is one sentence that would change what a future session does: a trap, a measured number with its date, a decision and its reason, where something lives. A status or a retelling of the work is not a lesson.

## Flags

A flag is one line under a note's frontmatter:

```
> [librarian:stale 2026-12-04] 'Waiting on review': the pull request merged on 2026-11-27.
> [librarian:contradiction 2026-12-04] disagrees with reference_retry_limit_v2.md: reference_retry_limit.md says 3 retries, reference_retry_limit_v2.md says 5.
```

Kinds: `stale`, `contradiction`, `unverified`. A flag warns the next reader, whether or not they use this tool. It does not change the claim, and writing it does not change the note's age. `recall` shows flags with each hit. Remove one with `unflag` once the note is fixed.

## What changes memory

| Command | Change | Undo |
| --- | --- | --- |
| `flag`, `decide … refresh --stale`, `decide … contradiction` | adds one line to a note | `unflag` |
| `apply` | archive, demote, merge, distill, after a backup of the whole memory folder | `restore <file>`; the backup is a last resort |
| `relink` | changes the target of links to an archived note | `relink` back, once the note is restored, or edit the links |
| `accept` | writes a proposed note and its index line, or appends a dated section to the note it updates, after a backup | delete the note and its line, or cut the section; the backup is a last resort |

Everything else only reads your files and writes to the data folder. That includes the write-time hook: it runs the draft check when a session writes a note, tells the agent what it found, and changes nothing.

`apply` skips a note that was edited after its verdict was logged, because the verdict was about an older text.

## Other stores

Another harness on the same machine may keep its own memory. `scan` reads the stores whose format it knows, and `sources` lists each one with whether it was read. A store in a format the kit does not know is listed as not read, and nothing fails.

`recall` searches those notes after this harness's own and marks each hit with its store, for example `[codex]`. Such a hit has no grade and no findings: the kit cannot tell which repo it speaks of, so no check runs on it. It carries one caution saying so, and a second when it is older than the default review age. `audit.md` counts them per store.

The kit never writes to another harness's store. It opens the file in a mode that cannot write, and no command changes one.

Known formats: the Codex memory file, `~/.codex/memories_<n>.sqlite`.

## Proposals

Pruning removes; the reflection pass adds. It has the same shape: code nominates, a reader judges, and the change waits for a ruling.

| Step | Who | What happens |
| --- | --- | --- |
| `reflect` | code | Lists candidates: standing rules and corrections with no memory write after them, and sessions that read much, changed little and wrote no note. Each comes with the prompts around it. |
| `propose` | a reader | For each candidate worth a note, stages the note in the data folder with its provenance: the session, the prompt, when it was said, who proposes it. The draft check runs on it; a lesson already on file is staged as an update to that note. A candidate not worth a note is dropped with a reason. |
| `accept`, `reject` | you | `accept` writes the note, or adds to the existing one. `reject` logs the reason. Either way the candidate is not listed again. |

A candidate is picked by keyword or by counting calls, so most are not worth a note. That is what the reader is for. Nothing reaches a memory folder until a proposal is accepted, and a proposal nobody rules on stays where it is.
