"use client";

// Thumbs up/down for one board item (PS-52b). Icon-only buttons with a 44px
// target each; the label names the item because the title beside them is
// fetched text and may be truncated.

import Icon from "../components/Icon";
import type { Vote } from "./feedback";
import "./feedback.css";

export default function VoteButtons({
  title,
  vote,
  pending,
  onVote,
}: {
  title: string;
  vote: Vote | null;
  pending: boolean;
  onVote: (next: Vote) => void;
}) {
  return (
    <span className="board-votes" role="group" aria-label={`Feedback for ${title}`}>
      <button
        type="button"
        className="icon-btn board-vote board-vote-up"
        aria-label={`Thumbs up for ${title}`}
        aria-pressed={vote === 1}
        disabled={pending}
        onClick={() => onVote(1)}
      >
        <Icon name="thumbs-up" size={18} />
      </button>
      <button
        type="button"
        className="icon-btn board-vote board-vote-down"
        aria-label={`Thumbs down for ${title}`}
        aria-pressed={vote === -1}
        disabled={pending}
        onClick={() => onVote(-1)}
      >
        <Icon name="thumbs-down" size={18} />
      </button>
    </span>
  );
}
