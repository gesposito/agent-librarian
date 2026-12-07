# MCP tools

The kit includes a small MCP server for agents that cannot run shell commands. It offers the read side only: five tools, none of which changes memory, the index or any configuration. Decisions and changes go through the [command line](cli.md), where your harness's permission prompt applies.

If your agent has a shell, prefer the command line. It does the same things, composes in a pipeline, and adds no tool definitions to the agent's context.

## Start it

The server speaks MCP over standard input and output:

```
bun run /path/to/agent-librarian/src/cli.ts mcp
```

Register it in Claude Code, for your user:

```
claude mcp add --scope user librarian -- bun run /path/to/agent-librarian/src/cli.ts mcp
```

For a client configured with a JSON file:

```json
{
  "mcpServers": {
    "librarian": {
      "command": "bun",
      "args": ["run", "/path/to/agent-librarian/src/cli.ts", "mcp"]
    }
  }
}
```

The server reads the same [configuration](configuration.md) as the command line. Run `librarian scan` once before using it; the server does not scan.

## What every tool returns

One text block holding JSON. When something is wrong (no index yet, an unknown project, a bad argument) the result is marked as an error and the text is a sentence saying what to do, for example:

```
No index at ~/.local/share/agent-librarian. Run `librarian scan` first. Run it in a shell: bun run /path/to/agent-librarian/src/cli.ts scan
```

Every tool that works on one project takes an optional `project`: the folder name under `~/.claude/projects`, or a part of it such as the repo's name. Default: the project with the most notes.

## recall

Search memory notes by topic. Use it before answering from memory.

| Argument | Type | |
| --- | --- | --- |
| `query` | string | required |
| `project` | string | optional; without it all projects are searched |
| `k` | integer 1 to 30 | how many hits; default 8 |
| `sessions` | boolean | search what the user asked in past sessions instead of notes |

Returns a list of hits:

```json
[
  {
    "project": "-fixture-repo",
    "file": "reference_retry_limit.md",
    "name": "retry-limit",
    "description": "Queue retry limit",
    "type": "reference",
    "snippet": " The queue «retries» a job 3 times, set in ACME-90 by #1410 and #1411. Measured 2026-09 … ",
    "ageDays": 94,
    "grade": "B",
    "cautions": [
      "contradiction.candidate: same subject as reference_retry_limit_v2.md (#1410, #1411, ACME-90; 54% similar wording), 85 days apart, neither cites the other: the newer note may supersede this one"
    ]
  }
]
```

`grade` is A to D: how traceable the note is. `cautions` lists findings and flags. A hit with cautions is a lead to verify, not a fact. See [Concepts](concepts.md).

A hit that has `"source"` (for example `"codex"`) is a note another harness on the machine holds. It comes after this harness's own hits, its `project` is `store:<source>`, its `grade` is `-`, and no check has run on it. `note` cannot open it.

With `sessions: true` each hit is `{ "session", "project", "ts", "text" }`: the opening of a prompt the user gave.

## note

Read one note with everything known about it.

| Argument | Type | |
| --- | --- | --- |
| `ref` | string | required: the file name, the note's name, or a distinctive part of either |
| `project` | string | optional |

Returns the note's full text (`body`), its path, type, size, age, score and suggested action, its provenance (origin session, what the user had asked, the evidence it cites, grade), its findings, its flags, and every decision logged for it. If nothing matches, the text says so and suggests `recall`.

## check_before_write

Call it before saving a new memory note.

| Argument | Type | |
| --- | --- | --- |
| `draft` | string | required: the text about to be written |
| `project` | string | optional |

Returns:

```json
{
  "verdict": "update-existing",
  "related": [
    {
      "file": "reference_retry_limit_v2.md",
      "name": "retry-limit-later",
      "description": "Queue retry limit after the incident",
      "ageDays": 9,
      "grade": "B",
      "flags": [],
      "why": ["similar wording (rank 1)", "also about #1410, ACME-90"],
      "overlap": 3,
      "wording": 0.8,
      "focus": 0.25
    }
  ],
  "advice": "reference_retry_limit_v2.md, reference_retry_limit.md already cover this subject. Update the one that fits; do not write a second version. If the draft disagrees with it, say in the old note what changed and why, or flag the contradiction on both."
}
```

`verdict` is `update-existing`, `read-first` or `clear`. Follow `advice`. `wording` is the share of the draft's distinct words that the note also uses, and `focus` the share of the note's distinct words that the draft uses: wording counts only when both are high enough, so a very long note does not match every short draft. `flags` are the warnings readers left on the note.

## find_tool

Which tool for this job? Searches skills, MCP servers, command-line tools, scripts and hooks on this machine.

| Argument | Type | |
| --- | --- | --- |
| `query` | string | optional: the task in words |
| `intent` | string | optional: an intent group such as `build-test`, `observe`, `version-control` |
| `kind` | string | optional: `skill`, `mcp-server`, `cli`, `script`, `hook`, `rule`, `instructions`, `builtin`, `agent` |
| `status` | string | optional: `hot`, `unused`, `error-prone`, `diverged`, `duplicate`, `differs-across-repos` |
| `k` | integer 1 to 60 | default 12 |

Returns a list, most relevant first:

```json
[
  {
    "name": "unit-testing",
    "kind": "skill",
    "intent": "build-test",
    "scope": "project:repo",
    "call": "/unit-testing or the Skill tool",
    "description": "How to write and run unit tests here",
    "calls": 1,
    "errors": 0,
    "lastUsed": "2026-11-20",
    "status": ["diverged"]
  }
]
```

`call` says how to invoke the tool. `calls`, `errors` and `lastUsed` are measured from past sessions.

## library_status

The state of the memory library. Use it to decide whether a pruning pass is due.

| Argument | Type | |
| --- | --- | --- |
| `project` | string | optional |
| `top` | integer 0 to 50 | how many entries of the reading list; default 10 |

Returns the time of the last scan, a `scanWarning` when that scan is late and transcripts are at risk, the window of sessions it covers, the chosen project's numbers (notes by type, grades, how full the index is, findings by check), the other projects with their note counts, and the top of the reading list. Each entry has the file, score, suggested action (`consider`), type, age, grade, and the findings that put it there (`why`).

## What is deliberately missing

There is no tool to log a decision, add a flag, apply or restore. An agent that wants one of those runs the command, and your harness asks you first.
