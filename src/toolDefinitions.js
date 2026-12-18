export const TOOL_DEFINITIONS = [
  {
    name: "list_students",
    description:
      "List the students the current caller is authorized to view or act for. Call this first when you need a student_id (for example, when a parent has multiple children or a coach refers to a student by name). Optionally filter by a case-insensitive name substring. If multiple students match a name, ask the user to clarify which student they mean.",
    input_schema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Optional case-insensitive substring to filter students by name.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_roadmap",
    description:
      "Fetch a student's personal roadmap, including goals, milestones, statuses (done, in_progress, not_started), and due dates. Returns 'not_found' if the student does not have a roadmap yet, and 'forbidden' if the caller cannot access this student.",
    input_schema: {
      type: "object",
      properties: {
        student_id: {
          type: "string",
          description: "The student's ID (e.g., 'ST001').",
        },
      },
      required: ["student_id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_sessions",
    description:
      "List a student's mentor sessions sorted by start time (earliest first). Use status='upcoming' for future scheduled sessions, status='past' for completed or past sessions, or omit status for all sessions. Only family-safe summaries are returned; internal notes are never exposed.",
    input_schema: {
      type: "object",
      properties: {
        student_id: {
          type: "string",
          description: "The student's ID (e.g., 'ST001').",
        },
        status: {
          type: "string",
          enum: ["upcoming", "past"],
          description: "Optional filter: 'upcoming' or 'past'. Omit to return all sessions.",
        },
      },
      required: ["student_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_progress",
    description:
      "Retrieve dated coach progress log entries for a student, sorted earliest first. Optional 'from' and 'to' dates (YYYY-MM-DD) are inclusive. Returns an empty list if no entries exist in the range.",
    input_schema: {
      type: "object",
      properties: {
        student_id: {
          type: "string",
          description: "The student's ID (e.g., 'ST012').",
        },
        from: {
          type: "string",
          description: "Optional inclusive start date in YYYY-MM-DD format.",
        },
        to: {
          type: "string",
          description: "Optional inclusive end date in YYYY-MM-DD format.",
        },
      },
      required: ["student_id"],
      additionalProperties: false,
    },
  },
  {
    name: "search_faqs",
    description:
      "Search Alcovia program FAQs for policy or general questions (e.g., session length, refund policy, rescheduling rules, workshops). Always returns the most recent policy version. Internal-only FAQs are automatically hidden from teens and parents. If results is empty, tell the user you do not have an FAQ covering that question instead of guessing.",
    input_schema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "The user's question or keywords to search for.",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "reschedule_session",
    description:
      "Reschedule an upcoming scheduled session to a new date and time. Enforces program policy: requires at least 12 hours' notice before the original session, max 3 reschedules per student per month, no sessions during winter break (30 Dec–3 Jan IST), no double-booking, and no rescheduling for paused students or past/cancelled sessions. Returns 'needs_clarification' if new_datetime lacks a timezone offset, 'invalid_request' if a policy rule is violated, or 'forbidden' if the caller cannot access the session.",
    input_schema: {
      type: "object",
      properties: {
        session_id: {
          type: "string",
          description: "The ID of the scheduled session to move (e.g., 'S005').",
        },
        new_datetime: {
          type: "string",
          description: "The new start time in ISO-8601 format with timezone offset (e.g., '2026-12-28T17:30:00+05:30').",
        },
      },
      required: ["session_id", "new_datetime"],
      additionalProperties: false,
    },
  },
  {
    name: "escalate_to_coach",
    description:
      "Create an action task for the student's assigned coach when a request cannot be handled directly by other tools (e.g., mentor change, pausing the programme, billing issues, or sensitive concerns). Logs the task for follow-up.",
    input_schema: {
      type: "object",
      properties: {
        student_id: {
          type: "string",
          description: "The student's ID (e.g., 'ST009').",
        },
        reason: {
          type: "string",
          description: "Short category or reason for escalation (e.g., 'mentor_change', 'pause_request').",
        },
        summary: {
          type: "string",
          description: "Clear summary of the user's request and relevant context for the coach.",
        },
      },
      required: ["student_id", "reason", "summary"],
      additionalProperties: false,
    },
  },
  {
    name: "log_feedback",
    description:
      "Record feedback or a complaint associated with a student. Use when a teen, parent, or coach shares feedback about a session, workshop, mentor, or the programme.",
    input_schema: {
      type: "object",
      properties: {
        student_id: {
          type: "string",
          description: "The student's ID (e.g., 'ST010').",
        },
        text: {
          type: "string",
          description: "The feedback or complaint text.",
        },
      },
      required: ["student_id", "text"],
      additionalProperties: false,
    },
  },
];
