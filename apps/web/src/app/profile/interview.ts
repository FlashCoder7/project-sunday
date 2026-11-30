// Interview progress (PS-13). The interview itself runs in chat and is owned by
// the worker (apps/worker/interview.py); this is only the read side, for the
// card on Profile.
//
// The script lives in the repo so the order is deterministic, and this mirrors
// its shape: changing a group's question count there must change it here too
// (tests/interview covers the arithmetic, not the copy).

export type InterviewStatus = "active" | "paused" | "done";

export type InterviewState = {
  status: InterviewStatus;
  group_idx: number;
  q_idx: number;
  updated_at: string;
};

export const GROUPS = [
  { id: "goals", title: "Goals", questions: 2 },
  { id: "routines", title: "Routines", questions: 3 },
  { id: "work", title: "Work and projects", questions: 2 },
  { id: "people", title: "People", questions: 2 },
  { id: "places", title: "Places and travel", questions: 4 },
  { id: "reporting", title: "How I report to you", questions: 4 },
] as const;

/** 17 with the current script; the worker's TOTAL_QUESTIONS. */
export const TOTAL_QUESTIONS = GROUPS.reduce((n, g) => n + g.questions, 0);

export function isInterviewState(x: unknown): x is InterviewState {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    (o.status === "active" || o.status === "paused" || o.status === "done") &&
    typeof o.group_idx === "number" &&
    typeof o.q_idx === "number"
  );
}

export type InterviewProgress = {
  /** A row exists, so the interview has been started at least once. */
  started: boolean;
  finished: boolean;
  /** Questions already asked and done with. */
  answered: number;
  total: number;
  /** 0-100, rounded, for the bar. */
  percent: number;
  /** The group the next question belongs to; null when nothing is being asked. */
  groupTitle: string | null;
  /** 1-based number of the question that is waiting, or null when finished. */
  questionNumber: number | null;
};

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(Math.max(Math.trunc(n), lo), hi);
}

/**
 * Where the interview is, defensively: a row written by a newer script (or a
 * hand-edited one) must not crash the page, so indices are clamped and a
 * `group_idx` past the end counts as finished.
 */
export function interviewProgress(state: InterviewState | null): InterviewProgress {
  if (!state) {
    return {
      started: false,
      finished: false,
      answered: 0,
      total: TOTAL_QUESTIONS,
      percent: 0,
      groupTitle: null,
      questionNumber: null,
    };
  }

  if (state.status === "done" || state.group_idx >= GROUPS.length) {
    return {
      started: true,
      finished: true,
      answered: TOTAL_QUESTIONS,
      total: TOTAL_QUESTIONS,
      percent: 100,
      groupTitle: null,
      questionNumber: null,
    };
  }

  const groupIdx = clamp(state.group_idx, 0, GROUPS.length - 1);
  const group = GROUPS[groupIdx];
  const qIdx = clamp(state.q_idx, 0, group.questions - 1);
  const before = GROUPS.slice(0, groupIdx).reduce((n, g) => n + g.questions, 0);
  const answered = before + qIdx;

  return {
    started: true,
    finished: false,
    answered,
    total: TOTAL_QUESTIONS,
    percent: Math.round((answered / TOTAL_QUESTIONS) * 100),
    groupTitle: group.title,
    questionNumber: answered + 1,
  };
}
