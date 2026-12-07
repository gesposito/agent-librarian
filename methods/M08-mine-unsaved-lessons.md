# M08. Mine lessons the user gave that nobody wrote down

**Problem.** The most valuable memory is a correction from the user: "no, never do X", "from now on always Y". Sessions often comply for the moment and write nothing, so the next session repeats the mistake.

**Method.**
1. Classify each user prompt with two cheap marks: a correction (it opens with a refusal or names a mistake) and a standing rule (it says "always", "never", "from now on" and similar).
2. For each marked prompt, look at the session digest: was a memory file written in that session after the prompt?
3. List the prompts with no write after them, standing rules first, newest first.
4. A reader takes the list, opens each in its session context, and proposes a note for the ones that still hold. [M13](M13-reflect-on-what-sessions-left-unsaved.md) is that step.

**Commands.** `librarian unsaved --days 60` · `librarian reflect --days 60` (the same candidates with the prompts around them) · `librarian recall "<words>" --sessions`

**Source.** [AM] the pass after the session "can fill in gaps a session leaves behind". [OYI] "If you have to ask for something twice, you failed."

**First use.** The command produced a short list of candidates, standing rules and corrections both. Nobody has read them yet; the reflection pass ([M13](M13-reflect-on-what-sessions-left-unsaved.md)) is how they get read.

**Pitfalls.**
- Keyword classification is crude and over-collects. It is a reading list, not a set of notes.
- "No write after the prompt" misses a lesson saved in a later session. Run the draft check ([M07](M07-write-time-check.md)) before writing each one; `librarian propose` runs it on every proposal.

**Code.** `src/transcripts.ts` (`classifyPrompt`), `src/api.ts` (`unsavedLessons`)
