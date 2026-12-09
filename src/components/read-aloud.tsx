"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const noop = () => () => {};

/**
 * Read-aloud accommodation: the browser's own speech synthesis reads the
 * question (no audio is generated or sent anywhere). Hidden where unsupported.
 */
export function ReadAloud({ text, label, stopLabel }: { text: string; label: string; stopLabel: string }) {
  const supported = useSyncExternalStore(noop, () => "speechSynthesis" in window, () => false);
  const [speaking, setSpeaking] = useState(false);
  // Stop reading when the question changes or the screen is left.
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  if (!supported) return null;

  function toggle() {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (speaking) {
      setSpeaking(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    // The closest <main lang> is the content language of the screen.
    u.lang = document.querySelector("main[lang]")?.getAttribute("lang") ?? document.documentElement.lang;
    u.rate = 0.95;
    u.onend = u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(u);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={speaking}
      className="-mt-3 mb-5 inline-flex items-center gap-2 self-start border-2 border-blue-700 bg-white px-4 py-2 text-base font-medium text-blue-800 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
    >
      <svg aria-hidden viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor">
        {speaking ? (
          <rect x="5" y="5" width="10" height="10" rx="1.5" />
        ) : (
          <path d="M9.2 3.6 5.4 7H3a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h2.4l3.8 3.4a.5.5 0 0 0 .8-.4V4a.5.5 0 0 0-.8-.4ZM13.5 6.5a.75.75 0 0 1 1.06 0 5 5 0 0 1 0 7.07.75.75 0 1 1-1.06-1.06 3.5 3.5 0 0 0 0-4.95.75.75 0 0 1 0-1.06Z" />
        )}
      </svg>
      {speaking ? stopLabel : label}
    </button>
  );
}
