import { basename } from "node:path";

export type ToolStat = { calls: number; errors: number; last: string };

export type PromptRec = {
  ts: string;
  /** First characters of what the user typed. Kept short: enough to recognise the ask. */
  text: string;
  /** The user is correcting the agent. */
  correction: boolean;
  /** The user states something meant to hold beyond this task ("from now on", "remember"). */
  durable: boolean;
};

export type MemoryWrite = { memProject: string; file: string; ts: string; op: string };

/** What survives of one transcript file after the harness deletes it. */
export type Digest = {
  session: string;
  /** Set for a subagent transcript: the agent id from its filename. */
  agent?: string;
  firstTs?: string;
  lastTs?: string;
  title?: string;
  cwd?: string;
  tools: Record<string, ToolStat>;
  prompts: PromptRec[];
  memoryWrites: MemoryWrite[];
};

const CORRECTION =
  /^(?:no[,.!\s]|nope\b|don'?t\b|do not\b|stop\b|wait\b|actually\b|instead\b|that'?s (?:wrong|not)\b|this is (?:wrong|not)\b|you (?:should|shouldn'?t|forgot|missed|didn'?t)\b|why (?:did|are|do) you\b|i (?:said|told you|asked)\b|not what i\b|wrong\b|revert\b|undo\b)/i;
const DURABLE = /\b(?:remember (?:that|this|to)|from now on|going forward|next time|in (?:the )?future|always\b|never\b|as a rule|every time)\b/i;

const SHELL_WORDS = new Set(
  "cd echo printf for do done if then elif else fi while until case esac in function export set unset true false test local return exit source eval read shift wait trap alias declare typeset let break continue pushd popd".split(
    " ",
  ),
);
const WRAPPERS = new Set(["sudo", "time", "env", "command", "exec", "nohup", "xargs", "nice", "caffeinate"]);
/** Filters and viewers: their second word is an argument, not a subcommand. */
const NO_SUBCOMMAND = new Set(
  "grep rg cat head tail sed awk ls find wc sort uniq jq cut tr tee xargs python python3 node bun sh bash zsh rm cp mv mkdir touch chmod curl diff stat du df ps kill lsof open file which printf basename dirname realpath date sleep tar unzip zip sqlite3 perl ruby".split(
    " ",
  ),
);

/** Head words (and one subcommand) of each command in a shell line. Arguments are dropped: they can hold secrets. */
export function cliHeads(command: string): string[] {
  const out = new Set<string>();
  const noHeredoc = command.replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2\b/g, " ");
  const noQuoted = noHeredoc.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""');
  for (const segment of noQuoted.split(/&&|\|\||[;|\n]|\$\(|`/)) {
    const words = segment.trim().replace(/^[({]\s*/, "").split(/\s+/).filter(Boolean);
    let i = 0;
    while (i < words.length && (/^[A-Za-z_]\w*=/.test(words[i]!) || WRAPPERS.has(words[i]!))) i++;
    if (words[i] === "timeout" && /^\d/.test(words[i + 1] ?? "")) i += 2;
    const first = words[i];
    if (!first || !/^[\w.\/~-]+$/.test(first)) continue;
    const head = basename(first);
    if (!/^[A-Za-z][\w.-]*$/.test(head) || SHELL_WORDS.has(head)) continue;
    out.add(head);
    const sub = words[i + 1];
    if (sub && !NO_SUBCOMMAND.has(head) && /^[a-z][a-z0-9:-]{1,30}$/.test(sub)) out.add(`${head} ${sub}`);
  }
  return [...out];
}

/** Catalog keys a single tool call counts toward. */
export function toolKeys(name: string, input: any): string[] {
  if (name === "Bash") return ["tool:Bash", ...cliHeads(String(input?.command ?? "")).map((h) => `cli:${h}`)];
  if (name === "Skill") return ["tool:Skill", `skill:${String(input?.skill ?? input?.name ?? "?").replace(/^\//, "")}`];
  if (name === "Agent" || name === "Task") return [`tool:${name}`, `agent:${input?.subagent_type ?? "default"}`];
  if (name.startsWith("mcp__")) {
    const [, server, ...rest] = name.split("__");
    return [`mcp:${server}`, `mcp:${server}/${rest.join("__")}`];
  }
  if (name === "Read") {
    const m = String(input?.file_path ?? "").match(/\/skills\/([^/]+)\/SKILL\.md$/);
    if (m) return ["tool:Read", `skill:${m[1]}`];
  }
  return [`tool:${name}`];
}

const MEMORY_PATH = /\/projects\/([^/]+)\/memory\/([^/]+\.md)$/;

async function* readLines(path: string): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buf = "";
  let from = 0;
  for await (const chunk of Bun.file(path).stream()) {
    buf += decoder.decode(chunk, { stream: true });
    let nl: number;
    let start = 0;
    while ((nl = buf.indexOf("\n", Math.max(start, from))) >= 0) {
      yield buf.slice(start, nl);
      start = nl + 1;
      from = start;
    }
    buf = buf.slice(start);
    // The rest has no newline: the next search can skip it.
    from = buf.length;
  }
  buf += decoder.decode();
  if (buf.trim()) yield buf;
}

function promptText(content: unknown): string | undefined {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  if (content.some((b) => b?.type === "tool_result")) return undefined;
  const text = content.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
  return text || undefined;
}

/**
 * Reduce a transcript to the facts the ledger needs. Only lines that can matter are parsed: transcripts
 * also carry request copies that repeat every message, and those are skipped by type after parsing.
 */
export async function digestTranscript(path: string, session: string, agent?: string): Promise<Digest> {
  const d: Digest = { session, agent, tools: {}, prompts: [], memoryWrites: [] };
  const pending = new Map<string, string[]>();
  const bump = (key: string, ts: string, error = false) => {
    const s = (d.tools[key] ??= { calls: 0, errors: 0, last: ts });
    if (error) s.errors++;
    else s.calls++;
    if (ts > s.last) s.last = ts;
  };

  for await (const line of readLines(path)) {
    const isTitle = line.includes('"aiTitle"') || line.includes('"customTitle"');
    if (!isTitle && !line.includes('"type":"assistant"') && !line.includes('"type":"user"')) continue;
    let o: any;
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    if (o.type === "ai-title" && o.aiTitle) d.title ??= String(o.aiTitle).slice(0, 160);
    if (o.type === "custom-title" && o.customTitle) d.title = String(o.customTitle).slice(0, 160);
    if (o.type !== "assistant" && o.type !== "user") continue;
    const ts: string | undefined = o.timestamp;
    if (!ts) continue;
    if (!d.firstTs || ts < d.firstTs) d.firstTs = ts;
    if (!d.lastTs || ts > d.lastTs) d.lastTs = ts;
    if (!agent && !o.isSidechain && o.cwd) d.cwd ??= o.cwd;
    const content = o.message?.content;

    if (o.type === "assistant" && Array.isArray(content)) {
      for (const b of content) {
        if (b?.type !== "tool_use" || typeof b.name !== "string") continue;
        const keys = toolKeys(b.name, b.input);
        for (const k of keys) bump(k, ts);
        if (b.id) pending.set(b.id, keys);
        const fp = b.input?.file_path;
        if (typeof fp === "string" && /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(b.name)) {
          const m = fp.match(MEMORY_PATH);
          if (m) d.memoryWrites.push({ memProject: m[1]!, file: m[2]!, ts, op: b.name });
        }
      }
    } else if (o.type === "user") {
      if (Array.isArray(content)) {
        for (const b of content) {
          if (b?.type === "tool_result" && b.is_error && pending.has(b.tool_use_id)) {
            for (const k of pending.get(b.tool_use_id)!) bump(k, ts, true);
          }
        }
      }
      const text = !agent && !o.isSidechain && !o.isMeta ? promptText(content)?.trim() : undefined;
      // Harness-injected turns (reminders, command echoes, hand-backs) start with a tag.
      if (text && !text.startsWith("<") && !text.startsWith("[")) {
        d.prompts.push({ ts, text: text.slice(0, 400), correction: CORRECTION.test(text), durable: DURABLE.test(text) });
      }
    }
  }
  return d;
}

export const classifyPrompt = (text: string): { correction: boolean; durable: boolean } => ({
  correction: CORRECTION.test(text.trim()),
  durable: DURABLE.test(text),
});
