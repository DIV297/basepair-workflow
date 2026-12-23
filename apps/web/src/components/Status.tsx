import type { RunStatus, TaskStatus } from "@pipeline/shared";

export type Status = RunStatus | TaskStatus;

const LABELS: Record<Status, string> = {
  queued: "Queued",
  pending: "Pending",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  skipped: "Skipped",
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className="status" data-status={status}>
      {LABELS[status]}
    </span>
  );
}
