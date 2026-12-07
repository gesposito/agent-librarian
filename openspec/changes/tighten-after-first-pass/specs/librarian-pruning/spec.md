## MODIFIED Requirements

### Requirement: Readers can hand in verdicts as a file
The system SHALL accept a file of verdicts, one object per note with the action, reason, evidence, lessons, stale claims and the checks the reader found to be false alarms on that note, and log each as a decision.

#### Scenario: A reading pass returns thirty verdicts
- **WHEN** the file is handed to `decide --batch`
- **THEN** thirty decisions are logged and the count per action is printed

#### Scenario: A verdict that names a false alarm
- **WHEN** a verdict in the file is a distill and lists one check as a false alarm
- **THEN** the logged decision carries that check as a false alarm

### Requirement: Stale claims are written into the note as flags
When a refresh decision names claims that no longer hold, the system SHALL write each as a dated flag line under the note's frontmatter. A flag SHALL be added at most once, SHALL be removable, alone or with the others of its kind, and SHALL leave the note's modification time unchanged.

#### Scenario: A refresh with two stale claims
- **WHEN** a refresh decision lists two stale claims
- **THEN** the note carries two flag lines and its age in the audit is what it was before

#### Scenario: One of three claims was fixed
- **WHEN** a note carries three stale flags and one is removed by a part of its text
- **THEN** the other two flags are still in the note

### Requirement: Precision per check is reported
The system SHALL report for each check how many nominated notes have been ruled on, what share the reader acted on, and which verdicts followed. The reader acted on a check when the note was ruled something other than keep and the verdict does not name that check as a false alarm. A ruling that was replaced by a later one before it was applied SHALL be counted once, as the later one.

#### Scenario: A check readers mostly overrule
- **WHEN** twenty notes nominated by a check have been ruled on and fifteen were kept
- **THEN** the report shows 25 percent for that check with the count of twenty

#### Scenario: A distill logged twice
- **WHEN** a note is ruled distill, then ruled distill again with a description before any apply
- **THEN** its checks are counted for one decision

#### Scenario: Right verdict, wrong reason
- **WHEN** a note with a path finding and an age finding is ruled distill and the verdict names the path check as a false alarm
- **THEN** the decision counts for the age check and against the path check
