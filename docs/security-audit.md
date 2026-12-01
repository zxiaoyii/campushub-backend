# Security audit and threat model

CampusHub reservation API, audited 2026-11-30 (CS 5500 Lab 10).

Scope: every route, controller, service, middleware, model and config file
under `src/`, the contract in `docs/openapi.yaml`, the React client in
`client/`, and the dependency tree. Method: `npm audit`, ESLint with
`eslint-plugin-security`, a manual read of each endpoint against the OWASP Top
10, and probes against a running server. The commands and their raw output are
in [`security-scan-results.md`](./security-scan-results.md).

## What the application has to protect

A reservation is a small thing to steal and an easy thing to ruin. The assets,
in the order an attacker would care about them:

1. **A student's booking.** Cancelling someone else's room ten minutes before
   their slot costs them the room and leaves no trace of who did it.
2. **Who booked what, and when.** The reservation list is a record of a named
   student's movements around campus.
3. **The resource catalogue.** Read-only over HTTP; written only by the seed
   script.
4. **The database behind the API.** Reached only through this service.

Before this lab the API had no notion of who was calling. Every finding below
with a severity of High follows from that one fact.

## Findings

| ID   | OWASP                         | Severity | Status                          |
| ---- | ----------------------------- | -------- | ------------------------------- |
| S-01 | A01 Broken Access Control     | High     | Fixed                           |
| S-02 | A01 Broken Access Control     | High     | Fixed                           |
| S-03 | A01 / A04 Insecure Design     | Medium   | Fixed                           |
| S-04 | A07 Identification Failures   | High     | Fixed, with a caveat            |
| S-05 | A03 Injection                 | Medium   | Hardened (not reachable before) |
| S-06 | A03 Injection                 | Medium   | Fixed                           |
| S-07 | A05 Security Misconfiguration | Low      | Fixed                           |
| S-08 | A06 Vulnerable Components     | High     | Fixed                           |
| S-09 | A05 Security Misconfiguration | Low      | Confirmed bounded               |
| S-10 | A09 Logging and Monitoring    | Medium   | Accepted, see residual          |

### S-01 Anyone could cancel or confirm anyone's reservation

`PATCH /reservations/{id}/cancel` and `/confirm` took a reservation id and
acted on it. There was no caller, so there was nothing to compare the owner
against. A reservation id is a MongoDB ObjectId, and a student holds several
of their own, which makes the id the only thing an attacker needs: this is a
textbook Insecure Direct Object Reference.

**Fix.** Both endpoints now require a bearer token, and
`src/services/reservation.service.ts` compares `reservation.userId` with the
caller before it writes, answering `403 FORBIDDEN` otherwise.

The ownership check is in the service rather than in the middleware, which is
not where Lab 10's brief suggests putting it, so the reason is worth stating:
the service already holds the loaded row. A middleware check would read the
reservation a second time and leave a window between the read and the update
in which it can change. `src/middleware/auth.ts` says the same thing at the
point a reader would look for it.

**Proof it holds:** `src/routes/__tests__/reservation.routes.test.ts` books as
`user-456`, cancels as `user-789`, expects 403, and then asserts the
reservation is still `PENDING`.

### S-02 Anyone could read any student's reservations

`GET /reservations/user/{userId}` returned the named student's active bookings
to whoever asked. The id is not a secret — it is typed into a form field — so
this was a directory of who had booked what.

**Fix.** The endpoint requires a token, and `requireSelfInPath` refuses a
request whose path names a student other than the caller.

### S-03 Anyone could book in another student's name

`POST /reservations` took `userId` from the request body and stored it. A
request could therefore create a booking attributed to someone else, which is
both a mass-assignment problem and a way to consume another student's quota
once one exists.

**Fix.** `requireSelfInBody` compares the body's `userId` with the token's
subject and refuses a mismatch with 403. The field stays in the contract,
because `docs/openapi.yaml` is authoritative and the client already sends it;
what changed is that it is now checked rather than believed.

A body value that is not an identity at all — missing, blank, not a string —
is left to the controller, which answers 400 against the schema. Validation
before authorization, so a malformed request is not reported as somebody
else's.

### S-04 No authentication existed

The root cause of S-01 through S-03. Recorded as its own finding because the
fix is a new mechanism rather than a check.

**Fix.** Bearer tokens, compact JWTs signed HS256 with `JWT_SECRET`:

- `src/services/auth.service.ts` issues and verifies them, using `node:crypto`
  rather than a new dependency (AGENTS.md §2).
- Verification reads the algorithm from the server's own expectation, never
  from the token's `alg` header, which is how `alg: none` and
  HMAC-versus-RSA confusion get in. The signature is compared with
  `timingSafeEqual`.
- Every rejection — missing header, malformed token, bad signature, expired
  claim — answers with the same 401 and the same message, so a forger cannot
  use the response to find out which part gave them away. A test asserts the
  messages are identical.
- `JWT_SECRET` must be set in production; the server refuses to start without
  it. Outside production a random key is generated per process.

**The caveat, stated plainly.** `POST /auth/token` issues a token for whatever
student id it is asked for. It establishes which identity a caller speaks as;
it does not prove it. CampusHub has no password store and the course provides
no campus SSO, so authentication proper is out of scope — but that means
S-01's fix stops an attacker who holds a reservation id, not one who is
willing to ask for a token in the victim's name. This is the top residual
risk, R-1 below, and nothing in this document should be read as saying the API
knows who its users are.

### S-05 NoSQL operator injection

The obvious attack on this API is `{"userId": {"$ne": null}}` or
`?type[$ne]=ROOM`, turning a lookup into a match-everything filter.

**As found, no path was exploitable.** Every controller type-checks before it
calls a service: `requireString` rejects a non-string `userId`,
`parseTypeFilter` rejects a `type` that is not a string, path parameters are
strings by construction, and `listResources` discards a type that is not in
the contract's enum before building a filter. Express 5 also parses query
strings with the simple parser, so `?type[$ne]=` arrives as one flat key
rather than a nested object.

That is a property of four functions written carefully, not of the
application. The fifth endpoint, written by someone in a hurry, is where it
breaks.

**Hardening.** `src/middleware/sanitize.ts` runs before every router and
refuses any request whose body or query contains a key with `$` or `.` in it.
The check is on keys, not values; no field in `docs/openapi.yaml` contains
either character. Offending requests are refused with 400 rather than
stripped, because removing `$gt` from a filter and running what is left
answers a question the caller did not ask.

### S-06 Prototype pollution through the JSON body

`JSON.parse` puts `__proto__` on an object as a real own property, which
`Object.keys` and `for...in` both step over. A payload of
`{"__proto__":{"isAdmin":true}}` would have been merged or spread by any code
that trusted a keys walk.

**Fix.** The same middleware walks with `Object.getOwnPropertyNames` and
refuses `__proto__`, `constructor` and `prototype` as keys at any depth. The
walk is depth-limited, so a deeply nested body cannot turn the check itself
into the attack. A test posts the payload and then asserts that `{}` has no
`polluted` property.

### S-07 Backtracking in the date-time pattern

`eslint-plugin-security` flagged the ISO 8601 pattern in
`reservation.controller.ts`. Analysis says the original was linear, with no
nested or overlapping quantifier, so this was likely a false positive — but
the pattern is applied to a caller-supplied string of caller-chosen length,
and bounding it costs two lines. Fractional seconds are now stripped by a
separate bounded pattern before the match, and both patterns pass `safe-regex`
directly.

### S-08 Vulnerable dependencies

Six advisories at high or critical severity, four of them against `mongoose`
and including prototype pollution and a `sanitizeFilter` bypass — the same
class of problem as S-05 and S-06, one layer down.

**Fix.** `npm audit fix` moved everything inside the existing semver ranges.
`npm audit --omit=dev` now reports zero. Eighteen moderate advisories remain
in the build tooling; the reasoning for leaving them is in the scan results.

### S-09 Request body size

`express.json()` defaults to a 100 kB limit, so the server was already bounded.
The limit is now written out in `src/app.ts` instead of being inherited, so
the bound is visible where someone would change it.

### S-10 No record of refused access

A 401 or a 403 is the single most interesting event this API can produce, and
nothing writes it down. The error middleware logs 500s only. Accepted rather
than fixed: the repository bans ad-hoc `console` use (AGENTS.md §4), so doing
this properly means choosing a logger, which is a dependency decision.
Tracked as R-6.

## What was checked and found clean

- **Error responses.** `errorHandler` is the only place a failure becomes a
  response. Domain errors carry their own code; everything else collapses to a
  generic 500 with no stack and no internal message.
- **Secrets.** No credential is hardcoded. `process.env` is read only in
  `src/config/`, `.env` is ignored by git, and `JWT_SECRET` was added to
  `.env-example` with a placeholder.
- **Unhandled rejections.** ESLint forbids floating promises, Express 5
  forwards rejected handlers to the error middleware, and `server.ts` exits on
  an unhandled rejection rather than continuing in an unknown state.
- **Mongoose casting.** `strictQuery` is on and every schema is typed, so a
  stray field in a filter is dropped rather than queried.
- **The client.** The token is held in memory, not in `localStorage`, where
  any script on the origin could read it. React escapes interpolated text, and
  nothing renders HTML from a server string.

## Residual risks

| ID  | Risk                                                                                                   | Why it is still open                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| R-1 | `POST /auth/token` issues a token for any claimed student id, so identity is asserted, not proven      | Needs the campus identity provider. The API already trusts only the signature, so the replacement is the issuer alone, not the verifier. |
| R-2 | Outside production `JWT_SECRET` is random per process, so a restart invalidates every token            | Deliberate, so `npm run dev` and the suites need no setup. Production refuses to start without the variable.                             |
| R-3 | No rate limiting on `/auth/token` or the reservation endpoints                                         | Needs a dependency (`express-rate-limit`), which AGENTS.md §2 gates behind approval.                                                     |
| R-4 | No security response headers                                                                           | Same gate (`helmet`). The API serves only JSON, which narrows but does not remove the exposure.                                          |
| R-5 | No tenant isolation: documents carry no `tenantId` (AGENTS.md §1)                                      | Auth has only just landed. With a verified subject in the request, the tenant claim is the next step.                                    |
| R-6 | Access denials are not logged (S-10)                                                                   | Needs a logging decision, not a patch.                                                                                                   |
| R-7 | Eighteen moderate advisories in dev dependencies                                                       | Not shipped; the forced fix downgrades Jest. Waiting on upstream.                                                                        |
| R-8 | A reservation that exists but belongs to someone else answers 403, not 404, which admits the id exists | Accepted. Ids are server-assigned ObjectIds, and the alternative makes a student's own mistyped id unexplainable.                        |
| R-9 | Tokens are bearer credentials and the development server is plain HTTP                                 | Transport security is a deployment concern; a deployment without TLS hands every token to the network.                                   |

## Re-running this audit

```bash
npm audit --omit=dev     # must report zero
npm audit                # high and critical must be zero
npm run lint             # eslint-plugin-security, --max-warnings 0
npm test                 # includes the access-control and injection cases
npm run test:e2e         # the browser journeys still pass with auth in place
```
