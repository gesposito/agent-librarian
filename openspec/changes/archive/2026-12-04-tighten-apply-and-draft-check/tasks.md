## 1. Apply

- [x] 1.1 Skip a note whose modification time is later than its verdict; log the skip so the verdict does not stay pending
- [x] 1.2 Test with a note edited after the decision

## 2. Description

- [x] 2.1 `description` on a decision, from `--description` and from a verdict file
- [x] 2.2 Replace a one-line `description:` in the frontmatter on distill; leave block scalars and missing descriptions alone
- [x] 2.3 Show the new description in `pending.md`
- [x] 2.4 Tests, including a description containing `$` and quotes

## 3. Draft check

- [x] 3.1 Drop word matches below 0.7 once a note sharing references or ranking first is found
- [x] 3.2 Existing draft-check tests still pass

## 4. Docs

- [x] 4.1 Command reference, skill and method card updated
