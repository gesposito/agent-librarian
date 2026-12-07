# M07. Check a draft before writing it

**Problem.** Pruning after the fact is expensive. Most duplicates and collisions are created at the moment a session writes a note without knowing what is already on file.

**Method.**
1. Before a note is written, pass its text to a check that searches existing notes by wording and by shared references.
2. Return one of three verdicts: clear to write; a note on this subject exists, update it; these notes may collide, read them first.
3. Return each overlapping note with its age, grade and flags, so the writer can tell an old weak note from a fresh strong one.
4. Put the write-time rules where the writer reads them, in the skill: one fact per note, absolute dates, cite what the fact rests on, say how it was verified, no passing state without its date.
5. Do not rely on the writer remembering step 1. Register the check as a hook the harness runs on every write to a memory folder. The hook advises and never blocks: a wrong nomination must not stop a session, and a failure of the hook must not fail the write.
6. Say nothing when the check is clear. Advice on every write is advice nobody reads.
7. Log each firing, without the note's text: the verdict and the notes named. Reading the log is how the thresholds are judged.

**Commands.** `librarian check <file | ->` · MCP tool `check_before_write` · `bun bin/install.ts` (prints the hook entries) · `hook.jsonl` in the data folder

**Source.** [OYI] contradiction checks "when new information collides with old": the collision happens at write time. [FOLD] move a needed precondition into the tool, which "returns an instruction the model can act on".

**First use.** The check was run over real notes, each taken as a draft against the rest. In its first form it said "update the existing note" for many drafts that needed no such advice: short notes whose words all appeared in one very long note, where they were a small part of it. Wording now counts only when it matches both ways, and on the same notes that verdict became rare.

The hook's first real firings were mostly edits of notes that already exist, and every such edit drew advice. Whether a small edit of a note should draw any is not settled: the sample is the first day's, and what twenty firings show after two weeks is to be added here (see the follow-ups in [BACKLOG](BACKLOG.md)). One note changed that day without a firing: a shell command wrote it, and the hook sees only the harness's file tools.

**Pitfalls.**
- A check the agent has to remember is a check that is skipped. The skill's description still names "before writing a memory note" as a trigger, for harnesses without hooks.
- Ranking first by wording is not evidence: some note always ranks first. The first version counted it, and would have advised on nearly every write. A note is named only when it shares a reference with the draft or half of its words.
- Using the draft's words is not evidence either, when the note is very long. A running log of a project uses most words of any short note about that project. The second version named such a log as already covering new notes it had nothing to say about. Wording now has to match both ways: the draft's words must also be a real share of the note.
- A link from the draft to a note says the writer knows that note, not that the two collide. Read against real notes, a link alone would have turned the advice on for many writes that needed none. A linked note is listed, and decides nothing.
- The harness delivers a hook's context with the result of the tool call. The advice therefore arrives after the note is written, and asks the agent to fold it into the older one. Advice before the write would need a hook that blocks, which this kit rules out.
- The hook reads the index, so it is as current as the last scan.
- The hook is tied to the file tools. A note written by a shell command passes it unseen, and is seen only afterwards, by the digest of that session ([M02](M02-digest-transcripts-before-they-expire.md)).

**Code.** `src/api.ts` (`checkDraft`), `src/hook.ts`, `bin/hook-memory-write.ts`, `src/mcp.ts`
