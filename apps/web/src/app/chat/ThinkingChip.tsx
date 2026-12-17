"use client";

import { THINKING_OPTIONS, type ThinkingLevel } from "./thinking";
import "./ThinkingChip.css";

export default function ThinkingChip({
  value,
  onChange,
  disabled = false,
}: {
  value: ThinkingLevel;
  onChange: (level: ThinkingLevel) => void;
  disabled?: boolean;
}) {
  return (
    <div className="thinking-bar" role="group" aria-label="Thinking level">
      <span className="thinking-label label">Thinking</span>
      {THINKING_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          className={`chip thinking-option${value === option.value ? " chip-primary" : ""}`}
          aria-pressed={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
