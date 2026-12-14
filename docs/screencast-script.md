# Screencast script — 5 minutes

What to say and what to have on screen. Unedited single take, so rehearse once
with the timer and then record.

## Before you start recording

Have these open and ready, in this order:

1. **Browser tab 1** — the deployed application at
   https://campushub-backend-f09k.onrender.com. Open it a minute early: the
   free instance sleeps after fifteen minutes and takes thirty to sixty
   seconds to wake. Wait until the resource list has loaded before recording.
2. **Browser tab 2** — the GitHub Actions page for this repository, filtered
   to `main`, showing green runs.
3. **Browser tab 3** — the pull request the auto-fix agent opened (PR #1).
4. **Editor** — `AGENTS.md` open, scrolled to §4 "Identity and access", with
   `src/middleware/auth.ts` in a second tab.
5. **Terminal** — in the repository root, cleared, with nothing running.

The demo runs against the deployed instance, which the lab requires. Do not
record the local stack for this section.

---

## 0:00–0:20 — What this is

> "CampusHub is a campus resource reservation system — students book rooms,
> equipment and labs for a time slot. It is an Express API with a React
> front end on MongoDB. What makes it a CS 5500 project is that an AI agent
> wrote the code and I steered and audited it, under a context file I will
> show in a minute."

Screen: the application home page, resource list visible.

## 0:20–2:00 — Live demo

**Book a room (about 40 seconds).**

> "I am signed in as `user-456`. I filter by ROOM, pick Study Room 302,
> choose tomorrow at 10:00 to 11:00, and request the booking."

Click: `ROOM` filter → `Study Room 302` → fill Start and End → **Request
booking**.

> "The confirmation names the reservation and its status, and it appears in My
> bookings as PENDING."

**Trigger the conflict (about 40 seconds).**

> "Now the case the whole project is really about. I change the student id to
> `user-789` — a different student — and ask for the same resource and the
> same hour."

Change **Student id** to `user-789`, fill the same Start and End, click
**Request booking**.

> "409 DOUBLE_BOOKING. Not a generic failure — the backend's error code is
> carried through to the user. And it is enforced by a unique partial index in
> MongoDB, not only by a check in the service, because the check is a read
> followed by a write and two simultaneous requests can both pass it. That bug
> was found by a test in Lab 7."

**Show the bookings list (about 30 seconds).**

> "The second student has no bookings, because the request was refused. Back
> as `user-456` the reservation is still there, and I can cancel it — which
> frees the slot immediately, since the overlap check only counts active
> reservations."

Switch the student id back, show the list, click **Cancel**.

## 2:00–4:00 — Agent steering

Switch to the editor, `AGENTS.md` visible.

> "This is the context file every agent in this repository reads. It started
> at 236 lines in Lab 1 and it is 511 now, and almost every addition was
> bought with a failure."

Scroll to §4 **Identity and access**.

> "Take one: in Lab 10 the security audit found that anyone who knew a
> reservation id could cancel anyone's booking. Classic IDOR. The fix was not
> me writing the middleware — it was telling the agent two things: identity
> comes from the token and never from the request body, and ownership gets
> checked on the row the service has already loaded, so there is no second
> read and no gap between the check and the write."

Switch to `src/middleware/auth.ts`, scroll to the comment block at the top.

> "The agent produced this, including the reasoning in the comment. My
> correction contained no syntax."

Switch back to `AGENTS.md`, scroll to §8 **Continuous integration**.

> "And one rule that exists purely to stop an agent taking the cheap way out:
> the auto-fix agent may write only under `src/`, never into a test. A green
> build bought by deleting an assertion is not a fix."

Optional, if time allows — open the browser tab with PR #1.

> "That is the auto-healing pipeline from Lab 8. I broke the overlap check on
> a branch, CI failed, and the agent read the Jest log, found the two
> operators I had changed, fixed them, re-ran the suite, and opened this pull
> request with its own diagnosis. I reviewed the diff before anything merged —
> that checklist at the bottom is the human-in-the-loop step."

## 4:00–5:00 — CI and tests

Switch to the GitHub Actions tab.

> "Every push runs lint, typecheck and the full suite. Main is green and has
> never been red; the failures in this history are the branch I broke on
> purpose."

Switch to the terminal and run:

```bash
npm test
```

> "125 tests — unit, Supertest integration, access control, injection. Service
> and controller coverage is 97 percent, and the threshold is enforced at 80,
> so a drop fails the run."

Then:

```bash
npm run test:e2e -- --project=chromium
```

> "And the Playwright journeys from Lab 9, driving the real browser against
> the real API: book, conflict, cancel, and the resource that is out of
> service. Four scenarios, written in Gherkin first."

Close:

> "That is CampusHub — written by an agent, constrained by a context file, and
> verified by tests I can point at."

---

## Timing notes

- The two demo clicks are the easiest place to lose thirty seconds. Have the
  dates typed once before recording so you know the field's behaviour.
- `npm test` takes about 4 seconds; `npm run test:e2e` about 7 on one browser.
  Both fit, but start them while you are still talking.
- If the deployed instance is asleep, say so rather than waiting silently.
