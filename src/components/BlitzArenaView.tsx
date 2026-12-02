"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Flame,
  Headphones,
  Image as ImageIcon,
  Radar,
  Scissors,
  Sparkles,
  Undo2,
  Volume2,
  Zap,
} from "lucide-react";
import {
  AutoAudioMode,
  BlitzSettings,
  BlitzWordCard,
} from "@/lib/blitz-engine";
import {
  playExampleSentenceAudio,
  playSfx,
  playWordAudio,
  preloadUpcomingCards,
  setAmbientSoundscape,
  stopAllVoice,
  subscribeSpeakingState,
  triggerAutoFrontAudio,
} from "@/lib/atlas-audio";
import BktRadarDrawer from "./BktRadarDrawer";

const DEFAULT_SETTINGS: BlitzSettings = {
  examDate: "2026-12-30",
  accent: "uk",
  playbackRate: 1.0,
  autoAudioMode: "WORD_THEN_EX_ON_REVEAL",
  ambientSound: "none",
  enableSfx: true,
  showImageOnFront: false,
  activeDeckFilter: "AUTO_BKT",
};

export default function BlitzArenaView() {
  const [cards, setCards] = useState<BlitzWordCard[]>([]);
  const [idx, setIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [settings, setSettings] = useState<BlitzSettings>(DEFAULT_SETTINGS);
  const [hud, setHud] = useState({
    todayCount: 0,
    avgLatencySec: 0,
    totalWords: 7298,
    touchedWords: 0,
    masteredWords: 0,
    dueCount: 0,
    canUndo: false,
    activeFilter: "AUTO_BKT",
  });
  const [streak, setStreak] = useState(0);
  const [speakingTag, setSpeakingTag] = useState<string | null>(null);
  const [audioUnlocked, setAudioUnlocked] = useState(true);
  const [radarOpen, setRadarOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [lookupCard, setLookupCard] = useState<BlitzWordCard | null>(null);

  const cardShownAtRef = useRef<number>(Date.now());
  const fetchingMoreRef = useRef<boolean>(false);

  const currentCard = cards[idx] || null;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2400);
  }, []);

  useEffect(() => {
    return subscribeSpeakingState(setSpeakingTag);
  }, []);

  const loadBatch = useCallback(
    async (filterOverride?: string, replace = true) => {
      if (fetchingMoreRef.current && !replace) return;
      fetchingMoreRef.current = true;
      try {
        const filterParam = filterOverride ?? settings.activeDeckFilter;
        const res = await fetch(
          `/api/blitz?action=stream&filter=${encodeURIComponent(
            filterParam
          )}&limit=34`
        );
        const data = await res.json();
        if (data.ok) {
          if (data.settings && replace) {
            setSettings(data.settings);
            setAmbientSoundscape(data.settings.ambientSound);
          }
          if (data.hud) setHud(data.hud);

          if (replace) {
            setCards(data.cards || []);
            setIdx(0);
            setRevealed(false);
          } else {
            setCards((prev) => {
              const existingTail = new Set(prev.slice(idx).map((c) => c.id));
              const fresh = (data.cards || []).filter(
                (c: BlitzWordCard) => !existingTail.has(c.id)
              );
              return [...prev, ...fresh];
            });
          }
        }
      } finally {
        fetchingMoreRef.current = false;
      }
    },
    [idx, settings.activeDeckFilter]
  );

  useEffect(() => {
    loadBatch(undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Trigger automatic prerecorded audio & lookahead preload whenever currentCard changes!
  useEffect(() => {
    if (!currentCard) return;
    cardShownAtRef.current = Date.now();
    setLookupCard(null);
    preloadUpcomingCards(cards, idx + 1, settings.accent);

    triggerAutoFrontAudio(
      currentCard,
      settings.autoAudioMode,
      settings.accent,
      settings.playbackRate
    ).then((playedOk) => {
      setAudioUnlocked(playedOk);
    });

    // Silently top up infinite stream when fewer than 9 cards remain
    if (cards.length - idx <= 9) {
      loadBatch(settings.activeDeckFilter, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentCard?.id,
    idx,
    settings.accent,
    settings.autoAudioMode,
    settings.playbackRate,
  ]);

  // First user interaction unlocks browser autoplay immediately if needed
  useEffect(() => {
    if (audioUnlocked || !currentCard) return;
    const unlock = () => {
      setAudioUnlocked(true);
      triggerAutoFrontAudio(
        currentCard,
        settings.autoAudioMode,
        settings.accent,
        settings.playbackRate
      );
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [audioUnlocked, currentCard, settings]);

  const handleSaveSetting = async (partial: Partial<BlitzSettings>) => {
    const next = { ...settings, ...partial };
    setSettings(next);
    if (partial.ambientSound !== undefined) {
      setAmbientSoundscape(partial.ambientSound);
    }
    await fetch("/api/blitz", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "settings", settings: partial }),
    });
  };

  // Reveal Card -> Automatically Plays Real Human Example Sentence MP3!
  const handleReveal = useCallback(() => {
    if (!currentCard || revealed) return;
    setRevealed(true);
    playSfx("flip", settings.enableSfx);

    // Automatically speak real human recorded example sentence on reveal!
    playExampleSentenceAudio(
      currentCard,
      0,
      settings.accent,
      settings.playbackRate
    );
  }, [currentCard, revealed, settings.accent, settings.enableSfx, settings.playbackRate]);

  // 0ms Optimistic Answer & Advance!
  const handleAnswer = useCallback(
    (rating: 1 | 2 | 3 | 4, excludeForever = false) => {
      if (!currentCard) return;
      const latencyMs = Date.now() - cardShownAtRef.current;
      const answeredCard = currentCard;

      if (excludeForever) {
        playSfx("correct", settings.enableSfx);
        showToast(`⚡ 已斩熟词「${answeredCard.word}」· 永不再出`);
      } else if (rating === 1) {
        playSfx("wrong", settings.enableSfx);
        setStreak(0);
      } else {
        playSfx(rating >= 3 ? "correct" : "tap", settings.enableSfx);
        setStreak((s) => s + 1);
      }

      // Intra-session short-term memory re-insertion for 1 (Forgot -> +4 cards) & 2 (Fuzzy -> +9 cards)!
      if (!excludeForever && (rating === 1 || rating === 2)) {
        const gap = rating === 1 ? 4 : 9;
        setCards((prev) => {
          const copy = [...prev];
          const insertPos = Math.min(copy.length, idx + 1 + gap);
          copy.splice(insertPos, 0, {
            ...answeredCard,
            bktPKnown: rating === 1 ? Math.max(0.12, answeredCard.bktPKnown * 0.5) : answeredCard.bktPKnown,
          });
          return copy;
        });
      }

      // Advance immediately in 0ms!
      setRevealed(false);
      setIdx((i) => i + 1);
      setHud((h) => ({
        ...h,
        todayCount: h.todayCount + 1,
        canUndo: true,
        masteredWords:
          excludeForever || (rating >= 3 && answeredCard.bktPKnown >= 0.72)
            ? h.masteredWords + 1
            : h.masteredWords,
      }));

      // Persist BKT + FSRS in background
      fetch("/api/blitz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "answer",
          wordId: answeredCard.id,
          rating,
          latencyMs,
          excludeForever,
        }),
      }).catch(() => {});
    },
    [currentCard, idx, settings.enableSfx, showToast]
  );

  const handleUndo = useCallback(async () => {
    stopAllVoice();
    const res = await fetch("/api/blitz", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "undo" }),
    });
    const data = await res.json();
    if (data.ok && data.restoredCard) {
      setCards((prev) => {
        const next = [...prev];
        const targetIdx = Math.max(0, idx - 1);
        next[targetIdx] = data.restoredCard;
        return next;
      });
      setIdx((i) => Math.max(0, i - 1));
      setRevealed(false);
      showToast(`已撤销并退回「${data.restoredCard.word}」`);
    } else {
      showToast("没有可撤销的上一词");
    }
  }, [idx, showToast]);

  // Ultra-fast Keyboard Engine
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (radarOpen) {
        if (e.key === "Escape") setRadarOpen(false);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndo();
        return;
      }

      if (!currentCard) return;

      if (e.key === " ") {
        e.preventDefault();
        if (!revealed) {
          handleReveal();
        } else {
          // Second Spacebar press = Smooth 1-thumb "秒认稳过 (3)"!
          handleAnswer(3, false);
        }
        return;
      }

      if (e.key === "1") {
        e.preventDefault();
        if (!revealed) {
          // Even from front: pressing 1 ("完全不认识") reveals first so you hear the sentence & see meaning, OR if already revealed submits 1!
          handleReveal();
        } else {
          handleAnswer(1, false);
        }
        return;
      }

      if (e.key === "2") {
        e.preventDefault();
        if (!revealed) handleReveal();
        else handleAnswer(2, false);
        return;
      }

      if (e.key === "3" || e.key === "Enter") {
        e.preventDefault();
        if (!revealed) handleReveal();
        else handleAnswer(3, false);
        return;
      }

      if (e.key === "4") {
        e.preventDefault();
        handleAnswer(4, false);
        return;
      }

      if (e.key.toLowerCase() === "x" || e.key.toLowerCase() === "k") {
        e.preventDefault();
        handleAnswer(4, true);
        return;
      }

      if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        playWordAudio(currentCard, settings.accent, settings.playbackRate);
        return;
      }

      if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        playExampleSentenceAudio(
          currentCard,
          0,
          settings.accent,
          settings.playbackRate
        );
        return;
      }

      if (e.key.toLowerCase() === "e" && currentCard.examples[1]) {
        e.preventDefault();
        playExampleSentenceAudio(
          currentCard,
          1,
          settings.accent,
          settings.playbackRate
        );
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    radarOpen,
    currentCard,
    revealed,
    settings.accent,
    settings.playbackRate,
    handleReveal,
    handleAnswer,
    handleUndo,
  ]);

  const handleSentenceWordClick = async (rawTok: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const clean = rawTok.replace(/^[^a-zA-Z-]+|[^a-zA-Z-]+$/g, "");
    if (!clean || clean.length <= 1) return;
    const res = await fetch(
      `/api/blitz?action=lookup&word=${encodeURIComponent(clean)}`
    );
    const data = await res.json();
    if (data.ok && data.card) {
      setLookupCard(data.card);
      playWordAudio(data.card, settings.accent, settings.playbackRate);
    }
  };

  // Highlight target word stem inside example sentence + make every word clickable
  const renderInteractiveSentence = (sentence: string, targetWord: string) => {
    const stem = targetWord.toLowerCase().slice(0, Math.max(3, targetWord.length - 2));
    return sentence.split(/(\s+)/).map((tok, i) => {
      if (/^\s+$/.test(tok)) return <span key={i}>{tok}</span>;
      const clean = tok.replace(/^[^a-zA-Z-]+|[^a-zA-Z-]+$/g, "").toLowerCase();
      const isTarget = clean.startsWith(stem);
      return (
        <span
          key={i}
          onClick={(ev) => handleSentenceWordClick(tok, ev)}
          className={`cursor-pointer rounded px-0.5 transition ${
            isTarget
              ? "bg-blue-600 text-white font-bold px-1.5 py-0.5"
              : "hover:bg-blue-100 hover:text-blue-900"
          }`}
          title="点击即查该词并播词条发音"
        >
          {tok}
        </span>
      );
    });
  };

  const bktPct = currentCard ? Math.round(currentCard.bktPKnown * 100) : 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col select-none">
      {/* ==================== SLEEK TACTICAL HUD HEADER ==================== */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
          {/* Left: Brand & Live Rhythm Metrics */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
              <span className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center">
                <Zap className="w-4 h-4 fill-current" />
              </span>
              <span className="hidden sm:inline text-sm">雅思极速词感机</span>
            </div>

            <div className="flex items-center gap-2.5 text-xs bg-slate-100 px-3 py-1.5 rounded-full font-semibold text-slate-700">
              <span>
                今日 <strong className="text-blue-600">{hud.todayCount}</strong>
              </span>
              <span className="text-slate-300">|</span>
              <span className="inline-flex items-center gap-0.5 text-amber-600">
                <Flame className="w-3.5 h-3.5 fill-current" />
                {streak}
              </span>
              <span className="text-slate-300 hidden md:inline">|</span>
              <span className="hidden md:inline text-emerald-700">
                已掌握 {hud.masteredWords}/{hud.totalWords}
              </span>
            </div>
          </div>

          {/* Right: Instant Audio Choreography, Accent, Speed, Undo & BKT Radar */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Accent UK / US */}
            <button
              onClick={() =>
                handleSaveSetting({
                  accent: settings.accent === "uk" ? "us" : "uk",
                })
              }
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800 cursor-pointer"
              title="切换英音 / 美音"
            >
              {settings.accent === "uk" ? "🇬🇧 英音" : "🇺🇸 美音"}
            </button>

            {/* Auto-Audio Mode Selector */}
            <select
              value={settings.autoAudioMode}
              onChange={(e) =>
                handleSaveSetting({
                  autoAudioMode: e.target.value as AutoAudioMode,
                })
              }
              className="px-2.5 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-xs font-bold cursor-pointer"
              title="自动连播模式"
            >
              <option value="WORD_THEN_EX_ON_REVEAL">
                🔊 出词读词 + 翻面自动读句
              </option>
              <option value="FRONT_WORD_AND_EX">
                🎧 正面自动连读「词+例句」
              </option>
              <option value="WORD_TWICE_THEN_EX">
                🔁 英美双遍读词 + 翻面读句
              </option>
              <option value="BLIND_EAR_MODE">
                👂 纯盲听模式 (正面藏词练耳朵)
              </option>
            </select>

            {/* Speed */}
            <select
              value={String(settings.playbackRate)}
              onChange={(e) =>
                handleSaveSetting({ playbackRate: Number(e.target.value) })
              }
              className="hidden sm:block px-2 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <option value="0.85">0.85x</option>
              <option value="1">1.0x</option>
              <option value="1.15">1.15x</option>
              <option value="1.25">1.25x</option>
            </select>

            {/* Ambient Focus Sound */}
            <select
              value={settings.ambientSound}
              onChange={(e) =>
                handleSaveSetting({
                  ambientSound: e.target.value as BlitzSettings["ambientSound"],
                })
              }
              className="hidden lg:block px-2 py-1.5 rounded-lg bg-slate-100 text-xs font-medium text-slate-600 cursor-pointer"
            >
              <option value="none">静音背景</option>
              <option value="rain">🌧 雨天图书馆</option>
              <option value="sea">🌊 清晨海岸</option>
              <option value="cafe">☕️ 安静咖啡馆</option>
              <option value="fire">🔥 夜晚壁炉</option>
              <option value="forest">🌲 林间早晨</option>
            </select>

            {/* Front Image Toggle */}
            <button
              onClick={() =>
                handleSaveSetting({
                  showImageOnFront: !settings.showImageOnFront,
                })
              }
              className={`hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                settings.showImageOnFront
                  ? "bg-indigo-100 text-indigo-800"
                  : "bg-slate-100 text-slate-500"
              }`}
              title="是否在正面直接显示场景插画"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              正面图
            </button>

            {/* Undo */}
            <button
              onClick={handleUndo}
              disabled={!hud.canUndo}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
              title="撤销上一词 (Cmd+Z)"
            >
              <Undo2 className="w-3.5 h-3.5 inline" />
            </button>

            {/* BKT Radar & Deck Switcher */}
            <button
              onClick={() => setRadarOpen(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
            >
              <Radar className="w-3.5 h-3.5" />
              <span>BKT选词</span>
            </button>
          </div>
        </div>
      </header>

      {/* Browser Autoplay First-Tap Unlock Pill */}
      {!audioUnlocked && (
        <div className="bg-amber-50 border-b border-amber-200 py-2 px-4 text-center text-xs font-bold text-amber-900">
          🔊 按一下空格键或点击屏幕任意位置，立即激活自动连播！
        </div>
      )}

      {/* ==================== MAIN ZERO-DISTRACTION CARD STAGE ==================== */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-5 sm:py-8 flex flex-col justify-between gap-5">
        {!currentCard ? (
          <div className="my-auto text-center text-slate-400 text-sm">
            正在为您装载 BKT 最优冲刺词流...
          </div>
        ) : (
          <>
            {/* THE FLASHCARD */}
            <div
              onClick={() => {
                if (!revealed) handleReveal();
              }}
              className={`flex-1 bg-white border border-slate-200/90 rounded-3xl shadow-sm p-6 sm:p-9 flex flex-col justify-between transition ${
                !revealed ? "cursor-pointer hover:border-blue-400" : ""
              }`}
            >
              {/* Card Top Meta Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 font-bold">
                    {currentCard.priorityLabelZh}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 font-semibold">
                    {currentCard.topicZh} · {currentCard.cefr}
                  </span>
                </div>

                {/* Per-Word Live BKT Mastery Gauge */}
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5 text-slate-500">
                    <span>BKT 词感</span>
                    <div className="w-16 h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          bktPct >= 85
                            ? "bg-emerald-500"
                            : bktPct >= 50
                            ? "bg-blue-600"
                            : "bg-amber-500"
                        }`}
                        style={{ width: `${bktPct}%` }}
                      />
                    </div>
                    <strong className="text-slate-800 font-mono">
                      {bktPct}%
                    </strong>
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAnswer(4, true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-500 font-bold cursor-pointer"
                    title="早就认识的简单词？按 X 键永久斩掉不再出现"
                  >
                    <Scissors className="w-3 h-3" />
                    斩词 (X)
                  </button>
                </div>
              </div>

              {/* ==================== FRONT UNREVEALED VIEW ==================== */}
              {!revealed ? (
                <div className="my-auto py-8 text-center space-y-6">
                  {settings.showImageOnFront && (
                    <img
                      src={`/atlas/img/${currentCard.id}.webp`}
                      alt={currentCard.word}
                      className="w-44 h-44 object-cover rounded-2xl mx-auto shadow-xs border border-slate-100"
                    />
                  )}

                  {settings.autoAudioMode === "BLIND_EAR_MODE" ? (
                    <div className="space-y-3 py-4">
                      <div className="w-20 h-20 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto animate-pulse">
                        <Headphones className="w-10 h-10" />
                      </div>
                      <div className="text-base font-bold text-slate-700">
                        纯盲听辨词中 · 听词条发音与例句瞬间反应中文意思
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <h1 className="text-5xl sm:text-6xl font-black tracking-tight text-slate-950 select-text">
                        {currentCard.word}
                      </h1>
                      <div className="flex items-center justify-center gap-3 text-base font-mono text-slate-500">
                        <span>
                          {settings.accent === "us"
                            ? currentCard.usIpa
                            : currentCard.ukIpa}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Quick Replay Pills */}
                  <div
                    className="flex items-center justify-center gap-2.5 pt-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() =>
                        playWordAudio(
                          currentCard,
                          settings.accent,
                          settings.playbackRate
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold border transition cursor-pointer ${
                        speakingTag === "word"
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200"
                      }`}
                    >
                      <Volume2 className="w-4 h-4" />
                      重听单词 (R)
                    </button>

                    <button
                      onClick={() =>
                        playExampleSentenceAudio(
                          currentCard,
                          0,
                          settings.accent,
                          settings.playbackRate
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold border transition cursor-pointer ${
                        speakingTag === "ex1"
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200"
                      }`}
                    >
                      <Volume2 className="w-4 h-4" />
                      先听真实例句 (S)
                    </button>
                  </div>

                  <p className="text-xs text-slate-400 pt-4">
                    脑中闪出意思后按 <kbd className="px-1.5 py-0.5 bg-slate-100 border rounded font-mono text-slate-600">Space 空格</kbd> 或点击卡片揭晓（将自动播放例句语音）
                  </p>
                </div>
              ) : (
                /* ==================== REVEALED RICH DUAL-CODING VIEW ==================== */
                <div className="my-auto py-4 space-y-5 select-text">
                  <div className="grid md:grid-cols-12 gap-6 items-center">
                    {/* Left: Word Atlas 512px Scene Illustration */}
                    <div className="md:col-span-4 flex flex-col items-center">
                      <img
                        src={`/atlas/img/${currentCard.id}.webp`}
                        alt={currentCard.word}
                        className="w-48 h-48 sm:w-52 sm:h-52 object-cover rounded-2xl border border-slate-200 shadow-xs"
                      />
                    </div>

                    {/* Right: Word + Core Senses + Spoken Examples */}
                    <div className="md:col-span-8 space-y-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3">
                        <div className="flex flex-wrap items-baseline gap-3">
                          <h2 className="text-3xl sm:text-4xl font-black text-slate-950">
                            {currentCard.word}
                          </h2>
                          <span className="font-mono text-sm text-slate-500">
                            🇬🇧 {currentCard.ukIpa}
                          </span>
                          <button
                            onClick={() =>
                              playWordAudio(
                                currentCard,
                                settings.accent,
                                settings.playbackRate
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            读词 (R)
                          </button>
                        </div>
                      </div>

                      {/* Crisp Chinese Senses */}
                      <div className="space-y-1.5">
                        {currentCard.senses.map((s, sIdx) => (
                          <div
                            key={sIdx}
                            className="flex items-baseline gap-2 text-lg sm:text-xl font-extrabold text-blue-950"
                          >
                            <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                              {s.pos}
                            </span>
                            <span>{s.zh}</span>
                          </div>
                        ))}
                      </div>

                      {/* Example 1 (Auto-played Studio Human MP3!) */}
                      {currentCard.examples[0] && (
                        <div
                          onClick={() =>
                            playExampleSentenceAudio(
                              currentCard,
                              0,
                              settings.accent,
                              settings.playbackRate
                            )
                          }
                          className={`p-3.5 rounded-2xl border transition cursor-pointer ${
                            speakingTag === "ex1"
                              ? "bg-blue-50/80 border-blue-400"
                              : "bg-slate-50 border-slate-200 hover:border-blue-300"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed">
                              {renderInteractiveSentence(
                                currentCard.examples[0].en,
                                currentCard.word
                              )}
                            </p>
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 shrink-0 mt-0.5">
                              <Volume2 className="w-4 h-4" />
                              S
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1">
                            {currentCard.examples[0].zh}
                          </p>
                        </div>
                      )}

                      {/* Example 2 (IELTS Academic Sentence) */}
                      {currentCard.examples[1] && (
                        <div
                          onClick={() =>
                            playExampleSentenceAudio(
                              currentCard,
                              1,
                              settings.accent,
                              settings.playbackRate
                            )
                          }
                          className={`p-3 rounded-xl border transition cursor-pointer ${
                            speakingTag === "ex2"
                              ? "bg-indigo-50 border-indigo-400"
                              : "bg-white border-slate-200 hover:border-indigo-300"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs sm:text-sm font-medium text-slate-800 leading-relaxed">
                              {renderInteractiveSentence(
                                currentCard.examples[1].en,
                                currentCard.word
                              )}
                            </p>
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-indigo-600 shrink-0">
                              <Volume2 className="w-3.5 h-3.5" />
                              E
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {currentCard.examples[1].zh}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Collocations, Synonyms & Pitfall Tip Strip */}
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
                    {currentCard.collocations.slice(0, 3).map((col, idx2) => (
                      <span
                        key={idx2}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium"
                      >
                        {col}
                      </span>
                    ))}

                    {currentCard.synonyms.slice(0, 4).map((syn, idx2) => (
                      <span
                        key={idx2}
                        className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono font-semibold"
                      >
                        === {syn}
                      </span>
                    ))}

                    {currentCard.tipZh && (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200">
                        💡 {currentCard.tipZh}
                      </span>
                    )}
                  </div>

                  {/* Mini Instant Word Lookup Popup when clicking any word inside example sentences */}
                  {lookupCard && (
                    <div className="p-3 rounded-xl bg-slate-900 text-white text-xs flex items-center justify-between gap-3">
                      <div>
                        <strong className="text-sm font-extrabold mr-2">
                          {lookupCard.word}
                        </strong>
                        <span className="font-mono text-slate-300 mr-2">
                          {lookupCard.ukIpa}
                        </span>
                        <span>
                          {lookupCard.senses
                            .map((s) => `${s.pos} ${s.zh}`)
                            .join("；")}
                        </span>
                      </div>
                      <button
                        onClick={() => setLookupCard(null)}
                        className="text-slate-400 hover:text-white px-2 cursor-pointer"
                      >
                        关闭
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Card Footer Shortcut Hint */}
              <div className="pt-2 text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
                <span>
                  单手极速流：按 <kbd className="px-1 bg-slate-100 rounded border">Space</kbd> 翻面听真实例句 ➔ 再按{" "}
                  <kbd className="px-1 bg-slate-100 rounded border">Space</kbd> 秒过下一词（不认识按 1）
                </span>
                <span>点例句任意生词可即点即查发音</span>
              </div>
            </div>

            {/* ==================== BOTTOM SPEED-BLITZ ACTION BAR ==================== */}
            {!revealed ? (
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={handleReveal}
                  className="col-span-2 py-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-base tracking-wide shadow-xs cursor-pointer"
                >
                  Space 空格 · 翻面揭晓并自动朗读真实例句
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <button
                  onClick={() => handleAnswer(1, false)}
                  className="py-3.5 px-3 rounded-2xl bg-rose-50 hover:bg-rose-100 border-2 border-rose-200 text-rose-900 text-center transition cursor-pointer"
                >
                  <div className="text-[11px] font-mono text-rose-600 font-semibold">
                    按键 1 · 4词后回炉
                  </div>
                  <div className="text-base font-extrabold mt-0.5">没印象</div>
                </button>

                <button
                  onClick={() => handleAnswer(2, false)}
                  className="py-3.5 px-3 rounded-2xl bg-amber-50 hover:bg-amber-100 border-2 border-amber-200 text-amber-900 text-center transition cursor-pointer"
                >
                  <div className="text-[11px] font-mono text-amber-700 font-semibold">
                    按键 2 · {currentCard.intervals.hard}
                  </div>
                  <div className="text-base font-extrabold mt-0.5">
                    有点慢 / 模糊
                  </div>
                </button>

                <button
                  onClick={() => handleAnswer(3, false)}
                  className="py-3.5 px-3 rounded-2xl bg-blue-600 hover:bg-blue-700 border-2 border-blue-600 text-white text-center shadow-xs transition cursor-pointer"
                >
                  <div className="text-[11px] font-mono text-blue-100 font-semibold">
                    按键 3 或 Space · {currentCard.intervals.good}
                  </div>
                  <div className="text-base font-extrabold mt-0.5">
                    秒认稳过
                  </div>
                </button>

                <button
                  onClick={() => handleAnswer(4, false)}
                  className="py-3.5 px-3 rounded-2xl bg-emerald-50 hover:bg-emerald-100 border-2 border-emerald-200 text-emerald-900 text-center transition cursor-pointer"
                >
                  <div className="text-[11px] font-mono text-emerald-700 font-semibold">
                    按键 4 · {currentCard.intervals.easy}
                  </div>
                  <div className="text-base font-extrabold mt-0.5 flex items-center justify-center gap-1">
                    <Sparkles className="w-4 h-4" />
                    太简单
                  </div>
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {/* BKT Radar & Deck Selector Drawer */}
      <BktRadarDrawer
        open={radarOpen}
        activeFilter={settings.activeDeckFilter}
        accent={settings.accent}
        onClose={() => setRadarOpen(false)}
        onSelectFilter={async (f) => {
          await handleSaveSetting({ activeDeckFilter: f });
          loadBatch(f, true);
        }}
        showToast={showToast}
      />

      {/* Crisp Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
