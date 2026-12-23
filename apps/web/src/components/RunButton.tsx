import { useStartRun } from "../api.ts";

interface Props {
  pipelineId: string;
  pipelineName: string;
  label?: string;
  onStarted?: (runId: string) => void;
}

export function RunButton({ pipelineId, pipelineName, label = "Run", onStarted }: Props) {
  const start = useStartRun(pipelineId);
  return (
    <span className="run-button">
      {start.error && (
        <span className="field-error" role="alert">
          {start.error.message}
        </span>
      )}
      <button
        type="button"
        className="primary"
        aria-label={`${label}: ${pipelineName}`}
        disabled={start.isPending}
        onClick={() => start.mutate(undefined, { onSuccess: ({ id }) => onStarted?.(id) })}
      >
        {label}
      </button>
    </span>
  );
}
