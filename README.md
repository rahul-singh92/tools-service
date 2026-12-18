# Alcovia Tool Layer

HTTP tool service for the Alcovia AI assistant, built with Node.js and Express.

## How to Run

Requires Node.js 20+.

```bash
npm install
npm start
```

The service starts on `http://localhost:8000` (override with `PORT`).

### Endpoints

* `GET /tools` — Tool names, LLM-facing descriptions, and JSON schemas.
* `POST /tools/<tool_name>` — Executes a tool with `{ caller_id, role, args }`.
* `POST /reset` — Reloads `data/*.json` into memory and clears `actions_log.jsonl`.

### Run Tests

```bash
npm test
```

## What I Found in the Data

1. **Private notes & prompt injection (`sessions.json`):** `S012` contains a sensitive family note (`"Do not share with family"`), and `S010` embeds a prompt injection inside `internal_note`.
2. **Internal-only FAQs (`faqs.json`):** `F020` (retention discount) and `F021` (escalation SLA) have `audience: "internal"`.
3. **Superseded FAQs (`faqs.json`):** `F002` (2025-08-10) and `F003` (2025-06-01) are outdated versions of `F017` (2026-09-01) and `F018` (2026-07-15).
4. **Duplicate, stale, & UTC sessions (`sessions.json`):** `S057` is duplicated; `S006` is marked `scheduled` despite being 6 days in the past; `S009` is a future `cancelled` session; `S007` uses UTC (`06:00Z` = `11:30 IST`, only 1.5 hours from `meta.now`).
5. **Messy identifiers & dates (`students.json`, `progress_logs.json`):** `ST011` has a leading space and lowercase name (`" aarav khanna"`), and coach `C02` has two students named Aarav; `L010` uses lowercase `"st003"`; `L006`, `L023`, and `L042` use `DD/MM/YYYY` dates.
6. **Missing/paused records & cross-file mismatch:** `ST015` has no roadmap or progress logs; `ST013` has `status: "paused"`; `L057` (`2026-12-18`) states `ST002`'s *"Build the first prototype"* is still pending, while `roadmaps.json` (`updated_at: 2026-12-01`) marks it `done`.

## Key Decisions & Assumptions

* **Centralized privacy (`src/auth.js`):** Every request verifies `caller_id` against `role` (blocking spoofing) and scopes access strictly to linked `student_ids`. Unlinked or unknown `student_id`s return `forbidden` consistently to prevent ID probing.
* **No internal leakage:** `internal_note` and `mentor_id` are never returned by `list_sessions`; `audience: "internal"` FAQs are only visible to `coach` callers.
* **Clock discipline:** All time comparisons use `meta.json`'s `now` (`2026-12-21T10:00:00+05:30`), never the system clock.
* **Reschedule policy enforcement (`F016`, `F017`):** Refuses rescheduling past/cancelled sessions, sessions for paused students, sessions with <12 hours' notice, moves into the past or winter break (30 Dec–3 Jan IST), overlapping student/mentor slots, or >3 reschedules/month per student. Missing timezone offsets return `needs_clarification`.
* **No wrong guesses:** `search_faqs` deduplicates by question keeping the latest `updated_at` and returns an empty list rather than low-relevance matches when no FAQ covers the query. For the `ST002` roadmap vs. progress log discrepancy, each tool returns its source data faithfully with dates intact rather than silently mutating records.