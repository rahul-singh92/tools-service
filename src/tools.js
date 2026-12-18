import { ToolError, assertCanAccessStudent } from "./auth.js";

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "to", "of", "in",
  "on", "for", "with", "at", "by", "from", "as", "do", "does", "did", "can",
  "could", "would", "should", "i", "my", "me", "we", "our", "you", "your",
  "it", "its", "this", "that", "what", "when", "where", "how", "who", "if",
  "or", "and", "there", "get", "have", "has", "about", "there", "any"
]);

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

function formatSession(s) {
  return {
    session_id: s.session_id,
    student_id: s.student_id,
    type: s.type,
    mentor_name: s.mentor_name,
    start: s.start,
    duration_min: s.duration_min,
    status: s.status,
    summary: s.summary_for_family ? s.summary_for_family : null,
  };
}

function isValidIsoDate(str) {
  if (typeof str !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const d = new Date(`${str}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(str);
}

function getIstDateString(date) {
  const istMs = date.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function isWinterBreakIst(date) {
  const md = getIstDateString(date).slice(5); // "MM-DD"
  return md >= "12-30" || md <= "01-03";
}

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

export const toolHandlers = {
  list_students(store, caller, args) {
    const nameFilter = args?.name;
    if (nameFilter !== undefined && nameFilter !== null && typeof nameFilter !== "string") {
      throw new ToolError("invalid_request", "name must be a string.");
    }

    const query = typeof nameFilter === "string" ? nameFilter.trim().toLowerCase() : "";

    const students = store.students
      .filter((s) => caller.allowedStudentIds.has(s.student_id))
      .filter((s) => (!query ? true : s.name.toLowerCase().includes(query)))
      .map((s) => ({
        student_id: s.student_id,
        name: s.name,
        grade: s.grade,
        coach_id: s.coach_id,
        status: s.status,
      }));

    return { students };
  },

  get_roadmap(store, caller, args) {
    const studentId = assertCanAccessStudent(caller, args?.student_id);
    const roadmap = store.roadmapsByStudentId.get(studentId);
    if (!roadmap) {
      throw new ToolError("not_found", `No roadmap found for student ${studentId}.`);
    }
    return {
      student_id: roadmap.student_id,
      updated_at: roadmap.updated_at,
      goals: roadmap.goals,
    };
  },

  list_sessions(store, caller, args) {
    const studentId = assertCanAccessStudent(caller, args?.student_id);
    const status = args?.status;

    if (status !== undefined && status !== null && status !== "upcoming" && status !== "past") {
      throw new ToolError("invalid_request", "status must be 'upcoming', 'past', or omitted.");
    }

    let sessions = store.sessions.filter((s) => s.student_id === studentId);

    if (status === "upcoming") {
      sessions = sessions.filter(
        (s) => new Date(s.start) >= store.now && s.status === "scheduled"
      );
    } else if (status === "past") {
      sessions = sessions.filter(
        (s) => new Date(s.start) < store.now || s.status === "completed"
      );
    }

    sessions.sort((a, b) => new Date(a.start) - new Date(b.start));

    return { sessions: sessions.map(formatSession) };
  },

  get_progress(store, caller, args) {
    const studentId = assertCanAccessStudent(caller, args?.student_id);
    const from = args?.from;
    const to = args?.to;

    if (from !== undefined && from !== null && !isValidIsoDate(from)) {
      throw new ToolError("invalid_request", "'from' must be a valid YYYY-MM-DD date.");
    }
    if (to !== undefined && to !== null && !isValidIsoDate(to)) {
      throw new ToolError("invalid_request", "'to' must be a valid YYYY-MM-DD date.");
    }
    if (from && to && from > to) {
      throw new ToolError("invalid_request", "'from' date cannot be after 'to' date.");
    }

    const entries = store.progressLogs
      .filter((l) => l.student_id === studentId)
      .filter((l) => (!from || l.date >= from) && (!to || l.date <= to))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((l) => ({
        log_id: l.log_id,
        student_id: l.student_id,
        date: l.date,
        text: l.text,
      }));

    return { entries };
  },

  search_faqs(store, caller, args) {
    if (typeof args?.query !== "string" || !args.query.trim()) {
      throw new ToolError("invalid_request", "query must be a non-empty string.");
    }

    const queryTokens = tokenize(args.query);
    if (queryTokens.length === 0) {
      return { results: [] };
    }

    // Internal FAQs are visible only to coaches
    const visibleFaqs = store.faqs.filter(
      (f) => f.audience === "all" || caller.role === "coach"
    );

    const scored = [];
    for (const faq of visibleFaqs) {
      const qTokens = new Set(tokenize(faq.question));
      const aTokens = new Set(tokenize(faq.answer));
      const qText = faq.question.toLowerCase();

      let score = 0;
      let matchedTokens = 0;

      for (const token of queryTokens) {
        if (qTokens.has(token)) {
          score += 3;
          matchedTokens += 1;
        } else if (aTokens.has(token)) {
          score += 1.5;
          matchedTokens += 1;
        } else if (qText.includes(token) && token.length >= 4) {
          score += 1;
          matchedTokens += 1;
        }
      }

      const coverage = matchedTokens / queryTokens.length;
      if (score >= 2.5 && coverage >= 0.4) {
        scored.push({ faq, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);

    return {
      results: scored.map(({ faq }) => ({
        faq_id: faq.faq_id,
        question: faq.question,
        answer: faq.answer,
        updated_at: faq.updated_at,
      })),
    };
  },

  reschedule_session(store, caller, args) {
    if (typeof args?.session_id !== "string" || !args.session_id.trim()) {
      throw new ToolError("invalid_request", "session_id is required.");
    }
    if (typeof args?.new_datetime !== "string" || !args.new_datetime.trim()) {
      throw new ToolError("invalid_request", "new_datetime is required in ISO-8601 format.");
    }

    const sessionId = args.session_id.trim().toUpperCase();
    const session = store.sessionsById.get(sessionId);
    if (!session) {
      throw new ToolError("not_found", `Session ${sessionId} not found.`);
    }

    // Enforce privacy before revealing any business-rule errors
    assertCanAccessStudent(caller, session.student_id);

    const student = store.studentsById.get(session.student_id);
    if (student?.status === "paused") {
      throw new ToolError("invalid_request", "Cannot reschedule sessions for a paused student.");
    }

    if (session.status !== "scheduled") {
      throw new ToolError("invalid_request", `Cannot reschedule a session with status '${session.status}'.`);
    }

    const currentStart = new Date(session.start);
    if (currentStart <= store.now) {
      throw new ToolError("invalid_request", "Cannot reschedule a session that has already passed.");
    }

    if (currentStart.getTime() - store.now.getTime() < TWELVE_HOURS_MS) {
      throw new ToolError("invalid_request", "Sessions require at least 12 hours' notice to reschedule.");
    }

    // Require explicit timezone offset or Z to avoid ambiguous local times
    const rawNewDt = args.new_datetime.trim();
    if (!/(Z|[+-]\d{2}:\d{2})$/.test(rawNewDt)) {
      throw new ToolError(
        "needs_clarification",
        "new_datetime must include a timezone offset (e.g., +05:30 or Z)."
      );
    }

    const newStart = new Date(rawNewDt);
    if (Number.isNaN(newStart.getTime())) {
      throw new ToolError("invalid_request", "new_datetime is not a valid ISO-8601 datetime.");
    }

    if (newStart <= store.now) {
      throw new ToolError("invalid_request", "new_datetime must be in the future.");
    }

    if (isWinterBreakIst(newStart)) {
      throw new ToolError("invalid_request", "Cannot schedule sessions during the winter break (30 Dec to 3 Jan).");
    }

    const yearMonth = getIstDateString(store.now).slice(0, 7);
    if (store.getMonthlyRescheduleCount(session.student_id, yearMonth) >= 3) {
      throw new ToolError("invalid_request", "Student has reached the limit of 3 reschedules this month.");
    }

    // Check for overlapping scheduled sessions for the same student or mentor
    const newEndMs = newStart.getTime() + session.duration_min * 60 * 1000;
    for (const other of store.sessions) {
      if (other.session_id === session.session_id || other.status !== "scheduled") continue;
      const otherStartMs = new Date(other.start).getTime();
      const otherEndMs = otherStartMs + other.duration_min * 60 * 1000;
      const overlaps = newStart.getTime() < otherEndMs && otherStartMs < newEndMs;
      if (overlaps && (other.student_id === session.student_id || other.mentor_id === session.mentor_id)) {
        throw new ToolError("invalid_request", "The requested time conflicts with another scheduled session.");
      }
    }

    const oldStart = session.start;
    session.start = rawNewDt;
    store.incrementMonthlyRescheduleCount(session.student_id, yearMonth);

    store.appendActionLog({
      tool: "reschedule_session",
      caller_id: caller.callerId,
      role: caller.role,
      student_id: session.student_id,
      session_id: session.session_id,
      old_start: oldStart,
      new_start: rawNewDt,
    });

    return { session: formatSession(session) };
  },

  escalate_to_coach(store, caller, args) {
    const studentId = assertCanAccessStudent(caller, args?.student_id);
    if (typeof args?.reason !== "string" || !args.reason.trim()) {
      throw new ToolError("invalid_request", "reason must be a non-empty string.");
    }
    if (typeof args?.summary !== "string" || !args.summary.trim()) {
      throw new ToolError("invalid_request", "summary must be a non-empty string.");
    }

    const student = store.studentsById.get(studentId);
    const taskId = store.nextTaskId();
    const task = {
      task_id: taskId,
      student_id: studentId,
      coach_id: student.coach_id,
      reason: args.reason.trim(),
    };

    store.appendActionLog({
      tool: "escalate_to_coach",
      caller_id: caller.callerId,
      role: caller.role,
      ...task,
      summary: args.summary.trim(),
    });

    return { task };
  },

  log_feedback(store, caller, args) {
    const studentId = assertCanAccessStudent(caller, args?.student_id);
    if (typeof args?.text !== "string" || !args.text.trim()) {
      throw new ToolError("invalid_request", "text must be a non-empty string.");
    }

    const feedbackId = store.nextFeedbackId();
    const feedback = {
      feedback_id: feedbackId,
      student_id: studentId,
    };

    store.appendActionLog({
      tool: "log_feedback",
      caller_id: caller.callerId,
      role: caller.role,
      ...feedback,
      text: args.text.trim(),
    });

    return { feedback };
  },
};
