## ADDED Requirements

### Requirement: Each decision records what had nominated the note
A decision SHALL store the checks that had fired on the note when it was ruled on.

#### Scenario: A keep on a note with two findings
- **WHEN** a note with a path finding and an age finding is ruled keep
- **THEN** the decision lists both checks

### Requirement: Precision per check is reported
The system SHALL report for each check how many nominated notes have been ruled on, what share were ruled something other than keep, and which verdicts followed.

#### Scenario: A check readers mostly overrule
- **WHEN** twenty notes nominated by a check have been ruled on and fifteen were kept
- **THEN** the report shows 25 percent for that check with the count of twenty

### Requirement: Weights follow measured precision
Once a check has at least twenty decisions behind it, the reading-list score SHALL weigh it by a blend of its fixed weight and its measured precision. A weight SHALL NOT fall to zero.

#### Scenario: Too few decisions
- **WHEN** a check has five decisions
- **THEN** its fixed weight is used unchanged
