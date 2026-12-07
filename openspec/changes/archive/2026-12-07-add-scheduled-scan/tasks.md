## 1. Schedule

- [x] 1.1 `librarian schedule --print`: a launchd plist on macOS, a crontab line elsewhere, with the kit's and Bun's paths filled in
- [x] 1.2 Scan log in the data folder: time, transcripts read, digests added, digests marked as deleted
- [x] 1.3 A lock so two scans never run at once
- [x] 1.4 `scan --scheduled`: no network call, and a quiet exit when another scan holds the lock

## 2. Warnings

- [x] 2.1 `doctor` and `status`: warn when the last scan is older than half the retention period
- [x] 2.2 Say how many transcripts are newer than the last scan and how many days until the oldest is deleted

## 3. Offline scans

- [x] 3.1 A scan without the lookup reuses the remembered pull-request states
- [x] 3.2 `status` and the audit report say whether the states were looked up or reused, and from when

## 4. Evidence

- [x] 4.1 Tests: a late scan warns; a deleted transcript keeps its digest; a second scan is refused; remembered states give the same findings offline
- [x] 4.2 Add the schedule step to `methods/M02`; what a month of scheduled scans showed is added to its first-use paragraph later (see the follow-ups in `methods/BACKLOG.md`)
