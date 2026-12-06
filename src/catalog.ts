import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { projectRepo, type Config, listProjects } from "./config.ts";
import { parseFrontmatter } from "./frontmatter.ts";
import type { Digest } from "./transcripts.ts";
import { HOME, isDir, listDir, sha, tildify, walk } from "./util.ts";

export type ToolKind = "skill" | "mcp-server" | "cli" | "script" | "hook" | "rule" | "instructions" | "builtin" | "agent";

export type Usage = { calls: number; errors: number; sessions: number; last?: string };

export type ToolEntry = {
  id: string;
  kind: ToolKind;
  name: string;
  /** Where it is defined: "global", "project:<repo>", "plugin", or "observed" when only usage shows it. */
  scope: string;
  description?: string;
  locations?: string[];
  intent: string;
  usage: Usage;
  status: string[];
  /** How an agent calls it. */
  invoke?: string;
  detail?: Record<string, unknown>;
};

export type UsageMap = Map<string, { calls: number; errors: number; sessions: Set<string>; last?: string }>;

export function aggregateUsage(digests: Digest[]): UsageMap {
  const out: UsageMap = new Map();
  for (const d of digests) {
    for (const [key, s] of Object.entries(d.tools)) {
      const cur = out.get(key) ?? { calls: 0, errors: 0, sessions: new Set<string>() };
      cur.calls += s.calls;
      cur.errors += s.errors;
      cur.sessions.add(d.session);
      if (!cur.last || s.last > cur.last) cur.last = s.last;
      out.set(key, cur);
    }
  }
  return out;
}

const usageOf = (usage: UsageMap, ...keys: string[]): Usage => {
  const total = { calls: 0, errors: 0, sessions: new Set<string>(), last: undefined as string | undefined };
  for (const k of keys) {
    const u = usage.get(k);
    if (!u) continue;
    total.calls += u.calls;
    total.errors += u.errors;
    for (const s of u.sessions) total.sessions.add(s);
    if (u.last && (!total.last || u.last > total.last)) total.last = u.last;
  }
  return { calls: total.calls, errors: total.errors, sessions: total.sessions.size, last: total.last };
};

const norm = (s: string): string => s.replace(/[^A-Za-z0-9]+/g, "_").toLowerCase();

function readJson(path: string): any {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

export function intentOf(cfg: Config, kind: string, name: string, text = ""): string {
  const hay = `${name} ${text}`;
  for (const rule of cfg.intents) {
    if (rule.kind && rule.kind !== kind) continue;
    try {
      if (new RegExp(rule.match, "i").test(hay)) return rule.intent;
    } catch {
      // A bad pattern in the machine config must not break the catalog.
    }
  }
  return "uncategorized";
}

type Repo = { key: string; path: string; label: string };

export function knownRepos(cfg: Config): Repo[] {
  const seen = new Map<string, Repo>();
  for (const key of listProjects(cfg)) {
    const path = projectRepo(cfg, key);
    if (!path || path === HOME || seen.has(path)) continue;
    // A project opened inside another repo's subfolder adds nothing: its skills belong to the outer repo.
    if (!existsSync(join(path, ".git")) && !isDir(join(path, ".claude")) && !isDir(join(path, ".agents"))) continue;
    seen.set(path, { key, path, label: basename(path) });
  }
  return [...seen.values()];
}

function discoverSkills(cfg: Config, repos: Repo[]) {
  const roots: Array<{ scope: string; dir: string }> = [
    { scope: "global", dir: join(cfg.claudeHome, "skills") },
    { scope: "global", dir: join(HOME, ".agents/skills") },
    { scope: "global", dir: join(HOME, ".codex/skills") },
    { scope: "global", dir: join(HOME, ".cursor/skills") },
    ...repos.flatMap((r) => [".claude/skills", ".agents/skills", ".cursor/skills", ".codex/skills"].map((d) => ({ scope: `project:${r.label}`, dir: join(r.path, d) }))),
  ];
  type Found = { name: string; description?: string; scope: string; real: string; hash: string };
  const found: Found[] = [];
  const push = (scope: string, file: string) => {
    let real: string;
    try {
      real = realpathSync(file);
    } catch {
      return;
    }
    const text = readFileSync(real, "utf8");
    const fm = parseFrontmatter(text);
    const name = typeof fm.data.name === "string" && fm.data.name ? fm.data.name : basename(join(file, ".."));
    found.push({ name, description: typeof fm.data.description === "string" ? fm.data.description : undefined, scope, real, hash: sha(text) });
  };
  for (const { scope, dir } of roots) {
    for (const child of listDir(dir)) {
      if (child.startsWith(".")) continue;
      const file = join(dir, child, "SKILL.md");
      if (existsSync(file)) push(scope, file);
    }
  }
  for (const file of walk(join(cfg.claudeHome, "plugins/cache"), 7, (n) => n === "SKILL.md")) push("plugin", file);

  const byName = new Map<string, Found[]>();
  for (const f of found) byName.set(f.name, [...(byName.get(f.name) ?? []), f]);
  return byName;
}

function discoverMcp(cfg: Config, repos: Repo[]) {
  const servers = new Map<string, { scopes: Set<string>; transport?: string; via: Set<string> }>();
  const add = (name: string, scope: string, def: any, via: string) => {
    const cur = servers.get(name) ?? { scopes: new Set<string>(), via: new Set<string>() };
    cur.scopes.add(scope);
    cur.via.add(via);
    // Record the transport only. Commands, URLs and env can hold credentials and never leave the config.
    cur.transport ??= def?.type ?? (def?.url ? "http" : def?.command ? "stdio" : undefined);
    servers.set(name, cur);
  };
  const claudeJson = readJson(join(HOME, ".claude.json"));
  for (const [name, def] of Object.entries(claudeJson?.mcpServers ?? {})) add(name, "global", def, "~/.claude.json");
  for (const [path, proj] of Object.entries<any>(claudeJson?.projects ?? {})) {
    for (const [name, def] of Object.entries(proj?.mcpServers ?? {})) add(name, `project:${basename(path)}`, def, "~/.claude.json");
  }
  for (const r of repos) {
    for (const [name, def] of Object.entries(readJson(join(r.path, ".mcp.json"))?.mcpServers ?? {})) add(name, `project:${r.label}`, def, ".mcp.json");
  }
  for (const [name, def] of Object.entries(readJson(join(HOME, ".cursor/mcp.json"))?.mcpServers ?? {})) add(name, "global", def, "~/.cursor/mcp.json");
  try {
    const toml = readFileSync(join(HOME, ".codex/config.toml"), "utf8");
    for (const m of toml.matchAll(/^\[mcp_servers\.("?)([^\]".]+)\1\]/gm)) add(m[2]!, "global", {}, "~/.codex/config.toml");
  } catch {
    // no codex config
  }
  return servers;
}

function discoverHooks(cfg: Config, repos: Repo[]) {
  const out: Array<{ scope: string; event: string; matcher?: string; name: string; source: string }> = [];
  const files = [
    { scope: "global", path: join(cfg.claudeHome, "settings.json") },
    ...repos.flatMap((r) => ["settings.json", "settings.local.json"].map((f) => ({ scope: `project:${r.label}`, path: join(r.path, ".claude", f) }))),
  ];
  for (const { scope, path } of files) {
    const hooks = readJson(path)?.hooks;
    if (!hooks || typeof hooks !== "object") continue;
    for (const [event, groups] of Object.entries<any>(hooks)) {
      for (const g of Array.isArray(groups) ? groups : []) {
        for (const h of g?.hooks ?? []) {
          const cmd = String(h?.command ?? "");
          const script = cmd.match(/[\w.\/~$"{}-]*\/([\w.-]+\.(?:sh|py|ts|js|mjs))/)?.[1] ?? cmd.split(/\s+/)[0] ?? "?";
          out.push({ scope, event, matcher: g?.matcher, name: basename(script), source: tildify(path) });
        }
      }
    }
  }
  return out;
}

export function buildCatalog(cfg: Config, usage: UsageMap): ToolEntry[] {
  const repos = knownRepos(cfg);
  const entries: ToolEntry[] = [];
  // `about` is the text an intent rule may match besides the name. It defaults to the description;
  // entries whose description is generated (subcommand lists, config notes) pass their own.
  const mk = (e: Omit<ToolEntry, "intent" | "status"> & { status?: string[]; about?: string }): ToolEntry => {
    const { about, ...rest } = e;
    const entry: ToolEntry = { status: [], ...rest, intent: intentOf(cfg, e.kind, e.name.replace(/^claude_ai_/, ""), about ?? e.description) };
    entries.push(entry);
    return entry;
  };

  // --- skills ---
  for (const [name, found] of discoverSkills(cfg, repos)) {
    const reals = [...new Set(found.map((f) => f.real))];
    const hashes = new Set(found.map((f) => f.hash));
    const scopes = [...new Set(found.map((f) => f.scope))].sort();
    const status: string[] = [];
    // The same name in two repos is two skills. A problem is two copies that one session can both
    // see: inside one scope, or a project copy shadowing a global one.
    const visibleTogether = (a: string, b: string) => a === b || a === "global" || b === "global";
    let copies = false;
    let differ = false;
    for (let i = 0; i < found.length; i++) {
      for (let j = i + 1; j < found.length; j++) {
        const [a, b] = [found[i]!, found[j]!];
        if (a.real === b.real || !visibleTogether(a.scope, b.scope)) continue;
        if (a.hash === b.hash) copies = true;
        else differ = true;
      }
    }
    if (differ) status.push("diverged");
    else if (copies) status.push("duplicate");
    if (scopes.filter((x) => x.startsWith("project:")).length > 1 && hashes.size > 1) status.push("differs-across-repos");
    mk({
      id: `skill:${name}`,
      kind: "skill",
      name,
      scope: scopes.join(" + "),
      description: found.find((f) => f.description)?.description,
      locations: reals.map(tildify),
      // A plugin's skill is called as "plugin:skill"; count that under the skill's own name too.
      usage: usageOf(usage, ...new Set([`skill:${name}`, ...[...usage.keys()].filter((k) => k.startsWith("skill:") && k.endsWith(`:${name}`))])),
      status,
      invoke: `/${name} or the Skill tool`,
      detail: { copies: reals.length, versions: hashes.size },
    });
  }

  // --- MCP servers: configured ones, then those only seen in use (connectors, plugins) ---
  const configured = discoverMcp(cfg, repos);
  const usedServers = new Map<string, string[]>();
  for (const key of usage.keys()) {
    const m = key.match(/^mcp:([^/]+)(?:\/(.+))?$/);
    if (!m) continue;
    const list = usedServers.get(m[1]!) ?? [];
    if (m[2]) list.push(m[2]);
    usedServers.set(m[1]!, list);
  }
  const matchedUsage = new Set<string>();
  const mcpDetail = (server: string) => ({
    toolsUsed: (usedServers.get(server) ?? [])
      .map((t) => ({ tool: t, calls: usage.get(`mcp:${server}/${t}`)?.calls ?? 0 }))
      .sort((a, b) => b.calls - a.calls)
      .slice(0, 12),
  });
  for (const [name, def] of configured) {
    const used = [...usedServers.keys()].find((u) => norm(u) === norm(name));
    if (used) matchedUsage.add(used);
    mk({
      id: `mcp:${name}`,
      kind: "mcp-server",
      name,
      scope: [...def.scopes].sort().join(" + "),
      description: `MCP server (${def.transport ?? "unknown transport"}), configured in ${[...def.via].join(", ")}`,
      usage: used ? usageOf(usage, `mcp:${used}`) : { calls: 0, errors: 0, sessions: 0 },
      invoke: `tools named mcp__${used ?? norm(name)}__*`,
      detail: used ? mcpDetail(used) : undefined,
      about: used ? (usedServers.get(used) ?? []).join(" ") : "",
    });
  }
  for (const server of usedServers.keys()) {
    if (matchedUsage.has(server)) continue;
    mk({
      id: `mcp:${server}`,
      kind: "mcp-server",
      name: server,
      scope: "observed",
      description: "MCP server seen in transcripts but in no local config file: an account connector or a plugin",
      usage: usageOf(usage, `mcp:${server}`),
      invoke: `tools named mcp__${server}__*`,
      detail: mcpDetail(server),
      about: (usedServers.get(server) ?? []).join(" "),
    });
  }

  // --- command-line tools, from use ---
  const subs = new Map<string, Array<{ sub: string; calls: number; errors: number }>>();
  for (const [key, u] of usage) {
    const m = key.match(/^cli:(\S+) (.+)$/);
    if (m) subs.set(m[1]!, [...(subs.get(m[1]!) ?? []), { sub: m[2]!, calls: u.calls, errors: u.errors }]);
  }
  const scriptNames = new Map<string, { scope: string; path: string }>();
  for (const dir of cfg.scriptDirs) {
    for (const name of listDir(dir.path)) {
      if (name.startsWith(".") || name.startsWith("__")) continue;
      scriptNames.set(name, { scope: dir.scope, path: join(dir.path, name) });
    }
  }
  for (const [key, u] of usage) {
    const m = key.match(/^cli:(\S+)$/);
    // One-off commands and inline helper names are noise: keep what recurs across sessions.
    if (!m || m[1]!.length < 2 || u.calls < 10 || u.sessions.size < 3 || scriptNames.has(m[1]!)) continue;
    const top = (subs.get(m[1]!) ?? []).sort((a, b) => b.calls - a.calls).slice(0, 10);
    mk({
      id: `cli:${m[1]}`,
      kind: "cli",
      name: m[1]!,
      scope: "observed",
      description: top.length ? `subcommands used: ${top.map((s) => `${s.sub} (${s.calls})`).join(", ")}` : undefined,
      usage: usageOf(usage, key),
      invoke: `${m[1]} … in the shell`,
      detail: { subcommands: top },
      about: "",
    });
  }

  // --- local scripts ---
  for (const [name, s] of scriptNames) {
    let bytes = 0;
    try {
      const st = statSync(s.path);
      bytes = st.isDirectory() ? 0 : st.size;
    } catch {
      continue;
    }
    mk({ id: `script:${name}`, kind: "script", name, scope: s.scope, locations: [tildify(s.path)], usage: usageOf(usage, `cli:${name}`), invoke: tildify(s.path), detail: { bytes, directory: isDir(s.path) } });
  }

  // --- hooks, rules, instruction files ---
  for (const h of discoverHooks(cfg, repos)) {
    mk({ id: `hook:${h.event}:${h.name}@${h.scope}`, kind: "hook", name: h.name, scope: h.scope, description: `${h.event}${h.matcher ? ` on ${h.matcher}` : ""} hook, set in ${h.source}`, usage: { calls: 0, errors: 0, sessions: 0 }, invoke: "runs by itself", about: h.name });
  }
  const ruleDirs = [{ scope: "global", dir: join(cfg.claudeHome, "rules") }, ...repos.map((r) => ({ scope: `project:${r.label}`, dir: join(r.path, ".claude/rules") }))];
  for (const { scope, dir } of ruleDirs) {
    for (const f of listDir(dir).filter((n) => n.endsWith(".md"))) {
      const text = readFileSync(join(dir, f), "utf8");
      const fm = parseFrontmatter(text);
      const first = fm.body.split("\n").find((l) => l.trim())?.replace(/^#+\s*/, "").slice(0, 160);
      mk({ id: `rule:${f}@${scope}`, kind: "rule", name: f.replace(/\.md$/, ""), scope, description: fm.data.description ?? first, locations: [tildify(join(dir, f))], usage: { calls: 0, errors: 0, sessions: 0 }, invoke: "loaded by the harness", detail: { bytes: text.length, paths: fm.data.paths } });
    }
  }
  const instructionFiles = [
    { scope: "global", path: join(cfg.claudeHome, "CLAUDE.md") },
    { scope: "global", path: join(HOME, ".codex/AGENTS.md") },
    { scope: "global", path: join(HOME, ".config/opencode/AGENTS.md") },
    ...repos.flatMap((r) => ["CLAUDE.md", "AGENTS.md"].map((f) => ({ scope: `project:${r.label}`, path: join(r.path, f) }))),
  ];
  for (const { scope, path } of instructionFiles) {
    if (!existsSync(path)) continue;
    const text = readFileSync(path, "utf8");
    mk({ id: `instructions:${tildify(path)}`, kind: "instructions", name: basename(path), scope, description: `${text.length} bytes, ${text.split("\n").length} lines, loaded into every session in scope`, locations: [tildify(path)], usage: { calls: 0, errors: 0, sessions: 0 }, invoke: "loaded by the harness", detail: { bytes: text.length } });
  }

  // --- built-in tools and subagent types, from use ---
  for (const [key, u] of usage) {
    const tool = key.match(/^tool:(.+)$/)?.[1];
    if (tool) mk({ id: key, kind: "builtin", name: tool, scope: "harness", usage: usageOf(usage, key), invoke: `the ${tool} tool` });
    const agent = key.match(/^agent:(.+)$/)?.[1];
    if (agent && u.calls) mk({ id: key, kind: "agent", name: agent, scope: "observed", description: "subagent type", usage: usageOf(usage, key), invoke: `Agent tool with subagent_type "${agent}"` });
  }

  // --- status that needs the whole list ---
  for (const kind of ["skill", "cli", "mcp-server"] as const) {
    const ranked = entries.filter((e) => e.kind === kind && e.usage.calls >= 20).sort((a, b) => b.usage.calls - a.usage.calls);
    for (const e of ranked.slice(0, Math.max(1, Math.ceil(ranked.length / 10)))) e.status.push("hot");
  }
  for (const e of entries) {
    if (["skill", "mcp-server", "script"].includes(e.kind) && e.usage.calls === 0) e.status.push("unused");
    if (e.usage.calls >= 10 && e.usage.errors / e.usage.calls >= 0.2) e.status.push("error-prone");
  }
  return entries.sort((a, b) => a.intent.localeCompare(b.intent) || b.usage.calls - a.usage.calls || a.name.localeCompare(b.name));
}

export type CatalogSummary = {
  total: number;
  byKind: Record<string, number>;
  byIntent: Record<string, number>;
  recommendations: string[];
};

export function summarizeCatalog(entries: ToolEntry[], window: { from?: string; to?: string; sessions: number }): CatalogSummary {
  const count = (key: (e: ToolEntry) => string) => entries.reduce<Record<string, number>>((acc, e) => ((acc[key(e)] = (acc[key(e)] ?? 0) + 1), acc), {});
  const skills = entries.filter((e) => e.kind === "skill");
  const servers = entries.filter((e) => e.kind === "mcp-server");
  const has = (e: ToolEntry, s: string) => e.status.includes(s);
  const names = (xs: ToolEntry[], n = 12) => xs.slice(0, n).map((e) => e.name).join(", ") + (xs.length > n ? `, and ${xs.length - n} more` : "");
  const rec: string[] = [];
  const span = window.from && window.to ? `${window.from.slice(0, 10)} to ${window.to.slice(0, 10)}, ${window.sessions} sessions` : "no sessions scanned";

  const mine = (e: ToolEntry) => e.scope !== "plugin";
  const diverged = skills.filter((e) => has(e, "diverged"));
  if (diverged.length) rec.push(`${diverged.length} skill(s) have copies with different content that one session can see at once, so which one runs depends on load order: ${names(diverged)}. Keep one copy and link the others to it.`);
  const duplicate = skills.filter((e) => has(e, "duplicate"));
  if (duplicate.length) rec.push(`${duplicate.length} skill(s) are identical copies in several places: ${names(duplicate)}. Replace the copies with links so they cannot drift.`);
  const acrossRepos = skills.filter((e) => has(e, "differs-across-repos"));
  if (acrossRepos.length) rec.push(`${acrossRepos.length} skill(s) exist in more than one repo with different content: ${names(acrossRepos)}. That is fine if each repo needs its own; if they are meant to be the same, one of them is behind.`);
  const unusedSkills = skills.filter((e) => has(e, "unused") && mine(e));
  const usedSkills = skills.filter((e) => !has(e, "unused"));
  if (unusedSkills.length) rec.push(`${unusedSkills.length} of ${skills.filter(mine).length} skills you own were never loaded in the window (${span}): ${names(unusedSkills, 40)}. Either the task never came up or the description does not trigger: check each before deleting.`);
  const pluginUnused = skills.filter((e) => has(e, "unused") && !mine(e));
  if (pluginUnused.length) rec.push(`${pluginUnused.length} plugin-provided skill(s) were never loaded: ${names(pluginUnused)}. If the plugin is only there for its other features, nothing to do.`);
  const unusedServers = servers.filter((e) => has(e, "unused"));
  if (unusedServers.length) rec.push(`${unusedServers.length} configured MCP server(s) were never called in the window: ${names(unusedServers)}. Each one still costs a connection and tool definitions.`);
  const errorProne = entries.filter((e) => has(e, "error-prone")).sort((a, b) => b.usage.errors - a.usage.errors);
  if (errorProne.length) rec.push(`High error rate (20% or more of calls fail): ${errorProne.slice(0, 10).map((e) => `${e.name} ${e.usage.errors}/${e.usage.calls}`).join(", ")}. A failing call that repeats is a missing instruction: put the fix in the tool's own error text or in a skill.`);
  const mentioned = (cli: string) => usedSkills.concat(unusedSkills).some((s) => new RegExp(`(?:^|[^a-z0-9])${cli.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[^a-z0-9]|$)`, "i").test(`${s.name} ${s.description ?? ""}`));
  const uncovered = entries
    .filter((e) => e.kind === "cli" && e.intent !== "shell-utility" && e.usage.calls >= 100 && !mentioned(e.name))
    .sort((a, b) => b.usage.calls - a.usage.calls)
    .slice(0, 12);
  if (uncovered.length) rec.push(`Heavily used command-line tools that no skill mentions: ${uncovered.map((e) => `${e.name} (${e.usage.calls})`).join(", ")}. Where their use follows a routine, write the routine down once as a skill or a script.`);
  const bash = entries.find((e) => e.id === "tool:Bash")?.usage.calls ?? 0;
  const read = entries.find((e) => e.id === "tool:Read")?.usage.calls ?? 0;
  const shellReads = ["head", "cat", "sed", "tail"].reduce((n, c) => n + (entries.find((e) => e.id === `cli:${c}`)?.usage.calls ?? 0), 0);
  if (bash > 5 * Math.max(1, read) && shellReads > read) rec.push(`The shell does most of the reading: ${bash} shell calls against ${read} calls to the file-read tool, and head, cat, sed and tail appear ${shellReads} times in those shell calls. Shell pipelines compose several steps in one call, which is the pattern the code-as-action research favours; the cost is that their output is not tracked as file reads by the harness.`);
  const uncategorized = entries.filter((e) => e.intent === "uncategorized");
  if (uncategorized.length) rec.push(`${uncategorized.length} tool(s) match no intent rule: ${names(uncategorized, 25)}. Add a rule to the machine config so "which tool for X" can reach them.`);
  return { total: entries.length, byKind: count((e) => e.kind), byIntent: count((e) => e.intent), recommendations: rec };
}
