# M02. Digest transcripts before they expire

**Problem.** Transcripts are the evidence for where a note came from and for which tools are really used. The harness deletes them after a retention period (30 days by default), while notes live for months. Every month without a scan loses evidence for good.

**Method.**
1. Reduce each transcript to a small digest: session, time range, title, tool-call counts by tool, failed calls, memory files written, and the opening of each user prompt with two marks (a correction, a standing rule).
2. Keep no tool output and no command arguments. A shell command is reduced to its name and one subcommand, because arguments can hold secrets.
3. Store digests in the one durable table. When a transcript disappears, keep its digest and mark it as no longer present.
4. Take prompts from the prompt history file when there is one: it outlives transcripts.
5. Scan incrementally (by file size and modification time), so a scan after the first takes seconds and can run often.
6. Hand the scan to the machine's scheduler, once a day, offline. Print the entry and let the owner install it. Lock the scan so a scheduled run and a manual one never overlap, and log every run so the schedule can be seen to work.
7. Warn when the last scan is older than half the retention period, with the number of transcripts not yet digested and the day the oldest is due to be deleted. Half, because a warning at the full period comes after the loss.

**Commands.** `librarian scan` · `librarian schedule` · `librarian recall "<words>" --sessions` · `librarian doctor` (states the retention period, the age of the last scan, and when a scheduled scan last ran)

**Source.** [AM]: transcripts are the bottom layer, and the "ground truth" a note is validated against. [OYI]: "keep your brain and your skills in a repo you control". Neither says that transcripts expire: that is the harness's retention setting, and it is why the digest has to be taken in time.

**First use.** Subagent transcripts were digested along with the main ones. The notes went back further than the oldest transcript. The prompt history covered that gap for prompts, not for tool use.

The first day with the schedule installed showed two gaps. A note written by a shell command was in no digest, because the reduction read only the harness's file tools: it now reads the write forms of a shell command too. And the printed entry named the runtime by a folder that holds its version number, which the next upgrade removes: see the pitfalls. Whether a run was ever missed is to be said after a month (see the follow-ups in [BACKLOG](BACKLOG.md)).

**Pitfalls.**
- Parse only the lines you need. A transcript line holding a large tool result is megabytes; test for the record type as a substring before parsing JSON.
- A subagent's calls are in their own files. Without them, tool usage is undercounted.
- Notes are not only written with the file tools. A session that saves a note with a heredoc or a short script is as common, and the first version saw none of them: such a session looked as if it had saved nothing. A shell command now counts when it names the note as the target of a write. Give the digest a version, so that a better reduction is applied to every transcript still on disk.
- Raising the retention period is a harness setting and the owner's choice. Until then, the scan interval must be shorter than the retention period.
- A scheduled scan must not need the network. Anything it would have looked up has to be remembered from the last manual lookup, or the reading list changes with the way the scan was started.
- The schedule entry holds absolute paths. It stops working when the runtime or the kit moves, and it fails silently: that is what the late-scan warning is for. A runtime kept in a folder named after its version moves on every upgrade, so name it by a path without a version number when one leads to the same file, and say so when none does.

**Code.** `src/transcripts.ts`, `src/scan.ts`, `src/schedule.ts`, `src/store.ts`
