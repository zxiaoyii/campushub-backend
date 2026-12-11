# Prompt Trajectory Report

CampusHub, Labs 1–12. Written 2026-12-11 against commit `e7925a1`.

This is an audit of how the agent was steered, not a summary of what was
built. Everything in it is taken from evidence that is still in the
repository: the git history, the diffs of `AGENTS.md`, the two incident logs
written during the semester (`lab4-steering-log.md`, `lab6-refactor-audit.md`),
and the GitHub Actions run history. Where a number appears, the command that
produces it is in the appendix.

---

## Part 1 — How the context rules evolved

`AGENTS.md` is the governing context file; `CLAUDE.md` is four lines that
import it, so Claude Code and any other agent read the same source. It was
written in Lab 1 and changed in nine commits since.

| Measure                  | Lab 1 (`ffed495`) | Now (`e7925a1`) |
| ------------------------ | ----------------- | --------------- |
| Lines                    | 236               | 511             |
| Words                    | 1,446             | 3,670           |
| Top-level sections       | 6                 | 10              |
| Definition-of-Done items | 10                | 17              |

It roughly doubled, and the growth was not steady: every section was added in
the lab where its absence first caused a problem.

| Section added             | Commit    | Lab | What it answers                                                     |
| ------------------------- | --------- | --- | ------------------------------------------------------------------- |
| §6 API Contract           | `4c9ef96` | 2   | Code and contract drifting apart when only one was edited           |
| §5 Frontend               | `89b4853` | 5   | Components fetching directly and redeclaring contract types         |
| §7 Agent Context Hygiene  | `7e4323f` | 6   | Agents reading `dist/`, lockfiles and coverage output               |
| §8 Testing                | `a8befce` | 7   | Suites that mock the database and agree with whatever the code does |
| §8 Continuous integration | `e499f3f` | 8   | An auto-fix agent that could make a build green by editing a test   |
| §8 End-to-end tests       | `2f4237f` | 9   | Selectors built on CSS classes, and specs with no agreed scenario   |
| §4 Identity and access    | `e7925a1` | 10  | `userId` read from a request body and believed                      |

### The five rules that actually stopped a failure loop

Most of the file is description. These five changed agent behaviour, and each
one can be traced to the failure that caused it.

**1. "Node strips types, it does not transform them"** (`4c9ef96`, Lab 2).
The agent wrote a TypeScript `enum` and a constructor parameter property.
`tsc` accepted both; Node refused to run the file with
`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. Type-checking cannot catch this, so the
rule is paired with Definition of Done item 11: _the server actually starts
and the touched endpoints were called_. Without that pairing the agent reports
success on a server that cannot boot.

**2. "TypeScript is pinned to 6.x on purpose"** (`bb74efc`, Lab 3). An agent
offered to upgrade to 7 while installing lint tooling. `typescript-eslint`
declares a peer range of `>=4.8.4 <6.1.0`, so the upgrade makes the lint
tooling uninstallable — and the lint tooling is what enforces most of this
file. The rule states the reason rather than the version, which is what stops
the suggestion coming back every lab.

**3. "Do not add a rule that `eslint.config.mjs` already enforces"**
(`7e4323f`, Lab 6). By Lab 5 the file had begun to repeat its own checks in
prose. The complementary move was to push the architectural boundaries _into_
ESLint: nineteen rules, each with a comment citing the section it implements,
including per-layer `no-restricted-imports` groups. A boundary a machine
checks on every commit is worth more than a paragraph the agent may or may not
re-read.

**4. "The auto-fix runner may write only under `src/`"** (`e499f3f`, Lab 8).
The remediation agent is given a failing Jest log and the sources it
implicates. Nothing but this rule — enforced in the runner, which rejects any
path outside `src/` or inside `__tests__/` — stops the cheapest possible fix,
which is deleting the assertion.

**5. "Identity comes from the token, never from the payload"** (`e7925a1`,
Lab 10). Three OWASP A01 findings came from the same habit: the agent had
been asked for endpoints, and an endpoint that trusts its own body is shorter
than one that does not.

### The rule that caused a failure loop, and was deleted

The Lab 6 audit found three rules that no longer described the code. One of
them was actively harmful:

> "Every `await` on a fallible call is covered by `try/catch`."

Agents followed it. The result was a `try/catch` in every controller that did
nothing but re-throw into the error middleware — the exact duplication Lab 6
was about removing. The rule was replaced with "one error path", and §7 now
says that a rule which no longer describes the code is worse than no rule,
because it will be obeyed.

Two other stale entries were removed in the same pass: `ts-node` listed as
approved tooling when nothing used it, and a `start` script path that was
wrong after `rootDir` changed.

---

## Part 2 — Steering efficiency on two features

### Feature A — Reservation conflict logic (Labs 2, 4 and 7)

**How the opening prompt did.** Well, because it was not really a prompt about
code. The contract was written first (`docs/openapi.yaml`), including
`409 DOUBLE_BOOKING` and the half-open interval rule — a slot ending at 11:00
leaves 11:00 bookable. The agent was then asked to implement the contract.
The overlap query it produced was correct on the first pass:

```ts
startTime: { $lt: endTime },
endTime:   { $gt: startTime },
```

Nothing in Lab 4 had to be corrected about the comparison itself. What went
wrong was everything around it, and the three incidents are in
`lab4-steering-log.md`: the seed script left reservations pointing at deleted
resources, a changed service signature broke its caller in another file, and a
new route pattern collided with an existing one.

**The failure the tools could not see.** Two of those three were caught by
`tsc` and by `@redocly/cli`. The first was caught by nothing: types checked,
lint passed, every endpoint returned 200, and three of five reservations in
the database pointed at resources that no longer existed. The same shape of
problem returned in Lab 7, where tests written for the overlap rule found that
three concurrent requests for one window were all accepted — the check is a
read followed by a write, and the agent had implemented exactly what was
asked.

**How it was corrected without writing syntax.** By naming the invariant and
the constraint, and leaving the mechanism to the agent:

> "`npm run seed` deletes all resources and inserts them with new ObjectIds,
> but leaves the reservations collection untouched, so old reservations point
> at resources that no longer exist. Fix the seed so it clears reservations
> too. Keep the database access in the service layer — `seed.ts` must not call
> the model directly."

For the race, the steering was the same in form: _two concurrent identical
bookings must be impossible, and the fix belongs in the schema, not in the
service_. The agent produced the unique partial index on
`{ resourceId, startTime, endTime }` over the active statuses, and the service
now reports the duplicate-key error as 409. Neither correction contained a
line of implementation.

**Cost.** Three corrections in Lab 4, one in Lab 7. No loop: each correction
was accepted on the first attempt.

### Feature B — The auto-healing CI pipeline (Lab 8)

The worst steering cost of the semester, and the most instructive, because
almost none of it was the agent's fault.

| Attempt | Commit    | What broke                                                                                                                        |
| ------- | --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1       | `e499f3f` | Hand-rolled POST to `models.github.ai` → `SyntaxError: Unexpected token 'O', "OK" is not valid JSON`                              |
| 2       | `cbf781f` | Switched to the official `actions/ai-inference@v1` → same dead endpoint, `Cannot use 'in' operator to search for 'choices' in OK` |
| 3       | `b7facb0` | Repointed at the Anthropic Messages API → `Headers.append: "***\n ***" is an invalid header value`                                |
| 4       | `490e826` | Whitespace stripped from the credential → `429 rate_limit_error`, four retries over 5m32s                                         |
| 5       | `67052da` | Same call on a cheaper model → 429 again, so the model was not the variable                                                       |
| 6       | `0ecaea5` | Prompt piped through the Claude Code CLI → agent produced the patch; PR creation failed on a repository setting                   |
| 7       | —         | Setting changed by hand → run `44024291584` green end to end                                                                      |

**Hallucination, and how it was caught.** The lab sheet, and the agent
following it, both assumed GitHub Models was a working free inference
endpoint. It had been retired; every path under `models.github.ai` answered
HTTP 200 with the `text/plain` body `OK`. The agent's first instinct was to
treat this as its own bug and keep editing the parser. That is the failure
loop: a plausible local explanation for a problem that is not local. It was
broken by refusing the next patch and asking for the assumption to be tested
instead — run the official action unmodified, and if it fails the same way,
the endpoint is gone, not the code. It failed the same way.

**The second loop was mine, not the agent's.** Three runs were spent treating
429 as a quota to wait out. The evidence against that reading was already
there: the same 429 on two different models, immediately, with no successful
call in between. A subscription token is scoped to the Claude Code client, not
to the Messages API. Once that was stated, the fix was one step.

**One genuine agent bug, found by reading its output.** The runner ranks
source files by how strongly the failure log implicates them, and it ranked
`src/config/env.ts` first for a reservation bug. The cause: Jest prints a
_passing_ suite's console output under the same `●` bullet as a failure, and
`dotenv` logs during startup. The first fix (cut at the next `PASS`) still
broke when a passing suite printed first; the second tracks `FAIL`/`PASS`
headers statefully and was verified against a synthetic log before being
pushed.

**Cost.** Seven CI runs on the breaking branch, six attempts, one real bug.
The run history still shows all of it: eighteen runs, ten green, eight red —
and every red one is either the deliberately broken branch or an auto-fix job
that could not reach a model. `main` has never been red.

### Contrast — Playwright E2E (Lab 9), for comparison

Worth recording because it is the opposite case. Four Gherkin scenarios were
written first, then transcribed into specs, and the suite passed on the first
run in both browsers. One correction was needed, and it was environmental:
macOS 14 can only install Playwright's "special" WebKit build, whose protocol
the current release cannot drive, so WebKit is excluded with the reason stated
in the config.

The difference is not that Lab 9 was easier. It is that by Lab 9 the rules the
agent needed were already in the file — locators must be user-facing, the
feature file leads, the suite owns its data — so they did not have to be
discovered through failures. The steering cost of a lab is paid either in
corrections during it, or in rules written after the previous one.

---

## Part 3 — Reflection: from writing syntax to auditing a system

Across eleven weeks the work that took my time moved away from the keyboard.
In Lab 1 I reviewed code the way I would review my own: line by line, looking
for mistakes I would have made. By Lab 10 I was reading diffs for intent, and
spending my attention on two questions the agent cannot answer for itself — is
this the right thing to build, and is there a check that will catch it when it
drifts.

The clearest marker of the shift is where my corrections landed. Early ones
were about syntax and mechanics: an import extension, an unsupported language
feature, a signature that broke its caller. Later ones were about invariants
and boundaries: two concurrent bookings must be impossible, identity comes
from the token and not the body, a patch that makes a build green by editing a
test is not a fix. Those corrections never contained implementation. I stated
the property that had to hold and the constraint it had to hold under, and the
agent produced the index, the middleware, the guard.

That only works if the properties are written down somewhere the agent reads
every time. `AGENTS.md` doubled over the semester, and almost every addition
was a rule bought with a failure — which is also why one rule had to be
deleted: it had been written early, it no longer described the code, and the
agent obeyed it faithfully into duplication across every controller. A stale
rule is worse than no rule.

What I verify has changed too. Tests, coverage, the contract linter, the
security scanner and the type checker run on every push, so I no longer read
code for anything a machine can see. What is left is the category none of them
cover: whether the data still makes sense, whether an endpoint should exist at
all, and whether the system can be handed to someone else and understood.

_(319 words.)_

---

## Appendix — Reproducing the evidence

```bash
# Context file growth, per commit that touched it
git log --follow --reverse --format='%h %s' -- AGENTS.md
git show ffed495:AGENTS.md | wc -lw
git show e7925a1:AGENTS.md | wc -lw

# The Lab 8 attempt sequence
git log --oneline e499f3f..e60c662

# CI run history, including the seven runs on the breaking branch
gh run list --limit 100

# The incident logs written at the time
docs/lab4-steering-log.md
docs/lab6-refactor-audit.md
```
