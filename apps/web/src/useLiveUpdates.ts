import type { RunChangedEvent } from "@pipeline/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { pipelineQuery, pipelinesQuery, runQuery } from "./api.ts";

/** Refetches whatever a server event says has changed. Returns whether we are connected. */
export function useLiveUpdates(): boolean {
  const client = useQueryClient();
  const [connected, setConnected] = useState(true);

  useEffect(() => {
    let source: EventSource;
    let timer: ReturnType<typeof setTimeout>;

    function connect() {
      source = new EventSource("/api/events");
      source.onopen = () => {
        setConnected(true);
        // Events sent while we were away are gone, so refetch everything on screen.
        void client.invalidateQueries();
      };
      source.onerror = () => {
        setConnected(false);
        // The browser retries dropped connections, but gives up after an HTTP error.
        if (source.readyState === EventSource.CLOSED) timer = setTimeout(connect, 2000);
      };
      source.addEventListener("run", ({ data }: MessageEvent<string>) => {
        const { runId, pipelineId } = JSON.parse(data) as RunChangedEvent;
        void client.invalidateQueries({ queryKey: runQuery(runId).queryKey });
        void client.invalidateQueries({ queryKey: pipelineQuery(pipelineId).queryKey });
        void client.invalidateQueries({ queryKey: pipelinesQuery.queryKey });
      });
    }

    connect();
    return () => {
      clearTimeout(timer);
      source.close();
    };
  }, [client]);

  return connected;
}
