# M13. Reflect: propose notes from what sessions left unsaved

**Problem.** Pruning only removes. Lessons are lost in the other direction too: the user states a rule, or a session spends an hour finding out how something works, and no note is written. A list of such moments ([M08](M08-mine-unsaved-lessons.md)) changes nothing until someone reads it, and a reader who writes straight into memory adds notes nobody approved.

**Method.**
1. **Gather candidates in code.** Standing rules and corrections with no memory write after them, and sessions that read much, changed little and wrote no note. Give each a stable id and the prompts around it in its session, so it can be judged without opening the transcript, and the transcript's path while it still exists, so it can be opened.
2. **A reader judges each.** Most candidates are not worth a note: a rule for one task, a question answered and done. For the ones that are, the reader writes the note as it should be written ([M07](M07-write-time-check.md), step 4), from the transcript where it is still on disk.
3. **Stage, never write.** Each proposed note goes to a staging folder outside memory, with its provenance: the session, the prompt it came from, when that was said, who proposes it and when.
4. **Check each proposal against what is on file.** Run the draft check on it and store the verdict with it. A lesson a note already holds is staged as an addition to that note.
5. **The owner rules.** Accepting writes the note and its index line, or appends a dated section to the existing note, after a backup. Rejecting needs a reason. Both are logged with the provenance.
6. **Do not ask twice.** A candidate that has a proposal waiting, or was accepted or rejected, leaves the list. A candidate the reader passes over is rejected with a reason, not skipped: a skipped one comes back on every pass.

**Commands.**
```
librarian reflect --days 30 [--json]
librarian propose notes.json                  # a reader's batch; "-" reads standard input
librarian proposals
librarian accept <proposal> [--into note.md] [--new]
librarian reject <proposal-or-candidate> --reason "…"
```

**The reader's file.** A JSON array, or one object per line. One entry per candidate, either a note or a reason to drop it:
```json
[
  {
    "candidate": "b466e0b8331d",
    "name": "importer-retry-once",
    "description": "Retry the importer at most once",
    "type": "feedback",
    "body": "Never retry the importer more than once.\n\n**Why:** a second retry pages the owner twice for one failure. Said by the user on 2026-11-20.\n**How to apply:** let the batch fail after the first retry."
  },
  { "candidate": "0c1d2e3f4a5b", "reject": "applied to that task only" }
]
```

**Source.** [AM] the pass outside the session "can fill in gaps a session leaves behind"; this is the adding half of that pass, where [M06](M06-librarian-pass.md) is the pruning half. [OYI] "Provenance on every fact": a proposed note carries the prompt it came from into memory. That the pass only proposes, and the owner accepts, is this kit's choice.

**First use.** The first candidates from real sessions were read one by one by a read-only subagent, and the owner ruled on what it proposed. Few were worth a note. Most of the rest were already recorded, in a note a later session wrote or in the repo's own files. The others were instructions for the task at hand that the keyword rules took for standing rules.

The pass showed two faults of its own, both fixed. One prompt was listed twice, as the end of an investigation and as a rule. And a note written by accepting a proposal took the accepting session's prompt as its trigger, not the prompt the lesson came from.

The sample is too small to say which kind of candidate earns its place, or whether the investigation threshold fits (see the follow-ups in [BACKLOG](BACKLOG.md)).

**Pitfalls.**
- Candidates are picked by keyword and by counting calls. Both over-collect. The number of candidates says nothing about the number of lessons.
- A session that read a great deal may have been reading the wrong thing. The count nominates the session; only its transcript says whether it found anything.
- Transcripts are deleted after the harness's retention period. A candidate older than that has only its prompts left, which is rarely enough to write a note from. Run the pass more often than the retention period, and keep the scan scheduled ([M02](M02-digest-transcripts-before-they-expire.md)).
- "No write after the prompt" misses a lesson saved in a later session. The draft check on the proposal is what catches it, and it is only as current as the last scan.
- A proposal waiting for months is a note nobody wanted. Reject it.
- One prompt can be nominated twice: as a correction, and as the last prompt of an investigation. Two candidates for one prompt cost a reader two readings of the same session. An investigation takes in the rule or correction nominated for its last prompt.
- "No memory write" has to mean no write by any route. A session that saved its note with a shell command was nominated as if it had saved nothing, until the digest learned to see such writes ([M02](M02-digest-transcripts-before-they-expire.md)).
- A note is accepted long after its session. Taking "the last prompt before the note was written" as its trigger then names whatever the session was last asked. The decision log holds the prompt the proposal came from, and provenance takes it from there.

**Code.** `src/reflect.ts`, `src/api.ts` (`unsavedLessons`, `checkDraft`), `src/cli.ts`
