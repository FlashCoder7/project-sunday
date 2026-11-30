"use client";

// The "start a fresh thread?" card (PS-11).
//
// A question with two exits, above the composer. It never moves the message the
// owner already sent and it never creates a thread on its own: the sheet's cap
// confirm still decides which thread would be archived.

type Props = {
  onDismiss: () => void;
  onNewThread: () => void;
};

export default function DriftPrompt({ onDismiss, onNewThread }: Props) {
  return (
    <div className="drift" role="status">
      <p className="drift-text">This looks like a new topic. Start a fresh thread?</p>
      <div className="drift-actions">
        <button className="btn" onClick={onDismiss}>
          Keep here
        </button>
        <button className="btn btn-primary" onClick={onNewThread}>
          New thread
        </button>
      </div>
    </div>
  );
}
