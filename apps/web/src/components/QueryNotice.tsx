import type { UseQueryResult } from "@tanstack/react-query";

/** What to show while a page has no data yet. */
export function QueryNotice({ query }: { query: UseQueryResult<unknown> }) {
  if (!query.error) return <p className="notice">Loading…</p>;
  return (
    <div className="notice" role="alert">
      <p>{query.error.message}</p>
      <button type="button" onClick={() => void query.refetch()}>
        Try again
      </button>
    </div>
  );
}
