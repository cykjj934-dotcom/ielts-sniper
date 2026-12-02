"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Compass,
  Download,
  Search,
  ShieldOff,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import { LexicalSenseCard, SprintSettings } from "@/types";
import { speakEnglish } from "@/lib/speech";

interface GapExplorerViewProps {
  settings: SprintSettings;
  showToast: (msg: string) => void;
}

const SMART_QUEUES = [
  { id: "high_utility", label: "高价值未知核心词 (效用排序)" },
  { id: "glue_words", label: "连不成句元凶：逻辑功能词与短语" },
  { id: "polysemy_traps", label: "一词多义高频坑词" },
  { id: "listening_spell", label: "听力辨音/拼写重灾词" },
  { id: "jargon_blocked", label: "低优先级学科生僻词 (自动拦截免背)" },
] as const;

export default function GapExplorerView({
  settings,
  showToast,
}: GapExplorerViewProps) {
  const [activeQueue, setActiveQueue] = useState<string>("high_utility");
  const [searchQ, setSearchQ] = useState("");
  const [cards, setCards] = useState<LexicalSenseCard[]>([]);
  const [loading, setLoading] = useState(true);

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/cards?queue=${activeQueue}&q=${encodeURIComponent(searchQ)}`
      );
      const data = await res.json();
      if (data.ok) setCards(data.cards || []);
    } catch {
      showToast("加载词汇缺口数据失败");
    } finally {
      setLoading(false);
    }
  }, [activeQueue, searchQ, showToast]);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  const handleImportExtendedPack = async () => {
    const res = await fetch("/api/cards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "import_extended_pack" }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(`已追加 ${data.added} 个 538/179 进阶核心词义（共核验 ${data.totalPack} 项）`);
      loadCards();
    }
  };

  const handleToggleTrack = async (card: LexicalSenseCard) => {
    const nextTrack =
      card.track === "ACTIVE_SPELL" ? "RECOGNIZE_ONLY" : "ACTIVE_SPELL";
    await fetch("/api/cards", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: card.id, track: nextTrack }),
    });
    loadCards();
  };

  const handleToggleMastered = async (card: LexicalSenseCard) => {
    await fetch("/api/cards", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: card.id, isMastered: !card.isMastered }),
    });
    showToast(
      card.isMastered ? "已恢复进冲刺队列" : `已将「${card.lemma}」屏蔽为熟词免背`
    );
    loadCards();
  };

  const handleDelete = async (id: number) => {
    await fetch(`/api/cards?id=${id}`, { method: "DELETE" });
    setCards((prev) => prev.filter((c) => c.id !== id));
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header & Smart Queue Pills */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Compass className="w-4 h-4 text-blue-600" />
              词汇缺口智能雷达（基于 Expected Utility 单分钟提分效用排序）
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              公式：Utility = (0.35×文本覆盖增益 + 0.30×真题考点权重 + 0.20×跨句迁移广度 + 0.15×考期紧迫度) × (1 - 掌握概率) / 学习成本
            </p>
          </div>

          <button
            onClick={handleImportExtendedPack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            一键导入 538/179 进阶补充包
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {SMART_QUEUES.map((sq) => (
            <button
              key={sq.id}
              onClick={() => setActiveQueue(sq.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeQueue === sq.id
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {sq.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
          <input
            type="text"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="搜索英文词根、屈折形、中文语境义或标签..."
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-xs text-slate-800"
          />
        </div>
      </div>

      {/* Cards List */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <span>当前智能队列共 {cards.length} 个词义节点（按词义独立建模，严防多义混淆）</span>
          <span className="text-slate-400">数据致谢：NGSL/NAWL (CC BY-SA 4.0) & IELTS 538/179</span>
        </div>

        {loading ? (
          <div className="p-12 text-center text-xs text-slate-400">正在排序计算效用分...</div>
        ) : cards.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400">该分类下暂无词条</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {cards.slice(0, 80).map((c) => {
              const wSkill = c.skills.written_recognize;
              const sSkill = c.skills.active_spell_produce;
              return (
                <div
                  key={c.id}
                  className="p-4 sm:px-5 hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() =>
                          speakEnglish(c.surfaceForm, {
                            accent: settings.speechAccent,
                            rate: settings.speechRate,
                          })
                        }
                        className="inline-flex items-center gap-1 font-extrabold text-base text-slate-900 hover:text-blue-600 cursor-pointer"
                      >
                        <span>{c.surfaceForm}</span>
                        <Volume2 className="w-3.5 h-3.5 text-slate-400" />
                      </button>
                      <span className="text-xs font-mono text-slate-500">
                        ({c.lemma} · {c.pos}) {c.ipa}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-bold text-xs">
                        {c.conciseMeaningZh}
                      </span>
                      {c.isPolysemyTrap && (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold">
                          熟词僻义坑词
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-mono">
                        效用分 {c.utilityScore}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 truncate">
                      {c.contextSentence}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      <span>频带：{c.frequencyBand}</span>
                      <span>
                        迁移阶段：Stage {wSkill?.verifiedTransferStage ?? 0}/3
                      </span>
                      {wSkill?.medianLatencyMs ? (
                        <span
                          className={
                            wSkill.medianLatencyMs > 4000
                              ? "text-rose-600 font-bold"
                              : ""
                          }
                        >
                          中位反应 {(wSkill.medianLatencyMs / 1000).toFixed(1)}s
                        </span>
                      ) : null}
                      {sSkill?.enabled && (
                        <span className="text-emerald-700">
                          拼写复习 {sSkill.reps} 次 (错 {sSkill.lapses})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleToggleTrack(c)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                        c.track === "ACTIVE_SPELL"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-slate-50 text-slate-700 border-slate-200"
                      }`}
                    >
                      {c.track === "ACTIVE_SPELL" ? "听写造句轨" : "阅读秒认轨"}
                    </button>

                    <button
                      onClick={() => handleToggleMastered(c)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-emerald-700 cursor-pointer"
                      title={c.isMastered ? "取消熟词屏蔽" : "标记为熟词免背"}
                    >
                      <ShieldOff className="w-3.5 h-3.5" />
                    </button>

                    <button
                      onClick={() => handleDelete(c.id)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="删除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
