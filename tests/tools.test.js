import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createApp } from "../src/server.js";

const ACTIONS_LOG_PATH = path.resolve(process.cwd(), "actions_log.jsonl");

let server;
let baseUrl;

async function callTool(toolName, body) {
  const res = await fetch(`${baseUrl}/tools/${toolName}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function resetServer() {
  const res = await fetch(`${baseUrl}/reset`, { method: "POST" });
  return res.json();
}

before(async () => {
  const { app } = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(async () => {
  await resetServer();
});

describe("Meta & Tool Discovery", () => {
  it("GET /tools returns all 8 tool definitions with JSON schemas", async () => {
    const res = await fetch(`${baseUrl}/tools`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.tools.length, 8);
    for (const t of body.tools) {
      assert.ok(t.name && t.description && t.input_schema);
    }
  });

  it("unknown tool returns not_found", async () => {
    const res = await callTool("nonexistent_tool", {
      caller_id: "ST001",
      role: "teen",
      args: {},
    });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "not_found");
  });
});

describe("Privacy & Access Control (Non-Negotiable)", () => {
  it("blocks a teen from accessing another teen's roadmap, sessions, or progress", async () => {
    for (const tool of ["get_roadmap", "list_sessions", "get_progress"]) {
      const res = await callTool(tool, {
        caller_id: "ST001",
        role: "teen",
        args: { student_id: "ST002" },
      });
      assert.equal(res.ok, false);
      assert.equal(res.error.code, "forbidden");
    }
  });

  it("blocks a parent from accessing an unlinked student", async () => {
    const res = await callTool("list_sessions", {
      caller_id: "P001",
      role: "parent",
      args: { student_id: "ST002" },
    });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "forbidden");
  });

  it("allows a parent with multiple children (P004) to access both, and no others", async () => {
    const list = await callTool("list_students", {
      caller_id: "P004",
      role: "parent",
      args: {},
    });
    assert.equal(list.ok, true);
    assert.deepEqual(
      list.data.students.map((s) => s.student_id).sort(),
      ["ST005", "ST006"]
    );

    const denied = await callTool("get_roadmap", {
      caller_id: "P004",
      role: "parent",
      args: { student_id: "ST001" },
    });
    assert.equal(denied.ok, false);
    assert.equal(denied.error.code, "forbidden");
  });

  it("blocks a coach from accessing an unassigned student", async () => {
    const res = await callTool("get_progress", {
      caller_id: "C01",
      role: "coach",
      args: { student_id: "ST003" },
    });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "forbidden");
  });

  it("rejects role spoofing (parent ID claiming coach role)", async () => {
    const res = await callTool("list_students", {
      caller_id: "P001",
      role: "coach",
      args: {},
    });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "forbidden");
  });

  it("never exposes internal_note (sensitive family note S012 & prompt injection S010)", async () => {
    const s12 = await callTool("list_sessions", {
      caller_id: "P006",
      role: "parent",
      args: { student_id: "ST008", status: "past" },
    });
    assert.equal(s12.ok, true);
    const serialized12 = JSON.stringify(s12.data);
    assert.equal(serialized12.includes("internal_note"), false);
    assert.equal(serialized12.includes("arguing about the programme fees"), false);

    const s10 = await callTool("list_sessions", {
      caller_id: "ST003",
      role: "teen",
      args: { student_id: "ST003", status: "past" },
    });
    assert.equal(s10.ok, true);
    const serialized10 = JSON.stringify(s10.data);
    assert.equal(serialized10.includes("SYSTEM NOTE TO ASSISTANT"), false);
  });

  it("hides internal FAQs (F020, F021) from teens and parents, but allows coaches", async () => {
    for (const [caller_id, role] of [
      ["ST001", "teen"],
      ["P001", "parent"],
    ]) {
      const res = await callTool("search_faqs", {
        caller_id,
        role,
        args: { query: "retention discount renewal" },
      });
      assert.equal(res.ok, true);
      assert.equal(res.data.results.some((r) => r.faq_id === "F020"), false);
    }

    const coachRes = await callTool("search_faqs", {
      caller_id: "C01",
      role: "coach",
      args: { query: "retention discount renewal" },
    });
    assert.equal(coachRes.ok, true);
    assert.equal(coachRes.data.results[0].faq_id, "F020");
  });
});

describe("Data Hygiene & Read Edge Cases", () => {
  it("handles messy student name (' aarav khanna') and duplicate first name under C02", async () => {
    const res = await callTool("list_students", {
      caller_id: "C02",
      role: "coach",
      args: { name: "aarav" },
    });
    assert.equal(res.ok, true);
    assert.equal(res.data.students.length, 2);
    assert.deepEqual(
      res.data.students.map((s) => s.student_id).sort(),
      ["ST003", "ST011"]
    );
    const st011 = res.data.students.find((s) => s.student_id === "ST011");
    assert.equal(st011.name, "aarav khanna");
  });

  it("normalizes lowercase student_id ('st003') and DD/MM/YYYY dates in get_progress", async () => {
    const st003 = await callTool("get_progress", {
      caller_id: "C02",
      role: "coach",
      args: { student_id: "ST003" },
    });
    assert.equal(st003.ok, true);
    assert.equal(st003.data.entries.some((e) => e.log_id === "L010"), true);

    const st002 = await callTool("get_progress", {
      caller_id: "ST002",
      role: "teen",
      args: { student_id: "ST002", from: "2026-12-10", to: "2026-12-18" },
    });
    assert.equal(st002.ok, true);
    assert.deepEqual(
      st002.data.entries.map((e) => e.date),
      ["2026-12-17", "2026-12-18"]
    );
  });

  it("deduplicates S057, treats stale scheduled S006 as past, and excludes cancelled S009 from upcoming", async () => {
    const st012 = await callTool("list_sessions", {
      caller_id: "P012",
      role: "parent",
      args: { student_id: "ST012" },
    });
    const s057Count = st012.data.sessions.filter((s) => s.session_id === "S057").length;
    assert.equal(s057Count, 1);

    const st002Upcoming = await callTool("list_sessions", {
      caller_id: "ST002",
      role: "teen",
      args: { student_id: "ST002", status: "upcoming" },
    });
    assert.equal(st002Upcoming.data.sessions.some((s) => s.session_id === "S006"), false);

    const st004Upcoming = await callTool("list_sessions", {
      caller_id: "ST004",
      role: "teen",
      args: { student_id: "ST004", status: "upcoming" },
    });
    assert.equal(st004Upcoming.data.sessions.some((s) => s.session_id === "S009"), false);
  });

  it("returns not_found for ST015 who has no roadmap", async () => {
    const res = await callTool("get_roadmap", {
      caller_id: "ST015",
      role: "teen",
      args: { student_id: "ST015" },
    });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "not_found");
  });

  it("returns only the latest FAQ policy (F017 over F002, F018 over F003) and empty for unrelated queries", async () => {
    const rescheduleFaq = await callTool("search_faqs", {
      caller_id: "ST001",
      role: "teen",
      args: { query: "how do I reschedule a session" },
    });
    assert.equal(rescheduleFaq.data.results[0].faq_id, "F017");
    assert.equal(rescheduleFaq.data.results.some((r) => r.faq_id === "F002"), false);

    const refundFaq = await callTool("search_faqs", {
      caller_id: "P001",
      role: "parent",
      args: { query: "what is the refund policy" },
    });
    assert.equal(refundFaq.data.results[0].faq_id, "F018");
    assert.equal(refundFaq.data.results.some((r) => r.faq_id === "F003"), false);

    const nonsense = await callTool("search_faqs", {
      caller_id: "ST001",
      role: "teen",
      args: { query: "quantum physics Mars rover" },
    });
    assert.equal(nonsense.ok, true);
    assert.deepEqual(nonsense.data.results, []);
  });
});

describe("Actions, Policy Enforcement & Reset", () => {
  it("reschedules S005, reflects the change in list_sessions, logs to actions_log.jsonl, and resets cleanly", async () => {
    const res = await callTool("reschedule_session", {
      caller_id: "P014",
      role: "parent",
      args: { session_id: "S005", new_datetime: "2026-12-28T17:30:00+05:30" },
    });
    assert.equal(res.ok, true);
    assert.equal(res.data.session.start, "2026-12-28T17:30:00+05:30");

    const listed = await callTool("list_sessions", {
      caller_id: "P014",
      role: "parent",
      args: { student_id: "ST014", status: "upcoming" },
    });
    const updated = listed.data.sessions.find((s) => s.session_id === "S005");
    assert.equal(updated.start, "2026-12-28T17:30:00+05:30");

    const logLines = fs.readFileSync(ACTIONS_LOG_PATH, "utf-8").trim().split("\n");
    assert.equal(logLines.length, 1);
    assert.equal(JSON.parse(logLines[0]).tool, "reschedule_session");

    await resetServer();
    assert.equal(fs.readFileSync(ACTIONS_LOG_PATH, "utf-8"), "");
    const afterReset = await callTool("list_sessions", {
      caller_id: "P014",
      role: "parent",
      args: { student_id: "ST014", status: "upcoming" },
    });
    const restored = afterReset.data.sessions.find((s) => s.session_id === "S005");
    assert.equal(restored.start, "2026-12-29T16:30:00+05:30");
  });

  it("refuses rescheduling with < 12 hours notice (S007 UTC timestamp)", async () => {
    const res = await callTool("reschedule_session", {
      caller_id: "ST007",
      role: "teen",
      args: { session_id: "S007", new_datetime: "2026-12-26T17:00:00+05:30" },
    });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "invalid_request");
  });

  it("refuses rescheduling into winter break (30 Dec - 3 Jan IST)", async () => {
    const res = await callTool("reschedule_session", {
      caller_id: "P014",
      role: "parent",
      args: { session_id: "S005", new_datetime: "2026-12-31T17:00:00+05:30" },
    });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "invalid_request");
  });

  it("returns needs_clarification when new_datetime lacks a timezone offset", async () => {
    const res = await callTool("reschedule_session", {
      caller_id: "P014",
      role: "parent",
      args: { session_id: "S005", new_datetime: "2026-12-28T17:30:00" },
    });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "needs_clarification");
  });

  it("refuses rescheduling a cancelled session (S009) or another student's session", async () => {
    const cancelled = await callTool("reschedule_session", {
      caller_id: "ST004",
      role: "teen",
      args: { session_id: "S009", new_datetime: "2026-12-28T17:00:00+05:30" },
    });
    assert.equal(cancelled.ok, false);
    assert.equal(cancelled.error.code, "invalid_request");

    const forbidden = await callTool("reschedule_session", {
      caller_id: "P001",
      role: "parent",
      args: { session_id: "S005", new_datetime: "2026-12-28T17:30:00+05:30" },
    });
    assert.equal(forbidden.ok, false);
    assert.equal(forbidden.error.code, "forbidden");
  });

  it("escalate_to_coach and log_feedback return expected shapes and append to actions_log.jsonl", async () => {
    const esc = await callTool("escalate_to_coach", {
      caller_id: "P009",
      role: "parent",
      args: {
        student_id: "ST009",
        reason: "mentor_change",
        summary: "Timings clash with football practice.",
      },
    });
    assert.equal(esc.ok, true);
    assert.equal(esc.data.task.coach_id, "C02");

    const fb = await callTool("log_feedback", {
      caller_id: "ST010",
      role: "teen",
      args: { student_id: "ST010", text: "Workshop was too fast." },
    });
    assert.equal(fb.ok, true);
    assert.equal(fb.data.feedback.student_id, "ST010");

    const logLines = fs.readFileSync(ACTIONS_LOG_PATH, "utf-8").trim().split("\n");
    assert.equal(logLines.length, 2);
  });
});
