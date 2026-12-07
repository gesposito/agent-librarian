# Code API

Every operation is a function in `src/api.ts`. The command line and the MCP server are thin wrappers over it. An agent with a shell can import the functions and do in one script what would take many tool calls.

```ts
import * as api from "/path/to/agent-librarian/src/api.ts";

const cfg = api.loadConfig();
```

Run scripts with Bun. All functions are synchronous except `scan`. Read functions throw `api.NotScanned` when there is no index yet.

## Example: one script instead of ten calls

Find notes about a subject, keep the ones a reader should not trust as they are, and print why:

```ts
import * as api from "/path/to/agent-librarian/src/api.ts";

const cfg = api.loadConfig();
const hits = api.recall(cfg, "retry limit", { k: 20 });
for (const h of hits.filter((h) => h.cautions.length || h.grade >= "C" || h.ageDays > 180)) {
  console.log(`${h.file} (${h.ageDays}d, grade ${h.grade})`);
  for (const c of h.cautions) console.log(`  ! ${c}`);
}
```

Check a draft and stop if a note on the subject exists:

```ts
const check = api.checkDraft(cfg, draftText);
if (check.verdict !== "clear") console.log(check.advice);
```

## Read

| Function | Returns |
| --- | --- |
| `loadConfig(overrides?)` | The configuration: defaults, then the machine config file, then `overrides`, then environment variables. |
| `defaultProject(cfg, wanted?)` | A project key. `wanted` may be a key, its ending, or a part of one. Without it: the project with the most notes. |
| `status(cfg)` | `Status`: last scan, session window, scan health, when pull-request states were last looked up, per-project counts, decisions logged and pending, proposals waiting, and the other harnesses' stores found (`stores`). |
| `scanHealth(cfg)` | `ScanHealth`: age of the last scan, the retention period, transcripts with no digest yet, the day the oldest is due to be deleted, and a `warning` when the scan is late. Works without an index. |
| `retentionDays(cfg)` | How many days the harness keeps a transcript. |
| `readScanLog(cfg)` | `ScanLogEntry[]`: one entry per scan, oldest first. |
| `scheduleEntry(cfg, { at?, format? })` | `Schedule`: the launchd agent or crontab line that runs a daily offline scan, with the commands to install and remove it. Installs nothing. `runtimePinned` is true when the entry had to name the runtime by a path that holds a version number. |
| `queue(cfg, { project?, top?, action?, check?, minScore? })` | `QueueItem[]`: the reading list with findings. `check` keeps only notes a check names, whatever their score. |
| `noteInfo(cfg, ref, { project? })` | `NoteInfo` or `undefined`: one note with body, provenance, findings, flags, decisions. |
| `recall(cfg, query, { project?, k? })` | `RecallHit[]`: `file`, `name`, `description`, `type`, `snippet`, `ageDays`, `grade`, `cautions`. A hit held by another harness comes last and has `source` (the store's name), `project` `store:<name>` and grade `-`. |
| `recallPrompts(cfg, query, { k? })` | `PromptHit[]`: `session`, `project`, `ts`, `text`. |
| `checkDraft(cfg, draft, { project?, k?, exclude? })` | `DraftCheck`: `verdict` (`clear`, `update-existing` or `read-first`), `related[]` with each note's age, grade, flags, `wording` (share of the draft's words the note uses) and `focus` (share of the note's words the draft uses), and `advice`. `exclude` names a note to leave out, for checking a new version of it. |
| `memoryWriteAdvice(cfg, hookInput)` | What the write-time hook tells the agent for one `Write` or `Edit` call: a verdict, the notes named and the text. Reads only. |
| `hookConfig(cfg)` | The entries that register the write-time hook, for the harness settings. |
| `readHookLog(cfg)` | One entry per firing of the hook on a file in a memory folder. |
| `findingsFor(cfg, { project?, check? })` | `FindingRow[]`: `file`, `check`, `severity`, `detail`, `related`. |
| `unsavedLessons(cfg, { project?, sinceDays?, k? })` | `UnsavedLesson[]`: `session`, `ts`, `text`, `kind`. |
| `reflectCandidates(cfg, { sinceDays?, project?, k? })` | `Candidate[]`: what sessions left unsaved, each with `id`, `kind` (`durable`, `correction` or `investigation`), `session`, `project`, `ts`, `text`, the prompts around it in `context`, and the `transcript` path while it exists. Candidates with a proposal waiting, accepted or rejected are left out. |
| `listProposals(cfg)` | `Proposal[]`: the staged proposals not yet ruled on, with their provenance and the draft check's `verdict`, `updates` and `related`. |
| `tools(cfg, { query?, intent?, kind?, status?, k? })` | `ToolEntry[]`: `name`, `kind`, `scope`, `intent`, `usage`, `status`, `invoke`. |
| `catalogSummary(cfg)` | Counts by kind and intent, the window, and recommendations. |
| `pendingDecisions(cfg, project?)` | Decisions `applyDecisions` has yet to execute. |
| `checkPrecision(cfg)` | `CheckPrecision[]`: per check, the nominated notes ruled on, how many were ruled other than keep, the verdicts, the fixed weight and the weight in use. |

Most read functions also accept `now` in their options, to compute ages as of another date.

## Write

| Function | Effect |
| --- | --- |
| `await scan(cfg, { projects?, transcripts?, gh?, tickets?, scheduled?, log? })` | Rebuilds the index in the data folder and appends to the scan log. `gh: true` looks up pull-request states; without it the remembered ones are used. `tickets: true` does the same for ticket states, through `cfg.ticketCommand`. Throws `api.ScanRunning` when another scan holds the lock; with `scheduled: true` it returns `{ skipped }` instead. |
| `decide(cfg, { project, file, action, reason, by, evidence?, other?, lessons?, staleClaims?, confidence? })` | Appends a decision to the log, with the checks that had a finding on the note. Throws without a reason. Does not write flags; the command line adds those. |
| `backfillChecks(cfg, { dryRun? })` | For decisions logged without their checks: appends them from the report of that day. Returns what was recorded and what could not be. |
| `flagNote(cfg, project, file, kind, text)` | Adds one flag line to the note. Returns `{ added, line }`. |
| `unflagNote(cfg, project, file, kind?)` | Removes flags. Returns how many. |
| `backupMemory(cfg, project)` | Writes a `.tgz` of the memory folder to the data folder. Returns its path. |
| `applyDecisions(cfg, project, { dryRun?, only? })` | Backs up, then executes pending decisions. Returns what was done to each note. |
| `restoreNote(cfg, project, file)` | Undoes one applied change. |
| `relinkNotes(cfg, project, from, to, { dryRun? })` | Points links to an archived note at another note. Returns the notes touched. |
| `propose(cfg, { candidate, name, description, type, body, file?, by? })` | Stages one proposed note in `<data>/proposals/`, with the candidate's session and prompt and the draft check's verdict. Returns the `Proposal`. Writes nothing to memory. |
| `acceptProposal(cfg, ref, { into?, asNew? })` | Backs up, then writes the proposal as a new note with its index line, or appends it to the note it updates. Logs an `accept` event with the provenance. |
| `rejectProposal(cfg, ref, reason, { by? })` | Drops a proposal, or a candidate by its id. Throws without a reason. Logs a `reject` event; the candidate is not listed again. |

`flagNote`, `unflagNote`, `applyDecisions`, `restoreNote`, `relinkNotes` and `acceptProposal` change files in the memory folder. Everything else writes only to the data folder.

## Types

The types are exported from `src/api.ts`, `src/librarian.ts` (decisions, lessons, flags), `src/reflect.ts` (candidates, proposals) and `src/catalog.ts` (tool entries). They are the reference; the JSON printed by `--json` on the command line has the same shape.

## Stability

Version 0.1. The function names above are what the command line and the MCP server use, so they change together. The index file is an internal format: read it through the functions.
