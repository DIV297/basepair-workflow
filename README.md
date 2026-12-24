# Pipeline runner

Define pipelines of dependent tasks, queue them, and watch them run live.

## Run it

You need Docker with Compose.

```sh
docker compose up --build
```

Open <http://localhost:3000>. If that port is taken, use `PORT=8080 docker compose up --build`.

Three example pipelines are ready to run:

- **Nightly sales report**: parallel branches that join, all succeeding
- **Release with a failing test**: a failure skips its dependants while another branch finishes
- **Retry and HTTP**: a task fails once, is retried, and then a real HTTP request runs

`docker compose down` stops the system, and adding `-v` also deletes its data.

## Tests

```sh
docker compose run --rm --build test
```

The engine and API tests run against real Postgres, because the behaviour that matters is locking and transactions. They cover concurrent claims, simultaneous completions, skipped descendants, retries, timeouts, lost workers and late results.

## How it works

```
Browser ──HTTP──▶ API ──────▶ Postgres ◀────── Worker(s)
   ▲               │  ▲          │
   └──SSE events───┘  └──NOTIFY──┘
```

- **API** (Express) validates and stores pipelines, queues runs, and serves the UI.
- **Worker** claims ready tasks from Postgres, runs up to 8 at once, and records the results.
- **UI** (React) refetches whatever an event says has changed.

| Path | Contents |
|---|---|
| `packages/shared` | Validation schemas and API types used by both server and UI |
| `apps/server/src/engine` | Claiming, completing and recovering tasks: **the best place to start reading** |
| `apps/server/src/executors` | One file per task type |
| `apps/server/migrations` | Database schema |
| `apps/web` | UI |

### Running a pipeline

Queueing a run copies the pipeline's tasks into `task_runs`, and those rows are also the work queue. A task is ready when it is `pending` and all its dependencies have `succeeded`. Workers claim ready tasks with `FOR UPDATE SKIP LOCKED`, so any number of workers can share the queue:

```sh
docker compose up --build --scale worker=3
```

### When things fail

| What happens | Result |
|---|---|
| A task fails with attempts left | It is retried after 1 s, 2 s, 4 s, up to 30 s |
| A task fails for good | Everything downstream becomes `skipped`, with the reason. Independent branches continue. The run ends as `failed` |
| A task hangs | It is stopped at its timeout and counts as a failed attempt |
| A worker dies | Its lease expires within 15 s, a running worker notices, and it counts as a failed attempt |
| A worker presumed dead reports back | Its result is rejected, because its lease token no longer matches |
| Two final tasks finish together | Completions lock the run row, so exactly one of them closes the run |

An attempt's result, any skipped tasks and the run's final status are written in **one transaction**, so a run is never left half updated.

## Tradeoffs

**Postgres as the queue, not a Redis queue.** Pending rows in `task_runs` are the queue. A Redis queue is faster, but the data would then live in two places. If the app crashed after saving a result in Postgres but before adding the next task to Redis, that task would never run. The same is true of other separate queues, such as RabbitMQ.

With one database, a task's result and the tasks it unlocks are saved together, and there is one less service to run. The cost is that workers check for new tasks twice a second, and Postgres handles fewer tasks per second than Redis. If that became a problem, I would add a Redis queue to hand out tasks and keep Postgres as the main record.

**At-least-once when retries are on.** If a worker dies after an HTTP request was sent but before the result was saved, a retry sends it again. Attempts default to 1, so a task is only ever repeated if its author allows it, and those tasks should be idempotent.

**Other branches keep running after a failure.** This saves useful work and shows every problem in one run. The cost is that a doomed run takes longer to end than if it stopped at once.

```
          ┌─▶ Unit tests ❌ ──▶ Deploy (skipped) ──▶ Notify team (skipped)
Build ✅ ─┤
          └─▶ Build docs ✅ ──▶ Publish docs ✅
```

**Server-Sent Events, not WebSockets.** Updates only flow to the browser, and SSE reconnects by itself. Events say *what* changed rather than carrying the new state, so a missed or out-of-order event cannot show wrong data. The cost is an extra request per change. The UI also refetches on reconnect and polls every 5 s during active runs.

Our code sends the notification itself, in exactly three places:

| When | Tables changed | Code |
|---|---|---|
| You click **Run** | `runs` and `task_runs` get new rows | `queueRun` in `store.ts` |
| A worker claims a task | `task_runs`, and `runs` if it is the first task | `claimTask` in `claim.ts` |
| A task attempt ends (success, retry, failure or crash recovery) | `task_runs`, and `runs` if it is the last task | `completeTask` in `complete.ts` |

**Plain SQL, not an ORM.** The locking queries are the core of the system and easier to review as written. The cost is that row types are declared by hand.

**React with Vite, not Next.js.** Every page is live client-side data, so server rendering would add a process for little gain.

**Dependencies picked in a form, not drawn on a canvas.** It is quicker to use and works with a keyboard. The graph beside it updates as you type, and choices that would form a cycle are disabled.

**Simulated and HTTP tasks, not shell commands.** They show success, failure and real I/O without letting users run arbitrary code.

## Known limits

- There is no login. HTTP tasks can reach anything the worker can, including internal addresses, so do not expose this publicly without an allow-list.
- Only the latest attempt's times and error are kept.
- The pipeline list is not paginated, and a pipeline shows its 50 most recent runs.

## What I would do next

1. Cancel a run, and retry a failed run from where it stopped
2. Edit pipelines. Runs already keep their own copy, so history is safe
3. Pass one task's output to the next
4. Keep a log of every attempt
5. Schedules, authentication, and metrics such as queue depth

## Developing without rebuilding images

You need Node 22.12+ and a Postgres database.

```sh
npm install
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/pipelines
npm run migrate -w @pipeline/server
npm run dev:api -w @pipeline/server     # each of these in its own terminal
npm run dev:worker -w @pipeline/server
npm run dev -w @pipeline/web            # http://localhost:5173
```
