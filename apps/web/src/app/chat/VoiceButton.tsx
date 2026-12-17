"use client";

// PS-60: voice memo in. The mic button uses the browser's SpeechRecognition
// API and puts the words in the composer. It never sends: the user taps Send.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Icon from "../components/Icon";
import {
  dictationText,
  foldResults,
  voiceErrorMessage,
  type SpeechRecognitionCtor,
  type SpeechRecognitionLike,
} from "./voice";

type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
};

function speechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as SpeechWindow;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const subscribeNoop = () => () => {};
const clientSupported = () => speechRecognitionCtor() !== null;
const serverSupported = () => false;

type Props = {
  /** The composer text now, including any interim dictation. */
  value: string;
  onChange: (next: string) => void;
  /** The chat error bar. `null` clears it when a new dictation starts. */
  onError: (message: string | null) => void;
  onListeningChange: (listening: boolean) => void;
  /** The open thread. A thread change or close stops the microphone. */
  threadId: string | null;
};

export default function VoiceButton({
  value,
  onChange,
  onError,
  onListeningChange,
  threadId,
}: Props) {
  const supported = useSyncExternalStore(subscribeNoop, clientSupported, serverSupported);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const sessionRef = useRef({ final: "", interim: "" });
  const callbacksRef = useRef({ onChange, onError, onListeningChange });
  const threadRef = useRef(threadId);

  useEffect(() => {
    callbacksRef.current = { onChange, onError, onListeningChange };
  });

  const finish = () => {
    recognitionRef.current = null;
    setListening(false);
    callbacksRef.current.onListeningChange(false);
  };

  // A closed or switched thread must let go of the microphone. Words already
  // in the composer stay with the shared draft, like typed text.
  useEffect(() => {
    if (threadRef.current === threadId) return;
    threadRef.current = threadId;
    recognitionRef.current?.abort();
  }, [threadId]);

  useEffect(() => () => {
    const rec = recognitionRef.current;
    if (!rec) return;
    recognitionRef.current = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    rec.abort();
    // The page must not stay locked to a mic that just went away.
    callbacksRef.current.onListeningChange(false);
  }, []);

  if (!supported) return null;

  const start = () => {
    const Ctor = speechRecognitionCtor();
    if (!Ctor || !threadId || recognitionRef.current) return;
    callbacksRef.current.onError(null);

    const base = value;
    const rec = new Ctor();
    rec.lang = navigator.language || "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    sessionRef.current = { final: "", interim: "" };

    rec.onresult = (event) => {
      if (recognitionRef.current !== rec) return;
      const session = sessionRef.current;
      const next = foldResults(
        { final: session.final, interim: session.interim },
        event.results,
        event.resultIndex
      );
      sessionRef.current = { final: next.final, interim: next.interim };
      callbacksRef.current.onChange(dictationText(base, next.final, next.interim));
    };
    rec.onerror = (event) => {
      const message = voiceErrorMessage(event.error);
      if (message) callbacksRef.current.onError(message);
      if (recognitionRef.current === rec) finish();
    };
    rec.onend = () => {
      if (recognitionRef.current === rec) finish();
    };

    recognitionRef.current = rec;
    try {
      rec.start();
      setListening(true);
      callbacksRef.current.onListeningChange(true);
    } catch {
      recognitionRef.current = null;
      callbacksRef.current.onError("Voice input could not start. Try again.");
    }
  };

  const stop = () => {
    const rec = recognitionRef.current;
    if (!rec) return;
    try {
      rec.stop();
    } catch {
      // Already stopped; onend will clear the button.
    }
  };

  const toggle = () => {
    if (listening) stop();
    else start();
  };

  return (
    <>
      <button
        type="button"
        className={listening ? "chat-mic is-listening" : "chat-mic"}
        onClick={toggle}
        disabled={!threadId}
        aria-label={listening ? "Stop voice input" : "Start voice input"}
        title={listening ? "Stop voice input" : "Dictate a message"}
      >
        <Icon name={listening ? "stop" : "mic"} size={20} />
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {listening ? "Listening. Speak now." : ""}
      </span>
    </>
  );
}
