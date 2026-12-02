"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Download,
  RotateCcw,
  Search,
  Sparkles,
  Volume2,
  X,
} from "lucide-react";
import { BktBucketStat, BlitzWordCard } from "@/lib/blitz-engine";
import { playWordAudio } from "@/lib/atlas-audio";

interface BktRadarDrawerProps {
  open: boolean;
  activeFilter: string;
  accent: "uk" | "us";
  onClose: () => void;
  onSelectFilter: (filter: string) => void;
  showToast: (msg: string) => void;
}

export default function BktRadarDrawer({
  open,
  activeFilter,
  accent,
  onClose,
  onSelectFilter,
  showToast,
}: BktRadarDrawerProps) {
  const [tab, setTab] = useState<"radar" | "search" | "excluded">("radar");
  const [tiers, setTiers] = useState<BktBucketStat[]>([]);
  const [topics, setTopics] = useState<BktBucketStat[]>([]);
  const [excludedCount, setExcludedCount] = useState(0);
  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<BlitzWordCard[]>([]);

  useEffect(() => {
    if (!open) return;
    fetch("/api/blitz?action=radar")
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) {
          setTiers(d.tiers || []);
          setTopics(d.topics || []);
          setExcludedCount(d.excludedCount || 0);
        }
      });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (tab === "search") {
      fetch(`/api/blitz?action=search&q=${encodeURIComponent(searchQ)}`)
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) setSearchResults(d.cards || []);
        });
    } else if (tab === "excluded") {
      fetch("/api/blitz?action=search&excluded=1")
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) setSearchResults(d.cards || []);
        });
    }
  }, [open, tab, searchQ]);

  if (!open) return null;

  const handleRestore = async (wordId: string) => {
    await fetch("/api/blitz", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "restore", wordId }),
    });
    setSearchResults((prev) => prev.filter((c) => c.id !== wordId));
    setExcludedCount((c) => Math.max(0, c - 1));
    showToast("已恢复进背词流");
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end">
      <div className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              🎯 BKT 词感概率雷达 & 7,298 雅思词仓
            </h2>
            <p className="text-xs text-slate-500">
              贝叶斯知识追踪实时测算你在各频段与 19 大考场话题的真实掌握概率 P(Known)
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex gap-1.5">
            <button
              onClick={() => setTab("radar")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                tab === "radar"
                  ? "bg-slate-900 text-white"
                  : "bg-white text-slate-600 border border-slate-200"
              }`}
            >
              BKT 动态选词雷达
            </button>
            <button
              onClick={() => setTab("search")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                tab === "search"
                  ? "bg-slate-900 text-white"
                  : "bg-white text-slate-600 border border-slate-200"
              }`}
            >
              查词点读 (7,298词)
            </button>
            <button
              onClick={() => setTab("excluded")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                tab === "excluded"
                  ? "bg-slate-900 text-white"
                  : "bg-white text-slate-600 border border-slate-200"
              }`}
            >
              已斩熟词 ({excludedCount})
            </button>
          </div>

          <a
            href="/api/export/backup"
            download="ielts-blitz-backup.json"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Download className="w-3.5 h-3.5" />
            备份进度
          </a>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {tab === "radar" && (
            <>
              {/* Default Smart BKT Mode */}
              <button
                onClick={() => {
                  onSelectFilter("AUTO_BKT");
                  onClose();
                }}
                className={`w-full p-4 rounded-2xl border-2 text-left transition flex items-center justify-between cursor-pointer ${
                  activeFilter === "AUTO_BKT"
                    ? "border-blue-600 bg-blue-50/50"
                    : "border-slate-200 hover:border-blue-400"
                }`}
              >
                <div>
                  <div className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-blue-600" />
                    BKT × FSRS 全自动冲刺推词流（强烈推荐默认开启）
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    自动跳过 A1/A2 简单熟词，优先喂「雅思真题核心词 + B2 主力词 + 你的最低分薄弱场景」，并根据你的按键反应毫秒数动态调速！
                  </p>
                </div>
                {activeFilter === "AUTO_BKT" && (
                  <Check className="w-5 h-5 text-blue-600 shrink-0 ml-3" />
                )}
              </button>

              {/* 6 IELTS Priority Tiers */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold text-slate-500 uppercase">
                  按雅思提分频段锁定专项狂刷（点击即可切换）
                </h3>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {tiers.map((t) => {
                    const selected = activeFilter === t.code;
                    const pct = Math.round(t.pKnown * 100);
                    return (
                      <button
                        key={t.bucketKey}
                        onClick={() => {
                          onSelectFilter(t.code);
                          onClose();
                        }}
                        className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                          selected
                            ? "border-blue-600 bg-blue-50/40"
                            : "border-slate-200 hover:border-blue-400"
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                          <span>{t.labelZh}</span>
                          <span className="text-blue-700">BKT {pct}%</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden my-2">
                          <div
                            className="h-full bg-blue-600 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="text-[11px] text-slate-500 flex justify-between">
                          <span>总计 {t.totalWords} 词</span>
                          <span>已掌握 {t.masteredWords} 词</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 19 IELTS Topics */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold text-slate-500 uppercase">
                  19 大雅思高频考场话题 BKT 掌握度（按薄弱度排序 · 点击专攻该场景）
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {topics.map((tp) => {
                    const fKey = `topic:${tp.code}`;
                    const selected = activeFilter === fKey;
                    const pct = Math.round(tp.pKnown * 100);
                    return (
                      <button
                        key={tp.bucketKey}
                        onClick={() => {
                          onSelectFilter(fKey);
                          onClose();
                        }}
                        className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                          selected
                            ? "border-blue-600 bg-blue-50/40"
                            : "border-slate-200 hover:border-blue-400"
                        }`}
                      >
                        <div className="flex justify-between text-xs font-bold text-slate-800">
                          <span>{tp.labelZh}</span>
                          <span
                            className={
                              pct < 45 ? "text-rose-600" : "text-emerald-700"
                            }
                          >
                            {pct}%
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden my-1.5">
                          <div
                            className={`h-full rounded-full ${
                              pct < 45 ? "bg-rose-500" : "bg-emerald-500"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {tp.masteredWords} / {tp.totalWords} 词
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {tab === "search" && (
            <div className="space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="输入英文或中文秒查 7,298 雅思词库，点击即播词条发音..."
                  className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {searchResults.map((c) => (
                  <div
                    key={c.id}
                    className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-sm text-slate-900">
                          {c.word}
                        </span>
                        <span className="text-xs font-mono text-slate-400">
                          {accent === "us" ? c.usIpa : c.ukIpa}
                        </span>
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          {c.cefr} · {c.topicZh}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 truncate mt-0.5">
                        {c.senses.map((s) => `${s.pos} ${s.zh}`).join("；")}
                      </div>
                    </div>
                    <button
                      onClick={() => playWordAudio(c, accent, 1.0)}
                      className="p-2 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 shrink-0 cursor-pointer"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "excluded" && (
            <div className="space-y-3">
              {searchResults.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-400">
                  暂无被斩掉的熟词（刷词时按 X 键可将滚瓜烂熟的简单词永久斩除）
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {searchResults.map((c) => (
                    <div
                      key={c.id}
                      className="p-3.5 flex items-center justify-between"
                    >
                      <div>
                        <span className="font-bold text-sm text-slate-900">
                          {c.word}
                        </span>
                        <span className="text-xs text-slate-500 ml-2">
                          {c.senses[0]?.zh}
                        </span>
                      </div>
                      <button
                        onClick={() => handleRestore(c.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        恢复学习
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
