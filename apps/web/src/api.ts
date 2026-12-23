import type {
  ApiError,
  CreatePipelineInput,
  PipelineDetail,
  PipelineSummary,
  RunDetail,
  RunStatus,
} from "@pipeline/shared";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";

async function request<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the server");
  }
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as ApiError | null;
    throw new Error(failure?.error.message ?? `Request failed (HTTP ${response.status})`);
  }
  return (await response.json()) as T;
}

/** Live events drive updates; this only covers one that never arrived. */
const FALLBACK_POLL_MS = 5000;
const pollWhile = (active: boolean | undefined) => (active ? FALLBACK_POLL_MS : false);
export const isActive = (status?: RunStatus) => status === "queued" || status === "running";

export const pipelinesQuery = queryOptions({
  queryKey: ["pipelines"],
  queryFn: () => request<PipelineSummary[]>("/pipelines"),
  refetchInterval: ({ state }) =>
    pollWhile(state.data?.some((pipeline) => isActive(pipeline.latestRun?.status))),
});

export const pipelineQuery = (id: string) =>
  queryOptions({
    queryKey: ["pipeline", id],
    queryFn: () => request<PipelineDetail>(`/pipelines/${id}`),
    refetchInterval: ({ state }) =>
      pollWhile(state.data?.runs.some((run) => isActive(run.status))),
  });

export const runQuery = (id: string) =>
  queryOptions({
    queryKey: ["run", id],
    queryFn: () => request<RunDetail>(`/runs/${id}`),
    refetchInterval: ({ state }) => pollWhile(isActive(state.data?.status)),
  });

export function useCreatePipeline() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePipelineInput) => request<{ id: string }>("/pipelines", input),
    onSuccess: () => client.invalidateQueries({ queryKey: pipelinesQuery.queryKey }),
  });
}

export function useStartRun(pipelineId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => request<{ id: string }>(`/pipelines/${pipelineId}/runs`, {}),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: pipelinesQuery.queryKey }),
        client.invalidateQueries({ queryKey: pipelineQuery(pipelineId).queryKey }),
      ]),
  });
}
