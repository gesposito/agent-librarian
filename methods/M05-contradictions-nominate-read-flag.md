# M05. Contradictions: nominate, read, flag

**Problem.** Two notes that disagree are worse than no note: recall returns whichever matches the query, with the same confidence. But whether two texts contradict is a reading task, and code that decides it will be wrong in both directions.

**Method.**
1. **Nominate by code.** Pair notes that treat the same subject: similar wording plus a shared rare reference, or a high share of common references. Skip pairs that link to each other (the later note already knows). Cap partners per note, or a hub note pairs with everything. Call the finding a candidate.
2. **Rank.** A pair written weeks apart, or where one note says a belief changed, is more likely a real collision than two notes from the same day.
3. **Read.** A reader opens both notes and the evidence, and checks the claim against the code or the data where possible.
4. **Flag, do not override.** A confirmed disagreement becomes one dated line in each note naming the other. Neither claim is edited. The next reader, with or without this tool, sees the warning.
5. **Resolve with the owner**, then fix the losing note and remove both flags.

Near-duplicates are found the same way (high text similarity) and reported separately, with merge as the suggestion.

**Commands.** `librarian queue --action compare` · `librarian decide <a> contradiction --with <b> --reason "…"` · `librarian unflag <file> contradiction`

**Source.** [OYI]: "Contradiction checks when new information collides with old" and "If anything contradicts something we already believe, flag it. Don't override it."

**First use.** A reader went through a first sample of the nominated pairs. Most agreed. The one real contradiction was a later measurement that had overturned an earlier plan, while the earlier note still gave the old advice. The near-duplicate pair that was read was confirmed.

**Pitfalls.**
- A first version paired any two notes sharing two rare references and flagged a hub note against dozens of others. Require subject overlap.
- The flag text goes into both notes. Name the notes in it; "this note" reads wrongly from the other side.
- Expect most nominations to be false alarms. That is why step 3 exists.

**Code.** `src/checks.ts` (`similarPairs`, `contradiction.candidate`), `src/librarian.ts` (flags)
