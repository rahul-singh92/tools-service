const VALID_ROLES = new Set(["teen", "parent", "coach"]);

export class ToolError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// Verification
export function authenticate(store, callerId, role) {
  if (typeof callerId !== "string" || !callerId.trim() || !VALID_ROLES.has(role)) {
    throw new ToolError("invalid_request", "Valid caller_id and role (teen, parent, coach) are required.");
  }

  const normalizedId = callerId.trim().toUpperCase();

  if (role === "teen") {
    const student = store.studentsById.get(normalizedId);
    if (!student) {
      throw new ToolError("forbidden", "Caller is not a recognized student.");
    }
    return {
      callerId: normalizedId,
      role,
      allowedStudentIds: new Set([student.student_id]),
    };
  }

  if (role === "parent") {
    const parent = store.parentsById.get(normalizedId);
    if (!parent) {
      throw new ToolError("forbidden", "Caller is not a recognized parent.");
    }
    return {
      callerId: normalizedId,
      role,
      allowedStudentIds: new Set(parent.student_ids),
    };
  }

  // role === "coach"
  const coach = store.coachesById.get(normalizedId);
  if (!coach) {
    throw new ToolError("forbidden", "Caller is not a recognized coach.");
  }
  return {
    callerId: normalizedId,
    role,
    allowedStudentIds: new Set(coach.student_ids),
  };
}

// Student level access control
export function assertCanAccessStudent(caller, studentId) {
  if (typeof studentId !== "string" || !studentId.trim()) {
    throw new ToolError("invalid_request", "student_id is required.");
  }
  const normalized = studentId.trim().toUpperCase();
  if (!caller.allowedStudentIds.has(normalized)) {
    throw new ToolError("forbidden", "You do not have access to this student's records.");
  }
  return normalized;
}
