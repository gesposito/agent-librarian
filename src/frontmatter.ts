export type Frontmatter = {
  has: boolean;
  data: Record<string, any>;
  body: string;
  /** Byte offset in the original text where the body starts. Lets callers insert right after the frontmatter. */
  bodyOffset: number;
};

const unquote = (v: string): string => {
  if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) {
    const inner = v.slice(1, -1);
    return v.startsWith('"') ? inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\") : inner.replace(/''/g, "'");
  }
  return v;
};

/**
 * Reads the small YAML subset that memory and skill files use: scalar keys, one level of nesting,
 * and folded or literal block scalars. Anything richer is ignored, never an error: a note with odd
 * frontmatter must still be audited.
 */
export function parseFrontmatter(text: string): Frontmatter {
  const none: Frontmatter = { has: false, data: {}, body: text, bodyOffset: 0 };
  if (!text.startsWith("---")) return none;
  const firstNl = text.indexOf("\n");
  if (firstNl < 0 || text.slice(0, firstNl).trim() !== "---") return none;
  const close = text.indexOf("\n---", firstNl);
  if (close < 0) return none;
  const afterClose = text.indexOf("\n", close + 1);
  const bodyOffset = afterClose < 0 ? text.length : afterClose + 1;
  const lines = text.slice(firstNl + 1, close).split("\n").map((l) => l.replace(/\r$/, ""));

  const data: Record<string, any> = {};
  let parent: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const m = line.match(/^(\s*)([A-Za-z_][\w-]*):(?:\s+(.*)|\s*)$/);
    if (!m) continue;
    const indent = m[1]!.length;
    const key = m[2]!;
    let value = (m[3] ?? "").trim();

    if (/^[>|][+-]?$/.test(value)) {
      const folded = value.startsWith(">");
      const block: string[] = [];
      while (i + 1 < lines.length && (lines[i + 1]!.trim() === "" || /^\s+/.test(lines[i + 1]!))) {
        const next = lines[i + 1]!;
        if (next.trim() !== "" && next.match(/^\s*/)![0].length <= indent) break;
        block.push(next.trim());
        i++;
      }
      value = block.join(folded ? " " : "\n").trim();
    } else value = unquote(value);

    if (indent === 0) {
      // A key with no value opens a map when the next line is indented under it. Trailing spaces
      // or a carriage return after the colon are common and must not hide the map.
      const next = lines.slice(i + 1).find((l) => l.trim() !== "");
      if (value === "" && next !== undefined && /^\s+\S/.test(next)) {
        data[key] = {};
        parent = key;
      } else {
        data[key] = value;
        parent = null;
      }
    } else if (parent && typeof data[parent] === "object") data[parent][key] = value;
  }
  return { has: true, data, body: text.slice(bodyOffset), bodyOffset };
}
