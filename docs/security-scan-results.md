# Security scan results

Scans run on 2026-11-30 against commit `2f4237f` plus the Lab 10 changes.
Re-running the commands below reproduces every number in this file. The
findings themselves, and what was done about them, are in
[`security-audit.md`](./security-audit.md).

```bash
npm audit                # dependency advisories, dev tree included
npm audit --omit=dev     # what the deployed server actually ships
npm run lint             # ESLint, including eslint-plugin-security
npm test                 # 125 Jest and Supertest cases
```

## 1. Dependency scan — `npm audit`

### Before

```
28 vulnerabilities (26 moderate, 2 high)
```

| Severity | Package       | Advisory                                                                     |
| -------- | ------------- | ---------------------------------------------------------------------------- |
| high     | `mongoose`    | Connection-level `sanitizeFilter` not applied (GHSA-gg4r-jv3p-qx3c)          |
| high     | `mongoose`    | Discriminator keys bypass schema casting (GHSA-wr5m-5jph-8m96)               |
| high     | `mongoose`    | Inherited properties overwritten while hydrating (GHSA-8332-j7wj-wjw4)       |
| high     | `mongoose`    | Prototype pollution via `Schema.prototype.virtual()` (GHSA-6972-9mcm-vhwj)   |
| high     | `body-parser` | Denial of service via trailing bytes after a compressed body                 |
| critical | `cross-spawn` | Command injection on Windows when spawning batch files (GHSA-ghv9-86vm-4v8m) |

The `cross-spawn` advisory was published while this audit was running and
appeared on a re-scan; both passes of `npm audit fix` are recorded here
because that is what happened.

Both high-severity packages are production dependencies, and both carry
advisories about the exact behaviour this API relies on: `mongoose` filters
every query in `reservation.service.ts` and `resource.service.ts`, and
`body-parser` is what `express.json()` parses every request with.

### After

```bash
$ npm audit fix
$ npm audit
18 moderate severity vulnerabilities

$ npm audit --omit=dev
found 0 vulnerabilities
```

`mongoose` moved 9.11.0 → 9.13.1 and `cross-spawn` to 7.1.x inside the
existing semver ranges, so `package.json` is unchanged; only
`package-lock.json` moved. **Zero high or critical, and nothing at all in the
tree that is deployed.**

### What is left, and why

Three root advisories reach eighteen packages, all of them build tooling:

| Severity | Advisory                                                             | Reached through                       |
| -------- | -------------------------------------------------------------------- | ------------------------------------- |
| moderate | `minimatch` denial of service via globparts amplification            | `eslint`, `jest`, `typescript-eslint` |
| moderate | `glob` AbortSignal cancellation bypass (GHSA-3g3m-2fjr-6pw4)         | `jest` → `test-exclude` → `glob`      |
| moderate | `glob` `ignore` patterns lack `braceExpandMax` (GHSA-qxr8-q827-836c) | `jest` → `test-exclude` → `glob`      |

Accepted for now, on three grounds:

- none of them ship: `npm audit --omit=dev` is clean, so no attacker-reachable
  code path contains them;
- all three are denial of service against a glob matcher, fed by this
  repository's own lint and test globs rather than by anything a request can
  influence;
- `npm audit fix --force` resolves them by installing `jest@30.4.2`, which is
  a downgrade, and by taking `eslint` across a major. Trading a working test
  suite for a dev-only DoS is a bad exchange; the right fix is the upstream
  release, which is tracked rather than forced.

## 2. Static analysis — `eslint-plugin-security`

`eslint-plugin-security@4.2.1` was added to `eslint.config.mjs` as
`security.configs.recommended`, and `npm run lint` now runs with
`--max-warnings 0`, so a security warning fails the command instead of
scrolling past.

### First run — three findings

```
e2e/support/campushub.ts
  31:59  warning  Found non-literal argument to RegExp Constructor  security/detect-non-literal-regexp

src/controllers/reservation.controller.ts
  20:3   warning  Unsafe Regular Expression                   security/detect-unsafe-regex
  23:17  warning  Variable Assigned to Object Injection Sink  security/detect-object-injection

✖ 3 problems (0 errors, 3 warnings)
```

| Finding                     | Disposition                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `detect-non-literal-regexp` | Fixed. The locator built a `RegExp` from a resource name; Playwright already matches a name as a substring, so the constructor is gone.                                                                                                                                                                                                                                               |
| `detect-unsafe-regex`       | Fixed. The ISO date-time pattern folded optional fractional seconds into a nested quantifier. Fractional seconds are now stripped by a separate bounded pattern before the match.                                                                                                                                                                                                     |
| `detect-object-injection`   | Rule disabled, with the reason recorded next to it in `eslint.config.mjs`. It fires on every computed member access; here those are reads from `Record<string, unknown>` with keys from a literal union, under `noUncheckedIndexedAccess`. The risk it stands for — an attacker-chosen key reaching a query or a prototype — is answered at the edge by `src/middleware/sanitize.ts`. |

`safe-regex`, the library behind `detect-unsafe-regex`, was used directly to
confirm the replacement:

```bash
$ node -e "const safe=require('safe-regex'); ..."
base true fraction true
```

### Current run

```bash
$ npm run lint
> eslint . --max-warnings 0
$ echo $?
0
```

## 3. Runtime probes

Against a server started by `e2e/support/start-stack.ts` on port 3200, with an
ephemeral database.

```
$ curl -s -o /dev/null -w "%{http_code}" -X POST $API/reservations -d '{...}'
401

$ curl -s -X PATCH $API/reservations/$ID/cancel -H "Authorization: Bearer $OTHER_STUDENT"
{"code":"FORBIDDEN","message":"This reservation belongs to another student."}

$ curl -s -g "$API/resources?type[\$ne]=ROOM"
{"code":"VALIDATION_ERROR","message":"Property \"type[$ne]\" is not allowed: keys may not contain \"$\" or \".\" or name a prototype."}

$ curl -s -X POST $API/reservations -H "Authorization: Bearer $TOKEN" -d '{"userId":{"$ne":null}}'
{"code":"VALIDATION_ERROR","message":"Property \"$ne\" is not allowed: keys may not contain \"$\" or \".\" or name a prototype."}

$ curl -s -X PATCH $API/reservations/$ID/cancel -H "Authorization: Bearer $OWNER"
{"id":"...","userId":"user-456","status":"CANCELLED", ...}
```

## 4. Regression suites

```
Test Suites: 7 passed, 7 total
Tests:       125 passed, 125 total

All files                   |   97.14 |    96.82 |     100 |   97.12
 controllers                |   98.36 |    97.82 |     100 |   98.36
 services                   |   96.49 |    96.25 |     100 |   96.46

8 passed (Playwright, Chromium and Firefox)
```

Forty-four of those cases are new in this lab and cover the patches directly:
token issue and verification, forged and expired tokens, 401 without a token,
403 across students, and operator and prototype keys in bodies and query
strings.
