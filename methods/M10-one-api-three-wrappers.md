# M10. One set of functions, three thin wrappers

**Problem.** A memory tool is used by a person in a terminal, by an agent with a shell, and by an agent in a harness that only speaks MCP. Three implementations drift.

**Method.**
1. Write every operation once, as a function that takes a config and returns plain data (`src/api.ts`).
2. **Code**: an agent with a shell imports the functions and composes several in one script, with loops and filters, instead of one tool call per step.
3. **CLI**: each command parses arguments, calls one function and prints. `--json` prints the result unchanged.
4. **MCP**: five tools, named for what the agent is doing, not for the data model: `recall`, `note`, `check_before_write`, `find_tool`, `library_status`. All read-only.
5. Keep changes to memory out of MCP. They go through the command line, where the harness's permission prompt is the gate.
6. Every answer carries its own reliability: age, grade, findings, flags.
7. Errors are one sentence that says what to do next, returned as a tool error the model can read.

**Commands.** `librarian <command> --json` · `librarian mcp` · `import * as api from "<kit>/src/api.ts"`

**Source.** [CA] code composes several tools "with one piece of code", in fewer actions than one call per tool. [FOLD] tools grouped by user intent and "fully loaded only when needed"; its example of enough is "one clear system prompt, 4-5 thin data tools, and firm output guardrails". [OYI] "Fat skills, thin harness.": the procedure lives in the skill, the bookkeeping in code.

**First use.** The MCP server was exercised over stdio: handshake, tool list, each tool, and a bad argument, which came back as a readable error.

**Pitfalls.**
- Do not add a tool per table. If two tools would always be called together, they are one tool.
- A search that ignores usage returns the obscure exact match above the tool everyone uses. Rank by text, then by the intent group the words suggest, then by measured use.

**Code.** `src/api.ts`, `src/cli.ts`, `src/mcp.ts`
