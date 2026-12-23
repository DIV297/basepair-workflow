import { useEffect, useState } from "react";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });

export function Timestamp({ value, timeOnly }: { value: string | null; timeOnly?: boolean }) {
  if (!value) return <span className="muted">–</span>;
  const date = new Date(value);
  return (
    <time dateTime={value} title={dateFormat.format(date)}>
      {(timeOnly ? timeFormat : dateFormat).format(date)}
    </time>
  );
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** Counts up while there is a start but no finish. */
export function Duration({ from, to }: { from: string | null; to: string | null }) {
  const ticking = from !== null && to === null;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [ticking]);

  if (!from) return <span className="muted">–</span>;
  const end = to ? Date.parse(to) : now;
  return <span className="duration">{formatDuration(Math.max(0, end - Date.parse(from)))}</span>;
}
