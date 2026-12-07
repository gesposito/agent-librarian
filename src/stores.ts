/**
 * Memory held by other harnesses on this machine. Read-only by construction: a store is opened in a
 * mode that cannot write, and nothing in the kit has a function that changes one.
 */
import { Database } from "bun:sqlite";
import { statSync } from "node:fs";
import { join } from "node:path";
import { HOME, listDir } from "./util.ts";

export type StoreNote = {
  /** The store it came from, for example "codex". */
  store: string;
  id: string;
  name: string;
  description: string;
  body: string;
  /** When the store says the memory was written. */
  touched: string;
};

export type StoreReport = {
  store: string;
  label: string;
  path: string;
  bytes: number;
  /** False when the file is there and its format is not one this kit knows. */
  read: boolean;
  why?: string;
  notes: StoreNote[];
};

const firstLine = (s: string): string => (s.split("\n").map((l) => l.replace(/^[#>*\s-]+/, "").trim()).find(Boolean) ?? "").slice(0, 200);

/** A URI that lets SQLite open a file it must not change: no lock file, no journal, no write. */
const immutable = (path: string): string => `file:${path.split("/").map(encodeURIComponent).join("/")}?mode=ro&immutable=1`;

/**
 * Codex keeps what it extracted from each session in a SQLite file, `memories_<n>.sqlite`, one row per
 * session in `stage1_outputs`: the memory text, a summary of the session, and when it was generated.
 * The format is recognised by those columns, not by the file's name.
 */
function readCodex(home: string): StoreReport | undefined {
  const dir = join(home, ".codex");
  const file = listDir(dir)
    .filter((n) => /^memories_\d+\.sqlite$/.test(n))
    .sort((a, b) => Number(b.match(/\d+/)![0]) - Number(a.match(/\d+/)![0]))[0];
  if (!file) return undefined;
  const path = join(dir, file);
  const report: StoreReport = { store: "codex", label: "Codex memories (SQLite)", path, bytes: 0, read: false, notes: [] };
  let db: Database | undefined;
  try {
    report.bytes = statSync(path).size;
    db = new Database(immutable(path), { readonly: true });
    const columns = new Set((db.query("PRAGMA table_info(stage1_outputs)").all() as Array<{ name: string }>).map((c) => c.name));
    if (!["thread_id", "raw_memory", "rollout_summary", "generated_at"].every((c) => columns.has(c))) {
      report.why = "format not recognised";
      return report;
    }
    const slug = columns.has("rollout_slug") ? "rollout_slug" : "NULL";
    const rows = db.query(`SELECT thread_id, raw_memory, rollout_summary, ${slug} AS slug, generated_at FROM stage1_outputs ORDER BY generated_at DESC LIMIT 5000`).all() as Array<{ thread_id: string; raw_memory: string; rollout_summary: string; slug: string | null; generated_at: number }>;
    report.read = true;
    report.notes = rows.map((r) => {
      // Seconds since 1970 in the versions seen; tolerate milliseconds.
      const at = Number(r.generated_at) > 1e11 ? Number(r.generated_at) : Number(r.generated_at) * 1000;
      const summary = String(r.rollout_summary ?? "");
      const memory = String(r.raw_memory ?? "");
      return {
        store: "codex",
        id: String(r.thread_id),
        name: r.slug || String(r.thread_id),
        description: firstLine(summary) || firstLine(memory),
        body: [memory.trim(), summary.trim()].filter(Boolean).join("\n\n"),
        touched: new Date(Number.isFinite(at) && at > 0 ? at : 0).toISOString(),
      };
    });
  } catch (e) {
    report.read = false;
    report.notes = [];
    report.why = `could not be opened read-only (${(e as Error).message.slice(0, 80)})`;
  } finally {
    db?.close();
  }
  return report;
}

/** Every other harness's memory store found on this machine, read where the format is known. Never throws. */
export function otherStores(home = HOME): StoreReport[] {
  return [readCodex(home)].filter((s): s is StoreReport => s !== undefined);
}
