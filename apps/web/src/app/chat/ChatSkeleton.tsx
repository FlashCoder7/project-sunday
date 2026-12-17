"use client";

// PS-59: the chat used to show the "Hey there" empty state while the thread's
// history was still loading. This keeps the screen honest until the read lands.
export function ChatSkeleton() {
  return (
    <div className="chat-skeleton" role="status" aria-label="Loading messages" aria-busy="true">
      <span className="skeleton chat-skel-line chat-skel-user" />
      <span className="skeleton chat-skel-line chat-skel-reply" />
      <span className="skeleton chat-skel-line chat-skel-reply short" />
      <span className="skeleton chat-skel-line chat-skel-user short" />
    </div>
  );
}
