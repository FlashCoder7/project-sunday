import Link from "next/link";

import { interviewProgress, type InterviewState } from "./interview";

// The interview card (PS-13): where the owner is, how to stop or continue, and
// a way to review what it produced. The card never writes interview_state —
// that policy belongs to the worker, and the interview is answered in chat, so
// pause and resume are phrased as what to say there.
//
// It is built from the shared classes (.card, .chip, .btn) rather than utility
// classes: globals.css resets `padding` on every element outside any layer, so
// Tailwind spacing utilities compute to 0 app-wide, and a card laid out with
// them would collapse.

const CHIP: Record<string, string> = {
  "Not started": "chip",
  "In progress": "chip chip-success",
  Paused: "chip chip-warning",
  Finished: "chip chip-primary",
};

function describe(state: InterviewState | null): { label: string; body: string; cta: string | null } {
  if (!state) {
    return {
      label: "Not started",
      body: `${interviewProgress(null).total} questions in 6 short groups, run in chat. Nothing is saved until you approve each group, and it never costs a model request.`,
      cta: "Start in chat",
    };
  }
  if (state.status === "paused") {
    return {
      label: "Paused",
      body: "Say “resume interview” in chat to pick up exactly where you left off.",
      cta: "Resume in chat",
    };
  }
  if (state.status === "done") {
    return {
      label: "Finished",
      body: "Every question has been asked. What you answered is in your profile facts or your learned rules below.",
      cta: null,
    };
  }
  return {
    label: "In progress",
    body: "Say “pause interview” in chat to stop — your place is kept.",
    cta: "Continue in chat",
  };
}

export default function InterviewView({ state }: { state: InterviewState | null }) {
  const progress = interviewProgress(state);
  const { label, body, cta } = describe(state);

  return (
    <section aria-labelledby="interview-heading" className="card col gap-3">
      <div className="interview-head">
        <h2 id="interview-heading" className="t-lg">
          The interview
        </h2>
        <span className={CHIP[label]}>{label}</span>
      </div>

      {progress.started && (
        <div className="col gap-2">
          <div
            className="interview-bar"
            role="progressbar"
            aria-label="Interview progress"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.answered}
            aria-valuetext={`${progress.answered} of ${progress.total} answered`}
          >
            <div className="interview-bar-fill" style={{ width: `${progress.percent}%` }} />
          </div>
          <p className="t-sm muted nums">
            {progress.finished
              ? `All ${progress.total} questions asked.`
              : `Question ${progress.questionNumber} of ${progress.total} · ${progress.groupTitle}`}
          </p>
        </div>
      )}

      <p className="t-sm muted">{body}</p>

      <div className="interview-actions">
        {cta && (
          <Link href="/chat" className="btn btn-primary">
            {cta}
          </Link>
        )}
        <Link href="#profile-facts" className="interview-link">
          Facts
        </Link>
        <Link href="#learned-rules" className="interview-link">
          Learned rules
        </Link>
      </div>
    </section>
  );
}
