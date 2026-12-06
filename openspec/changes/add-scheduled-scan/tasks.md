## 1. Schedule

- [ ] 1.1 `librarian schedule --print`: a launchd plist on macOS, a crontab line elsewhere, with the kit's and Bun's paths filled in
- [ ] 1.2 Scan log in the data folder: time, transcripts read, digests added, digests marked as deleted
- [ ] 1.3 A lock so two scans never run at once

## 2. Warnings

- [ ] 2.1 `doctor` and `status`: warn when the last scan is older than half the retention period
- [ ] 2.2 Say how many transcripts are newer than the last scan and how many days until the oldest is deleted

## 3. Evidence

- [ ] 3.1 Tests: a late scan warns; a deleted transcript keeps its digest
- [ ] 3.2 Update `methods/M02` with the schedule step once it has run for a month
