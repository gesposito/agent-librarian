# knowledge-inventory Specification

## Purpose
Show where an agent's knowledge sits on a machine, by layer, with sizes, dates and retention limits, so the owner can see what exists before changing any of it.

## Requirements
### Requirement: Sources are listed by layer
The system SHALL list every place agent knowledge sits on the machine, grouped into layers: injected files, linked pages, notes, event logs, procedures and scratch. For each source it SHALL report the location, file count, size and the range of modification dates.

#### Scenario: A project with memory and transcripts
- **WHEN** `librarian sources` runs on a machine with one Claude project that has a memory folder, an index file, sub-indexes and transcripts
- **THEN** the output contains one row each for the injected index, the sub-indexes, the notes and the transcripts of that project, under their layer

#### Scenario: A layer with nothing in it
- **WHEN** a kind of source does not exist on the machine
- **THEN** it is left out of the list and no error is raised

### Requirement: Retention limits are stated next to the source they affect
The system SHALL say, next to each source the harness deletes or truncates, what the limit is.

#### Scenario: Transcripts and the injected index
- **WHEN** the inventory lists transcripts and a MEMORY.md
- **THEN** the transcripts row notes that the harness deletes them after its retention period, and the MEMORY.md row notes the size and line limit the harness loads

### Requirement: Scratch is separated from knowledge
The system SHALL list run logs and temporary folders as scratch, apart from knowledge, and SHALL NOT measure or modify their contents beyond counting top-level entries.

#### Scenario: A repo with a local scratch folder
- **WHEN** the machine config names a machine-local folder and a known repo has it, holding logs and temporary files
- **THEN** logs are listed as scratch with their count and size, and the temporary folder is listed with a count and a note that notes may cite files in it

