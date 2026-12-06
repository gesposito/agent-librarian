# Documentation

For people who want to use the librarian on their own machine, and for agents that are handed it as a tool.

| Read this | When |
| --- | --- |
| [Getting started](getting-started.md) | You have the kit and want a first report in ten minutes. |
| [Concepts](concepts.md) | You want to know what a grade, a finding, a flag or a verdict means before trusting one. |
| [Command reference](cli.md) | You need the exact options of a command and what it reads and writes. |
| [MCP tools](mcp.md) | Your agent cannot run shell commands, or you want to see what each tool returns. |
| [Code API](api.md) | You want to call the functions from a script. |
| [Configuration](configuration.md) | You need to point it at your repos, add in-house tools, or move the data folder. |
| [Troubleshooting](troubleshooting.md) | Something printed an error or a number looks wrong. |

Two other folders are worth knowing:

- `skills/librarian/SKILL.md` is the procedure an agent follows: what to do before writing a note, when two notes disagree, and during a pruning pass.
- `methods/` explains why the kit works the way it does, one technique per card, with what its first use showed.

## What it will and will not do

It reads your agent's memory notes, session transcripts, prompt history, skills and tool configuration. It writes an index and reports to a data folder of its own.

It changes your memory notes only when you run one of five commands: `flag`, `unflag`, `decide` (when the decision names a stale claim or a contradiction, which is written into the note as a flag line), `apply` and `relink`. `apply` always takes a backup first, and `restore` undoes any single change. Nothing runs in the background. Nothing is sent anywhere, except pull-request lookups through your own `gh` when you pass `--gh`.

It never edits skills, hooks, MCP configuration or instruction files. The tool catalog only reports.

Every example in these pages comes from the synthetic test fixture. The names in them are made up.
