#!/usr/bin/env bun
/**
 * MCP server: five read-only tools, grouped by what the agent is trying to do, not by data source.
 * Anything that changes memory (decide, flag, apply) stays in the CLI, behind the harness's own
 * permission checks. Errors come back as text the model can act on.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import * as api from "./api.ts";
import { loadConfig } from "./config.ts";

const cfg = loadConfig();
const server = new McpServer({ name: "librarian", version: "0.1.0" });

type Result = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

const reply = (value: unknown): Result => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });

async function guard(fn: () => unknown | Promise<unknown>): Promise<Result> {
  try {
    return reply(await fn());
  } catch (e) {
    const msg = e instanceof api.NotScanned ? `${e.message} Run it in a shell: bun run ${import.meta.dir}/cli.ts scan` : (e as Error).message;
    return { content: [{ type: "text", text: msg }], isError: true };
  }
}

const project = z.string().optional().describe("Claude project key or a unique part of it, e.g. the repo name. Default: the project with the most notes.");
const pick = (p?: string) => (p ? api.defaultProject(cfg, p) : undefined);

server.registerTool(
  "recall",
  {
    description:
      "Search saved memory notes by topic. Each hit carries its age in days, a provenance grade (A = traceable origin, evidence and date; D = nothing to trace) and cautions (stale references, possible contradictions, flags). Treat a hit with cautions as a lead to verify, not as a fact. Set sessions=true to search what the user asked in past sessions instead.",
    inputSchema: z.object({ query: z.string(), project, k: z.number().int().min(1).max(30).optional(), sessions: z.boolean().optional() }),
  },
  ({ query, project: p, k, sessions }) => guard(() => (sessions ? api.recallPrompts(cfg, query, { k }) : api.recall(cfg, query, { project: pick(p), k }))),
);

server.registerTool(
  "note",
  {
    description:
      "Read one memory note with everything known about it: full text, which session wrote it and what the user had asked, the evidence it cites, findings from the last audit, warning flags, and past librarian decisions.",
    inputSchema: z.object({ ref: z.string().describe("File name, note name, or a distinctive part of either."), project }),
  },
  ({ ref, project: p }) => guard(() => api.noteInfo(cfg, ref, { project: pick(p) }) ?? `No note matches "${ref}". Try recall with a topic.`),
);

server.registerTool(
  "check_before_write",
  {
    description:
      "Call before saving a new memory note. Give the draft text; get back the existing notes it overlaps or may contradict, and advice: update the old note, link to it, or flag a contradiction. Never write a second note that disagrees with an existing one without doing this.",
    inputSchema: z.object({ draft: z.string(), project }),
  },
  ({ draft, project: p }) => guard(() => api.checkDraft(cfg, draft, { project: api.defaultProject(cfg, p) })),
);

server.registerTool(
  "find_tool",
  {
    description:
      "Which tool for this job? Search the catalog of skills, MCP servers, command-line tools, scripts and hooks on this machine by task or keyword, optionally within an intent group (observe, build-test, version-control, deploy-cloud, perf, security, docs-lookup, plan-design, comms-tracking, memory-knowledge, …). Results show how to call each tool, how often it has actually been used, and status such as unused, duplicate, diverged or error-prone.",
    inputSchema: z.object({ query: z.string().optional(), intent: z.string().optional(), kind: z.string().optional(), status: z.string().optional(), k: z.number().int().min(1).max(60).optional() }),
  },
  ({ query, intent, kind, status, k }) =>
    guard(() => api.tools(cfg, { query, intent, kind, status, k: k ?? 12 }).map((e) => ({ name: e.name, kind: e.kind, intent: e.intent, scope: e.scope, call: e.invoke, description: e.description, calls: e.usage.calls, errors: e.usage.errors, lastUsed: e.usage.last?.slice(0, 10), status: e.status }))),
);

server.registerTool(
  "library_status",
  {
    description:
      "State of the memory library: note counts by type, provenance grades, how full the injected index is, findings by check, and the top of the review queue (the notes most likely to be stale, duplicated or contradicted, with a suggested action for each). Use it to decide whether a librarian pass is due.",
    inputSchema: z.object({ project, top: z.number().int().min(0).max(50).optional() }),
  },
  ({ project: p, top }) =>
    guard(() => {
      const chosen = api.defaultProject(cfg, p);
      const s = api.status(cfg);
      const q = api.queue(cfg, { project: chosen, top: top ?? 10, minScore: 4 });
      return {
        lastScan: s.lastScan,
        // Present only when the last scan is late and session evidence is at risk.
        scanWarning: s.scan.warning,
        window: s.window,
        project: s.projects.find((x) => x.project === chosen),
        otherProjects: s.projects.filter((x) => x.project !== chosen).map((x) => ({ project: x.project, notes: x.notes })),
        queue: q.map((i) => ({ file: i.file, score: i.score, consider: i.action, type: i.type, ageDays: i.ageDays, grade: i.provenance.grade, why: i.findings.filter((f) => f.severity !== "info").map((f) => f.detail) })),
      };
    }),
);

await server.connect(new StdioServerTransport());
