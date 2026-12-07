# agent-librarian

Memory hygiene and a tool catalog for coding agents.

Agent knowledge piles up: hundreds of memory notes, months of session transcripts, scratch folders, overlapping skills and tool servers. A search over that pile returns a stale note with the same confidence as a fresh one. This kit keeps three promises, taken from Garry Tan's "Own Your Intelligence":

> Provenance on every fact. Contradiction checks when new information collides with old. And a librarian whose actual job is pruning.

and it sorts the tools an agent has by what the user is trying to do, with measured usage, so dead weight can be seen and removed.

It reads Claude Code's folders today (`~/.claude/projects/*/memory`, transcripts, prompt history, skills, MCP config). It is written in TypeScript for Bun, and its own changes are specified with OpenSpec.

## How it is split

Code does the bookkeeping. A reader does the judging.

| Code | Reader (a person or an agent following the skill) |
| --- | --- |
| reduces transcripts to durable digests | reads each nominated note in full |
| joins provenance and grades it A to D | decides whether a note still holds |
| runs staleness checks against git and pull requests; on trial: against code symbols, ticket states and tool help | writes down the lessons worth keeping |
| nominates pairs that may disagree | decides whether two notes really disagree |
| ranks a reading list | gives each decision a reason |
| lists what sessions left unsaved and stages proposed notes | proposes the notes; the owner accepts or rejects each |
| reads another harness's memory store, read-only | |
| backs up, archives, rewrites, restores | says when to apply |

No check changes a file. Memory changes only through explicit commands, and every change is logged with a reason and can be undone.

## Quick start

```
bun install
bun test
bun bin/install.ts --dry-run     # then without --dry-run: links the skill and a `librarian` command
librarian doctor
librarian scan --gh              # --gh looks up pull-request states; leave it out to stay offline
librarian audit                  # writes the dated report folder
```

Without the install step, every command works as `bun run src/cli.ts <command>`.

## Documentation

`docs/` is the user documentation: [getting started](docs/getting-started.md), [concepts](docs/concepts.md), the [command reference](docs/cli.md), the [MCP tools](docs/mcp.md), the [code API](docs/api.md), [configuration](docs/configuration.md) and [troubleshooting](docs/troubleshooting.md). A test keeps the references in step with the code.

## Commands

| | |
| --- | --- |
| `sources` | where knowledge sits, by layer |
| `scan` | rebuild the index; digest new transcripts |
| `schedule` | print the entry that runs an offline scan every day; you install it |
| `status`, `audit` | the numbers; `audit` also writes the reports. `status --checks`: how often a reader agreed with each check |
| `queue` | the reading list, most suspect first |
| `note <file>` | one note: provenance, findings, flags, decisions |
| `recall "<words>"` | search notes; hits carry age, grade and cautions. `--sessions` searches past prompts |
| `check <file \| ->` | before writing a note: what on file overlaps or may collide |
| `unsaved` | standing rules and corrections the user gave that no note followed |
| `reflect`, `propose` | what sessions left unsaved, with context; stage the notes a reader proposes from it |
| `proposals`, `accept`, `reject` | rule on staged proposals; only `accept` writes to memory, after a backup |
| `tools "<task>"` | which tool fits; `--status unused`, `--summary` |
| `decide` | log a verdict with a reason; `--batch` takes a reader's file |
| `flag`, `unflag` | a visible warning line in a note |
| `apply`, `restore`, `backup` | execute pending decisions after a backup; undo one |
| `backfill` | complete older decisions with the checks that had fired, from that day's report |
| `relink` | point links that still lead to an archived note at another note |
| `doctor` | check the setup |
| `mcp` | the read-only MCP server on stdio |

## Where things live

| | |
| --- | --- |
| This folder | code, specs, method cards, a synthetic test fixture. Nothing private. |
| `~/.local/share/agent-librarian` | the index, session digests, the decision log, the scan log, reports, staged proposals, the archive, backups. Private. |
| `~/.config/agent-librarian/config.json` | this machine's repos, script folders, in-house intent rules, review ages |

## Folders

- `src/`: the code. `api.ts` is the interface; `cli.ts` and `mcp.ts` are thin wrappers over it.
- `bin/`: the install script, and the write-time hook the harness can run when a session writes a memory note.
- `docs/`: how to use it, for people and for agents handed it as a tool.
- `skills/librarian/`: the procedure an agent follows: write-time rules, what to do with a disagreement, the steps of a librarian pass.
- `methods/`: the backlog of methods used, one card each, with what its first use showed. Start at `methods/BACKLOG.md`; `M12` bootstraps a new machine.
- `openspec/specs/`: what the kit does, as requirements with scenarios. `openspec/changes/`: proposed work not yet built.
- `test/`: a synthetic home folder and the tests. They never read the real one.

## The MCP server

Five read-only tools: `recall`, `note`, `check_before_write`, `find_tool`, `library_status`. It exists for harnesses that cannot run shell commands. With a shell, the command line composes better and adds no tool definitions to the context. Register it only if you need it:

```
claude mcp add --scope user librarian -- bun run <kit>/src/cli.ts mcp
```

## Sources

- Anthropic, "The components of agent memory" (2026-11-06), for the layers and the pass that checks notes against their sources: https://www.anthropic.com/research/components-of-agent-memory
- Garry Tan, "Own Your Intelligence" (YC Startup School 2026), for provenance, contradiction checks and the librarian: https://www.ycombinator.com/library/WX-garry-tan-own-your-intelligence (transcript: https://www.ycrootaccess.com/p/garry-tan-own-your-intelligence)
- Diane Sarkis (Anthropic), "Building agents: When to fold subagents into your main agent loop" (2026-10-22), for its advice on tools and skills: https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop
- Wang et al., "Executable Code Actions Elicit Better LLM Agents" (ICML 2024), for putting the code API first: https://arxiv.org/abs/2402.01030

`methods/BACKLOG.md` lists what was taken from each, in the source's words, and what was not. The method cards and the design notes of the first change (`openspec/changes/archive/2026-12-04-bootstrap-librarian/design.md`) say which decision rests on which source.

## License

MIT. See [LICENSE](LICENSE).
