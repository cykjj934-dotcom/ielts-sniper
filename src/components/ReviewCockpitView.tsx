"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Headphones,
  Keyboard,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Undo2,
  Volume2,
} from "lucide-react";
import {
  QueueReviewItem,
  SkillType,
  SprintSettings,
  XRayAnalysisResult,
} from "@/types";
import { computeSpellingDiff, SpellingDiffItem } from "@/lib/spelling-diff";
import {
  playFeedbackTone,
  speakDictationPair,
  speakEnglish,
  speakSlowErrorAnchor,
} from "@/lib/speech";

interface ReviewCockpitViewProps {
  initialMode?: string;
  settings: SprintSettings;
  showToast: (msg: string) => void;
  onNavigate: (tab: string) => void;
}

function deterministicShuffle(chunks: string[], seedId: number): string[] {
  const arr = [...chunks];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (seedId * 31 + i * 17) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (arr.length > 1 && arr.join(" ") === chunks.join(" ")) {
    [arr[0], arr[1]] = [arr[1], arr[0]];
  }
  return arr;
}

export default function ReviewCockpitView({
  initialMode = "standard",
  settings,
  showToast,
  onNavigate,
}: ReviewCockpitViewProps) {
  const [queueMode, setQueueMode] = useState<
    "standard" | "transfer_stage2" | "exam_refresher"
  >(
    initialMode === "transfer_stage2" || initialMode === "exam_refresher"
      ? initialMode
      : "standard"
  );
  const [skillFilter, setSkillFilter] = useState<SkillType | "ALL">("ALL");
  const [items, setItems] = useState<QueueReviewItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [canUndo, setCanUndo] = useState(false);
  const [circuitTripped, setCircuitTripped] = useState(false);

  // Card interaction states
  const [revealed, setRevealed] = useState(false);
  const [usedHint, setUsedHint] = useState(false);
  const [inlineXray, setInlineXray] = useState<XRayAnalysisResult | null>(null);
  const cardStartMsRef = useRef<number>(Date.now());

  // ACTIVE_SPELL Stage 1 (Cloze Spelling + Diff + Mandatory Clean Retype) & Stage 2 (Chunk Reconstruction)
  const [spellStage, setSpellStage] = useState<"SPELL" | "CHUNKS" | "READY_RATE">(
    "SPELL"
  );
  const [spellInput, setSpellInput] = useState("");
  const [spellDiff, setSpellDiff] = useState<SpellingDiffItem[] | null>(null);
  const [hadTypo, setHadTypo] = useState(false);
  const [needsCleanRetype, setNeedsCleanRetype] = useState(false);
  const [shuffledChunks, setShuffledChunks] = useState<string[]>([]);
  const [pickedChunkIndices, setPickedChunkIndices] = useState<number[]>([]);
  const spellInputRef = useRef<HTMLInputElement>(null);

  // Stage 3 Paraphrase Trap Micro-Drill state
  const [stage3Choice, setStage3Choice] = useState<string | null>(null);

  // Mnemonic inline note (`N` key)
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");

  const currentItem = items[currentIndex] || null;

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/review?mode=${queueMode}&skill=${skillFilter}&limit=40`
      );
      const data = await res.json();
      if (data.ok) {
        setItems(data.items || []);
        setCurrentIndex(0);
        setCanUndo(Boolean(data.canUndoLastReview));
        setCircuitTripped(Boolean(data.circuitBreakerTripped));
      }
    } catch {
      showToast("获取复习队列失败");
    } finally {
      setLoading(false);
    }
  }, [queueMode, skillFilter, showToast]);

  useEffect(() => {
    fetchQueue();
  }, [fetchQueue]);

  // Reset per-card state whenever currentItem changes
  useEffect(() => {
    setRevealed(false);
    setUsedHint(false);
    setInlineXray(null);
    setSpellInput("");
    setSpellDiff(null);
    setHadTypo(false);
    setNeedsCleanRetype(false);
    setPickedChunkIndices([]);
    setStage3Choice(null);
    setEditingNote(false);
    cardStartMsRef.current = Date.now();

    if (!currentItem) return;
    setNoteDraft(currentItem.sense.mnemonicNote || "");

    const activeSentence =
      currentItem.drillStage === 2 && currentItem.sense.stage2TransferSentence
        ? currentItem.sense.stage2TransferSentence
        : currentItem.sense.contextSentence;

    if (currentItem.activeSkill === "active_spell_produce") {
      setSpellStage("SPELL");
      setShuffledChunks(
        deterministicShuffle(currentItem.chunks, currentItem.sense.id)
      );
      speakDictationPair(
        currentItem.sense.surfaceForm,
        activeSentence,
        settings.speechAccent,
        settings.speechRate
      );
      setTimeout(() => spellInputRef.current?.focus(), 60);
    } else if (currentItem.activeSkill === "auditory_recognize") {
      speakEnglish(activeSentence, {
        accent: settings.speechAccent,
        rate: settings.speechRate,
      });
    }
  }, [currentItem, settings.speechAccent, settings.speechRate]);

  const handleSubmitReview = useCallback(
    async (rating: 1 | 2 | 3 | 4) => {
      if (!currentItem) return;
      const latencyMs = Date.now() - cardStartMsRef.current;

      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          senseId: currentItem.sense.id,
          skillType: currentItem.activeSkill,
          rating,
          latencyMs,
          usedHint,
          hadSpellingError: hadTypo,
          drillStage: currentItem.drillStage,
          isRefresherOnly: currentItem.isRefresherOnly,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        playFeedbackTone(
          data.effectiveRating >= 3 ? "success" : "flip",
          settings.enableSoundEffects
        );
        setCanUndo(true);
        if (currentIndex + 1 < items.length) {
          setCurrentIndex((i) => i + 1);
        } else {
          fetchQueue();
        }
      }
    },
    [
      currentItem,
      usedHint,
      hadTypo,
      settings.enableSoundEffects,
      currentIndex,
      items.length,
      fetchQueue,
    ]
  );

  const handleUndo = useCallback(async () => {
    const res = await fetch("/api/review/undo", { method: "POST" });
    const data = await res.json();
    if (data.ok) {
      showToast(data.messageZh || "已撤销上一题");
      fetchQueue();
    } else {
      showToast(data.error || "没有可撤销记录");
    }
  }, [fetchQueue, showToast]);

  // Global keyboard shortcuts: Cmd+Z Undo, Space Reveal, R Replay Audio, 1-4 Rate, N Note
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndo();
        return;
      }

      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (!currentItem) return;

      if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        const sent =
          currentItem.drillStage === 2 && currentItem.sense.stage2TransferSentence
            ? currentItem.sense.stage2TransferSentence
            : currentItem.sense.contextSentence;
        speakEnglish(sent, {
          accent: settings.speechAccent,
          rate: settings.speechRate,
        });
        return;
      }

      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        setEditingNote((v) => !v);
        return;
      }

      if (currentItem.activeSkill !== "active_spell_produce") {
        if (e.key === " " && !revealed) {
          e.preventDefault();
          playFeedbackTone("flip", settings.enableSoundEffects);
          setRevealed(true);
          return;
        }
        if (revealed && ["1", "2", "3", "4"].includes(e.key)) {
          e.preventDefault();
          handleSubmitReview(Number(e.key) as 1 | 2 | 3 | 4);
        }
      } else if (spellStage === "CHUNKS") {
        if (e.key === "Backspace") {
          e.preventDefault();
          setPickedChunkIndices((prev) => prev.slice(0, -1));
        } else if (/^[1-7]$/.test(e.key)) {
          const idx = Number(e.key) - 1;
          if (idx < shuffledChunks.length && !pickedChunkIndices.includes(idx)) {
            e.preventDefault();
            handlePickChunk(idx);
          }
        }
      } else if (spellStage === "READY_RATE" && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        handleSubmitReview(Number(e.key) as 1 | 2 | 3 | 4);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentItem,
    revealed,
    spellStage,
    shuffledChunks,
    pickedChunkIndices,
    handleSubmitReview,
    handleUndo,
  ]);

  const handleCheckSpelling = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentItem) return;
    const expected = currentItem.sense.surfaceForm.trim();
    const typed = spellInput.trim();
    if (!typed) return;

    if (typed.toLowerCase() === expected.toLowerCase()) {
      playFeedbackTone("success", settings.enableSoundEffects);
      setSpellDiff(null);
      setNeedsCleanRetype(false);
      setSpellStage("CHUNKS");
    } else {
      playFeedbackTone("error", settings.enableSoundEffects);
      const diff = computeSpellingDiff(expected, typed);
      setSpellDiff(diff);
      setHadTypo(true);
      setNeedsCleanRetype(true);
      setSpellInput("");
      if (settings.enableSlowReplayOnError) {
        speakSlowErrorAnchor(expected, settings.speechAccent);
      }
      // Log spelling error immediately via lightweight background call if first miss
      fetch("/api/listening", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: expected,
          sentence: currentItem.sense.contextSentence,
          failureType: "SPELLING_SLIP",
          wrongInput: typed,
        }),
      }).catch(() => {});
    }
  };

  const handlePickChunk = (idx: number) => {
    if (!currentItem || pickedChunkIndices.includes(idx)) return;
    const nextPicked = [...pickedChunkIndices, idx];
    setPickedChunkIndices(nextPicked);

    if (nextPicked.length === shuffledChunks.length) {
      const assembled = nextPicked
        .map((i) => shuffledChunks[i])
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      const targetSent = (
        currentItem.drillStage === 2 && currentItem.sense.stage2TransferSentence
          ? currentItem.sense.stage2TransferSentence
          : currentItem.sense.contextSentence
      )
        .replace(/\s+/g, " ")
        .trim();

      if (assembled.toLowerCase() === targetSent.toLowerCase()) {
        playFeedbackTone("success", settings.enableSoundEffects);
        setSpellStage("READY_RATE");
        setRevealed(true);
      } else {
        playFeedbackTone("error", settings.enableSoundEffects);
        showToast("语序尚未完全对齐，请观察从句连接词与主谓顺序再试一次");
        setPickedChunkIndices([]);
      }
    }
  };

  const handleLoadInlineXray = async () => {
    if (!currentItem) return;
    setUsedHint(true);
    const targetSent =
      currentItem.drillStage === 2 && currentItem.sense.stage2TransferSentence
        ? currentItem.sense.stage2TransferSentence
        : currentItem.sense.contextSentence;
    const res = await fetch("/api/xray", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sentence: targetSent }),
    });
    const data = await res.json();
    if (data.ok) setInlineXray(data.analysis);
  };

  const handleSaveMnemonic = async () => {
    if (!currentItem) return;
    await fetch("/api/cards", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: currentItem.sense.id, mnemonicNote: noteDraft }),
    });
    currentItem.sense.mnemonicNote = noteDraft;
    setEditingNote(false);
    showToast("助记口诀已保存");
  };

  const handleShieldMastered = async () => {
    if (!currentItem) return;
    await fetch("/api/cards", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: currentItem.sense.id, isMastered: true }),
    });
    showToast(`「${currentItem.sense.lemma}」已标记为永久熟词屏蔽`);
    if (currentIndex + 1 < items.length) {
      setCurrentIndex((i) => i + 1);
    } else {
      fetchQueue();
    }
  };

  // Highlight target word in cobalt blue OR blank it out for Cloze
  const renderHighlightedSentence = (
    sentence: string,
    targetWord: string,
    blankMode: boolean
  ) => {
    const escaped = targetWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(\\b${escaped}\\w*\\b)`, "i");
    const parts = sentence.split(regex);
    if (parts.length === 1) {
      return (
        <span>
          {sentence}{" "}
          {blankMode ? (
            <span className="inline-block px-4 py-0.5 mx-1 border-b-2 border-blue-600 text-blue-600 font-mono">
              {"_".repeat(Math.max(5, targetWord.length))}
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold">
              [{targetWord}]
            </span>
          )}
        </span>
      );
    }
    return parts.map((part, idx) => {
      if (idx === 1) {
        return blankMode ? (
          <span
            key={idx}
            className="inline-block px-3 py-0.5 mx-1 bg-blue-50 border-b-2 border-blue-600 text-blue-700 font-mono text-base"
          >
            {usedHint
              ? `${part[0]}${"_".repeat(Math.max(3, part.length - 1))} (${part.length}字母)`
              : `${"_".repeat(Math.max(5, part.length))} (${part.length})`}
          </span>
        ) : (
          <span
            key={idx}
            className="px-2 py-0.5 rounded-md bg-blue-600 text-white font-bold shadow-2xs"
          >
            {part}
          </span>
        );
      }
      return <span key={idx}>{part}</span>;
    });
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Mode & Skill Selector Bar + Undo */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["standard", "标准FSRS队列"],
              ["transfer_stage2", "Stage 2/3 异构迁移验收"],
              ["exam_refresher", "考前靶向冲刺池"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              onClick={() => setQueueMode(m)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                queueMode === m
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={skillFilter}
            onChange={(e) => setSkillFilter(e.target.value as SkillType | "ALL")}
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 text-slate-700"
          >
            <option value="ALL">全部三技能混合</option>
            <option value="written_recognize">仅阅读秒认轨</option>
            <option value="auditory_recognize">仅英澳盲听辨词轨</option>
            <option value="active_spell_produce">仅听写与连词造句轨</option>
          </select>

          <button
            onClick={handleUndo}
            disabled={!canUndo}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            title="快捷键 Cmd+Z / Ctrl+Z"
          >
            <Undo2 className="w-3.5 h-3.5" />
            撤销 (⌘Z)
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-16 text-center text-slate-500">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" />
          正在加载自适应抽考卡片...
        </div>
      ) : !currentItem ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-14 text-center space-y-4">
          <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
          <h2 className="text-xl font-bold text-slate-900">
            当前队列已全部清零！
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {circuitTripped
              ? "防崩盘熔断保护中：您已高质量完成本批复习，建议休息片刻或前往「长难句 X 光机」训练抓主干。"
              : "你可以切换到「Stage 2/3 异构迁移验收」、「考前靶向冲刺池」，或去「真题榨汁台」采入新句。"}
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              onClick={() => onNavigate("home")}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold cursor-pointer"
            >
              返回极简作战首页
            </button>
            <button
              onClick={() => onNavigate("xray")}
              className="px-4 py-2 rounded-lg bg-slate-100 text-slate-800 text-sm font-semibold cursor-pointer"
            >
              去练长难句 X 光拆解
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          {/* Pace bar for written_recognize */}
          {currentItem.activeSkill === "written_recognize" && !revealed && (
            <div className="h-1.5 w-full bg-slate-100 overflow-hidden">
              <div
                key={`${currentItem.sense.id}-${currentIndex}`}
                className="h-full pace-bar-4s"
              />
            </div>
          )}

          <div className="p-6 sm:p-8 space-y-6">
            {/* Card Header Metadata */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-bold ${
                    currentItem.activeSkill === "written_recognize"
                      ? "bg-blue-50 text-blue-700"
                      : currentItem.activeSkill === "auditory_recognize"
                      ? "bg-purple-50 text-purple-700"
                      : "bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {currentItem.activeSkill === "written_recognize" && (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      阅读语境秒认 (≤3.5秒禁拼写)
                    </>
                  )}
                  {currentItem.activeSkill === "auditory_recognize" && (
                    <>
                      <Headphones className="w-3.5 h-3.5" />
                      英澳纯盲听辨义
                    </>
                  )}
                  {currentItem.activeSkill === "active_spell_produce" && (
                    <>
                      <Keyboard className="w-3.5 h-3.5" />
                      听写填空 + 连词成句
                    </>
                  )}
                </span>

                {currentItem.drillStage === 2 && (
                  <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 font-bold border border-indigo-200">
                    Stage 2 · {currentItem.sense.stage2DomainTag} (异构新句验收)
                  </span>
                )}
                {currentItem.drillStage === 3 && (
                  <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 font-bold border border-amber-200">
                    Stage 3 · 剑雅同义替换与陷阱快判
                  </span>
                )}
                {currentItem.isRefresherOnly && (
                  <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold">
                    考前隔离加练（不虚增长期FSRS间隔）
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 text-slate-400">
                <span>
                  进度 {currentIndex + 1} / {items.length}
                </span>
                <button
                  onClick={handleShieldMastered}
                  className="text-slate-400 hover:text-emerald-700 underline cursor-pointer"
                >
                  熟词屏蔽
                </button>
              </div>
            </div>

            {/* ==================== STAGE 3: PARAPHRASE TRAP MICRO-DRILL ==================== */}
            {currentItem.drillStage === 3 &&
            currentItem.sense.stage3QuestionStem &&
            currentItem.activeSkill === "written_recognize" ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="text-xs font-bold text-slate-500">
                    【原文片段 Passage】
                  </div>
                  <p className="text-base sm:text-lg font-medium text-slate-900 leading-relaxed">
                    {currentItem.sense.stage3PassageSnippet}
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200 space-y-2">
                  <div className="text-xs font-bold text-blue-700">
                    【15秒判断：题干与原文关系是 TRUE / FALSE / NOT GIVEN？】
                  </div>
                  <p className="text-base font-semibold text-slate-900">
                    {currentItem.sense.stage3QuestionStem}
                  </p>
                </div>

                {!revealed ? (
                  <div className="grid grid-cols-3 gap-3">
                    {(["TRUE", "FALSE", "NOT_GIVEN"] as const).map((opt) => (
                      <button
                        key={opt}
                        onClick={() => {
                          setStage3Choice(opt);
                          setRevealed(true);
                          playFeedbackTone(
                            opt === currentItem.sense.stage3ExpectedLabel
                              ? "success"
                              : "error",
                            settings.enableSoundEffects
                          );
                        }}
                        className="py-3 rounded-xl border border-slate-300 hover:border-blue-600 hover:bg-blue-50 font-bold text-sm text-slate-800 cursor-pointer"
                      >
                        {opt === "NOT_GIVEN" ? "NOT GIVEN (未提及/乱比较)" : opt}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div
                    className={`p-4 rounded-xl border ${
                      stage3Choice === currentItem.sense.stage3ExpectedLabel
                        ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                        : "bg-rose-50 border-rose-300 text-rose-900"
                    }`}
                  >
                    <div className="font-bold text-sm">
                      你的判断：{stage3Choice} ｜ 标准答案：
                      {currentItem.sense.stage3ExpectedLabel}
                    </div>
                    <p className="text-sm mt-1">
                      {currentItem.sense.stage3ExplanationZh}
                    </p>
                  </div>
                )}
              </div>
            ) : currentItem.activeSkill === "auditory_recognize" ? (
              /* ==================== SKILL 2: PURE AUDITORY RECOGNITION ==================== */
              <div className="py-6 text-center space-y-4">
                <button
                  onClick={() =>
                    speakEnglish(
                      currentItem.drillStage === 2 &&
                        currentItem.sense.stage2TransferSentence
                        ? currentItem.sense.stage2TransferSentence
                        : currentItem.sense.contextSentence,
                      {
                        accent: settings.speechAccent,
                        rate: settings.speechRate,
                      }
                    )
                  }
                  className="mx-auto w-20 h-20 rounded-full bg-purple-50 hover:bg-purple-100 border-2 border-purple-300 flex items-center justify-center text-purple-700 transition cursor-pointer"
                >
                  <Volume2 className="w-9 h-9" />
                </button>
                <p className="text-sm text-slate-600">
                  请闭眼盲听英澳原句（按 <kbd className="px-1.5 py-0.5 bg-slate-100 rounded border">R</kbd> 重播），在脑中迅速反应核心词「发音 → 语境义」
                </p>
                {revealed && (
                  <div className="text-left p-4 rounded-xl bg-slate-50 border border-slate-200 mt-4">
                    <p className="text-lg font-medium text-slate-900">
                      {renderHighlightedSentence(
                        currentItem.drillStage === 2 &&
                          currentItem.sense.stage2TransferSentence
                          ? currentItem.sense.stage2TransferSentence
                          : currentItem.sense.contextSentence,
                        currentItem.sense.surfaceForm,
                        false
                      )}
                    </p>
                  </div>
                )}
              </div>
            ) : currentItem.activeSkill === "written_recognize" ? (
              /* ==================== SKILL 1: WRITTEN SPEED RECOGNITION (ZERO SPELLING!) ==================== */
              <div className="space-y-4 py-2">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xl sm:text-2xl font-medium text-slate-900 leading-relaxed">
                    {renderHighlightedSentence(
                      currentItem.drillStage === 2 &&
                        currentItem.sense.stage2TransferSentence
                        ? currentItem.sense.stage2TransferSentence
                        : currentItem.sense.contextSentence,
                      currentItem.sense.surfaceForm,
                      false
                    )}
                  </p>
                  <button
                    onClick={() =>
                      speakEnglish(currentItem.sense.surfaceForm, {
                        accent: settings.speechAccent,
                        rate: settings.speechRate,
                      })
                    }
                    className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 shrink-0 cursor-pointer"
                    title="发音 (快捷键 R)"
                  >
                    <Volume2 className="w-5 h-5" />
                  </button>
                </div>
              </div>
            ) : (
              /* ==================== SKILL 3: ACTIVE SPELL + STAGE 2 CHUNK RECONSTRUCTION ==================== */
              <div className="space-y-5">
                {spellStage === "SPELL" && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded">
                        第 1 步：听音 + 语境填空肌肉默写
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setUsedHint(true);
                          }}
                          className="text-xs text-amber-700 hover:underline cursor-pointer"
                        >
                          首字母提示
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            speakDictationPair(
                              currentItem.sense.surfaceForm,
                              currentItem.sense.contextSentence,
                              settings.speechAccent,
                              settings.speechRate
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          重播听写
                        </button>
                      </div>
                    </div>

                    <p className="text-lg sm:text-xl font-medium text-slate-900 leading-relaxed">
                      {renderHighlightedSentence(
                        currentItem.sense.contextSentence,
                        currentItem.sense.surfaceForm,
                        true
                      )}
                    </p>

                    <div className="text-sm text-slate-600 bg-slate-50 px-3.5 py-2.5 rounded-lg border border-slate-200">
                      语境提示：
                      <strong className="text-slate-900 ml-1">
                        {currentItem.sense.conciseMeaningZh}
                      </strong>{" "}
                      <span className="text-slate-400">
                        ({currentItem.sense.pos})
                      </span>
                    </div>

                    {/* Character-level visual diff on typo */}
                    {spellDiff && (
                      <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
                        <div className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                          <AlertCircle className="w-4 h-4" />
                          逐字母纠偏比对（绿=正确，红删除线=多敲/错敲，橙下划线=漏敲字母）：
                        </div>
                        <div className="font-mono text-xl tracking-wider flex flex-wrap items-center gap-0.5 bg-white px-3 py-2 rounded-lg border border-rose-100">
                          {spellDiff.map((d, idx) => (
                            <span
                              key={idx}
                              className={
                                d.status === "correct"
                                  ? "text-emerald-600 font-bold"
                                  : d.status === "wrong"
                                  ? "text-rose-600 line-through bg-rose-100 px-0.5 rounded"
                                  : "text-amber-700 underline decoration-2 decoration-amber-500 font-bold bg-amber-50 px-0.5 rounded"
                              }
                            >
                              {d.char}
                            </span>
                          ))}
                        </div>
                        <div className="text-xs text-rose-700 font-semibold">
                          标准拼写：{currentItem.sense.surfaceForm} — 请完整零错重敲一遍解锁连词成句（本题最高评级已自动封顶为「吃力」防假熟）！
                        </div>
                      </div>
                    )}

                    <form onSubmit={handleCheckSpelling} className="flex gap-2">
                      <input
                        ref={spellInputRef}
                        type="text"
                        value={spellInput}
                        onChange={(e) => setSpellInput(e.target.value)}
                        placeholder={
                          needsCleanRetype
                            ? `请零失误重敲一遍：${currentItem.sense.surfaceForm}`
                            : "输入空缺单词拼写后按 Enter..."
                        }
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck={false}
                        className="flex-1 px-4 py-3 rounded-xl border border-slate-300 focus:border-blue-600 focus:outline-hidden font-mono text-lg"
                      />
                      <button
                        type="submit"
                        className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm cursor-pointer"
                      >
                        核验拼写
                      </button>
                    </form>
                  </div>
                )}

                {spellStage === "CHUNKS" && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded">
                        第 2 步：连词成句重组（点击语块或按数字键 1–{shuffledChunks.length}）
                      </span>
                      <button
                        onClick={() => setPickedChunkIndices([])}
                        className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        清空重排 (Backspace)
                      </button>
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700">
                      目标句意：
                      <strong className="text-slate-900 ml-1">
                        {currentItem.sense.sentenceTranslationZh}
                      </strong>
                    </div>

                    {/* Assembled output zone */}
                    <div className="min-h-14 p-3.5 rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/30 flex flex-wrap items-center gap-2">
                      {pickedChunkIndices.length === 0 ? (
                        <span className="text-xs text-slate-400">
                          依次点击下方英语意群块，还原地道英语句法语序...
                        </span>
                      ) : (
                        pickedChunkIndices.map((chunkIdx, pos) => (
                          <button
                            key={pos}
                            onClick={() =>
                              setPickedChunkIndices((prev) =>
                                prev.filter((_, idx) => idx !== pos)
                              )
                            }
                            className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm font-medium cursor-pointer"
                          >
                            {shuffledChunks[chunkIdx]}
                          </button>
                        ))
                      )}
                    </div>

                    {/* Candidate chunks */}
                    <div className="flex flex-wrap gap-2">
                      {shuffledChunks.map((ch, idx) => {
                        const used = pickedChunkIndices.includes(idx);
                        return (
                          <button
                            key={idx}
                            disabled={used}
                            onClick={() => handlePickChunk(idx)}
                            className={`px-3 py-2 rounded-xl border text-sm font-medium transition cursor-pointer ${
                              used
                                ? "bg-slate-100 text-slate-300 border-slate-200"
                                : "bg-white text-slate-800 border-slate-300 hover:border-blue-500 hover:bg-blue-50"
                            }`}
                          >
                            <span className="text-xs font-mono text-slate-400 mr-1.5">
                              {idx + 1}.
                            </span>
                            {ch}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Reveal Button for Non-Spelling Modes */}
            {!revealed &&
              currentItem.activeSkill !== "active_spell_produce" &&
              !(
                currentItem.drillStage === 3 &&
                currentItem.sense.stage3QuestionStem
              ) && (
                <button
                  onClick={() => {
                    playFeedbackTone("flip", settings.enableSoundEffects);
                    setRevealed(true);
                  }}
                  className="w-full py-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm tracking-wide cursor-pointer"
                >
                  按 Space 空格键 · 揭晓语境义与同义替换
                </button>
              )}

            {/* ==================== REVEALED BACK DETAILS & RATING BAR ==================== */}
            {revealed && (
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2.5">
                    <span className="text-2xl font-extrabold text-blue-700">
                      {currentItem.sense.conciseMeaningZh}
                    </span>
                    <span className="text-sm font-mono text-slate-600">
                      {currentItem.sense.lemma} ({currentItem.sense.pos}){" "}
                      {currentItem.sense.ipa}
                    </span>
                  </div>
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                    迁移认证等级：Stage {currentItem.skillState.verifiedTransferStage} / 3
                  </span>
                </div>

                <p className="text-sm text-slate-700">
                  {currentItem.drillStage === 2 &&
                  currentItem.sense.stage2TransferTranslationZh
                    ? currentItem.sense.stage2TransferTranslationZh
                    : currentItem.sense.sentenceTranslationZh}
                </p>

                {currentItem.sense.ieltsSynonyms.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-bold text-emerald-800">
                      剑雅高频同义替换 ===
                    </span>
                    {currentItem.sense.ieltsSynonyms.map((syn, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono"
                      >
                        {syn}
                      </span>
                    ))}
                  </div>
                )}

                {/* Word root / Homophone / Confusable Radar absorbed from VocabBlitz */}
                {(currentItem.sense.wordRoot ||
                  currentItem.sense.homophones.length > 0 ||
                  currentItem.sense.confusables.length > 0 ||
                  currentItem.sense.nuanceNote) && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                    {currentItem.sense.wordRoot && (
                      <div>
                        <strong className="text-slate-800">词根拆解：</strong>
                        {currentItem.sense.wordRoot}
                      </div>
                    )}
                    {(currentItem.sense.homophones.length > 0 ||
                      currentItem.sense.confusables.length > 0) && (
                      <div>
                        <strong className="text-amber-800">
                          听力近音/形近防坑雷达：
                        </strong>
                        {currentItem.sense.homophones.length > 0 &&
                          ` 同音 [${currentItem.sense.homophones.join(", ")}] `}
                        {currentItem.sense.confusables.length > 0 &&
                          ` 形近易混 [${currentItem.sense.confusables.join(", ")}]`}
                      </div>
                    )}
                    {currentItem.sense.nuanceNote && (
                      <div className="text-slate-500">
                        <strong className="text-slate-700">近义辨析：</strong>
                        {currentItem.sense.nuanceNote}
                      </div>
                    )}
                  </div>
                )}

                {/* Inline X-Ray Skeleton & Mnemonic Note */}
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <button
                    onClick={handleLoadInlineXray}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-semibold hover:bg-rose-100 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    句子没连起来？一键 X 光抓主干
                  </button>
                  <button
                    onClick={() => setEditingNote((v) => !v)}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    {currentItem.sense.mnemonicNote
                      ? `助记：${currentItem.sense.mnemonicNote}`
                      : "按 N 键添加个人助记口诀"}
                  </button>
                </div>

                {editingNote && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="写一句你自己的谐音/画面联想口诀..."
                      className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                    <button
                      onClick={handleSaveMnemonic}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                    >
                      保存
                    </button>
                  </div>
                )}

                {inlineXray && (
                  <div className="p-3.5 rounded-xl bg-rose-50/50 border border-rose-200 text-xs space-y-1.5">
                    <div className="font-bold text-rose-800">
                      主句谓语锚点：【{inlineXray.mainVerbs.join(" + ")}】
                    </div>
                    <div className="text-slate-800 font-medium">
                      精简主干：{inlineXray.svoSkeletonEn}
                    </div>
                    <div className="text-slate-600">{inlineXray.svoSkeletonZh}</div>
                  </div>
                )}

                {/* 4-Key FSRS Rating Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
                  <button
                    onClick={() => handleSubmitReview(1)}
                    className="p-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-900 text-center cursor-pointer"
                  >
                    <div className="text-xs font-mono text-rose-600">
                      按键 1 · {currentItem.intervals.again}
                    </div>
                    <div className="font-bold text-sm mt-0.5">忘记 / 重来</div>
                  </button>

                  <button
                    onClick={() => handleSubmitReview(2)}
                    className="p-3 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-center cursor-pointer"
                  >
                    <div className="text-xs font-mono text-amber-700">
                      按键 2 · {currentItem.intervals.hard}
                    </div>
                    <div className="font-bold text-sm mt-0.5">吃力 / 慢想</div>
                  </button>

                  <button
                    disabled={hadTypo}
                    onClick={() => handleSubmitReview(3)}
                    className="p-3 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-900 text-center disabled:opacity-35 cursor-pointer"
                  >
                    <div className="text-xs font-mono text-blue-700">
                      按键 3 · {currentItem.intervals.good}
                    </div>
                    <div className="font-bold text-sm mt-0.5">秒懂 / 稳过</div>
                  </button>

                  <button
                    disabled={hadTypo || usedHint}
                    onClick={() => handleSubmitReview(4)}
                    className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-center disabled:opacity-35 cursor-pointer"
                  >
                    <div className="text-xs font-mono text-emerald-700">
                      按键 4 · {currentItem.intervals.easy}
                    </div>
                    <div className="font-bold text-sm mt-0.5">
                      <ShieldCheck className="w-3.5 h-3.5 inline mr-1" />
                      刻进DNA
                    </div>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
