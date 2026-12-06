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

Rules that made them usable:
1. A finding is a suspicion with its evidence, never a verdict. No check changes a file.
2. One "missing path" check is three checks. They mean different things and deserve different actions.
3. Accept a path that matches the tail of any tracked file: notes written inside a module give paths from that module.
4. Skip a path when every line citing it says it is gone. The note is recording the deletion.
5. Look up pull-request states in batches, cache merged and closed states for good, and make the lookup opt-in.

**Commands.** `librarian scan --gh` · `librarian status` · `librarian queue`

**Source.** [AM] memory "can also drift and become irrelevant as the environment changes", and the pass that maintains it checks claims against the sources. [OYI] what is deterministic belongs in code, not in the model.

**First use.** Landed work was the most common finding, then age. Code that had left the repo was the rarest, once that check had been tightened.

**Pitfalls.** Every check was too broad in its first version. See [M11](M11-validate-a-check-before-trusting-it.md) for what was wrong with each.

**Code.** `src/checks.ts`, `src/memory.ts` (`extractRefs`)
