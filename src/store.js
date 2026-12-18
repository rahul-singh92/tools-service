import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.resolve(process.cwd(), "data");
const ACTIONS_LOG_PATH = path.resolve(process.cwd(), "actions_log.jsonl");

function readJson(filename) {
  const fullPath = path.join(DATA_DIR, filename);
  return JSON.parse(fs.readFileSync(fullPath, "utf-8"));
}

export function normalizeDate(raw) {
  if (typeof raw !== "string") return raw;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dmy = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return `${yyyy}-${mm}-${dd}`;
  }
  return trimmed;
}

export class Store {
  constructor() {
    this.reset();
  }

  reset() {
    this.meta = readJson("meta.json");
    this.now = new Date(this.meta.now);

    // Students
    const rawStudents = readJson("students.json");
    this.students = rawStudents.map((s) => ({
      ...s,
      student_id: s.student_id.trim().toUpperCase(),
      name: s.name.trim(),
      coach_id: s.coach_id.trim().toUpperCase(),
      parent_ids: (s.parent_ids || []).map((id) => id.trim().toUpperCase()),
    }));
    this.studentsById = new Map(this.students.map((s) => [s.student_id, s]));

    // Parents
    const rawParents = readJson("parents.json");
    this.parents = rawParents.map((p) => ({
      ...p,
      parent_id: p.parent_id.trim().toUpperCase(),
      student_ids: (p.student_ids || []).map((id) => id.trim().toUpperCase()),
    }));
    this.parentsById = new Map(this.parents.map((p) => [p.parent_id, p]));

    // Coaches
    const rawCoaches = readJson("coaches.json");
    this.coaches = rawCoaches.map((c) => ({
      ...c,
      coach_id: c.coach_id.trim().toUpperCase(),
      student_ids: (c.student_ids || []).map((id) => id.trim().toUpperCase()),
    }));
    this.coachesById = new Map(this.coaches.map((c) => [c.coach_id, c]));

    // Roadmaps
    const rawRoadmaps = readJson("roadmaps.json");
    this.roadmapsByStudentId = new Map(
      rawRoadmaps.map((r) => [r.student_id.trim().toUpperCase(), r])
    );

    // Sessions
    const rawSessions = readJson("sessions.json");
    const seenSessions = new Set();
    this.sessions = [];
    for (const s of rawSessions) {
      const id = s.session_id.trim().toUpperCase();
      if (seenSessions.has(id)) continue;
      seenSessions.add(id);
      this.sessions.push({
        ...s,
        session_id: id,
        student_id: s.student_id.trim().toUpperCase(),
      });
    }
    this.sessionsById = new Map(this.sessions.map((s) => [s.session_id, s]));

    // Progress logs
    const rawLogs = readJson("progress_logs.json");
    this.progressLogs = rawLogs.map((l) => ({
      ...l,
      student_id: l.student_id.trim().toUpperCase(),
      date: normalizeDate(l.date),
    }));

    // FAQs
    const rawFaqs = readJson("faqs.json");
    const latestFaqByQuestion = new Map();
    for (const f of rawFaqs) {
      const key = `${f.audience}::${f.question.trim().toLowerCase()}`;
      const existing = latestFaqByQuestion.get(key);
      if (!existing || f.updated_at > existing.updated_at) {
        latestFaqByQuestion.set(key, f);
      }
    }
    this.faqs = Array.from(latestFaqByQuestion.values());

    // Action tracking & counters
    this.taskCounter = 0;
    this.feedbackCounter = 0;
    this.reschedulesByStudentMonth = new Map(); // key: `${student_id}:${YYYY-MM}` -> count

    fs.writeFileSync(ACTIONS_LOG_PATH, "", "utf-8");
  }

  nextTaskId() {
    this.taskCounter += 1;
    return `T-${String(this.taskCounter).padStart(4, "0")}`;
  }

  nextFeedbackId() {
    this.feedbackCounter += 1;
    return `FB-${String(this.feedbackCounter).padStart(4, "0")}`;
  }

  getMonthlyRescheduleCount(studentId, yearMonth) {
    return this.reschedulesByStudentMonth.get(`${studentId}:${yearMonth}`) || 0;
  }

  incrementMonthlyRescheduleCount(studentId, yearMonth) {
    const key = `${studentId}:${yearMonth}`;
    this.reschedulesByStudentMonth.set(key, (this.reschedulesByStudentMonth.get(key) || 0) + 1);
  }

  appendActionLog(entry) {
    const record = {
      timestamp: this.meta.now,
      ...entry,
    };
    fs.appendFileSync(ACTIONS_LOG_PATH, JSON.stringify(record) + "\n", "utf-8");
  }
}
