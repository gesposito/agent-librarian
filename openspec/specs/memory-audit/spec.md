# memory-audit Specification

## Purpose
Find notes that are probably out of date or badly filed, using checks that can be run again and that never change a file.

## Requirements

### Requirement: Findings are suspicions with evidence
Every check SHALL emit findings that name the note, the check, a severity of info, warn or high, a sentence a reader can act on, and the data it rests on. A check SHALL NOT change any file.

#### Scenario: A finding is produced
- **WHEN** a check fires on a note
- **THEN** the finding's text says what was observed and names the paths, notes or numbers involved

### Requirement: Missing paths are classified by what they mean
The system SHALL check path-like references in a note against the project's repo and report three findings: code that was once tracked and no longer exists, a worktree that has been removed, and a local or ignored file that is gone. In a git repo, an unresolved path SHALL count as code that left only when some commit touched it; outside one, every unresolved path SHALL be taken as code. When exactly one tracked file has the name of a file that left, the finding SHALL say where that file is.

#### Scenario: Code that moved or was deleted
- **WHEN** a note cites a repo path that a commit once added and that exists nowhere in the tracked files now
- **THEN** a `stale.missing-path` finding of severity high is emitted listing it

#### Scenario: A file git never tracked
- **WHEN** a note cites `src/scratch.ts`, which exists nowhere and appears in no commit
- **THEN** a `stale.missing-evidence` finding is emitted for it, and no `stale.missing-path` finding

#### Scenario: A removed worktree
- **WHEN** a note cites a path under a worktree folder that no longer exists
- **THEN** a `stale.worktree-gone` finding is emitted, and no `stale.missing-path` finding

#### Scenario: A file that was moved to another folder
- **WHEN** a note cites `src/lib/overlap.ts`, which a commit moved to `src/core/overlap.ts`, and no other tracked file is named `overlap.ts`
- **THEN** the `stale.missing-path` finding names `src/core/overlap.ts` as the place a file of that name is now, and its severity is warn

#### Scenario: Every path that left has a new place
- **WHEN** each path a `stale.missing-path` finding lists has exactly one tracked file of the same name
- **THEN** the finding is not of severity high

### Requirement: Paths that are not drift are left out
A path that exists at the repo root, or that matches the tail of any tracked file, SHALL NOT be reported. A path whose first segment is not a top-level entry of the repo SHALL NOT be checked. A path SHALL NOT be reported when every line of the note that cites it says it is deleted, untracked, nonexistent, moved or renamed. A path that exists under another repo or folder the note names SHALL NOT be reported.

#### Scenario: The note already says the file is gone
- **WHEN** the only line citing `src/old.ts` reads "`src/old.ts` was deleted in the cleanup"
- **THEN** no finding is emitted for that path

#### Scenario: A path written from inside a module
- **WHEN** a note cites `__mocks__/Foo.ts` and a tracked file ends with `/__mocks__/Foo.ts`
- **THEN** no finding is emitted for it

#### Scenario: A URL route
- **WHEN** a note cites `/api/v2/users`
- **THEN** it is not treated as a file path

#### Scenario: The note says the file moved
- **WHEN** the only line citing `src/lib/old.ts` reads "seeded under `src/lib/old.ts`, moved to `src/core/` later"
- **THEN** no finding is emitted for that path

#### Scenario: Tools that moved to a neighbouring repo
- **WHEN** a note says the scripts live in `../tools` and cites `src/scripts/report.ts`, which left this repo and exists under `../tools`
- **THEN** no finding is emitted for that path

### Requirement: Age is judged by note type
The system SHALL flag a note untouched for longer than the review age of its type. Defaults: project 45 days, reference 180, feedback 365.

#### Scenario: An old project note
- **WHEN** a project note was last touched 90 days ago
- **THEN** a `stale.age` finding is emitted

### Requirement: Present-tense wording in an old note is flagged
The system SHALL flag a note older than 30 days that describes a passing state, such as work in progress, an open pull request, or a next step.

#### Scenario: "In progress" three months later
- **WHEN** a note untouched for 90 days says the rollout is in progress
- **THEN** a `stale.volatile-language` finding quotes the phrase and the age

### Requirement: Landed work is detected from pull-request states
When pull-request lookup is requested, the system SHALL look up the state of each referenced pull request once, remember every state it is given, and flag a project note whose referenced pull requests are all merged or closed. A scan without the lookup SHALL make no network call and SHALL use the remembered states, so its findings are those of the last lookup. The status SHALL say whether the states were looked up in the last scan or reused, and from when.

#### Scenario: All pull requests merged
- **WHEN** a project note references three pull requests and all are merged
- **THEN** a `stale.work-landed` finding is emitted

#### Scenario: Lookup not requested
- **WHEN** a scan runs without the lookup option and no state was ever remembered
- **THEN** no network call is made and no pull-request finding is emitted

#### Scenario: Lookup not requested, states remembered
- **WHEN** a scan runs without the lookup option after an earlier scan remembered that a project note's two pull requests are merged
- **THEN** no network call is made and the `stale.work-landed` finding is emitted again

#### Scenario: A pull request remembered as open
- **WHEN** a scan runs without the lookup option and one referenced pull request was open at the last lookup
- **THEN** no `stale.work-landed` finding is emitted for that note

#### Scenario: A pull request no lookup has asked about
- **WHEN** a scan runs without the lookup option and a note references one merged pull request and one whose state was never looked up
- **THEN** no `stale.work-landed` finding is emitted for that note

### Requirement: The injected index is measured against its load limit
The system SHALL report when MEMORY.md exceeds the size or line count the harness loads, and warn from 70 percent of the size limit.

#### Scenario: Index past 70 percent
- **WHEN** MEMORY.md is 18,000 bytes against a 25,000-byte limit
- **THEN** a `structure.index-budget` finding of severity warn is emitted

### Requirement: Reachability from the index is checked
The system SHALL follow markdown links and wiki links from MEMORY.md through sub-indexes and notes, and flag every note that cannot be reached.

#### Scenario: A note nothing links to
- **WHEN** a note is linked from no index and no other reachable note
- **THEN** a `structure.orphan` finding is emitted

### Requirement: Format problems are reported
The system SHALL report notes with no frontmatter, no description, no type, a type that disagrees with the filename, a shared name, links to files that do not exist, and a size above the configured limit.

#### Scenario: A note with no frontmatter
- **WHEN** a note file starts without a frontmatter block
- **THEN** a `structure.no-frontmatter` finding is emitted, and its type is taken from the filename prefix when there is one

#### Scenario: Frontmatter with trailing whitespace after a map key
- **WHEN** the `metadata:` key is followed by a space or a carriage return
- **THEN** the nested type and origin are still read

### Requirement: Near-duplicates are reported
The system SHALL report pairs of notes whose text similarity is at or above the configured threshold.

#### Scenario: Two notes with the same body
- **WHEN** two notes differ only in a date
- **THEN** each gets a `duplicate.near` finding naming the other

### Requirement: Links to archived notes are marked
The system SHALL flag a note that links to a note the librarian archived and that has not been restored, as `structure.link-to-archived` with severity warn. The finding SHALL give the date of the archive and, when known, the note that holds what lasts of it. A link to a note that never existed SHALL NOT produce this finding.

#### Scenario: The content went elsewhere
- **WHEN** a note links to an archived note whose decision named another note as holding its content
- **THEN** the finding names that note and the command that would redirect the link

#### Scenario: The linking note is itself the holder
- **WHEN** the note that holds what lasts links to the archived note
- **THEN** the finding says to drop the link

#### Scenario: The note is restored
- **WHEN** an archived note is restored and a scan runs
- **THEN** the finding is gone

### Requirement: Named code symbols are checked against the code
The system SHALL check a symbol that a note names together with a file against that file, and report when the symbol is no longer there: as moved when it occurs elsewhere in tracked code, as gone otherwise. It SHALL check a cited line number against the length of the file. A reference whose file is missing SHALL be left to the path check, and a line of the note that itself says the thing was renamed, moved or removed SHALL be skipped.

#### Scenario: A function that moved
- **WHEN** a note says `retryLimit` is in `src/queue.ts` and the name now occurs only in `src/limits.ts`
- **THEN** a `stale.symbol-moved` finding names both files

#### Scenario: A function that is gone
- **WHEN** a note places a name in a file and the name occurs in no file of the repo
- **THEN** a `stale.symbol-gone` finding names the symbol and the file

#### Scenario: A line reference
- **WHEN** a note cites `src/queue.ts:41` and the file now has 30 lines
- **THEN** a `stale.symbol-gone` finding is emitted

#### Scenario: The note records the rename
- **WHEN** the line that names the symbol says it was removed
- **THEN** no finding is emitted for it

### Requirement: Ticket states can be looked up
When the machine config names a ticket lookup command and the lookup is requested, the system SHALL look up each referenced ticket once, remember closed states, and flag a note that speaks of open work on a closed ticket. Without the config or the request no lookup SHALL be made, and the remembered states SHALL be reused. A scheduled scan SHALL refuse the lookup.

#### Scenario: "Blocked on" a closed ticket
- **WHEN** a note says work is blocked on a ticket that the lookup reports as done
- **THEN** a `stale.ticket-state` finding quotes the phrase and the state

#### Scenario: A closed ticket is not asked about again
- **WHEN** a second lookup runs after a ticket was reported as closed
- **THEN** the command is not run for that ticket

#### Scenario: A scan without the request
- **WHEN** a scan runs without the ticket lookup after one that made it
- **THEN** no command is run and the finding is still reported

#### Scenario: The lookup is asked for and no command is configured
- **WHEN** the ticket lookup is requested and the machine config names no command
- **THEN** the scan is refused with a message that names the config key

### Requirement: Quoted tool options are checked against the tool
When the machine config names how to get a tool's help text, the system SHALL flag a note that quotes an option of that tool which the help text does not list. A scan run by hand SHALL run the help command and remember its text; a scheduled scan SHALL run no configured command and use the remembered text.

#### Scenario: A renamed option
- **WHEN** a note tells the reader to pass `--old-name` and the tool's help lists only `--new-name`
- **THEN** a `stale.tool-option` finding names the option

#### Scenario: An option of another tool
- **WHEN** a note quotes an option in a command that runs a tool the config does not name
- **THEN** no finding is emitted

#### Scenario: A scheduled scan
- **WHEN** a scheduled scan runs after the tool's help changed
- **THEN** the help command is not run and the findings rest on the remembered text

### Requirement: A new check is on trial until its findings were sampled
A check that has not been sampled on real notes SHALL be reported without counting: its findings SHALL carry the lowest severity, SHALL add nothing to a note's score, and SHALL NOT be shown as cautions in recall. The system SHALL list the notes a given check names, whatever their score, so that a sample can be read.

#### Scenario: A finding on trial
- **WHEN** a note has only findings of checks on trial
- **THEN** its score is what it would be without them, and recall shows no caution for them

#### Scenario: Sampling a check
- **WHEN** the reading list is asked for one check
- **THEN** every note that check names is listed, including notes with a score of zero
