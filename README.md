# CampusHub

Campus resource reservation for a university: students browse rooms,
equipment and labs, book a time slot, and cancel their own bookings. Two
students cannot hold the same resource for overlapping times, and the API
enforces that at the database rather than hoping the check wins the race.

TypeScript · Node.js 25 · Express 5 · MongoDB (Mongoose) · React 19 · Vite ·
Jest · Playwright · Docker · GitHub Actions

Built over twelve weeks of CS 5500 as an agent-driven project: the code was
written by an AI coding agent under the rules in [`AGENTS.md`](AGENTS.md), and
reviewed, corrected and verified by a person. How that steering went, and what
it cost, is audited in
[`docs/prompt-trajectory-report.md`](docs/prompt-trajectory-report.md).

## Live system

| What            | Where                                                                                                                                                                                                                                                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application     | https://campushub-backend-f09k.onrender.com                                                                                                                                                                                                                                                                                                                |
| API health      | https://campushub-backend-f09k.onrender.com/api/v1/health                                                                                                                                                                                                                                                                                                  |
| Screencast (5m) | [Watch the walkthrough](https://northeastern-my.sharepoint.com/:v:/g/personal/zhuang_xia_northeastern_edu/IQCtsvXVxJeCTZ0WZwJbmEVlAR5fe4-8bz6noqZsUA0mkcA?e=fGVgsn&nav=eyJyZWZlcnJhbEluZm8iOnsicmVmZXJyYWxBcHAiOiJTdHJlYW1XZWJBcHAiLCJyZWZlcnJhbFZpZXciOiJTaGFyZURpYWxvZy1MaW5rIiwicmVmZXJyYWxBcHBQbGF0Zm9ybSI6IldlYiIsInJlZmVycmFsTW9kZSI6InZpZXcifX0%3D) |

The service runs on Render's free plan, which sleeps after fifteen minutes
without traffic. The first request after a sleep takes thirty to sixty seconds.

## Architecture

One Express process serves the JSON API and, in production, the built React
bundle, so there is a single origin and no CORS configuration. State lives in
MongoDB.

```mermaid
flowchart TB
    subgraph browser["Browser"]
        UI["components/"]
        HOOKS["hooks/"]
        CAPI["api/campushubApi.ts"]
        UI --> HOOKS
        HOOKS --> CAPI
    end

    subgraph server["Express 5 process"]
        MW["middleware: sanitize then auth"]
        R["routes/"]
        C["controllers/"]
        S["services/"]
        M["models/"]
        MW --> R
        R --> C
        C --> S
        S --> M
    end

    DB[("MongoDB")]
    SH["shared/contract.ts"]

    CAPI -->|"HTTPS /api/v1 + Bearer token"| MW
    M --> DB
    SH -.-> CAPI
    SH -.-> C
```

Four rules hold this shape in place, and ESLint fails the build on three of
them:

- **Dependencies flow one way.** `routes → controllers → services → models`.
  A cross-layer import is a lint error, not a review comment.
- **Controllers never touch the database, and never catch.** Express 5
  forwards a throw to `src/middleware/errorHandler.ts`, the only place a
  failure becomes an HTTP response.
- **The contract is authoritative.** `docs/openapi.yaml` is edited before the
  code, and `shared/contract.ts` is the single declaration of every shape that
  crosses the wire — imported by the server and the client alike.
- **Identity comes from the token.** A `userId` in a body is a claim; the
  signature is what the server trusts.

## Getting started

Two supported paths. Docker gives you the production arrangement; the Node
path gives you reload and the test runners.

### Option A — Docker (the whole stack)

Requires Docker 24+ with Compose v2.

```bash
cp .env-example .env                    # then set JWT_SECRET in it
openssl rand -hex 32                    # a value to paste there

docker compose up --build               # API + MongoDB
docker compose run --rm seed            # load the resource catalogue, once
```

Open <http://localhost:3000>. The container serves the React app at `/` and
the API under `/api/v1`; `docker compose down -v` removes the database volume
with it.

Compose will refuse to start without `JWT_SECRET`, by design: nothing in the
repository carries a default secret.

### Option B — Node (development)

Requires Node.js >= 24.21.0 and npm >= 11.19.1, the versions `package.json`
declares in `engines`.

```bash
# MongoDB, if you do not already have one
docker run -d --name campushub-mongo -p 27017:27017 \
  -v campushub-mongo-data:/data/db mongo:8

npm ci
cp .env-example .env   # optional in development; JWT_SECRET is required in production
npm run seed           # loads the resource catalogue; required before booking
npm run dev            # API on http://localhost:3000

cd client && npm ci && npm run dev      # UI on http://localhost:5173
```

The Vite dev server proxies `/api` to port 3000, so the two halves behave as
one origin. The API will not start if the database is unreachable.

## Environment variables

Read and validated once, in `src/config/env.ts`; no other module touches
`process.env`. Copy `.env-example` to `.env` — `.env` is never committed.

| Variable           | Required              | Default                               | Notes                                                                                                  |
| ------------------ | --------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`         | no                    | `development`                         | One of `development`, `test`, `production`; anything else fails at startup.                            |
| `PORT`             | no                    | `3000`                                | 1–65535.                                                                                               |
| `MONGODB_URI`      | no                    | `mongodb://127.0.0.1:27017/campushub` | Must start `mongodb://` or `mongodb+srv://`. Atlas connection strings work.                            |
| `JWT_SECRET`       | **yes in production** | random per process otherwise          | At least 32 characters: `openssl rand -hex 32`. A random dev key means tokens stop working on restart. |
| `CLIENT_DIST_DIR`  | no                    | `client/dist`                         | Where the built UI is served from; resolved against the working directory.                             |
| `API_PROXY_TARGET` | no (client dev only)  | `http://localhost:3000`               | Overrides the Vite dev proxy; the end-to-end run uses it.                                              |

Secrets never reach the image or the repository: the Dockerfile copies no
`.env`, `.dockerignore` excludes it, and Compose reads `JWT_SECRET` from your
environment.

## Deployment

The image is self-contained — API plus built client — so any host that runs a
container and hands it `MONGODB_URI` and `JWT_SECRET` will serve the whole
application on one URL.

`render.yaml` describes that service for [Render](https://render.com): a free
Docker web service with a health check on `/api/v1/health`. The database is a
free MongoDB Atlas M0 cluster. Step-by-step instructions, including what to
paste where, are in [`docs/deployment.md`](docs/deployment.md).

The deployed instance is at https://campushub-backend-f09k.onrender.com, with
its MongoDB Atlas cluster behind it. The table at the top of this file carries
both URLs.

## Scripts

| Script                         | Purpose                                          |
| ------------------------------ | ------------------------------------------------ |
| `npm run dev`                  | Start with reload (Node runs the TS sources)     |
| `npm run seed`                 | Reset the resource catalogue in MongoDB          |
| `npm run build`                | Compile `src/` to `dist/`                        |
| `npm start`                    | Run the compiled build                           |
| `npm run typecheck`            | `tsc --noEmit`                                   |
| `npm run lint`                 | ESLint, including the architectural boundaries   |
| `npm run format:check`         | Prettier check (`npm run format` to write)       |
| `npm test`                     | Jest suites against an in-memory MongoDB         |
| `npm run test:coverage`        | The same suites plus the coverage report         |
| `npm run test:e2e`             | Playwright journeys; starts its own stack        |
| `npm run test:e2e:ui`          | The same journeys in the Playwright inspector    |
| `docker compose up`            | API and MongoDB, as they run in production       |
| `docker compose run --rm seed` | Load the catalogue into the container's database |

## Endpoints

`docs/openapi.yaml` is the authoritative contract; the table below summarizes
it.

| Method | Path                                | Auth | Success | Errors                  |
| ------ | ----------------------------------- | ---- | ------- | ----------------------- |
| GET    | `/api/v1/health`                    | —    | 200     | —                       |
| POST   | `/api/v1/auth/token`                | —    | 201     | 400                     |
| GET    | `/api/v1/resources`                 | —    | 200     | 400                     |
| POST   | `/api/v1/reservations`              | yes  | 201     | 400, 401, 403, 404, 409 |
| GET    | `/api/v1/reservations/user/{id}`    | yes  | 200     | 400, 401, 403           |
| PATCH  | `/api/v1/reservations/{id}/confirm` | yes  | 200     | 400, 401, 403, 404, 409 |
| PATCH  | `/api/v1/reservations/{id}/cancel`  | yes  | 200     | 400, 401, 403, 404, 409 |

Every reservation endpoint needs `Authorization: Bearer <token>` from
`POST /auth/token`, and acts only on the student that token names. See
[Security](#security).

`GET /resources` accepts `?type=` and `?isAvailable=`. `type` is a non-empty
string rather than an enum: an unrecognised type matches nothing (`200 []`),
while an empty value is a malformed request (`400`). `isAvailable` accepts
only `true` or `false`.

Cancelling a reservation frees its slot straight away, because the overlap
check only counts PENDING and CONFIRMED rows. `endTime` must be after
`startTime`; a reversed or zero-length window is a `400`.

Every error responds with the contract's flat shape:

```json
{
  "code": "DOUBLE_BOOKING",
  "message": "Resource is already reserved for this time slot."
}
```

### Try it

Resource ids are MongoDB ObjectIds assigned by `npm run seed`, so take one from
the list rather than hardcoding it.

```bash
API=http://localhost:3000/api/v1

curl -i $API/health
curl -i "$API/resources"
curl -i "$API/resources?type=ROOM"

RID=$(curl -s "$API/resources?type=ROOM" \
  | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['id'])")

# A session for the student making the bookings
TOKEN=$(curl -s -X POST $API/auth/token \
  -H "Content-Type: application/json" \
  -d '{"userId":"user-456"}' \
  | python3 -c "import json,sys;print(json.load(sys.stdin)['token'])")

# Create a reservation -> 201
curl -i -X POST $API/reservations \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d "{\"resourceId\":\"$RID\",\"userId\":\"user-456\",\"startTime\":\"2026-10-01T10:00:00Z\",\"endTime\":\"2026-10-01T11:00:00Z\"}"

# Same resource, overlapping slot, as a second student -> 409 DOUBLE_BOOKING
OTHER=$(curl -s -X POST $API/auth/token \
  -H "Content-Type: application/json" \
  -d '{"userId":"user-789"}' \
  | python3 -c "import json,sys;print(json.load(sys.stdin)['token'])")

curl -i -X POST $API/reservations \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $OTHER" \
  -d "{\"resourceId\":\"$RID\",\"userId\":\"user-789\",\"startTime\":\"2026-10-01T10:30:00Z\",\"endTime\":\"2026-10-01T11:30:00Z\"}"

# That student's active reservations
curl -i $API/reservations/user/user-456 -H "Authorization: Bearer $TOKEN"

# The same list without a token -> 401, and as the other student -> 403
curl -i $API/reservations/user/user-456
curl -i $API/reservations/user/user-456 -H "Authorization: Bearer $OTHER"
```

The seed loads four resources: two ROOM, one EQUIPMENT, and one LAB marked
unavailable (booking it returns 409 RESOURCE_UNAVAILABLE).

## Tests

```bash
npm test
npm run test:coverage
```

Jest with ts-jest, Supertest for the endpoints, and `mongodb-memory-server`
for persistence. No Docker and no `.env` are needed: `src/test/setup.ts`
starts its own MongoDB in memory and connects Mongoose to it, so a test run
cannot reach the development database. The first run downloads the MongoDB
binary and takes longer than the rest.

```
src/services/__tests__/   Unit tests per service
src/routes/__tests__/     Supertest integration tests per router
src/test/                 In-memory database setup and fixtures
```

Coverage of `src/services/` and `src/controllers/` is held at 80% of
statements and branches by `jest.config.ts`, so a drop fails the run rather
than a review. `npm run test:coverage` reports:

```
File                        | % Stmts | % Branch | % Funcs | % Lines
----------------------------|---------|----------|---------|--------
All files                   |     100 |     100  |     100 |     100
 controllers                |     100 |     100  |     100 |     100
  health.controller.ts      |     100 |     100  |     100 |     100
  reservation.controller.ts |     100 |     100  |     100 |     100
  resource.controller.ts    |     100 |     100  |     100 |     100
 services                   |     100 |     100  |     100 |     100
  health.service.ts         |     100 |     100  |     100 |     100
  reservation.service.ts    |     100 |     100  |     100 |     100
  resource.service.ts       |     100 |     100  |     100 |     100

Test Suites: 4 passed, 4 total
Tests:       81 passed, 81 total
```

The report itself is generated into `coverage/`, which is not committed.

Two defects surfaced while writing them, both fixed:

- Three concurrent requests for the same window were all accepted. The overlap
  check is a read followed by a write, so a unique partial index on
  `{ resourceId, startTime, endTime }` for active statuses now rejects the
  duplicates, and the service reports the duplicate-key error as 409
  `DOUBLE_BOOKING`. Partial overlaps that are not an exact match are still a
  check-then-write and would need a transaction to close.
- A syntactically broken request body was reported as `500`. The error
  middleware now maps a 4xx from `express.json()` to a contract-shaped `400`.

## Security

Every reservation endpoint is authenticated, and acts only on the student the
token names.

```bash
TOKEN=$(curl -s -X POST $API/auth/token -H "Content-Type: application/json" \
  -d '{"userId":"user-456"}' | python3 -c "import json,sys;print(json.load(sys.stdin)['token'])")
```

`POST /auth/token` returns a compact JWT signed HS256 with `JWT_SECRET`;
`src/middleware/auth.ts` verifies it and refuses a request that names another
student, and `src/services/reservation.service.ts` refuses one that reaches
another student's row. The verifier reads the algorithm from its own
expectation rather than from the token, compares signatures with
`timingSafeEqual`, and answers every kind of bad token with the same 401.

The token endpoint is a stand-in for the campus identity provider: it
establishes which identity a caller speaks as and does not prove it. What the
API relies on is the signature, which only the server can produce.
`docs/security-audit.md` records that as the top residual risk.

`src/middleware/sanitize.ts` runs before every router and refuses any request
whose body or query carries a key containing `$` or `.`, or naming a
prototype, so a Mongo operator or a `__proto__` entry cannot reach a handler
at all.

`JWT_SECRET` is required when `NODE_ENV=production` and the server will not
start without it. In development a random key is generated per process, so
restarting invalidates outstanding tokens.

Two scans run over the repository:

```bash
npm audit --omit=dev     # what the server ships: zero advisories
npm run lint             # ESLint, including eslint-plugin-security
```

`npm run lint` runs with `--max-warnings 0`, so a security warning fails the
command. The audit itself, its findings and what is still open are in
[`docs/security-audit.md`](docs/security-audit.md); the raw scan output is in
[`docs/security-scan-results.md`](docs/security-scan-results.md).

## End-to-end tests

```bash
npx playwright install chromium firefox   # once, to fetch the browsers
npm run test:e2e
npm run test:e2e:ui                       # the same run, in the inspector
```

The acceptance criteria are written first, as Gherkin, in
`e2e/scenarios/reservation.feature`; `e2e/reservation.spec.ts` is a
transcription of them, one test per scenario:

- a student filters by `ROOM`, picks Study Room 302 and books a free hour;
- a second student is refused the same printer for the same hour with
  `DOUBLE_BOOKING`, and gets no booking;
- cancelling a booking frees the hour for someone else;
- the unavailable Robotics Lab is listed but cannot be selected.

`playwright.config.ts` starts both halves of the stack itself.
`e2e/support/start-stack.ts` boots a throwaway MongoDB, runs the real seed
script against it and starts `src/server.ts` on port 3100; the Vite dev server
runs on 5174 with its `/api` proxy pointed at that API through
`API_PROXY_TARGET`. Neither port is the development one, so a run is isolated
from a stack you already have open and leaves no data behind.

Locators are roles, labels and visible text, never CSS classes. Where the
markup could not be addressed that way, the component gained the semantics
rather than the test gaining a hook: the three panels carry an `aria-label`,
which scopes a button named "Cancel" to the panel that owns it, and the
booking confirmation is a `role="status"` live region.

The run covers Chromium and Firefox. WebKit is left out: on macOS 14
Playwright installs a "special" WebKit build whose remote protocol this
version cannot drive, so the project would be red on the machine the suite was
written on.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and on pull requests into `main`.
The `test` job installs with `npm ci`, then runs the linter, the typechecker
and the Jest suite, keeping Jest's output in `test-results.log` and uploading
it as an artifact.

A second job, `auto-fix`, runs only when that job fails on a branch other
than `main`. It downloads the log, and `.github/scripts/auto-heal.mjs` ranks
the source files by how strongly the failure points at them, sends the log and
those files to Claude, and writes back the complete replacement files the
reply contains. Any path outside `src/`, or under
`src/test/` or a `__tests__/` directory, is rejected, so a patch cannot make
the build green by editing a test. Lint, typecheck and the suite are re-run on
the patched tree, and `.github/scripts/open-fix-pr.sh` commits the result to
`fix/auto-heal-<run id>` and opens a pull request carrying the agent's
diagnosis, the verification result and a review checklist.

The credential comes from a repository secret. `CLAUDE_CODE_OAUTH_TOKEN` (from
`claude setup-token`) belongs to the Claude Code client, so the runner installs
that CLI and pipes the prompt through `claude -p`; calling the endpoint
directly with it answers 429 on every attempt. `ANTHROPIC_API_KEY` calls the
Messages API, retrying a 429 or 5xx four times.

The lab sheet suggests GitHub Models instead, which needs no secret, but its
inference API was retired in July 2026 — `actions/ai-inference@v1` receives a
`text/plain` body of `OK`, and v3 dropped the provider.

The loop was exercised on `test/breaking-reservation-change`, where the
overlap query's `$lt`/`$gt` are widened to `$lte`/`$gte` so that two adjacent
bookings collide and a valid request is reported as 409 `DOUBLE_BOOKING`. Two
tests fail, the agent restores the two operators without touching anything
else, and the result is pull request #1.

## Validating the contract

```bash
npx @redocly/cli lint docs/openapi.yaml
```

The one expected warning is the `localhost` server URL, which the course
requires.

## Frontend

A React + TypeScript client lives in `client/`. Start the backend first, then:

```bash
cd client
npm ci
npm run dev        # http://localhost:5173
```

The dev server proxies `/api` to port 3000, so no CORS setup is needed. The
page lists resources with a type filter, books a selected resource, and shows
the signed-in student's bookings with a cancel action. A double booking comes
back as 409 and is shown as an explicit conflict message rather than a generic
failure.

## Layout

```
.github/
├── workflows/ci.yml  Test job plus the conditional auto-healing job
└── scripts/          The auto-fix runner and its pull-request step
e2e/
├── scenarios/       Gherkin acceptance criteria
├── reservation.spec.ts  The Playwright transcription of those scenarios
└── support/         Shared locators and the throwaway stack launcher
docs/
├── openapi.yaml           Authoritative API contract
├── security-audit.md      Threat model, findings and residual risks
└── security-scan-results.md  Raw output of the dependency and static scans
shared/contract.ts  Types crossing the HTTP boundary, imported by both sides
src/
├── config/         Environment loading and validation
├── routes/         Path-to-controller mapping only
├── controllers/    Request/response handling and status codes
├── services/       Business logic, HTTP-agnostic
├── models/         Mongoose schemas and document interfaces
├── middleware/     Error handling, bearer-token auth, payload sanitizing
├── types/          Server-only types (domain errors, identity, health)
├── app.ts          Express assembly; bootstrapApp opens the DB connection
├── server.ts       Process bootstrap (listen, signals)
└── seed.ts         Resource catalogue loader

client/src/
├── api/            Typed calls to the backend
├── hooks/          Fetching and state (useReservations, useResources)
├── components/     ResourceList, BookingForm, UserReservations
└── App.tsx         Composition and shared state
```

`shared/contract.ts` is the only declaration of `Resource`, `Reservation` and
`ErrorResponse` in the repository. The backend imports it by relative path;
the client imports it as `@contract`, aliased in `vite.config.ts` and
`client/tsconfig.app.json`. Renaming a field there breaks both sides at once,
which is the point.

Controllers contain no `try/catch`. Express 5 forwards a throw or a rejected
promise to `src/middleware/errorHandler.ts`, which is the only place a failure
becomes an HTTP response.

Dependencies flow one way: `routes → controllers → services → models`. ESLint
enforces this, so a cross-layer import fails `npm run lint` rather than
slipping through review.

## Agent context

`AGENTS.md` is the governing context file for AI coding agents working in this
repository; `CLAUDE.md` imports it so Claude Code reads the same rules. It
constrains the stack, the architectural boundaries, typing and error handling,
and makes `docs/openapi.yaml` authoritative over the implementation.

`.cursorignore` lists the paths an agent must never read — dependencies, build
output, lockfiles, coverage, logs, source maps and `.env`. Claude Code does not
read that file, so `.claude/settings.json` denies the same paths. Both have to
be updated when a new generated directory appears.

## Documentation

| Document                                                               | What it holds                                                          |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [`AGENTS.md`](AGENTS.md)                                               | The governing rules for any agent working here; `CLAUDE.md` imports it |
| [`docs/openapi.yaml`](docs/openapi.yaml)                               | The authoritative API contract                                         |
| [`docs/prompt-trajectory-report.md`](docs/prompt-trajectory-report.md) | How the context rules evolved, and what the steering cost              |
| [`docs/security-audit.md`](docs/security-audit.md)                     | Threat model, ten findings, nine residual risks                        |
| [`docs/security-scan-results.md`](docs/security-scan-results.md)       | Raw dependency and static-analysis output                              |
| [`docs/deployment.md`](docs/deployment.md)                             | Atlas and Render, step by step                                         |
| [`docs/lab4-steering-log.md`](docs/lab4-steering-log.md)               | Three incidents from the reservation engine, and the corrections       |
| [`docs/lab6-refactor-audit.md`](docs/lab6-refactor-audit.md)           | What Labs 1–5 duplicated, what was removed, how it was verified        |
