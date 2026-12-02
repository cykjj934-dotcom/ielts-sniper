"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  HelpCircle,
  PenTool,
  PlusCircle,
  Share2,
  Stethoscope,
  Volume2,
} from "lucide-react";
import {
  MistakeDiagnosisResult,
  RewriteCoachResult,
  RewrittenSentenceItem,
  SprintSettings,
} from "@/types";
import { speakEnglish } from "@/lib/speech";

interface CoachesAndSyncViewProps {
  settings: SprintSettings;
  showToast: (msg: string) => void;
}

export default function CoachesAndSyncView({
  settings,
  showToast,
}: CoachesAndSyncViewProps) {
  const [subTab, setSubTab] = useState<"surgeon" | "rewriter" | "copilot">(
    "surgeon"
  );

  // Tab 1: Reading Mistake Surgeon
  const [qText, setQText] = useState(
    "Koalas eat eucalyptus leaves as well as several other Australian tree leaves."
  );
  const [pText, setPText] = useState(
    "Koalas feed almost exclusively on eucalyptus leaves despite their low caloric value."
  );
  const [wrongAns, setWrongAns] = useState("TRUE");
  const [rightAns, setRightAns] = useState("FALSE");
  const [diagResult, setDiagResult] = useState<MistakeDiagnosisResult | null>(
    null
  );
  const [binaryFollowUpSummary, setBinaryFollowUpSummary] = useState<
    string | null
  >(null);

  // Tab 2: 2000-Word Rewriter
  const [rawIdea, setRawIdea] = useState(
    "虽然在家远程办公能省下每天坐地铁的时间，但这也会削弱同事之间的面对面沟通。"
  );
  const [rewriteMode, setRewriteMode] = useState<
    "WRITING_TASK2" | "SPEAKING_PART23"
  >("WRITING_TASK2");
  const [rewriteRes, setRewriteRes] = useState<RewriteCoachResult | null>(null);

  // Tab 3: ChatGPT & Course Co-Pilot Bridge
  const [copilotPrompt, setCopilotPrompt] = useState("");
  const [courseNote, setCourseNote] = useState(
    settings.courseProgressNote || ""
  );
  const [externalJsonInput, setExternalJsonInput] = useState("");

  const loadCopilotPack = async () => {
    const res = await fetch("/api/ai/copilot-sync");
    const data = await res.json();
    if (data.ok && data.pack) {
      setCopilotPrompt(data.pack.markdownPrompt);
      setCourseNote(data.pack.courseProgressNote || "");
    }
  };

  useEffect(() => {
    if (subTab === "copilot") {
      loadCopilotPack();
    }
  }, [subTab]);

  const handleRunDiagnosis = async () => {
    setBinaryFollowUpSummary(null);
    const res = await fetch("/api/ai/mistake-diagnosis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: qText,
        passageSentence: pText,
        myWrongAnswer: wrongAns,
        correctAnswer: rightAns,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      setDiagResult(data.diagnosis);
    } else {
      showToast(data.error || "诊断失败");
    }
  };

  const handleBinaryFollowUp = async (recognizedWord: boolean) => {
    if (!diagResult?.ambiguousWord) return;
    const res = await fetch("/api/ai/mistake-diagnosis", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recognizedWord,
        ambiguousWord: diagResult.ambiguousWord,
        passageSentence: pText,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      setBinaryFollowUpSummary(data.actionSummaryZh);
    }
  };

  const handleRunRewrite = async () => {
    const res = await fetch("/api/ai/rewrite-coach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: rawIdea, mode: rewriteMode }),
    });
    const data = await res.json();
    if (data.ok) {
      setRewriteRes(data.result);
    } else {
      showToast(data.error || "改写失败");
    }
  };

  const handlePushRewrittenToDeck = async (item: RewrittenSentenceItem) => {
    const res = await fetch("/api/capture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        word: item.keySpellWord,
        sentence: item.english,
        translation: item.chineseMeaning,
        passageTitle: "口写2000词改写教练",
        track: "ACTIVE_SPELL",
        force: true,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(
        `✅ 已将「${item.keySpellWord}」及整句语块送入【听写造句轨】！`
      );
    }
  };

  const handleSaveCourseNote = async () => {
    await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseProgressNote: courseNote }),
    });
    showToast("网课进度已同步更新至 AI 私教上下文包");
    loadCopilotPack();
  };

  const handleImportExternalJson = async () => {
    const res = await fetch("/api/ai/copilot-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rawJsonText: externalJsonInput }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(`🎉 已通过 Zod 安全校验并导入 ${data.importedCount} 张私教定制词卡！`);
      setExternalJsonInput("");
    } else {
      showToast(data.error || "导入校验失败");
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Sub-navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap gap-2">
        <button
          onClick={() => setSubTab("surgeon")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
            subTab === "surgeon"
              ? "bg-slate-900 text-white"
              : "bg-slate-100 text-slate-700"
          }`}
        >
          <Stethoscope className="w-3.5 h-3.5" />
          阅读错题十类根因手术刀
        </button>

        <button
          onClick={() => setSubTab("rewriter")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
            subTab === "rewriter"
              ? "bg-slate-900 text-white"
              : "bg-slate-100 text-slate-700"
          }`}
        >
          <PenTool className="w-3.5 h-3.5" />
          口写 2000 熟词降维逻辑改写器
        </button>

        <button
          onClick={() => setSubTab("copilot")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
            subTab === "copilot"
              ? "bg-slate-900 text-white"
              : "bg-slate-100 text-slate-700"
          }`}
        >
          <Share2 className="w-3.5 h-3.5" />
          ChatGPT 私教与网课同步包
        </button>
      </div>

      {/* ==================== TAB 1: MISTAKE SURGEON ==================== */}
      {subTab === "surgeon" && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              错题精准归因（自动分类至 10 大失分根因桶 + 5秒词法/句法二分追问）
            </h3>
            <button
              onClick={() => {
                setQText(
                  "Basalt core analysis proved Earth's magnetic poles reversed more rapidly than Mars."
                );
                setPText(
                  "Basalt cores analyzed via paleomagnetism confirmed periodic reversals of Earth's poles."
                );
                setWrongAns("TRUE");
                setRightAns("NOT GIVEN");
              }}
              className="text-xs text-blue-600 hover:underline cursor-pointer"
            >
              切换 NG 比较陷阱示例
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                题干 (Question Stem)
              </label>
              <textarea
                rows={2}
                value={qText}
                onChange={(e) => setQText(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                原文定位句 (Passage Sentence)
              </label>
              <textarea
                rows={2}
                value={pText}
                onChange={(e) => setPText(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={wrongAns}
              onChange={(e) => setWrongAns(e.target.value)}
              placeholder="我的错选 (如 TRUE)"
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs w-36"
            />
            <input
              type="text"
              value={rightAns}
              onChange={(e) => setRightAns(e.target.value)}
              placeholder="正确答案 (如 FALSE)"
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs w-36"
            />
            <button
              onClick={handleRunDiagnosis}
              className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
            >
              启动三行手术诊断
            </button>
          </div>

          {diagResult && (
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="inline-block px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 text-xs font-bold">
                根因分类：{diagResult.rootCauseCategory}
              </div>

              <div className="space-y-2 text-sm">
                <div>
                  <strong className="text-slate-900">1. 定位词与替换核验：</strong>
                  <span className="text-slate-700 ml-1">
                    {diagResult.locatorCheckZh}
                  </span>
                </div>
                <div>
                  <strong className="text-slate-900">2. 出题人陷阱机制：</strong>
                  <span className="text-slate-700 ml-1">
                    {diagResult.trapMechanismZh}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                  3. 下一篇防坑铁律：{diagResult.ironRuleZh}
                </div>
              </div>

              {/* 5-Second Binary Follow-Up Check when vocab vs syntax is ambiguous */}
              {diagResult.needsBinaryDisambiguation && !binaryFollowUpSummary && (
                <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 space-y-2">
                  <div className="text-xs font-bold text-blue-900 flex items-center gap-1.5">
                    <HelpCircle className="w-4 h-4" />
                    {diagResult.disambiguationPromptZh}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleBinaryFollowUp(false)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-blue-300 text-xs font-bold text-blue-800 hover:bg-blue-100 cursor-pointer"
                    >
                      没认出词义（归入生词补漏）
                    </button>
                    <button
                      onClick={() => handleBinaryFollowUp(true)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-blue-300 text-xs font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
                    >
                      词认识但没连顺句子（归入句法BKT强化）
                    </button>
                  </div>
                </div>
              )}

              {binaryFollowUpSummary && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900">
                  {binaryFollowUpSummary}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: 2000-WORD REWRITER ==================== */}
      {subTab === "rewriter" && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                口写 6.0–6.5 分「2000 熟词 + 逻辑连词」降维改写器
              </h3>
              <p className="text-xs text-slate-500">
                严禁生僻难词！只用最稳的高频词 + although / whereas / because / which leads to 切块记忆
              </p>
            </div>

            <div className="flex gap-1.5">
              <button
                onClick={() => setRewriteMode("WRITING_TASK2")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  rewriteMode === "WRITING_TASK2"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                大作文 Task 2 逻辑句
              </button>
              <button
                onClick={() => setRewriteMode("SPEAKING_PART23")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  rewriteMode === "SPEAKING_PART23"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                口语 Part 2/3 自然表达
              </button>
            </div>
          </div>

          <textarea
            rows={3}
            value={rawIdea}
            onChange={(e) => setRawIdea(e.target.value)}
            placeholder="输入你想表达的中文大白话思路，或中式破碎英语..."
            className="w-full p-3 rounded-xl border border-slate-300 text-sm"
          />

          <button
            onClick={handleRunRewrite}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
          >
            生成 2000 熟词切块高分句
          </button>

          {rewriteRes && (
            <div className="space-y-3 pt-2">
              <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3.5 py-2 rounded-xl">
                {rewriteRes.vocabCeilingNoteZh}
              </div>

              {rewriteRes.items.map((it, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-base font-bold text-slate-900 leading-relaxed">
                      {it.english}
                    </p>
                    <button
                      onClick={() =>
                        speakEnglish(it.english, {
                          accent: settings.speechAccent,
                          rate: settings.speechRate,
                        })
                      }
                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 shrink-0 cursor-pointer"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-slate-600">{it.chineseMeaning}</p>

                  <div className="flex flex-wrap gap-1.5">
                    {it.chunks.map((ch, cIdx) => (
                      <span
                        key={cIdx}
                        className="px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-xs font-semibold text-blue-900"
                      >
                        {ch}
                      </span>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <span className="text-slate-600">
                      <strong className="text-indigo-700">
                        骨架 [{it.coreConnector}]：
                      </strong>
                      {it.connectorLogicZh}
                    </span>

                    <button
                      onClick={() => handlePushRewrittenToDeck(it)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      一键送入听写造句轨
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: CHATGPT & COURSE CO-PILOT ==================== */}
      {subTab === "copilot" && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700">
              当前网课学习进度备注（同步写入 AI 私教上下文包）：
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={courseNote}
                onChange={(e) => setCourseNote(e.target.value)}
                placeholder="例如：刘洪波阅读同义替换第5讲 / 王陆语料库第3章..."
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <button
                onClick={handleSaveCourseNote}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                保存进度
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">
                一键复制「个人数字孪生薄弱点快照」（发给网页版 ChatGPT / Claude 做针对性私教）：
              </span>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(copilotPrompt);
                  showToast("✅ 已复制完整 AI 私教上下文包，可直接粘贴发给 ChatGPT！");
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                复制 AI 私教上下文包
              </button>
            </div>
            <textarea
              readOnly
              rows={8}
              value={copilotPrompt}
              className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 font-mono text-xs text-slate-700"
            />
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="text-xs font-bold text-slate-800">
              将外部 ChatGPT 生成的 JSON 微训练卡粘贴回此处一键入库（内置 Zod Schema 与防注入过滤）：
            </div>
            <textarea
              rows={4}
              value={externalJsonInput}
              onChange={(e) => setExternalJsonInput(e.target.value)}
              placeholder='粘贴形如 { "cards": [{ "word": "...", "conciseMeaningZh": "...", "contextSentence": "..." }] } 的回复...'
              className="w-full p-3 rounded-xl border border-slate-300 font-mono text-xs"
            />
            <button
              onClick={handleImportExternalJson}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              安全校验并导入词库
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
