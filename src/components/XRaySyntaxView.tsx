"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  Layers,
  MousePointerClick,
  Scissors,
  Sparkles,
  Volume2,
} from "lucide-react";
import { SprintSettings, XRayAnalysisResult } from "@/types";
import { speakEnglish } from "@/lib/speech";

interface XRaySyntaxViewProps {
  initialSentence?: string;
  settings: SprintSettings;
  showToast: (msg: string) => void;
}

const SAMPLE_COMPLEX_SENTENCES = [
  {
    label: "后置分词伪谓语陷阱 (Reduced Relative)",
    sentence:
      "Basalt cores analyzed via paleomagnetism confirmed periodic reversals of Earth's magnetic poles.",
    questionStem:
      "Basalt core tests proved that Earth's magnetic poles reversed only once.",
  },
  {
    label: "让步状从 + 否定词辖域",
    sentence:
      "Although municipal bike-sharing schemes proliferated rapidly across European capitals, modal shifts away from private cars remained modest.",
    questionStem:
      "Bike-sharing programs dramatically reduced private car trips across all European capitals.",
  },
  {
    label: "否定词句首部分倒装 + 并列双主句",
    sentence:
      "Not only did volcanic ashfall cool regional summer temperatures, but it also curtailed highland growing seasons.",
    questionStem:
      "Volcanic ash caused cooler summers and shorter crop growing periods in highland areas.",
  },
  {
    label: "被动语态 + 定语从句嵌套",
    sentence:
      "Urban heat islands are exacerbated by dense concrete surfaces that trap incoming solar radiation during summer afternoons.",
    questionStem:
      "Concrete surfaces intensify urban heat by absorbing sunlight.",
  },
];

export default function XRaySyntaxView({
  initialSentence = "",
  settings,
  showToast,
}: XRaySyntaxViewProps) {
  const [sentenceInput, setSentenceInput] = useState(
    initialSentence || SAMPLE_COMPLEX_SENTENCES[0].sentence
  );
  const [questionInput, setQuestionInput] = useState(
    initialSentence ? "" : SAMPLE_COMPLEX_SENTENCES[0].questionStem
  );
  const [analysis, setAnalysis] = useState<XRayAnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);

  // Active Prediction First state
  const [predictionDone, setPredictionDone] = useState(false);
  const [predictionResult, setPredictionResult] = useState<{
    clicked: string;
    isCorrect: boolean;
    gatedByVocabGap: boolean;
  } | null>(null);

  // 5-Layer Progressive Reveal (1..5) & [只看主干 SVO] collapse switch
  const [revealLayer, setRevealLayer] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [svoOnly, setSvoOnly] = useState(false);
  const [scaffoldStep, setScaffoldStep] = useState<1 | 2 | 3>(3);

  const runAnalysis = async (sent: string, qStem: string, skipPredict = false) => {
    if (!sent.trim()) return;
    setLoading(true);
    setPredictionDone(skipPredict);
    setPredictionResult(null);
    setSvoOnly(false);
    try {
      const res = await fetch("/api/xray", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sentence: sent, questionStem: qStem }),
      });
      const data = await res.json();
      if (data.ok) {
        setAnalysis(data.analysis);
        setScaffoldStep(data.analysis.scaffold.needsScaffold ? 1 : 3);
      } else {
        showToast(data.error || "拆句失败");
      }
    } catch {
      showToast("拆句请求异常");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runAnalysis(sentenceInput, questionInput, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSentence]);

  const handlePredictVerbClick = async (word: string) => {
    if (!analysis) return;
    const clean = word.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, "");
    if (!clean) return;

    const res = await fetch("/api/xray", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sentence: analysis.sentence,
        clickedWord: clean,
        expectedMainVerbs: analysis.mainVerbs,
        skillIds: analysis.detectedConstructions.map((c) => c.skillId),
        knownVocabCoverage: analysis.scaffold.knownTokenCoverage,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      setPredictionResult({
        clicked: clean,
        isCorrect: data.isCorrect,
        gatedByVocabGap: Boolean(data.gatedByVocabGap),
      });
      setPredictionDone(true);
      setRevealLayer(5);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Sample Selector & Input Box */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Scissors className="w-4 h-4 text-rose-600" />
            长难句主动谓语预测 · 五层渐进 X 光机
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_COMPLEX_SENTENCES.map((samp, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setSentenceInput(samp.sentence);
                  setQuestionInput(samp.questionStem);
                  runAnalysis(samp.sentence, samp.questionStem, false);
                }}
                className="px-2.5 py-1 rounded-lg text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
              >
                示例{idx + 1}: {samp.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <textarea
            rows={2}
            value={sentenceInput}
            onChange={(e) => setSentenceInput(e.target.value)}
            placeholder="粘贴任意读不懂的剑雅阅读长难句..."
            className="w-full p-3 rounded-xl border border-slate-300 focus:border-blue-600 focus:outline-hidden text-sm font-medium text-slate-900"
          />
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder="（可选）粘贴对应的雅思题干，同步启动【同义替换与T/F/NG陷阱手术刀】..."
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-700"
            />
            <div className="flex gap-2">
              <button
                onClick={() => runAnalysis(sentenceInput, questionInput, false)}
                disabled={loading}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                主动点谓语训练
              </button>
              <button
                onClick={() => {
                  setRevealLayer(5);
                  runAnalysis(sentenceInput, questionInput, true);
                }}
                disabled={loading}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                3秒直出全解
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Step 0: Active Prediction Before Reveal */}
      {analysis && !predictionDone && (
        <div className="bg-amber-50/70 border-2 border-amber-300 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
              <MousePointerClick className="w-4 h-4 text-amber-700" />
              先猜后看（防假懂）：请点击下方句子中真正的【主句限定谓语动词】！
            </div>
            <button
              onClick={() => {
                setPredictionDone(true);
                setRevealLayer(5);
              }}
              className="text-xs text-amber-800 underline cursor-pointer"
            >
              跳过猜测直接看解析 →
            </button>
          </div>
          <p className="text-xs text-amber-800">
            提示：凡是跟在 which / who / that / although / whereas 后面的动词，或者名词后紧跟介词的过去分词，都不是主句谓语！
          </p>
          <div className="flex flex-wrap gap-1.5 bg-white p-4 rounded-xl border border-amber-200">
            {analysis.sentence.split(/\s+/).map((tok, idx) => (
              <button
                key={idx}
                onClick={() => handlePredictVerbClick(tok)}
                className="px-2 py-1 rounded-md hover:bg-rose-600 hover:text-white text-base font-medium text-slate-900 transition cursor-pointer"
              >
                {tok}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main 5-Layer X-Ray Workspace */}
      {analysis && predictionDone && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-xs">
          {/* Prediction feedback banner */}
          {predictionResult && (
            <div
              className={`p-3.5 rounded-xl border text-xs flex items-center justify-between ${
                predictionResult.isCorrect
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : "bg-rose-50 border-rose-200 text-rose-900"
              }`}
            >
              <div className="font-semibold">
                {predictionResult.isCorrect ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 inline mr-1 text-emerald-600" />
                    精准命中主句谓语「{predictionResult.clicked}」！BKT 语法图谱掌握概率已上调。
                  </>
                ) : predictionResult.gatedByVocabGap ? (
                  <>
                    你点选了「{predictionResult.clicked}」（真正主句谓语为{" "}
                    <strong>{analysis.mainVerbs.join(" / ")}</strong>
                    ）。因本句生词较多(&lt;80%覆盖)，系统已保护你的语法评分不误扣！
                  </>
                ) : (
                  <>
                    你点选了「{predictionResult.clicked}」，真正的主句限定谓语是红框标出的{" "}
                    <strong>【{analysis.mainVerbs.join(" / ")}】</strong>
                    ！已计入 BKT 重点强化节点。
                  </>
                )}
              </div>
            </div>
          )}

          {/* Toolbar: [只看主干 SVO] Toggle + 5-Layer Stepper + Speech */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setSvoOnly((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  svoOnly
                    ? "bg-rose-600 text-white border-rose-600 shadow-xs"
                    : "bg-slate-100 text-slate-800 border-slate-200 hover:bg-slate-200"
                }`}
              >
                <EyeOff className="w-3.5 h-3.5" />
                {svoOnly ? "已开启 [只看主干 SVO] · 点击恢复修饰" : "[只看主干 SVO] 一键折叠修饰括号"}
              </button>

              <button
                onClick={() =>
                  speakEnglish(analysis.sentence, {
                    accent: settings.speechAccent,
                    rate: settings.speechRate,
                  })
                }
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                英音朗读全句
              </button>
            </div>

            <div className="flex items-center gap-1">
              <span className="text-xs text-slate-400 mr-1">渐进揭示层级：</span>
              {([1, 2, 3, 4, 5] as const).map((lv) => (
                <button
                  key={lv}
                  onClick={() => setRevealLayer(lv)}
                  className={`w-7 h-7 rounded-lg text-xs font-bold cursor-pointer ${
                    revealLayer >= lv
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-500"
                  }`}
                  title={`第 ${lv} 层`}
                >
                  L{lv}
                </button>
              ))}
            </div>
          </div>

          {/* Layer 1 & 3: Interactive Visual X-Ray Sentence with Crimson Main Verb & Collapsible Modifier Brackets */}
          <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200/90 leading-loose text-lg sm:text-xl font-medium">
            {analysis.segments.map((seg) => {
              if (seg.type === "MAIN_VERB") {
                return (
                  <span
                    key={seg.id}
                    className="inline-flex items-center gap-1 mx-1 px-2.5 py-0.5 rounded-lg bg-rose-600 text-white font-extrabold shadow-xs"
                  >
                    <span>{seg.text}</span>
                    <sup className="text-[10px] font-normal opacity-90">
                      主句谓语
                    </sup>
                  </span>
                );
              }

              if (seg.type === "MODIFIER") {
                return (
                  <span
                    key={seg.id}
                    className={`xray-modifier mx-1 px-2 py-0.5 rounded-lg bg-slate-200/70 text-slate-600 text-base border border-slate-300/70 ${
                      svoOnly ? "xray-modifier-collapsed" : ""
                    }`}
                  >
                    <span className="text-slate-400 mr-1">(</span>
                    <span>{seg.text}</span>
                    {revealLayer >= 3 && seg.roleTagZh && (
                      <span className="ml-1.5 px-1.5 py-0.2 rounded bg-white text-[11px] text-slate-500 font-normal">
                        {seg.roleTagZh}
                      </span>
                    )}
                    <span className="text-slate-400 ml-1">)</span>
                  </span>
                );
              }

              if (seg.type === "COORD_CONJ") {
                return (
                  <span
                    key={seg.id}
                    className="mx-1 px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold text-base"
                  >
                    {seg.text}
                  </span>
                );
              }

              return (
                <span key={seg.id} className="mx-0.5 text-slate-900 font-semibold">
                  {seg.text}{" "}
                </span>
              );
            })}
          </div>

          {/* Skeleton Summary Box */}
          <div className="grid sm:grid-cols-2 gap-3 bg-rose-50/40 border border-rose-200/80 rounded-xl p-4 text-sm">
            <div>
              <div className="text-xs font-bold text-rose-700 mb-1">
                剥除枝叶后的 5–8 词极简英文脊梁：
              </div>
              <div className="font-bold text-slate-900">
                {analysis.svoSkeletonEn}
              </div>
            </div>
            <div>
              <div className="text-xs font-bold text-rose-700 mb-1">
                大白话脊梁直抓：
              </div>
              <div className="font-semibold text-slate-800">
                {analysis.svoSkeletonZh}
              </div>
            </div>
          </div>

          {/* Layer 2: Phrase Chunks */}
          {revealLayer >= 2 && (
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-slate-500 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5" />
                L2 · 意群词块切分（阅读眼球按块扫视，不要逐词蹦读）：
              </div>
              <div className="flex flex-wrap gap-2">
                {analysis.phraseChunks.map((ch, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-1 rounded-lg bg-blue-50/70 border border-blue-200 text-xs font-medium text-slate-800"
                  >
                    {ch}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Layer 4: Grammar Nodes + Negation/Quantifier Scope Radar */}
          {revealLayer >= 4 && (
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="text-xs font-bold text-slate-700">
                  L4 · 本句命中的语法图谱节点：
                </div>
                {analysis.detectedConstructions.map((c, idx) => (
                  <div key={idx} className="text-xs text-slate-600">
                    <span className="font-bold text-blue-700">
                      [{c.labelZh}]
                    </span>{" "}
                    {c.highlightSpan && (
                      <code className="px-1 bg-white border rounded text-slate-800 mr-1">
                        {c.highlightSpan}
                      </code>
                    )}
                    {c.noteZh}
                  </div>
                ))}
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200 space-y-2">
                <div className="text-xs font-bold text-amber-900">
                  隐性否定与数量辖域雷达：
                </div>
                {analysis.negationAndScopeNotes.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    本句无 hardly / few / not all 等隐性极性反转词，按主干直读即可。
                  </p>
                ) : (
                  analysis.negationAndScopeNotes.map((n, idx) => (
                    <p key={idx} className="text-xs text-amber-900 font-medium">
                      {n}
                    </p>
                  ))
                )}
              </div>
            </div>
          )}

          {/* [AI 辅助分级阶梯] Comprehensible i+1 Ladder */}
          <div className="p-4 rounded-xl bg-indigo-50/40 border border-indigo-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-indigo-800 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                [AI 辅助分级阶梯] · 已知词覆盖率{" "}
                {Math.round(analysis.scaffold.knownTokenCoverage * 100)}%
              </span>
              <div className="flex gap-1.5">
                {(
                  [
                    [1, "Step 1: 极简保义句"],
                    [2, "Step 2: 中阶微释义搭桥"],
                    [3, "Step 3: 剑雅原句还原"],
                  ] as const
                ).map(([st, lbl]) => (
                  <button
                    key={st}
                    onClick={() => setScaffoldStep(st)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      scaffoldStep === st
                        ? "bg-indigo-600 text-white"
                        : "bg-white text-indigo-700 border border-indigo-200"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <div className="bg-white p-3 rounded-lg border border-indigo-100 text-sm text-slate-900 font-medium">
              {scaffoldStep === 1
                ? analysis.scaffold.step1MinimalEn
                : scaffoldStep === 2
                ? analysis.scaffold.step2BridgeEn
                : analysis.scaffold.step3OriginalEn}
            </div>
          </div>

          {/* Layer 5: Paraphrase & Trap Surgeon */}
          {revealLayer >= 5 &&
            (analysis.paraphrasePairs.length > 0 ||
              analysis.trapWarnings.length > 0) && (
              <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3">
                <div className="text-xs font-bold text-emerald-900">
                  L5 · 题干 === 原文同义替换手术刀 & 逻辑陷阱核验：
                </div>

                {analysis.paraphrasePairs.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {analysis.paraphrasePairs.map((p, idx) => (
                      <div
                        key={idx}
                        className="px-3 py-1.5 rounded-lg bg-white border border-emerald-200 text-xs"
                      >
                        <strong className="text-blue-700">
                          题干 {p.questionSpan}
                        </strong>{" "}
                        <span className="text-slate-400 mx-1">===</span>
                        <strong className="text-emerald-700">
                          原文 {p.passageSpan}
                        </strong>{" "}
                        <span className="text-slate-500">({p.relationZh})</span>
                      </div>
                    ))}
                  </div>
                )}

                {analysis.trapWarnings.map((tw, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-white border border-amber-200 text-xs flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-slate-900">
                        {tw.badgeZh}（{tw.verdictHintZh}）：
                      </span>
                      <span className="text-slate-700 ml-1">
                        {tw.explanationZh}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
        </div>
      )}
    </div>
  );
}
