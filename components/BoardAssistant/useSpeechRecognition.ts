"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

export type SpeechLang = "en-US" | "ru-RU" | "uk-UA";

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type RecognitionErrorEvent = { error: string };

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;

// Browsers end a recognition session on their own after some silence or time.
// We restart it until the user stops it. If nothing at all is recognized for
// this many restarts in a row, we stop so the microphone does not stay open.
const MAX_SILENT_RESTARTS = 6;

function getCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function messageFor(code: string): string | null {
  switch (code) {
    case "aborted":
    case "no-speech":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is blocked. Allow it in the browser settings.";
    case "audio-capture":
      return "No microphone found.";
    case "network":
      return "The speech service is unreachable.";
    default:
      return "Voice input failed. Try again.";
  }
}

function join(a: string, b: string): string {
  return a && b ? `${a} ${b}` : a || b;
}

function detach(recognition: Recognition) {
  recognition.onresult = null;
  recognition.onerror = null;
  recognition.onend = null;
}

export function useSpeechRecognition(options: {
  lang: SpeechLang;
  // Everything recognized since the last reset: finished phrases + the one in progress.
  onText: (text: string) => void;
}) {
  const supported = useSyncExternalStore(
    () => () => {},
    () => getCtor() !== null,
    () => false,
  );
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<Recognition | null>(null);
  const wantListeningRef = useRef(false);
  const committedRef = useRef("");
  const silentRestartsRef = useRef(0);
  const launchRef = useRef<() => void>(() => {});
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  const launch = useCallback(() => {
    const Ctor = getCtor();
    if (!Ctor) return;

    const recognition = new Ctor();
    recognition.lang = optionsRef.current.lang;
    recognition.continuous = true;
    recognition.interimResults = true;

    let processed = 0; // results of this session already added to committedRef

    recognition.onresult = (event) => {
      silentRestartsRef.current = 0;
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result[0].transcript;
        if (result.isFinal) {
          if (i >= processed) {
            processed = i + 1;
            committedRef.current = join(committedRef.current, transcript.trim());
          }
        } else {
          interim += transcript;
        }
      }
      optionsRef.current.onText(join(committedRef.current, interim.trim()));
    };

    recognition.onerror = (event) => {
      const message = messageFor(event.error);
      if (message) {
        setError(message);
        wantListeningRef.current = false; // fatal: do not restart
      }
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      if (!wantListeningRef.current) {
        setListening(false);
        return;
      }
      silentRestartsRef.current += 1;
      if (silentRestartsRef.current > MAX_SILENT_RESTARTS) {
        wantListeningRef.current = false;
        setListening(false);
        setError("Stopped listening after a long silence.");
        return;
      }
      launchRef.current();
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      wantListeningRef.current = false;
      setListening(false);
    }
  }, []);

  useEffect(() => {
    launchRef.current = launch;
  }, [launch]);

  const start = useCallback(() => {
    if (wantListeningRef.current) return;
    setError(null);
    committedRef.current = "";
    silentRestartsRef.current = 0;
    wantListeningRef.current = true;
    setListening(true);
    launch();
  }, [launch]);

  // Stops recording but keeps the text recognized so far.
  const stop = useCallback(() => {
    wantListeningRef.current = false;
    recognitionRef.current?.stop();
  }, []);

  // Stops immediately and ignores anything still in flight.
  const cancel = useCallback(() => {
    wantListeningRef.current = false;
    const recognition = recognitionRef.current;
    if (recognition) {
      detach(recognition);
      recognition.abort();
    }
    recognitionRef.current = null;
    committedRef.current = "";
    setListening(false);
  }, []);

  // Forgets the text recognized so far (used after it has been sent).
  const reset = useCallback(() => {
    committedRef.current = "";
  }, []);

  useEffect(
    () => () => {
      wantListeningRef.current = false;
      const recognition = recognitionRef.current;
      if (recognition) {
        detach(recognition);
        recognition.abort();
      }
    },
    [],
  );

  return { supported, listening, error, start, stop, cancel, reset };
}