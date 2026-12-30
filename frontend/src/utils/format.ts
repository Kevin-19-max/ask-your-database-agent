/** Formatting helpers. No locale-sensitive magic beyond user preference. */

/** Display reference for a query id, e.g. q_1043 → Q-1043. */
export function queryRef(id: string): string {
  return id.replace(/^q_/, "Q-").toUpperCase();
}

export function formatTimestamp(
  iso: string,
  hour12: boolean,
): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString("en-GB", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
  const time = d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12,
  });
  return `${date} ${time}`;
}

export function formatShortTime(iso: string, hour12: boolean): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12,
  });
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  const m = Math.floor(s / 60);
  return `${m}m ${Math.round(s % 60)}s`;
}

/** Countdown text for confirmation expiry. */
export function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return "expired";
  const total = Math.ceil(remainingMs / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}
