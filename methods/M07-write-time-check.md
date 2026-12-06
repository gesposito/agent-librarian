# M07. Check a draft before writing it

**Problem.** Pruning after the fact is expensive. Most duplicates and collisions are created at the moment a session writes a note without knowing what is already on file.

**Method.**
1. Before a note is written, pass its text to a check that searches existing notes by wording and by shared references.
2. Return one of three verdicts: clear to write; a note on this subject exists, update it; these notes may collide, read them first.
3. Return each overlapping note with its age, grade and flags, so the writer can tell an old weak note from a fresh strong one.
4. Put the write-time rules where the writer reads them, in the skill: one fact per note, absolute dates, cite what the fact rests on, say how it was verified, no passing state without its date.

**Commands.** `librarian check <file | ->` · MCP tool `check_before_write`

**Source.** [OYI] contradiction checks "when new information collides with old": the collision happens at write time. [FOLD] move a needed precondition into the tool, which "returns an instruction the model can act on".

**First use.** Not yet in real use. The check exists and is tested on synthetic notes; nothing forces a session to run it. See the `add-write-time-hook` change.

**Pitfalls.** A check the agent has to remember is a check that is skipped. Until a hook enforces it, the skill's description must name "before writing a memory note" as a trigger.

**Code.** `src/api.ts` (`checkDraft`), `src/mcp.ts`
