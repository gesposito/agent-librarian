# M04. Staleness checks that can be re-run

**Problem.** Nobody remembers what changed since a note was written. Staleness has to be detected from things a program can look up again tomorrow.

**Method.** Extract the references a note makes, then check each kind against its ground truth.

| Check | Ground truth | Says |
| --- | --- | --- |
| `stale.missing-path` | git: the path was tracked once and is gone | the note is wrong about the code |
| `stale.worktree-gone` | the filesystem | the work the note tracked is over |
| `stale.missing-evidence` | the filesystem | a local file the note cites is lost |
| `stale.work-landed` | pull-request states | every pull request of a project note is merged or closed |
| `stale.pr-state` | pull-request states | the note says "open" about closed work |
| `stale.age` | the note's last edit, by type | past its review age (project 45 days, reference 180, feedback 365) |
| `stale.volatile-language` | the note's own words and age | an old note still says "in progress", "pending", "next step" |
| `stale.symbol-moved` (on trial) | the file the note names, then the tracked code | the name the note places in a file is in another file now |
| `stale.symbol-gone` (on trial) | the same; and the file's length for a cited line | the name is nowhere in the code, or the line is past the end of the file |
| `stale.ticket-state` (on trial) | a command the machine names, run on request | the note speaks of open work on a ticket that is closed |
| `stale.tool-option` (on trial) | the tool's own help text | the note quotes an option the tool no longer lists |

Rules that made them usable:
1. A finding is a suspicion with its evidence, never a verdict. No check changes a file.
2. One "missing path" check is three checks. They mean different things and deserve different actions.
3. Accept a path that matches the tail of any tracked file: notes written inside a module give paths from that module.
4. Skip a path when every line citing it says it is gone, moved or renamed. The note is recording the change.
5. Look up pull-request states in batches, cache merged and closed states for good, and make the lookup opt-in.
6. Read a claim about code only where the note makes one: a quoted name beside a quoted file, or a quoted `path:line`. Two code spans on one line are not a claim; most such lines are lists.
7. Build in no tracker and no tool. The machine config names the command that answers; the kit runs it without a shell, on request for anything that may call the network, and never from the scheduled scan, which reuses what an earlier scan was told.
8. Tie an option to a tool by the command that runs it, or by the sentence that names it. An option alone on a long line belongs to nobody.
9. Skip a line that itself says the thing was renamed, moved or removed, as with paths.
10. Resolve a path against the other repos and folders the note names, in backticks or in plain words. A note about scripts that moved to a neighbouring repo cites paths that are right there and gone here.
11. When a file left its place and one tracked file still has its name, say where that file is and rank the finding lower. The reader then corrects one line and does not go looking for a lost subject.

**Commands.** `librarian scan --gh` · `librarian scan --tickets` · `librarian status` · `librarian queue` · `librarian queue --check <finding>`

**Source.** [AM] memory "can also drift and become irrelevant as the environment changes", and the pass that maintains it checks claims against the sources. [OYI] what is deterministic belongs in code, not in the model.

**First use.** Landed work was the most common finding, then age. Code that had left the repo was the rarest, once that check had been tightened. The symbol check, run on real notes in its strict form, had nothing to report: few notes place a name in a file in a form it reads, and those that did were still true. That shows it is quiet, not that it is right; the ticket and option checks have run on synthetic notes only. All four stay on trial until their findings have been sampled ([M11](M11-validate-a-check-before-trusting-it.md)).

The first reading pass with a reader's verdicts overruled the path check on most notes it had nominated. Three causes: paths that exist in a neighbouring repo the note names, paths the note itself says have moved, and files that were only renamed. Rules 4, 10 and 11 answer them; on the same notes the check then reported far less often, and what was left was true.

**Pitfalls.** Every check was too broad in its first version. See [M11](M11-validate-a-check-before-trusting-it.md) for what was wrong with each.

**Code.** `src/checks.ts` (`extractCodeRefs`, `checkCodeRefs`, `closedTicketClaims`, `quotedOptions`), `src/memory.ts` (`extractRefs`), `src/scan.ts` (the lookups and what they remember)
