## ADDED Requirements

### Requirement: Each decision records what had nominated the note
A decision SHALL store the checks that had fired on the note when it was ruled on.

#### Scenario: A keep on a note with two findings
- **WHEN** a note with a path finding and an age finding is ruled keep
- **THEN** the decision lists both checks

#### Scenario: No index to ask
- **WHEN** a decision is logged on a machine that has no index
- **THEN** it is logged without checks and left out of the precision figures

### Requirement: Older decisions can be completed from a report
For a decision logged without its checks, the system SHALL be able to take them from the reading list written by the audit of that day, or of the latest day before it, and SHALL record them by appending to the decision log. It SHALL NOT rewrite a logged decision, and SHALL leave a decision with no such report as it is.

#### Scenario: A pass logged before checks were recorded
- **WHEN** the backfill runs and a report of the day of the pass lists a ruled note with two findings
- **THEN** one line is appended naming that decision and the two checks, and the precision figures count it

#### Scenario: No report from that time
- **WHEN** a decision is older than every report folder
- **THEN** it is listed as not completed and nothing is recorded for it

### Requirement: Precision per check is reported
The system SHALL report for each check how many nominated notes have been ruled on, what share were ruled something other than keep, and which verdicts followed. A ruling that was replaced by a later one before it was applied SHALL be counted once, as the later one.

#### Scenario: A check readers mostly overrule
- **WHEN** twenty notes nominated by a check have been ruled on and fifteen were kept
- **THEN** the report shows 25 percent for that check with the count of twenty

#### Scenario: A distill logged twice
- **WHEN** a note is ruled distill, then ruled distill again with a description before any apply
- **THEN** its checks are counted for one decision

### Requirement: Weights follow measured precision
Once a check has at least twenty decisions behind it, the reading-list score SHALL weigh it by a blend of its fixed weight and its measured precision: half of each, on the scale of the fixed weights. A weight SHALL NOT fall to zero. A check that has no fixed weight SHALL be reported and SHALL NOT be scored.

#### Scenario: A check readers always overrule
- **WHEN** twenty notes nominated by a check of fixed weight 1 have all been ruled keep
- **THEN** the check's weight is 0.5

#### Scenario: Too few decisions
- **WHEN** a check has five decisions
- **THEN** its fixed weight is used unchanged
