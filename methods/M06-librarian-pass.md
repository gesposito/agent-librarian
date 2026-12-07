# M06. The librarian pass: queue, read, decide, apply, restore

**Problem.** "A librarian whose actual job is pruning" [OYI] needs a routine. Without one, pruning is either never done or done in one risky sweep.

**Method.**
1. **Queue.** Score each note from its findings and provenance grade; list the most suspect first with a suggested action. Protect notes edited this week. Drop notes a reader has already ruled on, until they are edited again.
2. **Read in batches.** Give a reader (a person, or a read-only subagent) about a dozen notes. The reader opens each note in full and checks its claims against the repo, the pull requests and the other notes on the subject.
3. **One verdict per note**: keep, refresh, distill, merge, archive, demote, contradiction. With a reason, the evidence checked, a confidence, and, for distill and merge, the lessons worth keeping, each searched for first so a lesson another note already holds is linked, not repeated.
4. **Log.** Every verdict goes into an append-only decision log. No reason, no decision.
5. **Flag at once, change later.** Stale claims and contradictions are written into the notes as flag lines when the verdict is logged. Flags are one line each and keep the note's age.
6. **Show before changing.** Write every pending change out in full: the reason, the evidence, and the exact text a note would be reduced to. The owner reads that, not a summary.
7. **Apply.** Back up the whole memory folder, then execute: archive moves a note out and unlinks it; distill rewrites a long note in place with its lessons and archives the full text; merge appends what is unique to the surviving note.
8. **Restore.** Any single change can be undone from the archive.

**Commands.**
```
librarian queue --top 12
librarian note <file>
librarian decide --batch verdicts.json        # or: librarian decide <file> <verdict> --reason "…" --evidence "…"
librarian audit                               # writes pending.md into the report folder
librarian apply --dry-run
librarian apply [file…]
librarian restore <file>
```

**The verdict file.** A JSON array, or one object per line:
```json
{
  "file": "project_example.md",
  "action": "distill",
  "confidence": "high",
  "reason": "The work shipped. Two traps are recorded nowhere else.",
  "description": "Lessons from the example work: the queue retries once",
  "evidence": "PR state looked up; src/queue.ts still has the limit",
  "other": null,
  "lessons": [{ "text": "The queue retries once.", "alreadyIn": null }],
  "staleClaims": []
}
```
`action` may be written `verdict`, and `alreadyIn` / `staleClaims` may be snake case, so a subagent's report can be handed in as it is.

**Briefing a reader.** Give it: the list of files, the findings for each, the instruction to read each note whole, how to check claims (the repo path, how to look up a pull request, how to search the other notes), the verdict vocabulary with one line each, what counts as a lesson (a sentence that would change what a future session does), and the output format above. Tell it to change nothing.

**Source.** [OYI] the librarian, and "Treat the brain like production infrastructure": here that means a backup, a log and an undo. [AM] the pass that merges duplicates and prunes.

**First use.** The first pass was read by a few read-only subagents in parallel, a batch each. Most verdicts were distill: long work logs that came down to a few lessons each, a small fraction of their size, with some of those lessons already held by other notes and linked instead of repeated. A few notes were kept as false alarms, a few archived, and one pair was a real contradiction.

The finding that shaped the design: most project notes whose pull requests had all landed could not be archived outright. They held lessons recorded nowhere else. A rule that archives "finished" notes would have destroyed them.

In a later pass on one project, several verdicts were refresh. A refresh verdict leaves flags on the note, several on one note when several claims are off. The claims were corrected one at a time, and each correction had to take its own flag away and leave the others: a flag can now be removed by a part of its text.

**Pitfalls.**
- Do not apply while other sessions are writing the same folder. Index edits read the file immediately before writing, but a session holding a stale copy can still write it back.
- A distilled note's description is what the harness reads to decide when to recall it. Have the reader give a new one with the verdict; the first pass forgot, and every distill decision had to be logged again with one. The index line still has to be reworded by hand.
- Archiving a note leaves links to it in other notes. The first apply left some behind. Links now follow a merged note by themselves; after a plain archive they are listed and marked by the audit, and `relink` moves them once a reader says where.
- `apply` skips a note edited after its verdict. That is deliberate: the verdict was about an older text.
- Re-check a sample of a reader's claims yourself before flagging on its word.

**Code.** `src/librarian.ts`, `src/report.ts` (`pendingMarkdown`), `skills/librarian/SKILL.md`
