## Why

Session digests are only complete if a scan runs before the harness deletes transcripts, 30 days by default. Today a scan runs when someone thinks of it. One missed month loses the provenance and usage evidence for that month for good.

## What Changes

- Add a command that prints a ready schedule entry for the machine (launchd on macOS, cron elsewhere) running an incremental scan daily. The owner installs it.
- Record the time of each scan and what it added.
- `doctor` and `status` warn when the last scan is older than half the retention period, and say how many days of transcripts are at risk.
- A scheduled scan stays offline: no pull-request lookup unless asked for.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `session-digests`: scans can run on a schedule, and a late scan is reported.

## Impact

- New `librarian schedule` command; small additions to `doctor` and `status`.
- One schedule entry on the machine, added by the owner.
