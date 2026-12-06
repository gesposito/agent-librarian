# M09. Mine tool usage into a catalog grouped by intent

**Problem.** Skills, MCP servers, scripts and command-line tools pile up across harnesses and repos. Nobody knows which are used, which are copies, or which one an agent should reach for.

**Method.**
1. **Discover what is installed**: skills (user, repo, plugin), MCP servers from each harness's config (names and transport only), scripts in named folders, hooks, rule and instruction files, built-in tools.
2. **Measure what is used** from session digests ([M02](M02-digest-transcripts-before-they-expire.md)): calls, failed calls, sessions, last use. Shell commands count by name and one subcommand.
3. **Join the two.** Installed and never called is dead weight. Called and not installed anywhere is an observed tool worth documenting.
4. **Group by what the user is trying to do**, not by vendor or kind: build and test, version control, observe, deploy, look up docs, and so on. Rules are an ordered list of patterns; the machine's own rules go first so in-house names are claimed before generic ones.
5. **Compare copies with scope in mind.** The same skill name in two repos is not a problem. Two different copies one session can see at once is.
6. **Report, change nothing.** Recommendations: remove, link instead of copy, document a heavily used tool no skill mentions, look at a tool that fails often.

**Commands.** `librarian tools "<task>"` · `librarian tools --status unused` · `librarian tools --summary` · report file `CATALOG.md`

**Source.** [FOLD] "tools grouped by user intent (not one tool per API)", because past 30 to 50 tool definitions "tool choice tends to degrade"; see how often each skill is used "and delete dead weight". [CA] an agent that acts in code can use what already exists "instead of hand-crafted task-specific tools". Our reading of that: such an agent needs to find the right command more than it needs another wrapper.

**First use.** A large share of the owned skills had never been loaded in the window. A first version reported every skill name found in two places as diverged; most were the same name in two different repos, and only a few were conflicting copies one session could see. One configured MCP server had never been called. The shell made far more calls than the file-read tool, so most reading goes through shell pipelines. The most used command-line tools had no skill describing them.

**Is an MCP server the right form?** Mostly no. On a machine with a shell, a command the agent can pipe and script composes better than more tool definitions, and every server added brings the count closer to where tool choice degrades [FOLD]. The catalog is therefore a command first, with one small read-only MCP server for harnesses that have no shell ([M10](M10-one-api-three-wrappers.md)).

**Pitfalls.**
- "Unused" is only true for the window measured. Always state the window.
- Match intent rules against the tool's own name and description, not text generated from it, or everything lands in one group.
- Never read values from MCP config entries. Names and transport are enough.

**Code.** `src/catalog.ts`, `src/config.ts` (`DEFAULT_INTENTS`)
