"use client";

/**
 * Browser Web Speech API + Crisp WebAudio feedback engine
 * Prioritizes British (en-GB) and Australian (en-AU) voices to match IELTS Listening accents.
 */

function pickPreferredVoice(
  voices: SpeechSynthesisVoice[],
  preferredAccent: "en-GB" | "en-AU" | "en-US" = "en-GB"
): SpeechSynthesisVoice | undefined {
  if (!voices || voices.length === 0) return undefined;

  const priorityLangs =
    preferredAccent === "en-AU"
      ? ["en-AU", "en-GB", "en-NZ", "en-US"]
      : preferredAccent === "en-US"
      ? ["en-US", "en-GB", "en-AU"]
      : ["en-GB", "en-AU", "en-NZ", "en-US"];

  for (const lang of priorityLangs) {
    const langMatches = voices.filter((v) =>
      v.lang.toLowerCase().startsWith(lang.toLowerCase())
    );
    if (langMatches.length > 0) {
      // Prefer Enhanced / Premium / Natural / Daniel / Karen / Google UK voices
      const premium = langMatches.find((v) =>
        /(enhanced|premium|natural|daniel|kate|arthur|serena|karen|catherine|google uk)/i.test(
          v.name
        )
      );
      return premium || langMatches[0];
    }
  }

  return voices.find((v) => v.lang.toLowerCase().startsWith("en"));
}

export function speakEnglish(
  text: string,
  options?: {
    accent?: "en-GB" | "en-AU" | "en-US";
    rate?: number;
    onEnd?: () => void;
  }
) {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) {
    options?.onEnd?.();
    return;
  }

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.trim());
    const voices = window.speechSynthesis.getVoices();
    const chosen = pickPreferredVoice(voices, options?.accent || "en-GB");
    if (chosen) {
      utter.voice = chosen;
      utter.lang = chosen.lang;
    } else {
      utter.lang = options?.accent || "en-GB";
    }
    utter.rate = options?.rate ?? 1.0;
    utter.pitch = 1.0;
    if (options?.onEnd) {
      utter.onend = () => options.onEnd?.();
    }
    window.speechSynthesis.speak(utter);
  } catch {
    options?.onEnd?.();
  }
}

export function speakDictationPair(
  word: string,
  sentence: string,
  accent: "en-GB" | "en-AU" | "en-US" = "en-GB",
  rate: number = 1.0
) {
  speakEnglish(word, {
    accent,
    rate: Math.max(0.75, rate - 0.05),
    onEnd: () => {
      setTimeout(() => {
        speakEnglish(sentence, { accent, rate });
      }, 320);
    },
  });
}

export function speakSlowErrorAnchor(
  word: string,
  accent: "en-GB" | "en-AU" | "en-US" = "en-GB"
) {
  speakEnglish(word, {
    accent,
    rate: 0.95,
    onEnd: () => {
      setTimeout(() => {
        speakEnglish(word, { accent, rate: 0.72 });
      }, 550);
    },
  });
}

let sharedAudioCtx: AudioContext | null = null;

export function playFeedbackTone(kind: "success" | "error" | "flip", enabled: boolean = true) {
  if (!enabled || typeof window === "undefined") return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
    const ctx = sharedAudioCtx;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (kind === "success") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.setValueAtTime(783.99, now + 0.07); // G5
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.19);
    } else if (kind === "error") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.setValueAtTime(185, now + 0.08);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else {
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, now);
      gain.gain.setValueAtTime(0.025, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.start(now);
      osc.stop(now + 0.07);
    }
  } catch {
    // Ignore audio context restriction errors
  }
}
