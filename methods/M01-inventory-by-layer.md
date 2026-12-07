# M01. Inventory knowledge by layer

**Problem.** "Our knowledge is in various places" cannot be acted on. Before pruning anything you need to know what exists, how big it is, how old, and which of it the agent actually sees.

**Method.**
1. Sort every source into one of six layers. The first four are the layers of [AM], which calls pages "memory representations such as wikis"; the last two are what a working machine adds.
   - **Injected**: loaded into every session (instruction files, rule files, the memory index).
   - **Pages**: linked documents the agent reads on demand (sub-indexes, saved plans, local docs).
   - **Notes**: one-fact memory files.
   - **Event log**: session transcripts and the prompt history. The only ground truth for where a note came from.
   - **Procedures**: skills, hooks, scripts.
   - **Scratch**: working folders that notes cite as evidence.
2. For each source record the file count, bytes, date range, and any limit: what is loaded, what is deleted and when. For memory another harness keeps, also say whether it is read: read it where the format is known, read-only, and list it as not read where it is not.
3. Read the list for three things: an injected layer near its load limit, an event log with a retention period shorter than the age of the notes, and scratch that notes depend on.

**Commands.** `librarian sources` · `librarian doctor`

**Source.** [AM] for the layers, and for the limit on the top one: it "has to stay relatively small".

**First use.** Nearly all the notes sat in one project. The prompt history went back further than the transcripts. One memory index was already past the point where the audit warns. A large scratch folder turned out to be cited by notes as evidence. Another harness's memory store was found and counted, not read; a reader for its format came later, and `recall` now searches it.

**Pitfalls.**
- The harness names a project folder after the working directory with `/` and `.` both turned into `-`. That is lossy; rebuild the path by walking the filesystem (`resolveProjectPath`).
- Do not clear scratch because it is large. Notes point into it; check `stale.missing-evidence` first.

**Code.** `src/sources.ts`, `src/stores.ts`, `src/config.ts`
