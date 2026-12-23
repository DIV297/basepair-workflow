import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { pipelinesQuery } from "../api.ts";
import { QueryNotice } from "../components/QueryNotice.tsx";
import { RunButton } from "../components/RunButton.tsx";
import { StatusBadge } from "../components/Status.tsx";
import { Duration, Timestamp } from "../components/Time.tsx";

export function PipelinesPage() {
  const query = useQuery(pipelinesQuery);
  return (
    <>
      <div className="page-head">
        <h1>Pipelines</h1>
        <Link className="button" to="/pipelines/new">
          New pipeline
        </Link>
      </div>
      {!query.data ? (
        <QueryNotice query={query} />
      ) : query.data.length === 0 ? (
        <p className="notice">No pipelines yet. Create one to get started.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>Last run</th>
                <th>Duration</th>
                <th>Tasks</th>
                <th>
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {query.data.map(({ id, name, description, taskCount, latestRun }) => (
                <tr key={id}>
                  <td>
                    <Link to={`/pipelines/${id}`} className="strong">
                      {name}
                    </Link>
                    {description && <div className="muted">{description}</div>}
                  </td>
                  <td>
                    {latestRun ? (
                      <Link to={`/runs/${latestRun.id}`}>
                        <StatusBadge status={latestRun.status} />
                      </Link>
                    ) : (
                      <span className="muted">Never run</span>
                    )}
                  </td>
                  <td>
                    <Timestamp value={latestRun?.createdAt ?? null} />
                  </td>
                  <td>
                    <Duration
                      from={latestRun?.startedAt ?? null}
                      to={latestRun?.finishedAt ?? null}
                    />
                  </td>
                  <td>{taskCount}</td>
                  <td className="actions">
                    <RunButton pipelineId={id} pipelineName={name} />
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
