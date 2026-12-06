# M02. Digest transcripts before they expire

**Problem.** Transcripts are the evidence for where a note came from and for which tools are really used. The harness deletes them after a retention period (30 days by default), while notes live for months. Every month without a scan loses evidence for good.

**Method.**
1. Reduce each transcript to a small digest: session, time range, title, tool-call counts by tool, failed calls, memory files written, and the opening of each user prompt with two marks (a correction, a standing rule).
2. Keep no tool output and no command arguments. A shell command is reduced to its name and one subcommand, because arguments can hold secrets.
3. Store digests in the one durable table. When a transcript disappears, keep its digest and mark it as no longer present.
4. Take prompts from the prompt history file when there is one: it outlives transcripts.
5. Scan incrementally (by file size and modification time), so a scan after the first takes seconds and can run often.

**Commands.** `librarian scan` · `librarian recall "<words>" --sessions` · `librarian doctor` (states the retention period)

**Source.** [AM]: transcripts are the bottom layer, and the "ground truth" a note is validated against. [OYI]: "keep your brain and your skills in a repo you control". Neither says that transcripts expire: that is the harness's retention setting, and it is why the digest has to be taken in time.

**First use.** Subagent transcripts were digested along with the main ones. The notes went back further than the oldest transcript. The prompt history covered that gap for prompts, not for tool use.

**Pitfalls.**
- Parse only the lines you need. A transcript line holding a large tool result is megabytes; test for the record type as a substring before parsing JSON.
- A subagent's calls are in their own files. Without them, tool usage is undercounted.
- Raising the retention period is a harness setting and the owner's choice. Until then, the scan interval must be shorter than the retention period.

**Code.** `src/transcripts.ts`, `src/scan.ts`, `src/store.ts`
