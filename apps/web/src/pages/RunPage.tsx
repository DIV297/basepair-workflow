import type { TaskRun } from "@pipeline/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { isActive, runQuery } from "../api.ts";
import { QueryNotice } from "../components/QueryNotice.tsx";
import { RunButton } from "../components/RunButton.tsx";
import { StatusBadge } from "../components/Status.tsx";
import { TaskGraph } from "../components/TaskGraph.tsx";
import { Duration, Timestamp } from "../components/Time.tsx";

export function RunPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const query = useQuery(runQuery(id));
  const run = query.data;
  const graph = useMemo(
    () =>
      run?.tasks.map(({ name, dependsOn, status }) => ({ id: name, name, dependsOn, status })) ??
      [],
    [run?.tasks],
  );
  if (!run) return <QueryNotice query={query} />;

  const finished = run.tasks.filter(({ status }) => status !== "pending" && status !== "running");
  return (
    <>
      <nav className="crumbs">
        <Link to="/">Pipelines</Link> / <Link to={`/pipelines/${run.pipelineId}`}>{run.pipelineName}</Link>
      </nav>
      <div className="page-head">
        <h1>
          Run <StatusBadge status={run.status} />
        </h1>
        {!isActive(run.status) && (
          <RunButton
            pipelineId={run.pipelineId}
            pipelineName={run.pipelineName}
            label="Run again"
            onStarted={(runId) => navigate(`/runs/${runId}`)}
          />
        )}
      </div>
      <dl className="facts">
        <div>
          <dt>Queued</dt>
          <dd>
            <Timestamp value={run.createdAt} />
          </dd>
        </div>
        <div>
          <dt>Duration</dt>
          <dd>
            <Duration from={run.startedAt} to={run.finishedAt} />
          </dd>
        </div>
        <div>
          <dt>Tasks finished</dt>
          <dd>
            {finished.length} of {run.tasks.length}
          </dd>
        </div>
      </dl>
      <TaskGraph tasks={graph} />
      <h2>Tasks</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Task</th>
              <th>Status</th>
              <th>Started</th>
              <th>Duration</th>
              <th>Attempts</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {run.tasks.map((task) => (
              <tr key={task.id}>
                <td>
                  <span className="strong">{task.name}</span>
                  {task.dependsOn.length > 0 && (
                    <div className="muted">after {task.dependsOn.join(", ")}</div>
                  )}
                </td>
                <td>
                  <StatusBadge status={task.status} />
                </td>
                <td>
                  <Timestamp value={task.startedAt} timeOnly />
                </td>
                <td>
                  <Duration from={task.startedAt} to={task.finishedAt} />
                </td>
                <td>{task.attempt > 0 ? `${task.attempt} of ${task.maxAttempts}` : "–"}</td>
                <td className="result">
                  <TaskResult task={task} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function TaskResult({ task }: { task: TaskRun }) {
  if (task.status === "skipped") return <span className="muted">{task.error}</span>;
  if (task.status === "failed") return <pre className="error-text">{task.error}</pre>;
  return (
    <>
      {task.output && <pre>{task.output}</pre>}
      {task.retryAt && (
        <div>
          Retrying at <Timestamp value={task.retryAt} timeOnly />
        </div>
      )}
      {task.error && <div className="muted">Earlier attempt: {task.error}</div>}
      {!task.output && !task.error && <span className="muted">–</span>}
    </>
  );
}
