import type { RunChangedEvent } from "@pipeline/shared";
import { type Response, Router } from "express";

const KEEPALIVE_MS = 20_000;

/** Fans run changes out to every connected browser as Server-Sent Events. */
export class EventStream {
  readonly #clients = new Set<Response>();

  readonly routes = Router().get("/", (_req, res) => {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "x-accel-buffering": "no",
    });
    res.write("retry: 1000\n\n");
    this.#clients.add(res);
    const keepalive = setInterval(() => res.write(": keepalive\n\n"), KEEPALIVE_MS);
    res.on("close", () => {
      clearInterval(keepalive);
      this.#clients.delete(res);
    });
  });

  runChanged(event: RunChangedEvent): void {
    for (const client of this.#clients) {
      client.write(`event: run\ndata: ${JSON.stringify(event)}\n\n`);
    }
  }

  /** Browsers reconnect by themselves, and refetch everything when they do. */
  disconnectAll(): void {
    for (const client of this.#clients) client.end();
  }
}
