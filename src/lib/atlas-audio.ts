"use client";

import { BlitzWordCard } from "./blitz-engine";
import { speakEnglish } from "./speech";

let voiceAudio: HTMLAudioElement | null = null;
let sfxAudio: HTMLAudioElement | null = null;
let ambientAudio: HTMLAudioElement | null = null;
let currentAmbientKey = "none";
let activePlaySeq = 0;
let onSpeakingStateChange: ((speaking: string | null) => void) | null = null;

const preloadedUrls = new Set<string>();

function getVoiceEl(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!voiceAudio) {
    voiceAudio = new Audio();
    voiceAudio.preload = "auto";
  }
  return voiceAudio;
}

export function subscribeSpeakingState(cb: (speaking: string | null) => void) {
  onSpeakingStateChange = cb;
  return () => {
    if (onSpeakingStateChange === cb) onSpeakingStateChange = null;
  };
}

function duckAmbient(duck: boolean) {
  if (!ambientAudio || currentAmbientKey === "none") return;
  ambientAudio.volume = duck ? 0.06 : 0.22;
}

export function stopAllVoice() {
  activePlaySeq++;
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  if (voiceAudio) {
    voiceAudio.pause();
    voiceAudio.onended = null;
    voiceAudio.onerror = null;
  }
  duckAmbient(false);
  onSpeakingStateChange?.(null);
}

function playSingleMp3(
  url: string,
  rate: number,
  seq: number,
  label: string
): Promise<boolean> {
  return new Promise((resolve) => {
    const el = getVoiceEl();
    if (!el || seq !== activePlaySeq) {
      resolve(false);
      return;
    }

    el.pause();
    el.src = url;
    el.playbackRate = rate;
    duckAmbient(true);
    onSpeakingStateChange?.(label);

    el.onended = () => {
      if (seq === activePlaySeq) {
        duckAmbient(false);
        onSpeakingStateChange?.(null);
      }
      resolve(true);
    };

    el.onerror = () => {
      if (seq === activePlaySeq) {
        duckAmbient(false);
        onSpeakingStateChange?.(null);
      }
      resolve(false);
    };

    const p = el.play();
    if (p !== undefined) {
      p.catch(() => {
        if (seq === activePlaySeq) {
          duckAmbient(false);
          onSpeakingStateChange?.(null);
        }
        resolve(false);
      });
    }
  });
}

function waitMs(ms: number, seq: number): Promise<boolean> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(seq === activePlaySeq), ms);
  });
}

export async function playWordAudio(
  card: Pick<BlitzWordCard, "id" | "word">,
  accent: "uk" | "us" = "uk",
  rate: number = 1.0
): Promise<boolean> {
  stopAllVoice();
  const seq = activePlaySeq;
  const ok = await playSingleMp3(
    `/atlas/audio/${accent}/${card.id}.mp3`,
    rate,
    seq,
    "word"
  );
  if (!ok && seq === activePlaySeq) {
    speakEnglish(card.word, {
      accent: accent === "us" ? "en-US" : "en-GB",
      rate,
    });
  }
  return ok;
}

export async function playExampleSentenceAudio(
  card: Pick<BlitzWordCard, "id" | "examples" | "hasEx2Audio">,
  sentenceIndex: 0 | 1 = 0,
  accent: "uk" | "us" = "uk",
  rate: number = 1.0
): Promise<boolean> {
  stopAllVoice();
  const seq = activePlaySeq;

  if (sentenceIndex === 0) {
    const ok = await playSingleMp3(
      `/atlas/audio/ex/${card.id}.mp3`,
      rate,
      seq,
      "ex1"
    );
    if (!ok && seq === activePlaySeq && card.examples[0]) {
      speakEnglish(card.examples[0].en, {
        accent: accent === "us" ? "en-US" : "en-GB",
        rate,
      });
    }
    return ok;
  }

  // Sentence 2 (IELTS Academic)
  if (card.hasEx2Audio) {
    const ok = await playSingleMp3(
      `/atlas/audio/ex2/${card.id}.mp3`,
      rate,
      seq,
      "ex2"
    );
    if (ok) return true;
  }

  if (seq === activePlaySeq && card.examples[1]) {
    onSpeakingStateChange?.("ex2");
    speakEnglish(card.examples[1].en, {
      accent: accent === "us" ? "en-US" : "en-GB",
      rate,
      onEnd: () => {
        if (seq === activePlaySeq) onSpeakingStateChange?.(null);
      },
    });
    return true;
  }
  return false;
}

/**
 * Automatic Front-of-Card Audio Choreography!
 */
export async function triggerAutoFrontAudio(
  card: BlitzWordCard,
  mode:
    | "WORD_THEN_EX_ON_REVEAL"
    | "FRONT_WORD_AND_EX"
    | "WORD_TWICE_THEN_EX"
    | "BLIND_EAR_MODE",
  accent: "uk" | "us",
  rate: number
): Promise<boolean> {
  stopAllVoice();
  const seq = activePlaySeq;

  if (mode === "WORD_THEN_EX_ON_REVEAL") {
    return playSingleMp3(`/atlas/audio/${accent}/${card.id}.mp3`, rate, seq, "word");
  }

  if (mode === "WORD_TWICE_THEN_EX") {
    const firstOk = await playSingleMp3(
      `/atlas/audio/${accent}/${card.id}.mp3`,
      rate,
      seq,
      "word"
    );
    if (!firstOk || !(await waitMs(220, seq))) return firstOk;
    const altAccent = accent === "uk" ? "us" : "uk";
    return playSingleMp3(
      `/atlas/audio/${altAccent}/${card.id}.mp3`,
      rate,
      seq,
      "word"
    );
  }

  // FRONT_WORD_AND_EX or BLIND_EAR_MODE: Speak real human Word -> 260ms pause -> real human Sentence!
  const wordOk = await playSingleMp3(
    `/atlas/audio/${accent}/${card.id}.mp3`,
    rate,
    seq,
    "word"
  );
  if (!wordOk || !(await waitMs(260, seq))) return wordOk;
  await playSingleMp3(`/atlas/audio/ex/${card.id}.mp3`, rate, seq, "ex1");
  return true;
}

export function playSfx(
  kind: "flip" | "correct" | "wrong" | "tap",
  enabled: boolean
) {
  if (!enabled || typeof window === "undefined") return;
  try {
    if (!sfxAudio) sfxAudio = new Audio();
    sfxAudio.src = `/sfx/${kind}.mp3`;
    sfxAudio.volume = kind === "tap" || kind === "flip" ? 0.25 : 0.35;
    sfxAudio.play().catch(() => {});
  } catch {
    // ignore
  }
}

export function setAmbientSoundscape(
  sound: "none" | "rain" | "sea" | "cafe" | "fire" | "forest"
) {
  if (typeof window === "undefined") return;
  if (sound === currentAmbientKey) return;
  currentAmbientKey = sound;

  if (sound === "none") {
    if (ambientAudio) {
      ambientAudio.pause();
      ambientAudio.src = "";
    }
    return;
  }

  if (!ambientAudio) {
    ambientAudio = new Audio();
    ambientAudio.loop = true;
  }
  ambientAudio.src = `/sfx/amb-${sound}.mp3`;
  ambientAudio.volume = 0.22;
  ambientAudio.play().catch(() => {});
}

export function preloadUpcomingCards(
  cards: BlitzWordCard[],
  startIndex: number,
  accent: "uk" | "us"
) {
  if (typeof window === "undefined") return;
  const slice = cards.slice(startIndex, startIndex + 6);
  for (const c of slice) {
    const urls = [
      `/atlas/audio/${accent}/${c.id}.mp3`,
      `/atlas/audio/ex/${c.id}.mp3`,
      `/atlas/img/${c.id}.webp`,
    ];
    for (const u of urls) {
      if (preloadedUrls.has(u)) continue;
      preloadedUrls.add(u);
      if (u.endsWith(".webp")) {
        const img = new Image();
        img.src = u;
      } else {
        const a = new Audio();
        a.preload = "auto";
        a.src = u;
      }
    }
  }
}
