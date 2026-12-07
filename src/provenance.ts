import { lastTouched, type Note } from "./memory.ts";
import { isoDay } from "./util.ts";

export type WriteRec = { session: string; agent?: string; ts: string; op: string };
export type PromptRow = { session: string; project_path: string; ts: string; text: string };

export type Provenance = {
  /** Which session first wrote the note, and how we know. */
  origin?: { session: string; source: "frontmatter" | "transcript" | "history"; confidence: "recorded" | "inferred" };
  sessionTitle?: string;
  /** What the user had asked just before the note was written. */
  trigger?: { ts: string; text: string };
  /** Every write to the note that a transcript still shows. */
  writes: WriteRec[];
  evidence: { prs: number; tickets: number; commits: number; paths: number; urls: number; dates: number; why: boolean };
  /** The latest absolute date the note itself states, capped at today; else the day it was last touched. */
  lastDated: string;
  /** A: origin, evidence and a date. B: two of them. C: one. D: none: a claim nobody can trace. */
  grade: "A" | "B" | "C" | "D";
};

export type ProvenanceSources = {
  /** file -> writes seen in transcripts, oldest first. */
  writes: Map<string, WriteRec[]>;
  sessionTitles: Map<string, string>;
  /** Prompts of one session, oldest first. */
  promptsBySession: (session: string) => PromptRow[];
  /** The last prompt in this project's folder at or before `ts`, within `hours`. */
  promptBefore: (ts: string, hours: number) => PromptRow | undefined;
  /** file -> the prompt a note came from, for a note written by accepting a proposal. */
  accepted?: Map<string, { ts: string; text: string }>;
};

export function buildProvenance(n: Note, src: ProvenanceSources, now: Date): Provenance {
  const writes = src.writes.get(n.file) ?? [];
  let origin: Provenance["origin"];
  if (n.originSessionId) origin = { session: n.originSessionId, source: "frontmatter", confidence: "recorded" };
  else if (writes.length) origin = { session: writes[0]!.session, source: "transcript", confidence: "recorded" };
  else {
    const near = src.promptBefore(n.birthtime, 6);
    if (near) origin = { session: near.session, source: "history", confidence: "inferred" };
  }

  // A proposal is accepted long after its session, and the session may have gone on since: the write says
  // nothing about what was asked. The decision log holds the prompt the proposal came from.
  let trigger: Provenance["trigger"] = src.accepted?.get(n.file);
  if (origin && !trigger) {
    const prompts = src.promptsBySession(origin.session);
    const anchor = writes[0]?.ts ?? n.birthtime;
    const before = prompts.filter((p) => p.ts <= anchor);
    // Slash commands say nothing about why a note exists; take the last real ask.
    const ask = [...before].reverse().find((p) => !p.text.startsWith("/")) ?? before[before.length - 1];
    if (ask) trigger = { ts: ask.ts, text: ask.text.slice(0, 240) };
  }

  const today = isoDay(now);
  const r = n.refs;
  const evidence = {
    prs: r.prs.length,
    tickets: r.tickets.length,
    commits: r.shas.length,
    paths: r.paths.length,
    urls: r.urls.length,
    dates: r.dates.length,
    why: /\*\*Why:?\*\*/i.test(n.body),
  };
  const hasEvidence = evidence.prs + evidence.tickets + evidence.commits + evidence.paths + evidence.urls > 0 || evidence.why;
  const stated = r.dates.filter((d) => d <= today);
  const dated = stated.length > 0 || Boolean(n.modified);
  const points = (origin?.confidence === "recorded" ? 1 : 0) + (hasEvidence ? 1 : 0) + (dated ? 1 : 0);

  return {
    origin,
    sessionTitle: origin ? src.sessionTitles.get(origin.session) : undefined,
    trigger,
    writes,
    evidence,
    lastDated: stated.length ? stated[stated.length - 1]! : isoDay(lastTouched(n)),
    grade: (["D", "C", "B", "A"] as const)[points]!,
  };
}
