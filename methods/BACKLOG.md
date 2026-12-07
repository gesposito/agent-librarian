# Methods backlog

What we did to get agent memory and tooling under control, written so it can be done again on another machine. Each card is one technique: the problem, the steps, the commands, the source the idea came from, and what its first use showed. No note, ticket, project or count from any machine is recorded here; those live in the machine's data folder.

Start with [M12](M12-bootstrap-a-new-machine.md) on a new machine.

## Sources

| Tag | Source | What we took from it |
| --- | --- | --- |
| AM | Anthropic, "The components of agent memory" (2026-11-06), https://www.anthropic.com/research/components-of-agent-memory | The memory hierarchy: transcripts, memory notes, "memory representations such as wikis" (pages, here) and injected context. "Dreaming", a pass outside the session that tests notes against the transcripts, merges duplicates, checks claims against the sources and prunes. The top layer "has to stay relatively small". Memory "can also drift and become irrelevant as the environment changes" |
| OYI | Garry Tan, "Own Your Intelligence", YC Startup School 2026 (2026-08-06), https://www.ycombinator.com/library/WX-garry-tan-own-your-intelligence; transcript at https://www.ycrootaccess.com/p/garry-tan-own-your-intelligence | "So the primitive is memory plus hygiene. Provenance on every fact. Contradiction checks when new information collides with old. And a librarian whose actual job is pruning." "If anything contradicts something we already believe, flag it. Don't override it." Judgment is steered with markdown; what is deterministic goes in code. "Fat skills, thin harness." "keep your brain and your skills in a repo you control from day one". "Treat the brain like production infrastructure" |
| FOLD | Diane Sarkis (Anthropic), "Building agents: When to fold subagents into your main agent loop" (2026-10-22), https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop | Only its advice on tools and skills: "tools grouped by user intent (not one tool per API)", because past 30 to 50 tool definitions "tool choice tends to degrade"; skills and tools "fully loaded only when needed"; move a needed precondition into the tool, which "returns an instruction the model can act on"; see how often each skill is used "and delete dead weight"; "measure, change one thing at a time, and keep what holds up" |
| CA | Wang et al., "Executable Code Actions Elicit Better LLM Agents" (ICML 2024), https://arxiv.org/abs/2402.01030 | An agent that acts by writing code composes several tools "with one piece of code", uses what exists "instead of hand-crafted task-specific tools", and debugs from the error messages it gets back |

What the sources do not say, so that nobody looks for it there:

- AM describes maintenance done by a model. Checks written as deterministic code, which only nominate, are this kit's choice, following OYI.
- FOLD is about replacing subagents with one agent loop when several teams build agents. Nothing here depends on that argument.
- CA measured Python actions on benchmarks. Applying the idea to this kit's functions and commands is our reading.
- A harness deletes transcripts after a retention period because of its own settings. No source says so; it is why [M02](M02-digest-transcripts-before-they-expire.md) exists.

## Methods used

| Card | Method | Status |
| --- | --- | --- |
| [M01](M01-inventory-by-layer.md) | Inventory knowledge by layer | used, in code |
| [M02](M02-digest-transcripts-before-they-expire.md) | Digest transcripts before they expire | used, in code; the schedule is new |
| [M03](M03-provenance-backfill-and-grade.md) | Backfill provenance and grade it | used, in code |
| [M04](M04-deterministic-staleness-checks.md) | Staleness checks that can be re-run | used, in code; four newer checks are on trial |
| [M05](M05-contradictions-nominate-read-flag.md) | Contradictions: nominate, read, flag | used, in code |
| [M06](M06-librarian-pass.md) | The librarian pass: queue, read, decide, apply, restore | used, in code; first pass done |
| [M07](M07-write-time-check.md) | Check a draft before writing it | used, in code; a hook runs it, once the owner adds the hook |
| [M08](M08-mine-unsaved-lessons.md) | Mine lessons the user gave that nobody wrote down | used, in code; read through M13 |
| [M09](M09-tool-usage-to-catalog.md) | Mine tool usage into a catalog grouped by intent | used, in code |
| [M10](M10-one-api-three-wrappers.md) | One set of functions, three thin wrappers (code, CLI, MCP) | used, in code |
| [M11](M11-validate-a-check-before-trusting-it.md) | Validate a check before trusting it | used; precision is measured in code |
| [M12](M12-bootstrap-a-new-machine.md) | Bootstrap a new machine | written; run once |
| [M13](M13-reflect-on-what-sessions-left-unsaved.md) | Reflect: propose notes from what sessions left unsaved | used, in code; first candidates read |

## Not yet done

No change is open. A new one starts as an OpenSpec change under `openspec/changes/`, with its own proposal and task list. What is left is evidence, below.

## Follow-ups

Evidence that only time can give. Each is added to the card named when it exists.

| After | Do | Card |
| --- | --- | --- |
| two weeks with the write-time hook on | read twenty firings in `hook.jsonl` and say whether the advice was mostly right, what the thresholds should be, and whether a small edit of an existing note should draw advice at all | [M07](M07-write-time-check.md) |
| a month of scheduled scans | say in the first-use paragraph whether a run was ever missed and what the scan log showed | [M02](M02-digest-transcripts-before-they-expire.md) |
| the first findings of each check on trial | read twenty with `librarian queue --check <finding>`; tighten the check, then give it a weight and take it off the trial list, or remove it if most are false alarms | [M11](M11-validate-a-check-before-trusting-it.md), [M04](M04-deterministic-staleness-checks.md) |
| two more reflection passes on real sessions | say which kind of candidate earned its place, whether the keyword rules can tell a standing rule from an instruction for the task at hand, and whether the investigation threshold fits: the first pass was too small to tell | [M13](M13-reflect-on-what-sessions-left-unsaved.md) |

## Adding a method

Write a card when a technique has been used once. Keep the shape: Problem, Method, Commands, Source, First use, Pitfalls. Say what the first use showed in words: counts describe one machine and stay in its data folder. If the method needs code, propose it as an OpenSpec change first.
