# M03. Backfill provenance and grade it

**Problem.** "Provenance on every fact" [OYI] is easy for new notes and looks impossible for hundreds of old ones. Most of the provenance already exists, scattered.

**Method.**
1. Join three sources per note, without editing the note:
   - its frontmatter (origin session, modified time), when the harness wrote them;
   - memory writes seen in transcripts (which session wrote this file, and when);
   - the prompt history: the last real prompt before the note was written, as the likely trigger.
2. When no origin is recorded, infer one: the session active in that project within six hours before the note's modification time. Mark it inferred.
3. Count what the note itself cites: pull requests, commits, paths, URLs, absolute dates.
4. Grade on three questions. Is the origin recorded? Does the note cite evidence? Does it carry an absolute date? A for all three, down to D for none.
5. Serve the grade with the note wherever it is recalled, so a reader weighs it without a second call.

**Commands.** `librarian note <file>` · `librarian recall "<words>"` · `librarian status`

**Source.** [OYI] "Provenance on every fact." [AM] reports that the first model to "close the loop" on its benchmark wrote most entries as a rule "and also how it knew the rule was true".

**First use.** Most notes graded A or B without a single edit: the provenance was already there, scattered. An origin was on record for most of them and had to be inferred for the rest. Only a handful had nothing to trace.

**Pitfalls.**
- Keep provenance in a derived record first. Writing it into hundreds of files while other sessions edit them is a mass edit for data that can be recomputed.
- Frontmatter in the wild varies: a key with trailing whitespace, carriage returns, the type in two different places. Test the parser on the real folder before trusting a count.
- A grade says how traceable a note is, not whether it is true.

**Code.** `src/provenance.ts`, `src/frontmatter.ts`, `src/memory.ts`
