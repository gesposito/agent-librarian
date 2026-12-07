---
name: librarian
description: Memory hygiene for agent notes. Use before writing or updating a memory note (check for an existing note and for collisions), when a recalled note may be out of date, when two notes disagree, when asked to prune, distill, audit or clean up memory, when asked what past sessions taught that was never written down, and when asked which tool, skill or MCP server fits a task or which ones are unused.
---

# Librarian

Memory is only useful if a reader can tell how far to trust each note. This skill keeps three promises: every note has a traceable origin, a disagreement is flagged and never silently overwritten, and someone prunes.

The work is split in two. Code does the bookkeeping: it counts, compares, ranks and moves files. You do the reading: whether a note still holds, what is worth keeping from it, and whether two notes really disagree. Never let a check's finding stand in for reading the note.

## The command

`librarian <command>`. If it is not on the path, run `bun run <kit>/src/cli.ts <command>`, where `<kit>` is the folder this file is linked from. Add `--json` for machine-readable output and `--project <key>` for a project other than the largest. `librarian help` lists everything.

If a command says there is no index, run `librarian scan` first. Run `librarian scan --gh` when you need fresh pull-request states; a scan without it reuses the last ones. If `librarian status` opens with a late-scan warning, run a scan and tell the user: `librarian schedule` prints an entry that would run it daily, and installing it is their step.

## When you are about to write a note

1. Put the draft in a file, or pipe it: `librarian check <file | ->`.
2. If it names an existing note on the same subject, update that note. Do not write a second one.
3. If it lists notes that may collide, read them. If the new fact disagrees with one, see "When two notes disagree".
4. Write the note so the next reader can grade it:
   - one fact per note;
   - absolute dates ("measured 2026-11-20"), never "yesterday" or "last week";
   - what the fact rests on: the file, the pull request, the query, or the user's own words;
   - how it was verified, if it was;
   - no passing state ("in progress", "waiting on review") without the date it was true.
5. Link it from the index, with a line short enough to keep the index under its load limit.

If the write-time hook is installed, the result of writing a note may carry a line that starts with `librarian:` and names notes already on file. Treat it as step 2 or 3 arriving late: read the notes it names, keep one note on the subject, and remove or fold in the one you just wrote. The hook never blocks, so acting on it is up to you.

## When you recall a note

`librarian recall "<words>"` returns notes with their age, provenance grade (A to D), open findings and flags. Treat them as part of the answer:

- A flag line (`> [librarian:stale …]`, `> [librarian:contradiction …]`) means a reader found a problem. Read the flag before using the note.
- Grade C or D, or an age past the review age, means verify against the code or the source before you rely on it.
- A hit that starts with a name in brackets, such as `[codex]`, is a note another harness on this machine holds. No check has run on it and this kit cannot change it: verify it before you rely on it, and do not try to flag or decide on it.
- `librarian recall "<words>" --sessions` searches what the user asked in past sessions, including sessions whose transcripts are gone.

## When two notes disagree

Flag it. Do not override it.

1. Read both notes and the evidence each cites.
2. If you can check the claim (run the code, read the file, look up the pull request), do so and say what you found.
3. Record it: `librarian decide <a.md> contradiction --with <b.md> --reason "<a.md> says X; <b.md> says Y; <what the evidence supports>" --evidence "<what you checked>"`. The reason is written as a flag into both notes, so name the notes in it and do not write "this note".
4. Tell the user. Which claim stands is their call unless the evidence settles it; then fix the losing note and `librarian unflag` both.

## A librarian pass

Run one when asked to prune or audit, or when `librarian status` shows a long reading list.

1. **Scan.** `librarian scan --gh`, then `librarian status`.
2. **Take a batch.** `librarian queue --top 12`. Each entry has findings and a suggested action. The suggestion is a guess.
3. **Read each note in full**, then check its claims against the repo, the pull requests and the other notes on the subject (`librarian note <file>` shows provenance and related notes; `librarian recall` finds the others).
4. **Rule on each.** One verdict per note:

   | Verdict | When | What `apply` does |
   | --- | --- | --- |
   | `keep` | Still true and useful. The finding was a false alarm. | Nothing. The note leaves the reading list until it is edited. |
   | `refresh` | Worth keeping, but some claims no longer hold. | Nothing. Each stale claim is written into the note as a flag. Fix a claim in the note when you can, then remove its flag: `unflag <file> stale --text "<part of that flag>"`. |
   | `distill` | The work is over; a few lessons in a long note are worth keeping. | Rewrites the note in place with the lessons; archives the full text. |
   | `merge` | Another note covers the same thing. | Appends what is unique to the other note; archives this one. |
   | `archive` | Nothing here is still needed, or it all lives elsewhere. | Moves the note out and removes its index entries. |
   | `demote` | Keep the note, but it does not deserve an index line. | Removes its index entries only. |
   | `contradiction` | It disagrees with another note. | Nothing. Both notes are flagged. |

   A lesson is one sentence that would change what a future session does: a trap, a measured number with its date, a decision and its reason, where a tool or file lives. A status, a list of merged pull requests, or a retelling of the work is not a lesson. Before listing a lesson, `librarian recall` it: if another note already holds it, name that note instead of repeating it.

5. **Log the verdicts.** One at a time with `librarian decide <file> <verdict> --reason "…" --evidence "…"`, or all at once with `librarian decide --batch verdicts.json`:

   ```json
   [
     {
       "file": "project_example.md",
       "action": "distill",
       "confidence": "high",
       "reason": "The work shipped on 2026-10-08. Two traps are recorded nowhere else.",
       "description": "Lessons from the example work: retry once, check the cache key first",
       "evidence": "gh pr view 1300: MERGED; src/queue.ts:41 still has the retry limit",
       "lessons": [
         { "text": "The queue retries once; a second retry double-charges." },
         { "text": "Check the cache key first.", "alreadyIn": "reference_cache_key.md" }
       ],
       "staleClaims": [],
       "falseAlarms": ["stale.missing-path"]
     }
   ]
   ```

   Every decision needs a reason. It is the provenance of the change. In `falseAlarms`, list the checks whose finding on that note was wrong, whatever the verdict: a path that exists where the note says, a "superseded" that corrects the note itself. That list is how a check's precision is measured; without it a check is credited for every note you acted on for another reason. For a distill, also give `description`: one line saying what the short note now holds. The harness uses a note's description to decide when to recall it, and the old one describes work in progress.

6. **Show before you change.** `librarian audit` writes `pending.md` into the report folder: every pending change with the exact text each note would become. Give the user that path and wait. `librarian apply` rewrites and moves notes; run it only when the user has said to, and prefer `librarian apply <file>` for the first few.
7. **After a pass.** `librarian status --checks` shows how often a reader agreed with each check. Tell the user which checks were mostly overruled: those are the ones to tighten. Findings marked `info` from a check on trial (`stale.symbol-…`, `stale.ticket-state`, `stale.tool-option`) do not rank a note; `librarian queue --check <finding>` lists them when the user wants to sample one.
8. **After apply.** A distilled note keeps its index line: reword it if it speaks of work in progress. After a merge, links to the merged note follow it. After an archive they do not: `apply` lists the notes that still link to it, and the next scan marks them `structure.link-to-archived`. Decide where each link should go and run `librarian relink <archived.md> <target.md>`, or remove the link. `librarian restore <file>` undoes any single change.

Do not apply while another session is in the middle of writing the same notes or the index. Do not delete a note by hand: an archive can be restored and a deletion cannot.

## A reflection pass

Pruning removes; this pass adds. Run one when asked what past sessions taught that nobody wrote down, or after a librarian pass. It proposes notes. It never writes to memory: that takes the user's word, one proposal at a time.

1. **Gather.** `librarian reflect --days 30 --json`. Each candidate has an id, a kind, the prompts around it in its session, and the transcript's path while the harness still keeps it.

   | Kind | What it is |
   | --- | --- |
   | `durable` | A standing rule the user gave ("from now on…", "never…") after which no note was written. |
   | `correction` | A prompt that opens by refusing or naming a mistake, after which no note was written. |
   | `investigation` | A session that read and searched a great deal, changed little, and wrote no note. |

2. **Judge each.** Read the prompts. Open the transcript when there is one; for an investigation you must, because the prompts say what was asked and not what was found. Most candidates are not worth a note. Worth one: a rule that will apply again, a trap, a measured number, where something lives, a decision and its reason. Not worth one: a rule for that task only, a question answered and done, something the repo's own files already say.
3. **Write the proposals.** One entry per candidate in a JSON file: a note, or the reason there is none. Write each note by the rules of "When you are about to write a note", step 4, and say in the body what it rests on: the user's words with their date, or what the session checked.

   ```json
   [
     {
       "candidate": "b466e0b8331d",
       "name": "importer-retry-once",
       "description": "Retry the importer at most once",
       "type": "feedback",
       "body": "Never retry the importer more than once.\n\n**Why:** a second retry pages the owner twice. Said by the user on 2026-11-20.\n**How to apply:** let the batch fail after the first retry."
     },
     { "candidate": "0c1d2e3f4a5b", "reject": "applied to that task only" }
   ]
   ```

   Give every candidate you read an entry. One you skip comes back on the next pass.
4. **Stage them.** `librarian propose notes.json`. Each note goes to the data folder with its provenance, and the draft check runs on it. `update-existing` means a note already holds the subject: the proposal is staged as an addition to it. `read-first` names notes to read; if the proposal disagrees with one, say so in its body, and see "When two notes disagree".
5. **Show the user.** `librarian proposals` lists what is waiting; each proposal is a file the user can open. Give them the list and wait.
6. **On their word.** `librarian accept <proposal>` writes the note and adds its line at the end of `MEMORY.md`, or adds a dated section to the note it updates. Move the index line where it belongs and keep it short. `librarian reject <proposal> --reason "…"` drops one. Run neither for a proposal the user has not ruled on.

**Brief for a reader.** When you hand the candidates to a subagent, give it read-only tools and this: "For each candidate, read its prompts and, where a path is given, the transcript. Decide whether it holds a lesson a future session needs. Return one JSON entry per candidate: either `candidate`, `name`, `description`, `type` and `body` for a note, or `candidate` and `reject` with the reason. One fact per note, absolute dates, and say what the fact rests on. Do not write any file in a memory folder."

## Which tool for this?

- `librarian tools "<task in words>"` returns the tools that fit, most used first, across skills, MCP servers, command-line tools and scripts.
- `librarian tools --status unused` and `--status error-prone` list dead weight and tools that often fail. `librarian tools --summary` gives the recommendations.
- The catalog only reports. Removing a skill or a server is the user's decision.

## From a harness without a shell

The MCP server (`librarian mcp`) offers the read side only: `recall`, `note`, `check_before_write`, `find_tool`, `library_status`. Decisions and changes go through the command line, so the harness's permission checks apply to them.
