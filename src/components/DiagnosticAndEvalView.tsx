"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Copy,
  Download,
  Radar,
  RotateCcw,
  Settings,
  ShieldCheck,
  Timer,
  Volume2,
} from "lucide-react";
import { GrammarSkillNode, SprintSettings } from "@/types";
import { speakEnglish } from "@/lib/speech";

interface DiagnosticAndEvalViewProps {
  initialSubTab?: string;
  settings: SprintSettings;
  onSettingsUpdated: (next: SprintSettings) => void;
  showToast: (msg: string) => void;
}

interface DiagQuestion {
  id: number;
  stratum: string;
  stratumLabelZh: string;
  promptEn: string;
  subPromptZh: string;
  audioText?: string;
  options: string[];
  correctIndex: number;
}

export default function DiagnosticAndEvalView({
  initialSubTab = "diagnostic",
  settings,
  onSettingsUpdated,
  showToast,
}: DiagnosticAndEvalViewProps) {
  const [subTab, setSubTab] = useState<
    "diagnostic" | "assessment" | "telemetry" | "settings"
  >(
    initialSubTab === "assessment" ||
      initialSubTab === "telemetry" ||
      initialSubTab === "settings"
      ? initialSubTab
      : "diagnostic"
  );

  // ==================== 1. DIAGNOSTIC RADAR STATE ====================
  const [diagQuestions, setDiagQuestions] = useState<DiagQuestion[]>([]);
  const [diagSessionId, setDiagSessionId] = useState<number>(0);
  const [diagIdx, setDiagIdx] = useState(0);
  const [diagAnswers, setDiagAnswers] = useState<
    { questionId: number; selectedIndex: number | null; unsure: boolean }[]
  >([]);
  const [diagResult, setDiagResult] = useState<Record<string, unknown> | null>(
    null
  );

  // ==================== 2. ISOLATED TIMED ASSESSMENT STATE ====================
  const [assessItems, setAssessItems] = useState<
    { id: string; passage: string; question: string; options: string[] }[]
  >([]);
  const [assessAnswers, setAssessAnswers] = useState<Record<string, string>>({});
  const [assessStartMs, setAssessStartMs] = useState<number>(Date.now());
  const [assessResult, setAssessResult] = useState<Record<string, unknown> | null>(
    null
  );

  // ==================== 3. TELEMETRY STATE ====================
  const [grammarSkills, setGrammarSkills] = useState<GrammarSkillNode[]>([]);
  const [telemetryData, setTelemetryData] = useState<Record<string, unknown> | null>(
    null
  );

  // ==================== 4. SETTINGS FORM STATE ====================
  const [formSettings, setFormSettings] = useState<SprintSettings>(settings);

  useEffect(() => {
    setFormSettings(settings);
  }, [settings]);

  useEffect(() => {
    if (
      initialSubTab === "assessment" ||
      initialSubTab === "telemetry" ||
      initialSubTab === "settings" ||
      initialSubTab === "diagnostic"
    ) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  useEffect(() => {
    if (subTab === "diagnostic") {
      fetch("/api/diagnostic")
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) {
            setDiagQuestions(d.questions || []);
            setDiagSessionId(d.session.id);
            setDiagIdx(d.session.currentIndex || 0);
            setDiagAnswers(d.session.answers || []);
            setDiagResult(d.session.result || null);
          }
        });
    } else if (subTab === "assessment") {
      setAssessStartMs(Date.now());
      fetch("/api/assessment")
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) setAssessItems(d.items || []);
        });
    } else if (subTab === "telemetry") {
      fetch("/api/telemetry")
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) {
            setGrammarSkills(d.grammarSkills || []);
            setTelemetryData(d);
          }
        });
    }
  }, [subTab]);

  // Keyboard shortcut `0` for "不确定（别蒙）" in Diagnostic
  useEffect(() => {
    if (subTab !== "diagnostic" || diagResult) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "0") {
        e.preventDefault();
        handleDiagAnswer(null, true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, diagIdx, diagQuestions, diagAnswers, diagResult]);

  const handleDiagAnswer = async (
    selectedIndex: number | null,
    unsure: boolean
  ) => {
    const q = diagQuestions[diagIdx];
    if (!q) return;
    const nextAnswers = [
      ...diagAnswers.filter((a) => a.questionId !== q.id),
      { questionId: q.id, selectedIndex, unsure },
    ];
    const nextIdx = diagIdx + 1;
    setDiagAnswers(nextAnswers);
    setDiagIdx(nextIdx);

    const res = await fetch("/api/diagnostic", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_progress",
        sessionId: diagSessionId,
        currentIndex: nextIdx,
        answers: nextAnswers,
      }),
    });
    const data = await res.json();
    if (data.ok && data.completed && data.result) {
      setDiagResult(data.result);
    }
  };

  const handleResetDiagnostic = async () => {
    const res = await fetch("/api/diagnostic", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset" }),
    });
    const d = await res.json();
    if (d.ok) {
      setDiagSessionId(d.sessionId);
      setDiagIdx(0);
      setDiagAnswers([]);
      setDiagResult(null);
    }
  };

  const handleSubmitAssessment = async () => {
    const durationSec = Math.round((Date.now() - assessStartMs) / 1000);
    const res = await fetch("/api/assessment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: assessAnswers, durationSec }),
    });
    const data = await res.json();
    if (data.ok) {
      setAssessResult(data);
    }
  };

  const handleCalibrateFsrs = async () => {
    const res = await fetch("/api/home", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "calibrate_fsrs" }),
    });
    const data = await res.json();
    if (data.ok && data.calibration) {
      showToast(data.calibration.messageZh);
    }
  };

  const handleRollbackFsrs = async () => {
    const res = await fetch("/api/home", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "rollback_fsrs" }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.messageZh);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(formSettings),
    });
    const data = await res.json();
    if (data.ok) {
      onSettingsUpdated(data.settings);
      showToast("✅ 系统冲刺参数与 AI 接口配置已安全保存（API Key 仅保存在本机服务端）");
    }
  };

  const currentDiagQ = diagQuestions[diagIdx];
  const bookmarkletCode = `javascript:(function(){var w=window.getSelection().toString().trim();if(!w)return alert('请先划选生词');var s=window.getSelection().anchorNode.textContent||'';fetch('http://127.0.0.1:3000/api/capture?token=${encodeURIComponent(
    settings.captureToken
  )}',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({word:w,sentence:s.slice(0,260),source:document.title})}).then(()=>alert('已采入 IELTS-Sniper: '+w));})();`;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Sub-tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap gap-2">
        <button
          onClick={() => setSubTab("diagnostic")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
            subTab === "diagnostic"
              ? "bg-slate-900 text-white"
              : "bg-slate-100 text-slate-700"
          }`}
        >
          <Radar className="w-3.5 h-3.5" />
          10分钟分层摸底雷达
        </button>

        <button
          onClick={() => setSubTab("assessment")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
            subTab === "assessment"
              ? "bg-slate-900 text-white"
              : "bg-slate-100 text-slate-700"
          }`}
        >
          <Timer className="w-3.5 h-3.5" />
          无辅助限时测评舱 (隔离计分)
        </button>

        <button
          onClick={() => setSubTab("telemetry")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
            subTab === "telemetry"
              ? "bg-slate-900 text-white"
              : "bg-slate-100 text-slate-700"
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          专家数据面板 (BKT & FSRS)
        </button>

        <button
          onClick={() => setSubTab("settings")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
            subTab === "settings"
              ? "bg-slate-900 text-white"
              : "bg-slate-100 text-slate-700"
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
          系统设置 · 外部划词 · Anki互通
        </button>
      </div>

      {/* ==================== 1. STRATIFIED DIAGNOSTIC ==================== */}
      {subTab === "diagnostic" && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          {diagResult ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-extrabold text-slate-900">
                  分层摸底诊断报告（诚实置信区间 · 剔除蒙题偏差）
                </h3>
                <button
                  onClick={handleResetDiagnostic}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  重新测一次
                </button>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-blue-50 border border-blue-200">
                  <div className="text-xs text-blue-700 font-bold">
                    阅读核心词覆盖率 (90% CI)
                  </div>
                  <div className="text-2xl font-extrabold text-blue-900 mt-1">
                    {String(diagResult.coverageLowPct)}% –{" "}
                    {String(diagResult.coverageHighPct)}%
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-xs text-emerald-700 font-bold">
                    当前无辅助实力带宽
                  </div>
                  <div className="text-lg font-extrabold text-emerald-900 mt-1">
                    {String(diagResult.estimatedBandRange)}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
                  <div className="text-xs text-amber-800 font-bold">
                    稳答正确 / 主动不蒙题
                  </div>
                  <div className="text-lg font-extrabold text-amber-900 mt-1">
                    答对 {String(diagResult.confidentCorrect)}/25 · 不确定{" "}
                    {String(diagResult.unsureCount)} 题
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-600 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                {String(diagResult.honestNoteZh)}
              </p>
            </div>
          ) : currentDiagQ ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="px-2.5 py-1 rounded bg-blue-50 text-blue-700 font-bold">
                  维度：{currentDiagQ.stratumLabelZh}
                </span>
                <span>
                  可随时暂停离开，进度自动保存：{diagIdx + 1} /{" "}
                  {diagQuestions.length}
                </span>
              </div>

              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-lg font-semibold text-slate-900">
                  {currentDiagQ.promptEn}
                </p>
                {currentDiagQ.audioText && (
                  <button
                    onClick={() =>
                      speakEnglish(currentDiagQ.audioText!, {
                        accent: settings.speechAccent,
                        rate: settings.speechRate,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 text-white text-xs font-bold cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4" />
                    播放英澳测试原声
                  </button>
                )}
                <p className="text-sm text-blue-800 font-bold pt-1">
                  {currentDiagQ.subPromptZh}
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                {currentDiagQ.options.map((opt, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleDiagAnswer(idx, false)}
                    className="p-3.5 rounded-xl border border-slate-300 hover:border-blue-600 hover:bg-blue-50 text-left text-sm font-semibold text-slate-800 cursor-pointer"
                  >
                    {idx + 1}. {opt}
                  </button>
                ))}
              </div>

              <button
                onClick={() => handleDiagAnswer(null, true)}
                className="w-full py-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer"
              >
                按键 0 · 不确定（诚实不蒙题，防止算法高估你的真实底子）
              </button>
            </div>
          ) : (
            <div className="text-xs text-slate-400">正在加载诊断题库...</div>
          )}
        </div>
      )}

      {/* ==================== 2. ISOLATED TIMED ASSESSMENT ==================== */}
      {subTab === "assessment" && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                无辅助限时测评舱（与日常提示练习严格物理隔离）
              </h3>
              <p className="text-xs text-slate-500">
                全程禁用词典与 X 光提示，测评结果绝不污染或虚增日常 FSRS/BKT 记忆概率
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
          </div>

          {assessItems.map((it, idx) => (
            <div
              key={it.id}
              className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
            >
              <div className="text-xs font-bold text-slate-500">
                第 {idx + 1} 题 · 原文段落：
              </div>
              <p className="text-sm text-slate-900 leading-relaxed">
                {it.passage}
              </p>
              <div className="text-xs font-bold text-blue-800 pt-1">
                判断命题：{it.question}
              </div>
              <div className="flex gap-2 pt-1">
                {it.options.map((opt) => (
                  <button
                    key={opt}
                    onClick={() =>
                      setAssessAnswers((prev) => ({ ...prev, [it.id]: opt }))
                    }
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      assessAnswers[it.id] === opt
                        ? "bg-blue-600 text-white border-blue-600"
                        : "bg-white text-slate-700 border-slate-300"
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          ))}

          <button
            onClick={handleSubmitAssessment}
            className="px-6 py-3 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
          >
            提交独立限时测评并查看 Band 区间
          </button>

          {assessResult && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 space-y-2 text-xs">
              <div className="text-base font-extrabold text-emerald-900">
                得分：{String(assessResult.correct)} / {String(assessResult.total)}{" "}
                ｜ 保守换算带宽：{String(assessResult.bandLabel)}
              </div>
              <p className="text-emerald-800">
                {String(assessResult.isolationNoticeZh)}
              </p>
            </div>
          )}
        </div>
      )}

      {/* ==================== 3. EXPERT TELEMETRY PANEL ==================== */}
      {subTab === "telemetry" && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-blue-600" />
                  FSRS 个性化参数校准与回滚安全阀
                </h3>
                <p className="text-xs text-slate-500">
                  有效非撤销复习事件：{String(telemetryData?.nonUndoneEvents ?? 0)} / 400（满 400 条解锁时序交叉验证校准）｜ 语义缓存已省约{" "}
                  {String(
                    (
                      telemetryData?.cacheStats as {
                        estimatedTokensSaved?: number;
                      }
                    )?.estimatedTokensSaved ?? 0
                  )}{" "}
                  Tokens
                </p>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={handleCalibrateFsrs}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer"
                >
                  运行 Log-Loss 校准核验
                </button>
                <button
                  onClick={handleRollbackFsrs}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  一键回滚默认权重
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              16 节点雅思句法 BKT 贝叶斯掌握概率图谱
            </h3>
            <div className="grid sm:grid-cols-2 gap-3">
              {grammarSkills.map((g) => (
                <div
                  key={g.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                >
                  <div className="flex justify-between text-xs font-bold text-slate-800">
                    <span>{g.nameZh}</span>
                    <span className="text-blue-700">
                      {Math.round(g.pKnown * 100)}%
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full"
                      style={{ width: `${Math.round(g.pKnown * 100)}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">{g.descriptionZh}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 4. SETTINGS & ANKI / WEBHOOK ==================== */}
      {subTab === "settings" && (
        <div className="space-y-5">
          <form
            onSubmit={handleSaveSettings}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900">
              冲刺考期 · 预算熔断 · OpenAI 兼容大模型配置（可选，无 Key 自动启用本地引擎）
            </h3>

            <div className="grid sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  雅思考试日期
                </label>
                <input
                  type="date"
                  value={formSettings.examDate}
                  onChange={(e) =>
                    setFormSettings({ ...formSettings, examDate: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  每日可用学习预算 (分钟)
                </label>
                <input
                  type="number"
                  min={60}
                  max={600}
                  value={formSettings.dailyBudgetMinutes}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      dailyBudgetMinutes: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  优先听力口音
                </label>
                <select
                  value={formSettings.speechAccent}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      speechAccent: e.target.value as "en-GB" | "en-AU" | "en-US",
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                >
                  <option value="en-GB">英式口音 (en-GB 剑雅主力)</option>
                  <option value="en-AU">澳式口音 (en-AU 听力高频)</option>
                  <option value="en-US">美式口音 (en-US)</option>
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4 text-xs pt-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  OpenAI 兼容 Base URL
                </label>
                <input
                  type="text"
                  value={formSettings.llmBaseUrl}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      llmBaseUrl: e.target.value,
                    })
                  }
                  placeholder="https://api.openai.com/v1 或 DeepSeek/Ollama"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  API Key（仅存本机服务端，前端脱敏）
                </label>
                <input
                  type="password"
                  value={formSettings.llmApiKey}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      llmApiKey: e.target.value,
                    })
                  }
                  placeholder="留空则全程使用内置2万词离线引擎"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  主力模型名称
                </label>
                <input
                  type="text"
                  value={formSettings.llmModel}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      llmModel: e.target.value,
                    })
                  }
                  placeholder="gpt-4o-mini / deepseek-chat"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>
            </div>

            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
            >
              保存设置
            </button>
          </form>

          {/* External Capture Webhook & Anki Export */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              外部 PDF/网页划词联动 (Pot / PopClip / 浏览器书签) & 手机 Anki 一键互通
            </h3>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
              <div className="font-bold text-slate-700">
                Token 保护本地采集接口（防跨站误触）：
              </div>
              <code className="block p-2 bg-white border rounded font-mono text-[11px] break-all">
                POST http://127.0.0.1:3000/api/capture?token={settings.captureToken}
              </code>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(bookmarkletCode);
                  showToast("已复制浏览器划词书签脚本，新建浏览器书签粘贴到网址栏即可！");
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                一键复制浏览器「⚡狙击采词」书签脚本
              </button>
            </div>

            <div className="flex flex-wrap gap-3">
              <a
                href="/api/export/anki"
                download="ielts-sniper-v2-anki.tsv"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                <Download className="w-4 h-4" />
                一键导出 Anki 挖空卡片 (.tsv)
              </a>

              <a
                href="/api/export/backup"
                download="ielts-sniper-v2-backup.json"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold"
              >
                <Download className="w-4 h-4" />
                导出完整数字孪生 JSON 备份
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
