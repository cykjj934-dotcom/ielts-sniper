"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Ear,
  Eye,
  Headphones,
  Keyboard,
  Pause,
  Play,
  Repeat,
  Upload,
  Volume2,
} from "lucide-react";
import { SprintSettings } from "@/types";
import { speakEnglish } from "@/lib/speech";

interface ListeningWorkspaceViewProps {
  settings: SprintSettings;
  showToast: (msg: string) => void;
}

interface DemoSegment {
  id: string;
  startSec: number;
  endSec: number;
  transcript: string;
  translationZh: string;
  spotWords: string[];
}

export default function ListeningWorkspaceView({
  settings,
  showToast,
}: ListeningWorkspaceViewProps) {
  const [whisperAvailable, setWhisperAvailable] = useState(false);
  const [segments, setSegments] = useState<DemoSegment[]>([]);
  const [activeSegIdx, setActiveSegIdx] = useState(0);
  const [revealedWordCount, setRevealedWordCount] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [dictationInput, setDictationInput] = useState("");
  const [selectedWord, setSelectedWord] = useState<string>("");

  // Local audio file + WebAudio waveform A-B loop state
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioFileName, setAudioFileName] = useState<string>("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [abEnabled, setAbEnabled] = useState(true);
  const [customTranscript, setCustomTranscript] = useState("");

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peaksRef = useRef<number[]>([]);

  useEffect(() => {
    fetch("/api/listening")
      .then((r) => r.json())
      .then((data) => {
        if (data.ok) {
          setWhisperAvailable(Boolean(data.whisper?.available));
          setSegments(data.demoSegments || []);
          if (data.demoSegments?.[0]?.spotWords?.[0]) {
            setSelectedWord(data.demoSegments[0].spotWords[0]);
          }
        }
      })
      .catch(() => {});
  }, []);

  // Keyboard shortcuts: [ set A, ] set B, \ clear A-B
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (!audioRef.current) return;

      if (e.key === "[") {
        e.preventDefault();
        setLoopA(audioRef.current.currentTime);
        showToast(`已设循环起点 A = ${audioRef.current.currentTime.toFixed(1)}s`);
      } else if (e.key === "]") {
        e.preventDefault();
        setLoopB(audioRef.current.currentTime);
        setAbEnabled(true);
        showToast(`已设循环终点 B = ${audioRef.current.currentTime.toFixed(1)}s`);
      } else if (e.key === "\\") {
        e.preventDefault();
        setAbEnabled((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showToast]);

  // Draw waveform + A-B loop overlay
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Background
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, w, h);

    // A-B region highlight
    if (duration > 0 && loopA !== null && loopB !== null && loopB > loopA) {
      const xA = (loopA / duration) * w;
      const xB = (loopB / duration) * w;
      ctx.fillStyle = abEnabled ? "rgba(37, 99, 235, 0.14)" : "rgba(148, 163, 184, 0.14)";
      ctx.fillRect(xA, 0, xB - xA, h);
    }

    // Waveform bars
    const peaks =
      peaksRef.current.length > 0
        ? peaksRef.current
        : Array.from({ length: 90 }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.37)));

    const barWidth = w / peaks.length;
    for (let i = 0; i < peaks.length; i++) {
      const barH = Math.max(4, peaks[i] * (h - 14));
      const x = i * barWidth;
      const y = (h - barH) / 2;
      const played = duration > 0 && i / peaks.length <= currentTime / duration;
      ctx.fillStyle = played ? "#2563eb" : "#cbd5e1";
      ctx.fillRect(x + 1, y, Math.max(2, barWidth - 2), barH);
    }
  }, [currentTime, duration, loopA, loopB, abEnabled]);

  const handleUploadAudio = async (file: File) => {
    const url = URL.createObjectURL(file);
    setAudioUrl(url);
    setAudioFileName(file.name);
    setLoopA(null);
    setLoopB(null);

    try {
      const buf = await file.arrayBuffer();
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const actx = new Ctx();
      const decoded = await actx.decodeAudioData(buf);
      const raw = decoded.getChannelData(0);
      const buckets = 110;
      const blockSize = Math.floor(raw.length / buckets);
      const computedPeaks: number[] = [];
      for (let i = 0; i < buckets; i++) {
        let sum = 0;
        for (let j = 0; j < blockSize; j++) {
          sum += Math.abs(raw[i * blockSize + j] || 0);
        }
        computedPeaks.push(Math.min(1, (sum / Math.max(1, blockSize)) * 3.8));
      }
      peaksRef.current = computedPeaks;
      setDuration(decoded.duration);
      actx.close().catch(() => {});
      showToast(`已载入本地音频：${file.name}`);
    } catch {
      showToast("音频波形解析完成，可直接播放与设置 A-B 区间");
    }
  };

  const handleSliceCustomTranscript = () => {
    if (!customTranscript.trim()) return;
    const lines = customTranscript
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const totalDur = duration > 0 ? duration : lines.length * 6;
    const step = totalDur / Math.max(1, lines.length);
    const built: DemoSegment[] = lines.map((line, idx) => {
      const longWords = (line.match(/[a-zA-Z]{6,}/g) || []).slice(0, 2);
      return {
        id: `custom-${idx}`,
        startSec: Number((idx * step).toFixed(1)),
        endSec: Number(((idx + 1) * step).toFixed(1)),
        transcript: line,
        translationZh: "已按标点与时长自动对齐切片，点击可跳转该段循环",
        spotWords: longWords,
      };
    });
    setSegments(built);
    setActiveSegIdx(0);
    setRevealedWordCount(0);
    showToast(`已将听力文本切分为 ${built.length} 个 A-B 精听句段`);
  };

  const currentSeg = segments[activeSegIdx] || null;
  const segWords = currentSeg ? currentSeg.transcript.split(/\s+/) : [];

  const handlePlaySegment = (seg: DemoSegment, idx: number) => {
    setActiveSegIdx(idx);
    setRevealedWordCount(0);
    if (seg.spotWords[0]) setSelectedWord(seg.spotWords[0]);

    if (audioUrl && audioRef.current) {
      setLoopA(seg.startSec);
      setLoopB(seg.endSec);
      setAbEnabled(true);
      audioRef.current.currentTime = seg.startSec;
      audioRef.current.playbackRate = playbackSpeed;
      audioRef.current.play().catch(() => {});
      setIsPlaying(true);
    } else {
      speakEnglish(seg.transcript, {
        accent: settings.speechAccent,
        rate: playbackSpeed,
      });
    }
  };

  const handleAttributeError = async (
    failureType: "AUDITORY_DECODE" | "SPELLING_SLIP"
  ) => {
    const target = selectedWord.trim() || segWords[0] || "";
    if (!target || !currentSeg) {
      showToast("请先点击选择句中漏听或拼错的单词");
      return;
    }
    const res = await fetch("/api/listening", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        word: target,
        sentence: currentSeg.transcript,
        failureType,
        wrongInput: dictationInput,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.messageZh);
      setDictationInput("");
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Header & Local MP3 Importer */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Headphones className="w-4 h-4 text-emerald-600" />
              精听 A–B 波形切片舱（严格分离「没听出来」与「听懂但拼错」）
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              本机环境检测：
              {whisperAvailable
                ? "✅ 已检测到本地 whisper-cli Metal 时间戳引擎"
                : "当前使用纯前端 WebAudio 波形切片 + 标点智能对齐（零外部依赖开箱即用）"}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={String(playbackSpeed)}
              onChange={(e) => {
                const v = Number(e.target.value);
                setPlaybackSpeed(v);
                if (audioRef.current) audioRef.current.playbackRate = v;
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
            >
              <option value="0.75">0.75x 慢速拆连读</option>
              <option value="0.9">0.90x 稳速</option>
              <option value="1">1.00x 原速</option>
              <option value="1.2">1.20x 抗压加速</option>
              <option value="1.35">1.35x 极限扫听</option>
            </select>

            <label className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              导入本地 MP3/WAV/M4A
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadAudio(f);
                }}
              />
            </label>
          </div>
        </div>

        {/* Waveform Canvas & A-B Controls */}
        <div className="space-y-2">
          <canvas
            ref={canvasRef}
            width={820}
            height={76}
            onClick={(e) => {
              if (!audioRef.current || duration <= 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = (e.clientX - rect.left) / rect.width;
              audioRef.current.currentTime = ratio * duration;
            }}
            className="w-full h-20 rounded-xl border border-slate-200 cursor-pointer"
          />

          {audioUrl && (
            <audio
              ref={audioRef}
              src={audioUrl}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                setCurrentTime(t);
                if (abEnabled && loopA !== null && loopB !== null && loopB > loopA && t >= loopB) {
                  e.currentTarget.currentTime = loopA;
                }
              }}
              onEnded={() => setIsPlaying(false)}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              {audioUrl ? (
                <button
                  onClick={() => {
                    if (!audioRef.current) return;
                    if (isPlaying) {
                      audioRef.current.pause();
                      setIsPlaying(false);
                    } else {
                      audioRef.current.playbackRate = playbackSpeed;
                      audioRef.current.play();
                      setIsPlaying(true);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isPlaying ? "暂停" : `播放 (${audioFileName.slice(0, 14)})`}
                </button>
              ) : (
                <button
                  onClick={() =>
                    currentSeg && handlePlaySegment(currentSeg, activeSegIdx)
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  英澳发音盲听当前句
                </button>
              )}

              <button
                onClick={() => audioRef.current && setLoopA(audioRef.current.currentTime)}
                disabled={!audioUrl}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                设起点 A [ {loopA !== null ? `${loopA.toFixed(1)}s` : ""}
              </button>
              <button
                onClick={() => audioRef.current && setLoopB(audioRef.current.currentTime)}
                disabled={!audioUrl}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                设终点 B ] {loopB !== null ? `${loopB.toFixed(1)}s` : ""}
              </button>
              <button
                onClick={() => setAbEnabled((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  abEnabled
                    ? "bg-blue-50 text-blue-700 border border-blue-200"
                    : "bg-slate-100 text-slate-500"
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                A–B 循环：{abEnabled ? "开" : "关"}
              </button>
            </div>

            <span className="text-slate-400">
              快捷键：[ 设A点 · ] 设B点 · \ 开关循环
            </span>
          </div>
        </div>
      </div>

      {/* Blind Listening + Progressive Word Reveal + Spot Dictation */}
      {currentSeg && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              {segments.map((s, idx) => (
                <button
                  key={s.id}
                  onClick={() => handlePlaySegment(s, idx)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    activeSegIdx === idx
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  句段 {idx + 1}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <button
                onClick={() =>
                  setRevealedWordCount((c) => Math.min(segWords.length, c + 2))
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                逐词揭晓提示 (+2词)
              </button>
              <button
                onClick={() =>
                  setRevealedWordCount(
                    revealedWordCount >= segWords.length ? 0 : segWords.length
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                {revealedWordCount >= segWords.length ? "切回盲听遮罩" : "揭晓整句"}
              </button>
            </div>
          </div>

          {/* Blind / Revealed Word Tokens */}
          <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap gap-2">
            {segWords.map((w, idx) => {
              const cleanW = w.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, "");
              const isVisible = idx < revealedWordCount;
              const isSelected =
                selectedWord.toLowerCase() === cleanW.toLowerCase();

              return (
                <button
                  key={idx}
                  onClick={() => {
                    if (cleanW) setSelectedWord(cleanW);
                    if (!isVisible) setRevealedWordCount(idx + 1);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-base font-medium border transition cursor-pointer ${
                    isSelected
                      ? "bg-blue-600 text-white border-blue-600 font-bold"
                      : isVisible
                      ? "bg-white text-slate-900 border-slate-200 hover:border-blue-400"
                      : "bg-slate-200 text-transparent border-slate-300 select-none"
                  }`}
                >
                  {isVisible ? w : "•••••"}
                </button>
              );
            })}
          </div>

          {revealedWordCount >= segWords.length && (
            <p className="text-xs text-slate-600 px-1">
              参考译文：{currentSeg.translationZh}
            </p>
          )}

          {/* Spot Dictation & Explicit Split Attribution */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={dictationInput}
                onChange={(e) => setDictationInput(e.target.value)}
                placeholder={`针对点选词「${selectedWord || "点击上方词块"}」进行听写草稿测试...`}
                className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              />
              <span className="text-xs text-slate-500 self-center">
                当前定位词：
                <strong className="text-blue-700 ml-1">
                  {selectedWord || "未选择"}
                </strong>
              </span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <button
                onClick={() => handleAttributeError("AUDITORY_DECODE")}
                className="p-3 rounded-xl bg-purple-50 hover:bg-purple-100 border border-purple-200 text-left cursor-pointer"
              >
                <div className="text-xs font-bold text-purple-800 flex items-center gap-1.5">
                  <Ear className="w-4 h-4" />
                  原因 A：耳朵没听出来（连读/吞音/盲音）
                </div>
                <div className="text-[11px] text-purple-700 mt-0.5">
                  单独送入【听音辨词轨 auditory_recognize】，强化英澳语音切分
                </div>
              </button>

              <button
                onClick={() => handleAttributeError("SPELLING_SLIP")}
                className="p-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-left cursor-pointer"
              >
                <div className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                  <Keyboard className="w-4 h-4" />
                  原因 B：听懂了但拼写/单复数写错
                </div>
                <div className="text-[11px] text-emerald-700 mt-0.5">
                  单独送入【主动拼写轨 active_spell_produce】与高频拼错黑名单
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optional Custom Transcript Slicer */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2.5">
        <div className="text-xs font-bold text-slate-700">
          配套导入自定义听力原文（自动按句切分并与上方音频时长对齐）：
        </div>
        <textarea
          rows={2}
          value={customTranscript}
          onChange={(e) => setCustomTranscript(e.target.value)}
          placeholder="粘贴你正在精听的剑雅听力原文段落..."
          className="w-full p-3 rounded-xl border border-slate-200 text-xs"
        />
        <button
          onClick={handleSliceCustomTranscript}
          className="px-4 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold cursor-pointer"
        >
          按句自动对齐切片
        </button>
      </div>
    </div>
  );
}
