# M11. Validate a check before trusting it

**Problem.** A check that fires on a third of all notes teaches readers to ignore it. Every check here was wrong in its first version, and none of them looked wrong from the code.

**Method.**
1. Run the new check on the real folder and look at the count. A check that fires on more than about one note in five is probably matching something common, not something wrong.
2. Open ten of its findings. For each, decide by reading whether a person would agree.
3. Find what the false alarms share and tighten the check. Do not add exceptions one by one; find the distinction the check was missing.
4. Run again, look again.
5. After a reading pass, compare the readers' verdicts with what each check suggested. That is the check's real precision. Feed it back into the check or its weight.
6. Put each false alarm you fixed into the synthetic fixture, so it stays fixed.

**First use.** Every check in this table was too broad in its first version.

| Check | What was wrong |
| --- | --- |
| untyped notes | a parser bug, not a memory problem: a frontmatter key with trailing whitespace. Once fixed, the check fired on nothing |
| self-correction wording | the wording pattern was too loose and matched everyday phrases |
| present-tense wording | the same: everyday uses of the words, not a passing state |
| missing path | removed worktrees, module-relative paths, files git never tracked, paths the note itself called deleted. Tightened, it kept a small fraction of its findings |
| pull-request state | matched the bare word "open" |
| conflicting skill copies | the same name in two different repos is not a conflict |

Precision against the first reading pass:

| Nomination | Reader agreed |
| --- | --- |
| missing path (before the last tightening) | rarely |
| same-subject pair is a contradiction | rarely |
| near-duplicate | yes |
| project note's work has landed | every time |
| ...and can therefore be archived outright | rarely |

The last two rows are the reason no check is allowed to act: the check was right every time about the fact and wrong most of the time about what to do.

**Source.** [FOLD] "measure, change one thing at a time, and keep what holds up", said there of agent designs and applied here to checks. [OYI] deterministic code for what is deterministic, a reader for what is not.

**Pitfalls.** A count going down is not proof. Open the findings that remain.

**Code.** `test/fixture.ts`, `test/librarian.test.ts`
