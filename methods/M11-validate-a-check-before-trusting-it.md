# M11. Validate a check before trusting it

**Problem.** A check that fires on a third of all notes teaches readers to ignore it. Every check here was wrong in its first version, and none of them looked wrong from the code.

**Method.**
1. Run the new check on the real folder and look at the count. A check that fires on more than about one note in five is probably matching something common, not something wrong.
2. Open ten of its findings. For each, decide by reading whether a person would agree.
3. Find what the false alarms share and tighten the check. Do not add exceptions one by one; find the distinction the check was missing.
4. Run again, look again.
5. After a reading pass, compare the readers' verdicts with what each check had nominated. That is the check's real precision. The comparison is made by code: every decision records the checks that had fired on the note, and `librarian status --checks` gives, per check, the share of its nominations a reader ruled anything other than keep, with the verdicts that followed. Ask the reader to name, with each verdict, the checks that were false alarms on that note: a verdict follows the note, and without that list a check is credited for every note that was distilled for another reason.
6. Let the weight follow. From twenty rulings on, a check's weight in the score is half its fixed weight and half its measured share. Never let it reach zero: a check nobody reads cannot be seen to improve.
7. Put each false alarm you fixed into the synthetic fixture, so it stays fixed.
8. A new check starts on trial, with no weight. Its findings are reported as context: they are counted and listed, they do not move the reading list, and they are not shown as cautions when a note is recalled. `librarian queue --check <finding>` lists the notes it names.
9. To end the trial, read twenty of the check's findings on real notes. Tighten it where it was wrong and read again. When most of a sample is right, give the check a weight in the code and take it off the trial list. When most of a sample is false alarms and no distinction separates them, remove the check: a check nobody can trust costs more than the staleness it finds.

**First use.** Every check in this table was too broad in its first version.

| Check | What was wrong |
| --- | --- |
| untyped notes | a parser bug, not a memory problem: a frontmatter key with trailing whitespace. Once fixed, the check fired on nothing |
| self-correction wording | the wording pattern was too loose and matched everyday phrases |
| present-tense wording | the same: everyday uses of the words, not a passing state |
| missing path | removed worktrees, module-relative paths, files git never tracked, paths the note itself called deleted. Tightened, it kept a small fraction of its findings |
| pull-request state | matched the bare word "open" |
| conflicting skill copies | the same name in two different repos is not a conflict |

Precision is no longer kept here as a table made by hand. `librarian status --checks` prints it from the decision log of the machine it runs on, and `librarian backfill` completes a pass that was logged before checks were recorded. What the first pass showed, in words: the missing-path check, before its last tightening, and the same-subject pairs were rarely what they suggested; near-duplicates were; and a project note whose work had landed needed attention every time, yet could rarely be archived outright.

A later pass showed a fault in the measurement itself. A reader ruled that a note needed correcting, for a reason one check had found, and said in the same verdict that another check's finding on the note was false. The log had no place for the second half, so the wrong check was credited. A verdict now names its false alarms (step 5), and the table counts them apart.

The four checks added after that pass (a name that left its file, a line past the end of a file, open work on a closed ticket, an option a tool no longer lists) are on trial. Their sample is still to be read; see the follow-ups in [BACKLOG](BACKLOG.md).

That last pair is the reason no check is allowed to act, and the reason the table shows the verdicts beside the share: a check can be right every time about the fact and wrong most of the time about what to do.

**Source.** [FOLD] "measure, change one thing at a time, and keep what holds up", said there of agent designs and applied here to checks. [OYI] deterministic code for what is deterministic, a reader for what is not.

**Commands.** `librarian status --checks` · `librarian backfill` · `librarian audit` (the table is in `audit.md`) · `librarian queue --check <finding>`

**Pitfalls.**
- A count going down is not proof. Open the findings that remain.
- A check that finds nothing has not been validated. Its strict patterns may simply not match how notes are written; loosening them is a new check, and starts its own trial.
- The share measures "needed attention", not "the suggestion was right". Read the verdicts column before changing what a check suggests.
- A ruling logged twice before `apply` is one judgment. Count the last form only, or a pass that had to be re-logged doubles its checks.

**Code.** `src/checks.ts` (`ON_TRIAL`), `src/librarian.ts` (`FIXED_WEIGHTS`, `checkPrecision`, `effectiveWeights`, `backfillChecks`), `test/fixture.ts`, `test/librarian.test.ts`
