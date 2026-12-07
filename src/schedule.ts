import { existsSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import type { Config } from "./config.ts";
import { stableRuntime } from "./util.ts";

/** The name the schedule entry is registered under. One per machine and user. */
export const SCHEDULE_LABEL = "agent-librarian.scan";

export type ScheduleOptions = {
  /** Local time of day, "HH:MM". */
  at?: string;
  format?: "launchd" | "cron";
  /** Overridable so the output can be tested: the runtime, the kit's command file, the platform, the environment. */
  bun?: string;
  cli?: string;
  platform?: string;
  env?: Record<string, string | undefined>;
};

export type Schedule = {
  format: "launchd" | "cron";
  /** The text to install: a property list, or one crontab line. */
  entry: string;
  /** Where the scheduled scan's own output goes. */
  log: string;
  /** The runtime's path names a version and no lasting path leads to the same file: the entry stops working when that version is removed. */
  runtimePinned: boolean;
  install: string[];
  remove: string[];
};

const xml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const sh = (s: string): string => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

/**
 * A scheduler starts jobs with almost no environment. The scan calls `git`, so it gets the folders of
 * the shell this was printed from, and the kit's own overrides if any are set.
 */
function jobEnv(env: Record<string, string | undefined>, bun: string): Record<string, string> {
  const dirs = [resolve(bun, ".."), ...(env.PATH || "/usr/local/bin:/usr/bin:/bin").split(delimiter)];
  const path = [...new Set(dirs.filter((d) => d && !d.includes("node_modules") && existsSync(d)))].join(delimiter);
  const out: Record<string, string> = { PATH: path };
  for (const [k, v] of Object.entries(env)) if (k.startsWith("AGENT_LIBRARIAN_") && v) out[k] = v;
  return out;
}

/** The entry that runs an offline, incremental scan once a day. Printed, never installed. */
export function scheduleEntry(cfg: Config, opts: ScheduleOptions = {}): Schedule {
  const m = (opts.at ?? "12:30").match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) throw new Error(`Cannot read the time "${opts.at}". Give it as HH:MM, for example 12:30.`);
  const [hour, minute] = [Number(m[1]), Number(m[2])];
  const runtime = opts.bun ? { path: opts.bun, pinned: false } : stableRuntime();
  const bun = runtime.path;
  const cli = opts.cli ?? join(import.meta.dir, "cli.ts");
  const format = opts.format ?? ((opts.platform ?? process.platform) === "darwin" ? "launchd" : "cron");
  if (format !== "launchd" && format !== "cron") throw new Error(`Unknown schedule format "${format}". Use launchd or cron.`);
  const env = jobEnv(opts.env ?? process.env, bun);
  const log = join(cfg.dataDir, "scan-schedule.log");
  const args = [bun, "run", cli, "scan", "--scheduled"];

  if (format === "cron") {
    const vars = Object.entries(env).map(([k, v]) => `${k}=${sh(v)}`).join(" ");
    // In a crontab a bare percent sign ends the command.
    const line = `${minute} ${hour} * * * ${vars} ${args.map(sh).join(" ")} >> ${sh(log)} 2>&1`.replace(/%/g, "\\%");
    return {
      format,
      entry: line,
      log,
      runtimePinned: runtime.pinned,
      install: ["(crontab -l 2>/dev/null; librarian schedule --print --format cron) | crontab -"],
      remove: ["crontab -e    # and delete the line that ends in `scan --scheduled …`"],
    };
  }

  const plist = `~/Library/LaunchAgents/${SCHEDULE_LABEL}.plist`;
  const entry = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${SCHEDULE_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${args.map((a) => `    <string>${xml(a)}</string>`).join("\n")}
  </array>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>${hour}</integer>
    <key>Minute</key>
    <integer>${minute}</integer>
  </dict>
  <key>EnvironmentVariables</key>
  <dict>
${Object.entries(env).map(([k, v]) => `    <key>${xml(k)}</key>\n    <string>${xml(v)}</string>`).join("\n")}
  </dict>
  <key>StandardOutPath</key>
  <string>${xml(log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(log)}</string>
  <key>ProcessType</key>
  <string>Background</string>
</dict>
</plist>`;
  return {
    format,
    entry,
    log,
    runtimePinned: runtime.pinned,
    install: [`librarian schedule --print > ${plist}`, `launchctl bootstrap gui/$(id -u) ${plist}`, `launchctl kickstart gui/$(id -u)/${SCHEDULE_LABEL}    # optional: run it once now`],
    remove: [`launchctl bootout gui/$(id -u)/${SCHEDULE_LABEL}`, `rm ${plist}`],
  };
}
