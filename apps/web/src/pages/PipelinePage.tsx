import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { pipelineQuery } from "../api.ts";
import { QueryNotice } from "../components/QueryNotice.tsx";
import { RunButton } from "../components/RunButton.tsx";
import { StatusBadge } from "../components/Status.tsx";
import { TaskGraph } from "../components/TaskGraph.tsx";
import { Duration, Timestamp } from "../components/Time.tsx";

export function PipelinePage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const query = useQuery(pipelineQuery(id));
  const pipeline = query.data;
  const graph = useMemo(
    () => pipeline?.tasks.map(({ name, dependsOn }) => ({ id: name, name, dependsOn })) ?? [],
    [pipeline?.tasks],
  );
  if (!pipeline) return <QueryNotice query={query} />;

  return (
    <>
      <nav className="crumbs">
        <Link to="/">Pipelines</Link>
      </nav>
      <div className="page-head">
        <div>
          <h1>{pipeline.name}</h1>
          {pipeline.description && <p className="muted">{pipeline.description}</p>}
        </div>
        <RunButton
          pipelineId={id}
          pipelineName={pipeline.name}
          onStarted={(runId) => navigate(`/runs/${runId}`)}
        />
      </div>
      <TaskGraph tasks={graph} />
      <h2>Runs</h2>
      {pipeline.runs.length === 0 ? (
        <p className="notice">This pipeline has not run yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Queued</th>
                <th>Status</th>
                <th>Duration</th>
                <th>
                  <span className="visually-hidden">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pipeline.runs.map((run) => (
                <tr key={run.id}>
                  <td>
                    <Timestamp value={run.createdAt} />
                  </td>
                  <td>
                    <StatusBadge status={run.status} />
                  </td>
                  <td>
                    <Duration from={run.startedAt} to={run.finishedAt} />
                  </td>
                  <td className="actions">
                    <Link to={`/runs/${run.id}`}>View run</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
