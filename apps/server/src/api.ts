import { resolve } from "node:path";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { createPool } from "./db.ts";
import { listenForRunChanges } from "./notifications.ts";
import { EventStream } from "./routes/events.ts";

const pool = createPool(config.databaseUrl);
const events = new EventStream();
const listener = listenForRunChanges(config.databaseUrl, {
  onChange: (event) => events.runChanged(event),
  // Changes may have been missed, and reconnecting makes browsers refetch.
  onListening: () => events.disconnectAll(),
});

const webDir = config.webDir && resolve(config.webDir);
const server = createApp({ pool, events, webDir }).listen(config.port, (error) => {
  if (error) throw error;
  console.log(`API listening on http://localhost:${config.port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(async () => {
      await listener.close();
      await pool.end();
      process.exit(0);
    });
    events.disconnectAll();
  });
}
