import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { createPool } from "./db.ts";

const pool = createPool(config.databaseUrl);
const server = createApp({ pool }).listen(config.port, (error) => {
  if (error) throw error;
  console.log(`API listening on http://localhost:${config.port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  });
}
