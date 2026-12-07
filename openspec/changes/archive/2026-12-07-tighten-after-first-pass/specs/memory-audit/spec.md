## MODIFIED Requirements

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
