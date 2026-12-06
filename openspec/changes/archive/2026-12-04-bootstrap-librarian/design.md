## Context

Four sources shaped this design. A decision that rests on one names it. The others came from running early versions on real notes.

- **[AM]** Anthropic, "The components of agent memory" (2026-11-06): a memory hierarchy of four layers (transcripts, memory notes, memory representations such as wikis, injected context) and "dreaming", a pass that tests notes against the transcripts, merges duplicates, checks claims against the sources and prunes.
- **[OYI]** Garry Tan, "Own Your Intelligence" (YC Startup School 2026, published 2026-08-06): "memory plus hygiene": provenance on every fact, contradiction checks when new information collides with old, a librarian whose job is pruning; judgment steered with markdown, what is deterministic in code; "flag it. Don't override it."
- **[FOLD]** Diane Sarkis (Anthropic), "Building agents: When to fold subagents into your main agent loop" (2026-10-22). Its subject is replacing subagents with one agent loop; this design takes only its advice on tools and skills: group tools by user intent, load them only when needed, move a needed precondition into the tool with an instruction the model can act on, delete dead weight by measured use.
- **[CA]** Wang et al., "Executable Code Actions Elicit Better LLM Agents" (ICML 2024, arXiv:2402.01030): an agent that acts by writing code composes several tools in one action and debugs from the error messages it gets back.

Starting state the design assumes: memory notes concentrated in a few projects, session transcripts covering a shorter period than the notes, a prompt history going back further than both, and overlapping sets of skills and MCP servers.

## Goals / Non-Goals

**Goals:**
- Every note has a traceable origin or is visibly marked as having none.
- Staleness is detected by checks that can be re-run, not by memory of what changed.
- A contradiction is surfaced to a reader; it is never resolved silently by code.
- Every change the librarian makes to memory is logged with a reason and can be undone.
- An agent can ask "what do we know about X" and "which tool for X" and get an answer that carries its own reliability.
- The kit moves to another machine with no private content inside it.

**Non-Goals:**
- Deciding by code whether two notes contradict, or whether a note is still worth keeping. Those are reading tasks and stay with an agent or a person.
- Editing skills, MCP configuration, hooks or instruction files. The catalog reports; it does not fix.
- Replacing the harness's own memory format. Notes stay plain markdown files in the folder the harness reads.
- Reading other harnesses' stores (Codex SQLite memories, Cursor state). They are counted in the inventory only.

## Decisions

**1. Deterministic code nominates; a reader decides.** [OYI: latent versus deterministic; AM: dreaming checks claims against sources]
Checks produce findings and a ranked queue. Memory changes only through explicit commands: `flag` and `unflag` (one line in a note), `decide` when the decision names a stale claim or a contradiction (it writes that as a flag), and `apply` (archive, demote, merge, distill). Alternative considered: let checks archive on strong signals (all pull requests merged, worktree removed). Rejected: a finished project note often holds the one durable lesson of the work, and no check can tell. The first reading pass bore this out: of the project notes whose pull requests had all landed, few could be archived outright and most held lessons recorded nowhere else.

**2. Provenance lives in a derived record, not in hundreds of edited files.** [OYI: provenance on every fact; AM: a rule "and also how it knew the rule was true"]
The record joins frontmatter (`originSessionId`, `modified`), memory writes seen in transcripts, and the prompt history. It is rebuilt on each scan and served with the note by `note` and `recall`. Alternative: write provenance into each note's frontmatter. Rejected for the first version: a mass edit of live memory while other sessions write to it, for data that can be derived. The grade (A to D) counts three things: a recorded origin, cited evidence, an absolute date.

**3. Session digests are the one durable store.** [AM: transcripts are the ground truth]
The harness deletes transcripts after a retention period, so what is needed from them has to be kept in time. Everything else in the index is rebuilt from files. A digest row is kept when its transcript is deleted and marked `present = 0`. A digest holds tool-call counts, memory writes and prompt openings, never tool output or command arguments. The prompt history is preferred for prompts because it outlives transcripts.

**4. Three kinds of "missing path", not one.**
A first version reported every unresolved path as stale code and was wrong most of the time. Most of the notes it flagged cited removed worktrees or paths written relative to a module. The check now separates tracked code that is gone (the note is wrong), a removed worktree (the work is over), and a local or ignored file (the evidence is lost), and it accepts a path that matches the tail of any tracked file. A first reading pass then found most of the remaining nominations wrong: they were files git had never tracked, or paths the note itself called deleted. So a path now counts as code that left only if git history knew it, and a path is skipped when every line citing it says it is gone. That left the finding on a small fraction of the notes the first version had flagged.

**5. Contradiction candidates need subject overlap, not a shared number.**
Nominating any two notes that share two rare references flagged a hub note against everything. A pair now needs similar wording plus a shared reference, or a high share of common references, and must not cite each other. Severity is "warn" only when the notes are far apart in time or one records a changed belief. The check is named a candidate on purpose.

**6. Archive, never delete; back up before the first change.** [OYI: treat the brain like production infrastructure]
`apply` tars the whole memory folder, moves the note to the data folder, and removes its entry from the index files with a line-level edit that re-reads the file immediately before writing, because other sessions may be editing the same index. `restore` moves the note back and reports where it had been linked. Alternative: a `status: archived` field in frontmatter. Rejected: the harness would still recall the file.

**7. A flag is a line in the note.** [OYI: flag it, don't override it]
The next reader may open the file directly, without this tool. So a warning has to be in the file: one blockquote line under the frontmatter, with a kind and a date, added at most once and removable.

**8. One set of functions, three thin wrappers.** [CA: code actions; FOLD: few thin tools, group by intent]
`src/api.ts` is the interface. The CLI prints its results; the MCP server exposes five read-only tools named for what the agent is doing (`recall`, `note`, `check_before_write`, `find_tool`, `library_status`). A harness with a shell can import the functions and compose them in one script. Mutations stay out of MCP so the harness's permission checks remain the write gate.

**9. Usage is measured, not assumed.** [FOLD: delete dead weight by measured use]
The catalog counts calls, failed calls, sessions and last use per tool from transcripts. Shell commands are reduced to the command name and one subcommand; arguments are dropped because they can hold secrets. "Unused" always states the window it was measured over.

**10. Same name in two repos is not a duplicate.**
A first version reported every skill name found in two places as diverged; most were the same skill name in two different repos. Copies are a problem only when one session can see both: inside one scope, or a project copy shadowing a global one.

**11. Intent rules are data, with machine rules first.** [FOLD: group by user intent]
Generic rules ship with the kit. Organisation-specific tool names go in the machine config and are matched before the generic rules. Shell utilities get their own group so they do not drown the catalog.

**12. Distill in place, under the same file name.** [OYI: a librarian whose job is pruning; AM: merge and prune in an offline pass]
A finished project's note is often a long work log with a handful of durable lessons in it. Distilling keeps the file name and frontmatter and replaces the body with those lessons, so every link and index entry still resolves and no index file is edited while other sessions may be writing it. The lessons are written by the reader and travel on the decision; code only places them. Alternative: write a new lessons note and archive the old one. Rejected: it needs index edits and breaks links for no gain. The cost: the note's description and index line were written for the long version and have to be reworded by hand.

**13. A note a reader has ruled on leaves the reading list.**
In the first pass some notes were false alarms ruled "keep". Without a memory of that, every later pass nominates them again. A decision later than the note's last edit takes it off the list; an edit puts it back.

**14. A flag does not make a note younger.**
Writing a flag restores the file's modification time. Otherwise flagging a note as stale would reset the very age the staleness check reads.

## Risks / Trade-offs

- [A reader's lessons are wrong and replace the note] → The full text is archived and backed up before the rewrite, `restore` swaps it back byte for byte, and `pending.md` in the report shows the exact text each note would be reduced to before anything is applied.
- [A check is wrong and a reader trusts it] → Findings are worded as suspicions with the evidence attached; the queue shows a suggested action, not a verdict; each new check is sampled against real notes before it counts toward the score (see `methods/M11`).
- [Editing an index while another session writes it] → Line-level edit, read immediately before write, atomic rename, backup first. Residual risk remains for a session that later writes a whole stale copy back; `apply` is therefore never run automatically.
- [Transcripts expire between scans] → `doctor` states the retention period; a scan is cheap (seconds when incremental). A scheduled scan is a backlog change.
- [The data folder holds private text] → It is outside the kit, named in `.gitignore` as a second guard, and never written to by anything but this tool.
- [Pull-request numbers in a note may belong to another repo] → The lookup is opt-in (`--gh`) and only feeds a suspicion, never an action.
- [Prompt classification by keyword is crude] → `unsaved` is a list of candidates for a later reading pass, sorted so that explicit standing rules come first.

## Open Questions

- Should provenance be written into frontmatter once the record has proved stable, so it survives without this tool?
- What is the right review age per note type? 45, 180 and 365 days are first guesses.
- Should the review queue learn from decisions (a check whose nominations are mostly kept should weigh less)?
- Should a distill also rewrite the note's description and its index line, given a one-line summary from the reader?
