"use client";

import React, { useEffect, useState } from "react";
import {
  Camera,
  Check,
  FileText,
  RefreshCw,
  Scissors,
  Sparkles,
  Upload,
} from "lucide-react";
import { TrackType } from "@/types";

interface PassageJuicerViewProps {
  showToast: (msg: string) => void;
  onJumpXray: (sentence: string) => void;
}

interface AnalyzedSentence {
  index: number;
  sentence: string;
  knownTokenCoverage: number;
  isGoldenIPlusOne: boolean;
  unknownHighUtilityWords: string[];
  mainVerbs: string[];
}

interface BatchCandidate {
  surfaceForm: string;
  lemma: string;
  pos?: string;
  ipa: string;
  contextSentence: string;
  sentenceTranslationZh: string;
  contextualMeaningZh: string;
  ieltsSynonyms: string[];
  recommendedTrack: TrackType;
  selected?: boolean;
}

const SAMPLE_PASSAGES = [
  {
    title: "剑雅生态与灭绝研究示例段落",
    text: `Prolonged drought severely undermined the agricultural stability of the ancient river valley. Although irrigation canals initially alleviated crop losses, rising soil salinity eventually inhibited seed germination across low-lying basins. Independent lines of pollen and sediment evidence now converge on a rapid ecological threshold.`,
  },
  {
    title: "剑雅城市交通与建筑能耗示例段落",
    text: `Municipal congestion charges were introduced to curb peak-hour vehicle emissions. Notwithstanding substantial subsidies for electric buses, commuter rail expansion proved far more resilient during severe winter storms. Retrofitting roof insulation also delivered substantial reductions in heating demand.`,
  },
];

export default function PassageJuicerView({
  showToast,
  onJumpXray,
}: PassageJuicerViewProps) {
  const [subTab, setSubTab] = useState<"slicer" | "ocr_batch">("slicer");
  const [passageTitle, setPassageTitle] = useState(SAMPLE_PASSAGES[0].title);
  const [rawPassage, setRawPassage] = useState(SAMPLE_PASSAGES[0].text);
  const [analyzedSentences, setAnalyzedSentences] = useState<AnalyzedSentence[]>([]);
  const [deckLemmas, setDeckLemmas] = useState<Set<string>>(new Set());
  const [capturingWord, setCapturingWord] = useState<string | null>(null);
  const [skippedPrompt, setSkippedPrompt] = useState<{
    word: string;
    sentence: string;
    reason: string;
  } | null>(null);

  // Batch / OCR state
  const [messyText, setMessyText] = useState("");
  const [ocrProgress, setOcrProgress] = useState<string | null>(null);
  const [batchCandidates, setBatchCandidates] = useState<BatchCandidate[]>([]);

  const analyzePassage = async (textToAnalyze: string) => {
    if (!textToAnalyze.trim()) return;
    const res = await fetch("/api/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "analyze_passage",
        rawText: textToAnalyze,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      setAnalyzedSentences(data.sentences || []);
      setDeckLemmas(new Set(data.deckLemmas || []));
    }
  };

  useEffect(() => {
    analyzePassage(rawPassage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Support Cmd+V / Ctrl+V screenshot paste in OCR mode!
  useEffect(() => {
    if (subTab !== "ocr_batch") return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            handleImageOcr(file);
            break;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab]);

  const handleOneClickCapture = async (
    rawToken: string,
    sentence: string,
    force = false
  ) => {
    const clean = rawToken.replace(/^[^a-zA-Z-]+|[^a-zA-Z-]+$/g, "");
    if (!clean || clean.length <= 1) return;
    setCapturingWord(`${clean}::${sentence}`);
    setSkippedPrompt(null);

    try {
      const res = await fetch("/api/capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: clean,
          sentence,
          passageTitle,
          force,
        }),
      });
      const data = await res.json();
      if (data.ok && data.skipped) {
        setSkippedPrompt({
          word: clean,
          sentence,
          reason: data.skipWarning,
        });
      } else if (data.ok && data.card) {
        setDeckLemmas((prev) => new Set([...prev, data.card.lemma.toLowerCase()]));
        showToast(
          `✅ 已零手输入库【${
            data.card.track === "ACTIVE_SPELL" ? "听写造句轨" : "阅读秒认轨"
          }】：${data.card.lemma} ➔ ${data.card.conciseMeaningZh}`
        );
      }
    } catch {
      showToast("采词失败");
    } finally {
      setCapturingWord(null);
    }
  };

  const handleImageOcr = async (file: File) => {
    setOcrProgress("正在读取图片并检测视觉识别引擎...");
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      // 1. Try Vision LLM first if configured
      const visionRes = await fetch("/api/ai/ocr-vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageDataUrl: dataUrl }),
      });
      const visionData = await visionRes.json();
      if (visionData.ok && visionData.usedVisionLlm && visionData.candidates?.length > 0) {
        setBatchCandidates(
          visionData.candidates.map((c: BatchCandidate) => ({
            ...c,
            selected: true,
          }))
        );
        setOcrProgress(null);
        showToast(`Vision AI 已提取 ${visionData.candidates.length} 个重点词！`);
        return;
      }

      // 2. Client-side tesseract.js offline OCR fallback
      setOcrProgress("正在运行本地离线 Tesseract OCR 文字识别...");
      const Tesseract = await import("tesseract.js");
      const result = await Tesseract.recognize(file, "eng", {
        logger: (m: { status?: string; progress?: number }) => {
          if (m.status === "recognizing text" && typeof m.progress === "number") {
            setOcrProgress(`离线 OCR 识别中：${Math.round(m.progress * 100)}%`);
          }
        },
      });

      const extractedText = result.data.text || "";
      setMessyText(extractedText);
      setOcrProgress(null);
      await handlePreviewMessyText(extractedText);
    } catch {
      setOcrProgress(null);
      showToast("图片识别遇到问题，您也可直接粘贴文本进行批量解析");
    }
  };

  const handlePreviewMessyText = async (textOverride?: string) => {
    const txt = (textOverride ?? messyText).trim();
    if (!txt) return;
    const res = await fetch("/api/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview_batch", rawText: txt }),
    });
    const data = await res.json();
    if (data.ok) {
      setBatchCandidates(
        (data.candidates || []).map((c: BatchCandidate) => ({
          ...c,
          selected: true,
        }))
      );
    }
  };

  const handleCommitBatch = async () => {
    const chosen = batchCandidates.filter((c) => c.selected);
    if (chosen.length === 0) return;
    const res = await fetch("/api/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "commit_batch",
        sourceTag: passageTitle || "批量榨汁入库",
        items: chosen.map((c) => ({
          surfaceForm: c.surfaceForm,
          lemma: c.lemma,
          pos: c.pos,
          ipa: c.ipa,
          contextSentence: c.contextSentence,
          sentenceTranslationZh: c.sentenceTranslationZh,
          contextualMeaningZh: c.contextualMeaningZh,
          ieltsSynonyms: c.ieltsSynonyms,
          track: c.recommendedTrack,
        })),
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(`🎉 已一键批量入库 ${data.savedCount} 张真题语境词卡！`);
      setBatchCandidates([]);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Sub-mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3.5">
        <div className="flex gap-2">
          <button
            onClick={() => setSubTab("slicer")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              subTab === "slicer"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            真题段落切片 · 单点零手输采词
          </button>
          <button
            onClick={() => setSubTab("ocr_batch")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              subTab === "ocr_batch"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            截图粘贴 OCR (⌘V) 与乱序文本批量入库
          </button>
        </div>

        <input
          type="text"
          value={passageTitle}
          onChange={(e) => setPassageTitle(e.target.value)}
          placeholder="来源标签（如：C18T2P1）"
          className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 w-52"
        />
      </div>

      {subTab === "slicer" ? (
        <div className="space-y-5">
          {/* Paste Passage Area */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600">
                粘贴剑雅阅读段落或听力原文（自动测算每句已知词覆盖率与黄金 i+1 选句）：
              </span>
              <div className="flex gap-2">
                {SAMPLE_PASSAGES.map((sp, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setPassageTitle(sp.title);
                      setRawPassage(sp.text);
                      analyzePassage(sp.text);
                    }}
                    className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-xs text-slate-700 cursor-pointer"
                  >
                    载入示例 {i + 1}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              rows={3}
              value={rawPassage}
              onChange={(e) => setRawPassage(e.target.value)}
              placeholder="在此粘贴整段英文真题..."
              className="w-full p-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:border-blue-600 focus:outline-hidden"
            />
            <button
              onClick={() => analyzePassage(rawPassage)}
              className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
            >
              智能切句并标出 i+1 覆盖率
            </button>
          </div>

          {/* Skip Warning Prompt (Proper Noun / Stopword Guard) */}
          {skippedPrompt && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
              <div>
                <strong>已为您自动拦截低效词「{skippedPrompt.word}」：</strong>
                {skippedPrompt.reason}
              </div>
              <button
                onClick={() =>
                  handleOneClickCapture(
                    skippedPrompt.word,
                    skippedPrompt.sentence,
                    true
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold cursor-pointer"
              >
                仍然强制收入词库
              </button>
            </div>
          )}

          {/* Sliced Sentences with Clickable Word Tokens */}
          <div className="space-y-3">
            {analyzedSentences.map((item) => (
              <div
                key={item.index}
                className={`bg-white border rounded-2xl p-5 space-y-3 transition ${
                  item.isGoldenIPlusOne
                    ? "border-emerald-300 shadow-2xs"
                    : "border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono font-bold">
                      S{item.index}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        item.isGoldenIPlusOne
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : item.knownTokenCoverage < 0.8
                          ? "bg-amber-50 text-amber-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      已知覆盖率 {Math.round(item.knownTokenCoverage * 100)}%
                      {item.isGoldenIPlusOne ? " · ★ 黄金 i+1 优先精读句" : ""}
                    </span>
                  </div>

                  <button
                    onClick={() => onJumpXray(item.sentence)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold hover:bg-rose-100 cursor-pointer"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    X光拆此句
                  </button>
                </div>

                {/* Clickable Tokens */}
                <div className="flex flex-wrap items-baseline gap-y-1.5 gap-x-1 text-lg leading-relaxed">
                  {item.sentence.split(/\s+/).map((tok, tIdx) => {
                    const cleanLower = tok
                      .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, "")
                      .toLowerCase();
                    const inDeck = deckLemmas.has(cleanLower);
                    const isHighUtilityUnknown =
                      item.unknownHighUtilityWords.includes(
                        tok.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, "")
                      );
                    const busy = capturingWord === `${tok.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, "")}::${item.sentence}`;

                    return (
                      <button
                        key={tIdx}
                        onClick={() => handleOneClickCapture(tok, item.sentence)}
                        disabled={busy}
                        className={`px-1.5 py-0.5 rounded-md transition cursor-pointer ${
                          inDeck
                            ? "bg-emerald-50 text-emerald-800 underline decoration-emerald-400 font-semibold"
                            : isHighUtilityUnknown
                            ? "bg-blue-50/80 text-blue-900 border-b-2 border-blue-400 hover:bg-blue-600 hover:text-white"
                            : "text-slate-900 hover:bg-blue-600 hover:text-white"
                        }`}
                        title="单击自动提取本句唯一语境义并入库（零手输）"
                      >
                        {tok}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* ==================== OCR & BATCH MESSY IMPORTER ==================== */
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="border-2 border-dashed border-blue-300 bg-blue-50/30 rounded-2xl p-6 text-center space-y-2">
            <Upload className="w-8 h-8 text-blue-600 mx-auto" />
            <div className="text-sm font-bold text-slate-900">
              直接按 <kbd className="px-1.5 py-0.5 bg-white border rounded">⌘+V / Ctrl+V</kbd> 粘贴剑雅截图，或上传书页照片
            </div>
            <p className="text-xs text-slate-500">
              若配置了 Vision API 将优先提取圈画重点词；未配置 API 时自动启用本地离线 Tesseract.js OCR 识别！
            </p>
            <label className="inline-block mt-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer">
              选择图片文件
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImageOcr(f);
                }}
              />
            </label>
            {ocrProgress && (
              <div className="text-xs font-semibold text-blue-700 pt-2 flex items-center justify-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                {ocrProgress}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-700">
              或者直接粘贴乱序生词笔记 / 错题文本，系统自动剥离停用词并生成预览表：
            </div>
            <textarea
              rows={4}
              value={messyText}
              onChange={(e) => setMessyText(e.target.value)}
              placeholder="粘贴任意英文段落或单词行..."
              className="w-full p-3 rounded-xl border border-slate-300 text-sm"
            />
            <button
              onClick={() => handlePreviewMessyText()}
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 inline mr-1" />
              生成批量入库预览表
            </button>
          </div>

          {batchCandidates.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">
                  已提取 {batchCandidates.length} 个候选考点词（可一键切换阅读轨/听写轨）：
                </span>
                <button
                  onClick={handleCommitBatch}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  一键全部入库 ({batchCandidates.filter((c) => c.selected).length})
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="p-2.5">选</th>
                      <th className="p-2.5">单词 (原形)</th>
                      <th className="p-2.5">语境精简义</th>
                      <th className="p-2.5">原句上下文</th>
                      <th className="p-2.5">训练轨道</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batchCandidates.map((cand, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="p-2.5">
                          <input
                            type="checkbox"
                            checked={Boolean(cand.selected)}
                            onChange={(e) => {
                              const next = [...batchCandidates];
                              next[idx] = { ...cand, selected: e.target.checked };
                              setBatchCandidates(next);
                            }}
                          />
                        </td>
                        <td className="p-2.5 font-bold text-slate-900">
                          {cand.surfaceForm}{" "}
                          <span className="text-slate-400 font-normal">
                            ({cand.lemma})
                          </span>
                        </td>
                        <td className="p-2.5 text-blue-700 font-semibold">
                          {cand.contextualMeaningZh}
                        </td>
                        <td className="p-2.5 text-slate-600 max-w-xs truncate">
                          {cand.contextSentence}
                        </td>
                        <td className="p-2.5">
                          <button
                            onClick={() => {
                              const next = [...batchCandidates];
                              next[idx] = {
                                ...cand,
                                recommendedTrack:
                                  cand.recommendedTrack === "ACTIVE_SPELL"
                                    ? "RECOGNIZE_ONLY"
                                    : "ACTIVE_SPELL",
                              };
                              setBatchCandidates(next);
                            }}
                            className={`px-2 py-1 rounded font-bold cursor-pointer ${
                              cand.recommendedTrack === "ACTIVE_SPELL"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-blue-50 text-blue-700 border border-blue-200"
                            }`}
                          >
                            {cand.recommendedTrack === "ACTIVE_SPELL"
                              ? "听写造句"
                              : "阅读秒认"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
