## Why

Session digests are only complete if a scan runs before the harness deletes transcripts, 30 days by default. Today a scan runs when someone thinks of it. One missed month loses the provenance and usage evidence for that month for good.

## What Changes

- Add a command that prints a ready schedule entry for the machine (launchd on macOS, cron elsewhere) running an incremental scan daily. The owner installs it.
- Record the time of each scan and what it added.
- `doctor` and `status` warn when the last scan is older than half the retention period, and say how many days of transcripts are at risk.
- A scheduled scan stays offline: it never looks up pull requests.
- A scan without the pull-request lookup reuses the states remembered from the last lookup. Today such a scan drops every pull-request finding, so a daily offline scan would shorten the reading list every night and an online scan would lengthen it again.
- A lock keeps two scans from running at once, and each scan is recorded in a log in the data folder.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `session-digests`: scans can run on a schedule, and a late scan is reported.
- `memory-audit`: pull-request findings survive a scan that makes no lookup.

## Impact

- New `librarian schedule` command; small additions to `scan`, `doctor` and `status`.
- Two new files in the data folder: the scan log and, while a scan runs, the lock.
- One schedule entry on the machine, added by the owner.
