## ADDED Requirements

### Requirement: A scan can run on a schedule
The system SHALL print a schedule entry for the machine that runs an incremental scan once a day, and SHALL NOT install it. A scheduled scan SHALL make no network call and SHALL NOT run while another scan is running.

#### Scenario: Printing the entry on macOS
- **WHEN** `schedule --print` is run on macOS
- **THEN** a launchd property list is printed with the paths of the kit and the runtime filled in

#### Scenario: Printing the entry elsewhere
- **WHEN** `schedule --print` is run on another system
- **THEN** one crontab line is printed with the same paths

#### Scenario: Two scans at once
- **WHEN** a scheduled scan starts while a manual scan is running
- **THEN** it exits without reading anything

#### Scenario: A scan that died
- **WHEN** a scan starts and the lock names a process that no longer exists
- **THEN** the scan takes the lock and runs

### Requirement: Every scan is recorded
The system SHALL append one line to a scan log in the data folder for each scan: when it ran, whether it was scheduled, how many transcripts it read, how many digests it added and how many it marked as deleted. A scheduled scan that found another scan running SHALL be recorded as skipped.

#### Scenario: A scheduled scan with two new sessions
- **WHEN** a scheduled scan digests two new transcripts
- **THEN** the log gains one line marked as scheduled with a count of two

### Requirement: A late scan is reported
The system SHALL warn when the last scan is older than half the transcript retention period, and SHALL say how many transcripts have not been digested and when the oldest of them will be deleted.

#### Scenario: Twenty days without a scan
- **WHEN** retention is 30 days and the last scan was 20 days ago
- **THEN** `doctor` and `status` warn and give the number of days left before evidence is lost

#### Scenario: A recent scan
- **WHEN** retention is 30 days and the last scan was 3 days ago
- **THEN** no warning is given
