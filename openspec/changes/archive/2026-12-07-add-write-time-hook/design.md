## Context

The draft check (`checkDraft`) already answers "what on file overlaps this text?". Nothing runs it unless the agent remembers to. The harness can run a command before a tool call and hand its output to the agent, which is the place to run the check without relying on memory.

## The harness's hook interface

Read from the harness documentation on 2026-12-07 (https://code.claude.com/docs/en/hooks and https://code.claude.com/docs/en/hooks-guide). Only what this change relies on is recorded here.

- **Event.** `PreToolUse` "runs after Claude creates tool parameters and before processing the tool call". A group's `matcher` is matched against the tool name; `Write|Edit` covers the two tools that write a file.
- **Input.** A JSON object on standard input. Common fields include `session_id`, `transcript_path`, `cwd` and `hook_event_name`. `PreToolUse` adds `tool_name`, `tool_input` and `tool_use_id`. For `Write`, `tool_input` holds `file_path` and `content`. For `Edit` it holds `file_path`, `old_string`, `new_string` and `replace_all`. `file_path` "is always absolute".
- **Output.** With exit code 0, a JSON object on standard output is applied. `hookSpecificOutput.additionalContext` is a "string added to Claude's context alongside the tool result". Leaving out `permissionDecision` makes no decision, "so the normal permission flow applies". The string is capped at 10,000 characters.
- **Exit codes.** 0 is success. 2 is a blocking error: the tool call is stopped. Any other code is a non-blocking error and the call proceeds.
- **Filter.** A handler's `if` field holds one permission rule and is evaluated before the command is started. For file tools the pattern matches the file path, and `~/` means the home folder. One rule names one tool: "To cover `Edit` and `Write`, use two handlers".
- **Timeout.** `timeout` is in seconds; the default for a command is 600.

## Decisions

1. **Advise through `additionalContext`, with no permission decision.** It is the one output that reaches the agent and cannot stop the call. The cost: the text arrives with the result of the write, so the agent reads the advice after the note exists, and acts on it by folding the new text into the older note. Telling the agent before the write would mean denying the call, which is the blocking hook this change rules out. The spec says "with the write's result" for that reason.
2. **Always exit 0.** The script wraps everything, including loading its own modules, and exits 0 with no output on any error. Exit code 2 is never used.
3. **Two handlers with `if`.** The harness then starts the script only for writes under a memory folder, so other edits pay nothing. The script still checks the path itself, because a harness without `if` support, or a hand-written configuration, would call it for every write.
4. **Say nothing when the check is clear.** A line on every memory write would train the agent to skip it. The firing is logged either way.
5. **A rewrite is checked against the other notes.** When the file exists, it is left out of the comparison: a note always overlaps itself.
6. **A change that only adds or removes flag lines is skipped.** A flag is a remark about a note, not new information.
7. **Three verdicts, from two measures.** The draft check gains a `verdict` beside its advice. A note that shares a reference with the draft and holds at least half of the draft's distinct words, or holds three quarters of them, is the note to update. Another strong match is one to read first. Both thresholds are first guesses: the log exists to judge them.
8. **The log holds no note text.** One line per firing in a memory folder: time, project, file name, tool, verdict, the notes named, milliseconds. Writes outside a memory folder are not logged.

## Risks

- The advice comes after the write. If agents ignore it, duplicates are still created; the log and the two-week reading (see `methods/BACKLOG.md`) will show whether they do.
- The hook interface is the harness's and can change. The script reads only the fields listed above, and a format it does not recognise makes it exit quietly.
