"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Coffee,
  Flame,
  Layers,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  Undo2,
} from "lucide-react";
import { DashboardPayload, HomeCommandPayload } from "@/types";

interface HomeCommandViewProps {
  onNavigate: (tab: string, subParam?: string) => void;
  showToast: (msg: string) => void;
}

export default function HomeCommandView({
  onNavigate,
  showToast,
}: HomeCommandViewProps) {
  const [home, setHome] = useState<HomeCommandPayload | null>(null);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [showSchedule, setShowSchedule] = useState(false);

  // Rest protection timer (counts down from restIntervalMinutes)
  const [focusSecLeft, setFocusSecLeft] = useState(50 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  const loadData = async () => {
    try {
      const res = await fetch("/api/home");
      const data = await res.json();
      if (data.ok) {
        setHome(data.home);
        setDashboard(data.dashboard);
        if (!timerRunning && data.home?.budget?.restIntervalMinutes) {
          setFocusSecLeft(data.home.budget.restIntervalMinutes * 60);
        }
      }
    } catch {
      showToast("加载首页数据失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Global Enter shortcut on Home screen to launch Next Best Action immediately
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Enter" && home?.nextBestAction) {
        e.preventDefault();
        onNavigate(
          home.nextBestAction.targetTab,
          home.nextBestAction.secondaryParam
        );
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [home, onNavigate]);

  // Rest countdown ticker
  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setFocusSecLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          showToast("☕ 已专注满一轮！请离开屏幕远眺休息 5 分钟保护大脑提取效率！");
          return (home?.budget?.restIntervalMinutes || 50) * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning, home, showToast]);

  const handleToggleBlock = async (blockId: string, nextVal: boolean) => {
    if (!dashboard) return;
    setDashboard({
      ...dashboard,
      dailySchedule: dashboard.dailySchedule.map((b) =>
        b.id === blockId ? { ...b, completed: nextVal } : b
      ),
    });
    await fetch("/api/home", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "toggle_block",
        blockId,
        completed: nextVal,
      }),
    });
  };

  const handleQuickUndo = async () => {
    const res = await fetch("/api/review/undo", { method: "POST" });
    const data = await res.json();
    if (data.ok) {
      showToast(data.messageZh || "已撤销上一题");
      loadData();
    } else {
      showToast(data.error || "无可撤销记录");
    }
  };

  if (loading || !home) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <RefreshCw className="w-5 h-5 animate-spin mr-2" />
        正在计算当前最高提分效用任务...
      </div>
    );
  }

  const nba = home.nextBestAction;
  const mins = Math.floor(focusSecLeft / 60);
  const secs = focusSecLeft % 60;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Top Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-5 py-3.5 shadow-xs">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Calendar className="w-4 h-4 text-blue-600" />
            <span>首考倒计时：</span>
            <span className="text-lg font-bold text-blue-600">
              {home.daysRemaining} 天
            </span>
            <span className="text-xs text-slate-400 font-normal">
              ({home.examDate})
            </span>
          </div>
          <div className="h-4 w-px bg-slate-200 hidden sm:block" />
          <div className="text-xs text-slate-600">
            阅读核心词覆盖率 (90% CI)：
            <span className="font-semibold text-emerald-700 ml-1">
              {home.coverageSummary.estimatedReadingCoverageLowPct}% –{" "}
              {home.coverageSummary.estimatedReadingCoverageHighPct}%
            </span>
            <span className="text-slate-400 ml-1">(目标 95% 顺畅线)</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setTimerRunning((r) => !r)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
              timerRunning
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
            }`}
            title="防疲劳护眼计时器"
          >
            <Coffee className="w-3.5 h-3.5" />
            <span>
              护眼节律 {String(mins).padStart(2, "0")}:
              {String(secs).padStart(2, "0")}
            </span>
            <span className="underline ml-1">{timerRunning ? "暂停" : "启动"}</span>
          </button>

          {home.queues.canUndoLastReview && (
            <button
              onClick={handleQuickUndo}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100"
            >
              <Undo2 className="w-3.5 h-3.5" />
              撤销上一题
            </button>
          )}
        </div>
      </div>

      {/* Backlog Circuit Breaker Banner (Only emphasized when tripped) */}
      {home.budget.circuitBreakerTripped && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-900">
            <p className="font-bold">
              防崩盘熔断器已自动介入（待复习负荷占今日预算 {home.budget.utilizationPct}%）
            </p>
            <p className="text-xs text-amber-800 mt-0.5">
              系统已自动将今日新词引入配额压至 <strong>0</strong>，按预期效用公式仅推送最高价值的到期词，严防复习堆积雪崩。
            </p>
          </div>
        </div>
      )}

      {/* HERO CARD: Minimalist Next Best Action */}
      <div className="bg-white border-2 border-blue-600/90 rounded-2xl p-6 sm:p-8 shadow-sm relative overflow-hidden">
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
            <Sparkles className="w-3.5 h-3.5" />
            当前最高提分效用任务 · 预计 {nba.durationMinutes} 分钟
          </span>
          <span className="text-xs text-slate-400">按键盘 Enter 键直接开始</span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight leading-snug">
          {nba.titleZh}
        </h1>

        <div className="mt-5 grid sm:grid-cols-2 gap-4 bg-slate-50 rounded-xl p-4 border border-slate-200/80">
          <div>
            <div className="text-xs font-bold text-slate-500 uppercase mb-1">
              为什么现在选它
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">
              {nba.whySelectedZh}
            </p>
          </div>
          <div>
            <div className="text-xs font-bold text-slate-500 uppercase mb-1">
              预期解决哪个提分卡点
            </div>
            <p className="text-sm text-emerald-800 font-medium leading-relaxed">
              {nba.expectedGainZh}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <button
            onClick={() => onNavigate(nba.targetTab, nba.secondaryParam)}
            className="inline-flex items-center justify-center gap-2.5 px-7 py-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base shadow-sm transition cursor-pointer"
          >
            <Play className="w-5 h-5 fill-current" />
            <span>{nba.ctaTextZh}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <span>
              阅读秒认到期：
              <strong className="text-slate-900 ml-0.5">
                {home.queues.dueWrittenCount}
              </strong>
            </span>
            <span>
              盲听辨音到期：
              <strong className="text-slate-900 ml-0.5">
                {home.queues.dueAuditoryCount}
              </strong>
            </span>
            <span>
              拼写造句到期：
              <strong className="text-slate-900 ml-0.5">
                {home.queues.dueSpellCount}
              </strong>
            </span>
            <span>
              异构迁移待验：
              <strong className="text-blue-700 ml-0.5">
                {home.queues.stage2PendingCount}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* Budget & Top 3 Active Bottlenecks */}
      <div className="grid md:grid-cols-12 gap-5">
        <div className="md:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-blue-600" />
                今日真实负荷与预算保护
              </span>
              <span className="text-xs font-semibold text-slate-600">
                预算 {home.budget.dailyBudgetMinutes} 分钟
              </span>
            </div>
            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden my-3">
              <div
                className={`h-full rounded-full transition-all ${
                  home.budget.circuitBreakerTripped
                    ? "bg-amber-500"
                    : "bg-blue-600"
                }`}
                style={{ width: `${Math.min(100, home.budget.utilizationPct)}%` }}
              />
            </div>
            <div className="text-xs text-slate-600 space-y-1.5">
              <div className="flex justify-between">
                <span>今日到期复习预计耗时：</span>
                <strong className="text-slate-900">
                  {home.budget.predictedDueMinutes} 分钟 ({home.budget.utilizationPct}%)
                </strong>
              </div>
              <div className="flex justify-between">
                <span>今日允许安全引入新词义：</span>
                <strong className="text-emerald-700">
                  {home.budget.allowedNewItemsToday} 个
                </strong>
              </div>
              <div className="flex justify-between">
                <span>跨语境真掌握 (Stage 2/3 通关)：</span>
                <strong className="text-blue-700">
                  {home.coverageSummary.verifiedStage2Count} /{" "}
                  {home.coverageSummary.totalSenses} 词义
                </strong>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
            <button
              onClick={() => setShowSchedule((s) => !s)}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
            >
              {showSchedule ? "收起今日脱产时间表 ▲" : "展开 10.5h 脱产时间块清单 ▼"}
            </button>
            <button
              onClick={() => onNavigate("diagnostic", "telemetry")}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              专家数据面板 →
            </button>
          </div>
        </div>

        <div className="md:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-sm font-bold text-slate-800 flex items-center gap-1.5 mb-3">
            <Target className="w-4 h-4 text-rose-600" />
            当前 Top 3 提分卡点（点击直达专项修复）
          </div>
          <div className="space-y-2.5">
            {home.topBottlenecks.map((b, idx) => (
              <button
                key={idx}
                onClick={() => onNavigate(b.actionTab)}
                className="w-full text-left flex items-center justify-between p-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/30 transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-700 text-xs font-bold flex items-center justify-center">
                    {idx + 1}
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {b.titleZh}
                    </div>
                    <div className="text-xs text-slate-500">{b.metricZh}</div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Collapsible Full-Time Daily Block Checklist */}
      {showSchedule && dashboard && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-blue-600" />
              今日全脱产冲刺作战时间块 (08:00 – 22:30)
            </h3>
            <span className="text-xs text-slate-500">
              已完成{" "}
              {dashboard.dailySchedule.filter((b) => b.completed).length} /{" "}
              {dashboard.dailySchedule.length}
            </span>
          </div>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {dashboard.dailySchedule.map((b) => (
              <div
                key={b.id}
                className={`p-3 rounded-lg border flex items-start gap-3 transition ${
                  b.completed
                    ? "bg-emerald-50/50 border-emerald-200 text-slate-500"
                    : "bg-slate-50/60 border-slate-200"
                }`}
              >
                <input
                  type="checkbox"
                  checked={b.completed}
                  onChange={(e) => handleToggleBlock(b.id, e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold text-blue-700">
                      {b.timeRange}
                    </span>
                    <button
                      onClick={() => onNavigate(b.moduleLink)}
                      className="text-xs text-blue-600 hover:underline cursor-pointer"
                    >
                      进入模块
                    </button>
                  </div>
                  <div
                    className={`text-sm font-semibold mt-0.5 ${
                      b.completed ? "line-through text-slate-400" : "text-slate-800"
                    }`}
                  >
                    {b.titleZh}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{b.detailZh}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quick Secondary Entry Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          onClick={() => onNavigate("juicer")}
          className="p-3.5 bg-white border border-slate-200 rounded-xl text-left hover:border-blue-400 transition cursor-pointer"
        >
          <div className="text-xs text-blue-600 font-bold">零手输真题采词</div>
          <div className="text-sm font-semibold text-slate-900 mt-0.5">
            段落榨汁 + 截图OCR
          </div>
        </button>
        <button
          onClick={() => onNavigate("xray")}
          className="p-3.5 bg-white border border-slate-200 rounded-xl text-left hover:border-rose-400 transition cursor-pointer"
        >
          <div className="text-xs text-rose-600 font-bold">主动点谓语 + 五层剥离</div>
          <div className="text-sm font-semibold text-slate-900 mt-0.5">
            长难句谓语 X 光机
          </div>
        </button>
        <button
          onClick={() => onNavigate("listening")}
          className="p-3.5 bg-white border border-slate-200 rounded-xl text-left hover:border-emerald-400 transition cursor-pointer"
        >
          <div className="text-xs text-emerald-600 font-bold">[ / ] 键波形循环</div>
          <div className="text-sm font-semibold text-slate-900 mt-0.5">
            精听 A–B 切片舱
          </div>
        </button>
        <button
          onClick={() => onNavigate("coaches")}
          className="p-3.5 bg-white border border-slate-200 rounded-xl text-left hover:border-amber-400 transition cursor-pointer"
        >
          <div className="text-xs text-amber-600 font-bold">错题归因 & 2000词改写</div>
          <div className="text-sm font-semibold text-slate-900 mt-0.5">
            AI 手术刀与网课同步
          </div>
        </button>
      </div>
    </div>
  );
}
