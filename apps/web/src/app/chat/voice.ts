// Voice memo helpers (PS-60). Pure so the dictation and error copy are pinned
// without a browser. The browser's SpeechRecognition API supplies the events.

export type SpeechRecognitionErrorEventLike = { error: string };

export type SpeechResultLike = {
  isFinal: boolean;
  0: { transcript: string };
};

export type SpeechResultListLike = {
  length: number;
  [index: number]: SpeechResultLike | undefined;
};

export type SpeechResultEventLike = {
  resultIndex: number;
  results: SpeechResultListLike;
};

export type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
};

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export type Dictation = { final: string; interim: string };

function cleanSpeech(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Join text already in the composer with speech, with one space when both exist. */
export function addDictation(base: string, speech: string): string {
  const clean = cleanSpeech(speech);
  if (!clean) return base;
  if (!base) return clean;
  return /\s$/.test(base) ? base + clean : `${base} ${clean}`;
}

/** The composer text for a dictation session: what was there, then final, then interim. */
export function dictationText(base: string, final: string, interim: string): string {
  return addDictation(base, [final, interim].filter(Boolean).join(" "));
}

/**
 * Fold the results from `resultIndex` onward. Final results commit once; interim
 * results replace each other until the browser finalises them.
 */
export function foldResults(prev: Dictation, results: SpeechResultListLike, resultIndex: number): Dictation {
  let nextFinal = prev.final;
  const interim: string[] = [];
  for (let i = resultIndex; i < results.length; i += 1) {
    const result = results[i];
    if (!result) continue;
    const text = cleanSpeech(result[0]?.transcript ?? "");
    if (!text) continue;
    if (result.isFinal) {
      nextFinal = addDictation(nextFinal, text);
    } else {
      interim.push(text);
    }
  }
  return { final: nextFinal, interim: interim.join(" ") };
}

/** One plain sentence for the chat error bar, or null when the user stopped it. */
export function voiceErrorMessage(code: string): string | null {
  switch (code) {
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is blocked. Allow it in your browser settings and try again.";
    case "audio-capture":
      return "No microphone was found. Check your device and try again.";
    case "no-speech":
      return "No speech was heard. Tap the mic and try again.";
    case "network":
      return "Voice input needs a network connection in this browser.";
    case "language-not-supported":
      return "Voice input does not support this browser language.";
    default:
      return "Voice input stopped. Tap the mic and try again.";
  }
}
