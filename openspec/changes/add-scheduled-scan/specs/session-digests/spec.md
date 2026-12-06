## ADDED Requirements

### Requirement: A scan can run on a schedule
The system SHALL print a schedule entry for the machine that runs an incremental scan once a day, and SHALL NOT install it. A scheduled scan SHALL make no network call and SHALL NOT run while another scan is running.

#### Scenario: Printing the entry on macOS
- **WHEN** `schedule --print` is run on macOS
- **THEN** a launchd property list is printed with the paths of the kit and the runtime filled in

#### Scenario: Two scans at once
- **WHEN** a scheduled scan starts while a manual scan is running
- **THEN** it exits without reading anything

### Requirement: A late scan is reported
The system SHALL warn when the last scan is older than half the transcript retention period, and SHALL say how many transcripts have not been digested and when the oldest of them will be deleted.

#### Scenario: Twenty days without a scan
- **WHEN** retention is 30 days and the last scan was 20 days ago
- **THEN** `doctor` and `status` warn and give the number of days left before evidence is lost
