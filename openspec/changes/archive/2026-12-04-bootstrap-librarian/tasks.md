## 1. Project

- [x] 1.1 Bun project with TypeScript, `bun:sqlite`, test and typecheck scripts
- [x] 1.2 `openspec init` with the Claude tooling; this change as the first proposal
- [x] 1.3 Config loader: defaults, machine config file, environment overrides, project path resolution from the harness's folder names

## 2. Knowledge inventory

- [x] 2.1 List sources by layer (injected, pages, notes, event log, procedures, scratch) with counts, sizes and date ranges
- [x] 2.2 Report the transcript retention period and what is lost when it passes

## 3. Session digests

- [x] 3.1 Streaming transcript reader that keeps tool names, command heads, memory writes and prompt openings, and no tool output or arguments
- [x] 3.2 Incremental scan with workers; digests kept when the transcript is deleted
- [x] 3.3 Prompt index from the prompt history, with full-text search
- [x] 3.4 Standing rules and corrections the user gave that no note followed

## 4. Provenance

- [x] 4.1 Frontmatter parser tolerant of the harness's variants
- [x] 4.2 Provenance record joined from frontmatter, transcript writes and prompt history
- [x] 4.3 Grade A to D from recorded origin, cited evidence and absolute date

## 5. Audit

- [x] 5.1 Reference extraction: pull requests, tickets, commits, paths, URLs, dates
- [x] 5.2 Path checks in three classes, with tracked-suffix matching, git history and the note's own wording
- [x] 5.3 Age by type, present-tense wording, landed work from pull-request states (opt-in lookup, cached)
- [x] 5.4 Structure checks: index budget, orphans, dangling links, frontmatter, size, name collisions
- [x] 5.5 Sample each check against real notes and tighten the ones that were mostly wrong

## 6. Contradiction checks

- [x] 6.1 Near-duplicate detection by text similarity
- [x] 6.2 Same-subject nomination with subject overlap, partner cap and severity by time gap
- [x] 6.3 Self-correction wording
- [x] 6.4 Pre-write check for a draft
- [x] 6.5 Flag lines on both notes of a confirmed contradiction

## 7. Librarian

- [x] 7.1 Scoring and suggested action; fresh notes protected; decided notes leave the list
- [x] 7.2 Append-only decision log that refuses a decision without a reason
- [x] 7.3 Verdict files from readers (`decide --batch`), with lessons and stale claims
- [x] 7.4 Backup, archive, demote and line-level index edits
- [x] 7.5 Distill in place and merge into a surviving note
- [x] 7.6 Restore for archive, merge and distill
- [x] 7.7 Flags that keep the note's age
- [x] 7.8 `pending.md`: every pending change written out in full

## 8. Tool catalog

- [x] 8.1 Discovery of skills, MCP servers, command-line tools, scripts, hooks, rules, instruction files, built-ins and agent types
- [x] 8.2 Usage joined from digests, with the window stated
- [x] 8.3 Intent rules, machine rules first
- [x] 8.4 Unused, error-prone, conflicting, duplicate and differing-across-repos statuses
- [x] 8.5 Search by task

## 9. Interface

- [x] 9.1 `src/api.ts` as the one set of functions
- [x] 9.2 CLI with `--json`
- [x] 9.3 Read-only MCP server with five tools, checked over stdio
- [x] 9.4 Skill with the write-time rules and the steps of a librarian pass
- [x] 9.5 Install script that links the skill and prints the MCP registration command

## 10. Portability

- [x] 10.1 Data folder and machine config outside the kit; `.gitignore` as a second guard
- [x] 10.2 Synthetic fixture; tests never read the real home folder
- [x] 10.3 `doctor`
- [x] 10.4 Method cards and the bootstrap card

## 11. First run on real notes

- [x] 11.1 Scan with pull-request lookup; dated report folder
- [x] 11.2 First reading pass over the top of the queue, by readers in parallel; verdicts logged
- [x] 11.3 Stale claims and one contradiction flagged in the notes after a sample of the readers' claims was re-checked
- [x] 11.4 Archive, merge and distill decisions left pending for the owner
