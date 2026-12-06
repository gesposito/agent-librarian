## 1. Apply

- [x] 1.1 Find inbound links: markdown links to the file, wiki links to its stem or its name
- [x] 1.2 After a merge, point them at the surviving note, keeping each note's age
- [x] 1.3 After an archive, list them in the result and in the command's output
- [x] 1.4 Show inbound links for archives and merges in `pending.md`

## 2. Audit

- [x] 2.1 Read from the decision log which notes are archived and not restored, with where their content went
- [x] 2.2 `structure.link-to-archived` finding, with wording for three cases: content went elsewhere, content is in the linking note itself, no target known
- [x] 2.3 The finding disappears when the note is restored

## 3. Relink

- [x] 3.1 `relink <archived.md> <target.md> [--dry-run]`, logged
- [x] 3.2 Refuse when the first note is still in memory or the second does not exist

## 4. Evidence

- [x] 4.1 Tests: merge retargets both link forms and keeps ages; archive reports and does not edit; the finding appears and clears; relink dry run and refusal
- [x] 4.2 Docs: command reference, concepts, troubleshooting, API page, skill, method card
- [x] 4.3 Run on real notes: the notes with dead links marked, the link left by the merge moved
