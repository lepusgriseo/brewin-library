// Reading statuses: the words written in a book's `status` property, each with a role the plugin
// understands. The names are the reader's own (set in settings); the roles drive what happens: a
// "reading" book shows progress, finishing moves it to the first "read" status, a "want" book isn't
// owned yet. Pure.

export type Role = "want" | "unread" | "reading" | "read" | "stopped";

export interface StatusDef {
  name: string;
  role: Role;
}

export const ROLES: Role[] = ["want", "unread", "reading", "read", "stopped"];

export const ROLE_LABEL: Record<Role, string> = {
  want: "Want to get",
  unread: "Waiting to be read",
  reading: "Reading now",
  read: "Finished",
  stopped: "Stopped reading",
};

export const DEFAULT_STATUSES: StatusDef[] = [
  { name: "Reading", role: "reading" },
  { name: "To Read", role: "unread" },
  { name: "To Purchase", role: "want" },
  { name: "Read", role: "read" },
  { name: "Abandoned", role: "stopped" },
];

/** A settings list made safe: names trimmed and unique, every role present at least once. */
export function cleanStatuses(raw: unknown): StatusDef[] {
  const out: StatusDef[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw)) {
    for (const r of raw) {
      if (!r || typeof r !== "object") continue;
      const name = typeof (r as StatusDef).name === "string" ? (r as StatusDef).name.trim() : "";
      const role = (r as StatusDef).role;
      if (!name || !ROLES.includes(role) || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({ name, role });
    }
  }
  for (const d of DEFAULT_STATUSES) {
    if (out.some((s) => s.role === d.role)) continue;
    // A role with no status of its own gets the default one back (or a numbered copy if taken).
    let name = d.name;
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${d.name} ${n}`;
    seen.add(name.toLowerCase());
    out.push({ ...d, name });
  }
  return out;
}

/** The status as written, matched without regard to case. Unknown words are "unread". */
export function roleOf(status: string | null, statuses: StatusDef[]): Role {
  if (!status) return "unread";
  const s = status.trim().toLowerCase();
  return statuses.find((d) => d.name.toLowerCase() === s)?.role ?? "unread";
}

/** The first status with this role: what the plugin writes when a book moves into it. */
export function statusFor(role: Role, statuses: StatusDef[]): string {
  return (statuses.find((s) => s.role === role) ?? DEFAULT_STATUSES.find((s) => s.role === role)!).name;
}

/** The known name for a written status (its case as in settings), or the word as written. */
export function canonicalStatus(status: string | null, statuses: StatusDef[]): string | null {
  if (!status) return null;
  const s = status.trim().toLowerCase();
  return statuses.find((d) => d.name.toLowerCase() === s)?.name ?? status.trim();
}
