# M12. Bootstrap a new machine

**Problem.** The kit has to work on a machine it has never seen, without carrying anything private from the last one.

**What travels and what stays.** The kit folder is code, specs, method cards and a synthetic test fixture. Everything derived from a machine is written outside it: data in `~/.local/share/agent-librarian`, settings in `~/.config/agent-librarian/config.json`.

**Steps.** `docs/getting-started.md` walks a new user through the same ground in more words; this card is the short form.
1. Install Bun, then in the kit folder: `bun install` and `bun test`.
2. `bun bin/install.ts --dry-run`, then without the flag. It links the skill and a `librarian` command and writes an empty machine config. It prints the command to register the MCP server and does not run it.
3. `librarian doctor`. Read the retention line: it says how often a scan must run.
4. `librarian sources` to see what this machine holds ([M01](M01-inventory-by-layer.md)).
5. `librarian scan --gh` (leave out `--gh` to stay offline), then `librarian audit`. Open `audit.md` and `CATALOG.md` in the report folder.
6. `librarian schedule`, and install the entry it prints, so the scan no longer depends on anyone remembering it ([M02](M02-digest-transcripts-before-they-expire.md)).
7. Tune the machine config:
   - `scriptDirs`: folders of in-house scripts to list in the catalog;
   - `localDirs`: the folder inside your repos where you keep machine-local files, if you have one;
   - `intents`: rules that put in-house tool names into intent groups (`librarian tools --intent uncategorized` shows what needs one);
   - `projects`: a repo path for any project `doctor` could not resolve;
   - `staleDays`: review ages, if the defaults do not fit.
8. Validate the checks on this machine's notes before trusting the queue ([M11](M11-validate-a-check-before-trusting-it.md)). Notes written by other habits will trip other false alarms.
9. Run a first reading pass on a dozen notes ([M06](M06-librarian-pass.md)). Apply nothing until the owner has read `pending.md`.
10. The numbers of each run are in its dated report folder (`audit.json`). If you keep a run log, keep it in the data folder too: counts describe one machine and stay out of the kit.

**Environment overrides.** `AGENT_LIBRARIAN_DATA`, `AGENT_LIBRARIAN_CONFIG`, `AGENT_LIBRARIAN_CLAUDE_HOME`, and `AGENT_LIBRARIAN_HOME` (used by the tests to stay out of the real home folder).

**Working on the kit itself.** Changes are proposed with OpenSpec: `openspec list`, `openspec validate --all --strict --no-interactive`, specs in `openspec/specs/`, open work in `openspec/changes/`.

**Source.** [OYI] "keep your brain and your skills in a repo you control from day one".

**Pitfalls.**
- Before sharing the kit, search it for anything machine-specific: names, paths, in-house tool names, folder conventions and counts. None of them belongs here.
- The first scan reads every transcript. Later scans are incremental.
