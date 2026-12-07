import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { knownRepos } from "./catalog.ts";
import { listProjects, memoryDir, projectsDir, type Config } from "./config.ts";
import { otherStores } from "./stores.ts";
import { HOME, isDir, listDir, tildify } from "./util.ts";

/**
 * Where knowledge sits, by layer. The first four follow the hierarchy in Anthropic's "The components of
 * agent memory": an event log at the bottom, notes above it, pages built from them above those (the
 * article says "memory representations such as wikis"), and a small set of files injected into every
 * session at the top. Procedures and scratch are added here.
 */
export type Layer = "event-log" | "notes" | "pages" | "injected" | "procedures" | "scratch";

export type Source = { layer: Layer; what: string; where: string; files: number; bytes: number; from?: string; to?: string; note?: string };

function measure(dir: string, match: (name: string) => boolean, maxDepth = 0): { files: number; bytes: number; from?: string; to?: string } {
  let files = 0;
  let bytes = 0;
  let min = Infinity;
  let max = 0;
  const stack: Array<[string, number]> = [[dir, 0]];
  while (stack.length) {
    const [d, depth] = stack.pop()!;
    for (const name of listDir(d)) {
      const p = join(d, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (depth < maxDepth) stack.push([p, depth + 1]);
      } else if (match(name)) {
        files++;
        bytes += st.size;
        min = Math.min(min, st.mtimeMs);
        max = Math.max(max, st.mtimeMs);
      }
    }
  }
  return { files, bytes, from: files ? new Date(min).toISOString().slice(0, 10) : undefined, to: files ? new Date(max).toISOString().slice(0, 10) : undefined };
}

const one = (path: string): { files: number; bytes: number; to?: string } | undefined => {
  try {
    const st = statSync(path);
    return { files: 1, bytes: st.size, to: st.mtime.toISOString().slice(0, 10) };
  } catch {
    return undefined;
  }
};

export function inventory(cfg: Config): Source[] {
  const out: Source[] = [];
  const add = (layer: Layer, what: string, where: string, m: { files: number; bytes: number; from?: string; to?: string } | undefined, note?: string) => {
    if (m && m.files) out.push({ layer, what, where: tildify(where), ...m, note });
  };

  for (const project of listProjects(cfg)) {
    const dir = join(projectsDir(cfg), project);
    add("event-log", `transcripts: ${project}`, dir, measure(dir, (n) => n.endsWith(".jsonl")), "deleted by the harness after its retention period (30 days unless cleanupPeriodDays is set)");
    const sub = measure(dir, (n) => n.endsWith(".jsonl") && n.startsWith("agent-"), 4);
    if (sub.files) add("event-log", `subagent transcripts: ${project}`, dir, sub);
    const mem = memoryDir(cfg, project);
    if (isDir(mem)) {
      add("notes", `memory notes: ${project}`, mem, measure(mem, (n) => n.endsWith(".md") && n !== "MEMORY.md" && !/^index[_-]/i.test(n)));
      add("pages", `sub-indexes: ${project}`, mem, measure(mem, (n) => /^index[_-].*\.md$/i.test(n)));
      add("injected", `MEMORY.md: ${project}`, join(mem, "MEMORY.md"), one(join(mem, "MEMORY.md")), "only the first 200 lines or 25 KB are loaded");
    }
  }
  add("event-log", "prompt history (every prompt, all projects)", join(cfg.claudeHome, "history.jsonl"), one(join(cfg.claudeHome, "history.jsonl")), "outlives transcripts: the long record of what was asked and when");
  add("event-log", "Codex prompt history", join(HOME, ".codex/history.jsonl"), one(join(HOME, ".codex/history.jsonl")));
  // Another harness's memory: read where the format is known, and said to be unread where it is not.
  for (const s of otherStores()) {
    add("notes", s.label, s.path, one(s.path), s.read ? `read by \`scan\`, read-only: ${s.notes.length} memories, searched by \`recall\` and marked "${s.store}"` : `not read: ${s.why ?? "format not recognised"}`);
  }
  add("pages", "saved plans", join(cfg.claudeHome, "plans"), measure(join(cfg.claudeHome, "plans"), () => true, 3));

  add("injected", "global instructions (Claude)", join(cfg.claudeHome, "CLAUDE.md"), one(join(cfg.claudeHome, "CLAUDE.md")));
  add("injected", "global rules (Claude)", join(cfg.claudeHome, "rules"), measure(join(cfg.claudeHome, "rules"), (n) => n.endsWith(".md")));
  add("injected", "global instructions (Codex)", join(HOME, ".codex/AGENTS.md"), one(join(HOME, ".codex/AGENTS.md")));
  add("injected", "global instructions (opencode)", join(HOME, ".config/opencode/AGENTS.md"), one(join(HOME, ".config/opencode/AGENTS.md")));
  add("procedures", "global skills", join(HOME, ".agents/skills"), measure(join(HOME, ".agents/skills"), (n) => n === "SKILL.md", 1));

  for (const repo of knownRepos(cfg)) {
    for (const f of ["CLAUDE.md", "AGENTS.md"]) add("injected", `${f}: ${repo.label}`, join(repo.path, f), one(join(repo.path, f)));
    add("injected", `rules: ${repo.label}`, join(repo.path, ".claude/rules"), measure(join(repo.path, ".claude/rules"), (n) => n.endsWith(".md")));
    add("procedures", `skills: ${repo.label}`, join(repo.path, ".claude/skills"), measure(join(repo.path, ".claude/skills"), (n) => n === "SKILL.md", 1));
    // A folder of machine-local files inside the repo, kept out of git. No convention is common enough to
    // guess, so the machine config names it.
    for (const dir of cfg.localDirs) {
      const local = join(repo.path, dir);
      if (!existsSync(local)) continue;
      add("pages", `local docs: ${repo.label}`, join(local, "docs"), measure(join(local, "docs"), (n) => /\.(md|txt|sql)$/.test(n), 3));
      add("procedures", `local scripts: ${repo.label}`, join(local, "bin"), measure(join(local, "bin"), (n) => !n.startsWith(".")));
      add("scratch", `logs: ${repo.label}`, local, measure(local, (n) => n.endsWith(".log")), "run output, not knowledge: safe to clear once the work it belongs to has landed");
      const tmp = join(local, "tmp");
      if (isDir(tmp)) out.push({ layer: "scratch", what: `temp files: ${repo.label}`, where: tildify(tmp), files: listDir(tmp).length, bytes: -1, note: "top-level entries counted, size not measured (use du); notes cite files here as evidence, so check before clearing" });
    }
  }
  const order: Layer[] = ["injected", "pages", "notes", "event-log", "procedures", "scratch"];
  return out.sort((a, b) => order.indexOf(a.layer) - order.indexOf(b.layer) || b.bytes - a.bytes);
}
