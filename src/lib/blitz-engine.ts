import fs from "fs";
import path from "path";
import {
  Card as FSRSCard,
  createEmptyCard,
  fsrs,
  generatorParameters,
  Grade,
  Rating,
  State,
} from "ts-fsrs";
import { getDb, resolveDbPath } from "./db";
import { EXTENDED_BULK_PACK, INITIAL_ICEBREAKER_SEED } from "./seed-data";

export type BlitzPriorityTier =
  | "CORE_538"
  | "B2_MAIN"
  | "B1_FOUNDATION"
  | "C1_ADV"
  | "A1_A2_BASIC"
  | "C2_RARE";

export type AutoAudioMode =
  | "WORD_THEN_EX_ON_REVEAL"
  | "FRONT_WORD_AND_EX"
  | "WORD_TWICE_THEN_EX"
  | "BLIND_EAR_MODE";

export interface BlitzSenseItem {
  pos: string;
  zh: string;
  en: string;
}

export interface BlitzExampleItem {
  en: string;
  zh: string;
}

export interface BlitzWordCard {
  id: string; // e.g., "undermine" -> maps directly to /atlas/audio/uk/<id>.mp3, /atlas/audio/ex/<id>.mp3, /atlas/img/<id>.webp
  word: string;
  ukIpa: string;
  usIpa: string;
  senses: BlitzSenseItem[];
  examples: BlitzExampleItem[];
  collocations: string[];
  wordFamily: string[];
  synonyms: string[];
  antonyms: string[];
  tipZh: string;
  cefr: string;
  topic: string;
  topicZh: string;
  priorityTier: BlitzPriorityTier;
  priorityLabelZh: string;
  hasEx2Audio: boolean;
  // BKT + FSRS state
  bktPKnown: number;
  fsrsState: number;
  stability: number;
  difficulty: number;
  scheduledDays: number;
  learningSteps: number;
  due: string;
  reps: number;
  lapses: number;
  lastReview: string | null;
  lastLatencyMs: number;
  isExcluded: boolean;
  intervals: {
    again: string;
    hard: string;
    good: string;
    easy: string;
  };
}

export interface BktBucketStat {
  bucketKey: string;
  kind: "TIER" | "TOPIC";
  code: string;
  labelZh: string;
  pKnown: number;
  evidenceCount: number;
  totalWords: number;
  seenWords: number;
  masteredWords: number; // bkt_p_known >= 0.85 or is_excluded = 1
}

export interface BlitzSettings {
  examDate: string;
  accent: "uk" | "us";
  playbackRate: number; // 0.85 | 1.0 | 1.15 | 1.25
  autoAudioMode: AutoAudioMode;
  ambientSound: "none" | "rain" | "sea" | "cafe" | "fire" | "forest";
  enableSfx: boolean;
  showImageOnFront: boolean;
  activeDeckFilter: string; // "AUTO_BKT" | tier code | "topic:xxx"
}

export const TOPIC_ZH_MAP: Record<string, string> = {
  education: "教育校园",
  environment: "生态环境",
  science: "自然科学",
  health: "医疗健康",
  government: "政府法律",
  economy: "经济商业",
  technology: "科技数字",
  society: "社会文化",
  work: "职场就业",
  thinking: "逻辑思维",
  nature: "动植物界",
  city: "城市建筑",
  media: "媒体传播",
  history: "历史考古",
  emotion: "心理情绪",
  arts: "艺术人文",
  travel: "旅游交通",
  sport: "体育运动",
  daily: "日常高频",
};

export const TIER_META: Record<
  BlitzPriorityTier,
  { labelZh: string; initPKnown: number; orderWeight: number }
> = {
  CORE_538: { labelZh: "🔥 雅思真题核心必考", initPKnown: 0.38, orderWeight: 100 },
  B2_MAIN: { labelZh: "🎓 B2 雅思6.5主力词", initPKnown: 0.42, orderWeight: 88 },
  B1_FOUNDATION: { labelZh: "🧱 B1 高频筑基词", initPKnown: 0.58, orderWeight: 76 },
  C1_ADV: { labelZh: "🚀 C1 7.0+高分学术词", initPKnown: 0.26, orderWeight: 70 },
  A1_A2_BASIC: { labelZh: "⚡ A1/A2 基础秒筛区", initPKnown: 0.88, orderWeight: 20 },
  C2_RARE: { labelZh: "🔬 C2 低频拔高词", initPKnown: 0.18, orderWeight: 30 },
};

let blitzInitialized = false;

export function ensureBlitzInitialized() {
  if (blitzInitialized) return;
  const db = getDb();

  // Check if blitz_words exists yet; if not, create safety backup first
  const hasBlitzTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='blitz_words'")
    .get();

  if (!hasBlitzTable) {
    const dbPath = resolveDbPath();
    if (fs.existsSync(dbPath)) {
      const backupDir = path.join(path.dirname(dbPath), "backups");
      fs.mkdirSync(backupDir, { recursive: true });
      const ts = new Date().toISOString().replace(/[:.]/g, "-");
      fs.copyFileSync(dbPath, path.join(backupDir, `pre-blitz-${ts}.db`));
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS blitz_words (
      id TEXT PRIMARY KEY,
      word TEXT NOT NULL,
      word_lower TEXT NOT NULL,
      uk_ipa TEXT NOT NULL DEFAULT '',
      us_ipa TEXT NOT NULL DEFAULT '',
      senses_json TEXT NOT NULL DEFAULT '[]',
      examples_json TEXT NOT NULL DEFAULT '[]',
      collocations_json TEXT NOT NULL DEFAULT '[]',
      family_json TEXT NOT NULL DEFAULT '[]',
      synonyms_json TEXT NOT NULL DEFAULT '[]',
      antonyms_json TEXT NOT NULL DEFAULT '[]',
      tip_zh TEXT NOT NULL DEFAULT '',
      cefr TEXT NOT NULL DEFAULT 'B2',
      topic TEXT NOT NULL DEFAULT 'society',
      priority_tier TEXT NOT NULL DEFAULT 'B2_MAIN',
      has_ex2_audio INTEGER NOT NULL DEFAULT 0,
      bkt_p_known REAL NOT NULL DEFAULT 0.35,
      fsrs_state INTEGER NOT NULL DEFAULT 0,
      stability REAL NOT NULL DEFAULT 0,
      difficulty REAL NOT NULL DEFAULT 0,
      scheduled_days INTEGER NOT NULL DEFAULT 0,
      learning_steps INTEGER NOT NULL DEFAULT 0,
      due TEXT NOT NULL,
      reps INTEGER NOT NULL DEFAULT 0,
      lapses INTEGER NOT NULL DEFAULT 0,
      last_review TEXT,
      last_latency_ms INTEGER NOT NULL DEFAULT 0,
      is_excluded INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_blitz_word_lower ON blitz_words(word_lower);
    CREATE INDEX IF NOT EXISTS idx_blitz_tier_due ON blitz_words(is_excluded, priority_tier, due);
    CREATE INDEX IF NOT EXISTS idx_blitz_topic ON blitz_words(is_excluded, topic);
    CREATE INDEX IF NOT EXISTS idx_blitz_reps_due ON blitz_words(is_excluded, reps, due);

    CREATE TABLE IF NOT EXISTS blitz_bkt_buckets (
      bucket_key TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      code TEXT NOT NULL,
      label_zh TEXT NOT NULL,
      p_known REAL NOT NULL,
      p_learn REAL NOT NULL DEFAULT 0.14,
      p_guess REAL NOT NULL DEFAULT 0.18,
      p_slip REAL NOT NULL DEFAULT 0.10,
      evidence_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS blitz_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      word_id TEXT NOT NULL,
      rating INTEGER NOT NULL,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      was_excluded_action INTEGER NOT NULL DEFAULT 0,
      prev_word_snapshot_json TEXT NOT NULL,
      prev_tier_p REAL NOT NULL,
      prev_topic_p REAL NOT NULL,
      undone INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS blitz_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const countRow = db
    .prepare("SELECT COUNT(*) as cnt FROM blitz_words")
    .get() as { cnt: number };

  if (countRow.cnt === 0) {
    seedAtlasIntoBlitz(db);
  }

  seedBlitzBucketsAndSettings(db);
  blitzInitialized = true;
}

interface RawAtlasEntry {
  id: string;
  w: string;
  uk?: string;
  us?: string;
  senses?: BlitzSenseItem[];
  ex?: BlitzExampleItem[];
  col?: string[];
  fam?: string[];
  syn?: string[];
  ant?: string[];
  tip?: string;
  cefr?: string;
  topic?: string;
}

function seedAtlasIntoBlitz(db: ReturnType<typeof getDb>) {
  const atlasPath = path.join(process.cwd(), "src", "data", "word-atlas.json");
  if (!fs.existsSync(atlasPath)) return;

  const rawList = JSON.parse(fs.readFileSync(atlasPath, "utf8")) as RawAtlasEntry[];

  // Check which words have recorded 2nd sentence MP3 in public/atlas/audio/ex2
  const ex2Dir = path.join(process.cwd(), "public", "atlas", "audio", "ex2");
  const ex2Set = new Set<string>();
  if (fs.existsSync(ex2Dir)) {
    for (const f of fs.readdirSync(ex2Dir)) {
      if (f.endsWith(".mp3")) ex2Set.add(f.slice(0, -4));
    }
  }

  // Build gold IELTS 538 + 179 Core Set from our curated IELTS lists + high-frequency exam synonyms
  const coreIeltsWords = new Set<string>();
  for (const item of [...INITIAL_ICEBREAKER_SEED, ...EXTENDED_BULK_PACK]) {
    coreIeltsWords.add(item.lemma.toLowerCase());
    coreIeltsWords.add(item.surfaceForm.toLowerCase());
    for (const syn of item.ieltsSynonyms) {
      if (!syn.includes(" ")) coreIeltsWords.add(syn.toLowerCase());
    }
  }

  const nowIso = new Date().toISOString();

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO blitz_words (
      id, word, word_lower, uk_ipa, us_ipa,
      senses_json, examples_json, collocations_json, family_json,
      synonyms_json, antonyms_json, tip_zh, cefr, topic,
      priority_tier, has_ex2_audio, bkt_p_known,
      fsrs_state, stability, difficulty, scheduled_days, learning_steps,
      due, reps, lapses, last_review, last_latency_ms, is_excluded
    ) VALUES (
      @id, @word, @wordLower, @ukIpa, @usIpa,
      @sensesJson, @examplesJson, @collocationsJson, @familyJson,
      @synonymsJson, @antonymsJson, @tipZh, @cefr, @topic,
      @priorityTier, @hasEx2Audio, @bktPKnown,
      0, 0, 0, 0, 0,
      @due, 0, 0, NULL, 0, 0
    )
  `);

  const seedTx = db.transaction((entries: RawAtlasEntry[]) => {
    for (const entry of entries) {
      const wLower = entry.w.trim().toLowerCase();
      const cefr = (entry.cefr || "B2").toUpperCase();
      const topic = entry.topic || "society";

      let priorityTier: BlitzPriorityTier = "B2_MAIN";
      if (coreIeltsWords.has(wLower) && cefr !== "A1") {
        priorityTier = "CORE_538";
      } else if (cefr === "B2") {
        priorityTier = "B2_MAIN";
      } else if (cefr === "B1") {
        priorityTier = "B1_FOUNDATION";
      } else if (cefr === "C1") {
        priorityTier = "C1_ADV";
      } else if (cefr === "A1" || cefr === "A2") {
        priorityTier = "A1_A2_BASIC";
      } else {
        priorityTier = "C2_RARE";
      }

      const initP = TIER_META[priorityTier].initPKnown;

      insertStmt.run({
        id: entry.id,
        word: entry.w,
        wordLower: wLower,
        ukIpa: entry.uk || "",
        usIpa: entry.us || "",
        sensesJson: JSON.stringify(entry.senses || []),
        examplesJson: JSON.stringify(entry.ex || []),
        collocationsJson: JSON.stringify(entry.col || []),
        familyJson: JSON.stringify(entry.fam || []),
        synonymsJson: JSON.stringify(entry.syn || []),
        antonymsJson: JSON.stringify(entry.ant || []),
        tipZh: entry.tip || "",
        cefr,
        topic,
        priorityTier,
        hasEx2Audio: ex2Set.has(entry.id) ? 1 : 0,
        bktPKnown: initP,
        due: nowIso,
      });
    }
  });

  seedTx(rawList);
}

function seedBlitzBucketsAndSettings(db: ReturnType<typeof getDb>) {
  const nowIso = new Date().toISOString();
  const upsertBucket = db.prepare(`
    INSERT OR IGNORE INTO blitz_bkt_buckets (
      bucket_key, kind, code, label_zh, p_known, p_learn, p_guess, p_slip, evidence_count, updated_at
    ) VALUES (?, ?, ?, ?, ?, 0.14, 0.18, 0.10, 0, ?)
  `);

  const tx = db.transaction(() => {
    for (const [tierCode, meta] of Object.entries(TIER_META)) {
      upsertBucket.run(
        `tier:${tierCode}`,
        "TIER",
        tierCode,
        meta.labelZh,
        meta.initPKnown,
        nowIso
      );
    }

    for (const [topicCode, zh] of Object.entries(TOPIC_ZH_MAP)) {
      upsertBucket.run(
        `topic:${topicCode}`,
        "TOPIC",
        topicCode,
        zh,
        topicCode === "daily" ? 0.65 : 0.42,
        nowIso
      );
    }

    const d = new Date();
    d.setDate(d.getDate() + 28);
    const defaults: BlitzSettings = {
      examDate: d.toISOString().slice(0, 10),
      accent: "uk",
      playbackRate: 1.0,
      autoAudioMode: "WORD_THEN_EX_ON_REVEAL",
      ambientSound: "none",
      enableSfx: true,
      showImageOnFront: false,
      activeDeckFilter: "AUTO_BKT",
    };

    const upsertSet = db.prepare(
      "INSERT OR IGNORE INTO blitz_settings (key, value) VALUES (?, ?)"
    );
    for (const [k, v] of Object.entries(defaults)) {
      upsertSet.run(k, JSON.stringify(v));
    }
  });
  tx();
}

// ============================================================================
// BKT + FSRS MATHEMATICAL CORE
// ============================================================================

function bktUpdateProbability(params: {
  pKnown: number;
  pLearn: number;
  pGuess: number;
  pSlip: number;
  isCorrect: boolean;
}): number {
  const L = Math.min(0.992, Math.max(0.02, params.pKnown));
  const { pLearn: T, pGuess: G, pSlip: S, isCorrect } = params;

  let post: number;
  if (isCorrect) {
    const denom = L * (1 - S) + (1 - L) * G;
    post = denom > 0 ? (L * (1 - S)) / denom : L;
  } else {
    const denom = L * S + (1 - L) * (1 - G);
    post = denom > 0 ? (L * S) / denom : L;
  }

  const next = post + (1 - post) * T;
  return Number(Math.min(0.995, Math.max(0.02, next)).toFixed(4));
}

const fsrsScheduler = fsrs(
  generatorParameters({
    request_retention: 0.9,
    maximum_interval: 180,
    enable_fuzz: false,
    enable_short_term: true,
  })
);

function formatIntervalZh(due: Date, now: Date): string {
  const sec = Math.max(60, Math.round((due.getTime() - now.getTime()) / 1000));
  if (sec < 3600) return `${Math.max(1, Math.round(sec / 60))}分钟`;
  if (sec < 86400) return `${Math.max(1, Math.round(sec / 3600))}小时`;
  const days = Math.round(sec / 86400);
  return `${Math.max(1, days)}天`;
}

function rowToBlitzCard(row: Record<string, unknown>, now: Date = new Date()): BlitzWordCard {
  const parseSafe = <T>(raw: unknown, fallback: T): T => {
    if (typeof raw !== "string") return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };

  const reps = Number(row.reps || 0);
  const state = Number(row.fsrs_state || 0) as State;
  const fsrsCard: FSRSCard =
    reps === 0 && state === 0
      ? createEmptyCard(now)
      : {
          due: new Date(String(row.due || now.toISOString())),
          stability: Number(row.stability || 0),
          difficulty: Number(row.difficulty || 0),
          scheduled_days: Number(row.scheduled_days || 0),
          learning_steps: Number(row.learning_steps || 0),
          reps,
          lapses: Number(row.lapses || 0),
          state,
          last_review: row.last_review ? new Date(String(row.last_review)) : undefined,
        };

  const preview = fsrsScheduler.repeat(fsrsCard, now);
  const tier = String(row.priority_tier || "B2_MAIN") as BlitzPriorityTier;
  const topic = String(row.topic || "society");

  return {
    id: String(row.id),
    word: String(row.word),
    ukIpa: String(row.uk_ipa || ""),
    usIpa: String(row.us_ipa || ""),
    senses: parseSafe<BlitzSenseItem[]>(row.senses_json, []),
    examples: parseSafe<BlitzExampleItem[]>(row.examples_json, []),
    collocations: parseSafe<string[]>(row.collocations_json, []),
    wordFamily: parseSafe<string[]>(row.family_json, []),
    synonyms: parseSafe<string[]>(row.synonyms_json, []),
    antonyms: parseSafe<string[]>(row.antonyms_json, []),
    tipZh: String(row.tip_zh || ""),
    cefr: String(row.cefr || "B2"),
    topic,
    topicZh: TOPIC_ZH_MAP[topic] || topic,
    priorityTier: tier,
    priorityLabelZh: TIER_META[tier]?.labelZh || tier,
    hasEx2Audio: Boolean(row.has_ex2_audio),
    bktPKnown: Number(row.bkt_p_known || 0.35),
    fsrsState: Number(row.fsrs_state || 0),
    stability: Number(row.stability || 0),
    difficulty: Number(row.difficulty || 0),
    scheduledDays: Number(row.scheduled_days || 0),
    learningSteps: Number(row.learning_steps || 0),
    due: String(row.due || now.toISOString()),
    reps,
    lapses: Number(row.lapses || 0),
    lastReview: row.last_review ? String(row.last_review) : null,
    lastLatencyMs: Number(row.last_latency_ms || 0),
    isExcluded: Boolean(row.is_excluded),
    intervals: {
      again: "同轮回炉",
      hard: formatIntervalZh(preview[Rating.Hard].card.due, now),
      good: formatIntervalZh(preview[Rating.Good].card.due, now),
      easy: formatIntervalZh(preview[Rating.Easy].card.due, now),
    },
  };
}

export function getBlitzSettings(): BlitzSettings {
  ensureBlitzInitialized();
  const db = getDb();
  const rows = db.prepare("SELECT key, value FROM blitz_settings").all() as {
    key: string;
    value: string;
  }[];
  const map: Record<string, unknown> = {};
  for (const r of rows) {
    try {
      map[r.key] = JSON.parse(r.value);
    } catch {
      map[r.key] = r.value;
    }
  }

  return {
    examDate: typeof map.examDate === "string" ? map.examDate : "2026-12-30",
    accent: map.accent === "us" ? "us" : "uk",
    playbackRate: typeof map.playbackRate === "number" ? map.playbackRate : 1.0,
    autoAudioMode:
      map.autoAudioMode === "FRONT_WORD_AND_EX" ||
      map.autoAudioMode === "WORD_TWICE_THEN_EX" ||
      map.autoAudioMode === "BLIND_EAR_MODE"
        ? map.autoAudioMode
        : "WORD_THEN_EX_ON_REVEAL",
    ambientSound:
      map.ambientSound === "rain" ||
      map.ambientSound === "sea" ||
      map.ambientSound === "cafe" ||
      map.ambientSound === "fire" ||
      map.ambientSound === "forest"
        ? map.ambientSound
        : "none",
    enableSfx: typeof map.enableSfx === "boolean" ? map.enableSfx : true,
    showImageOnFront:
      typeof map.showImageOnFront === "boolean" ? map.showImageOnFront : false,
    activeDeckFilter:
      typeof map.activeDeckFilter === "string" ? map.activeDeckFilter : "AUTO_BKT",
  };
}

export function updateBlitzSettings(partial: Partial<BlitzSettings>): BlitzSettings {
  ensureBlitzInitialized();
  const db = getDb();
  const merged = { ...getBlitzSettings(), ...partial };
  const stmt = db.prepare(
    "INSERT INTO blitz_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  );
  const tx = db.transaction(() => {
    for (const [k, v] of Object.entries(merged)) {
      stmt.run(k, JSON.stringify(v));
    }
  });
  tx();
  return merged;
}

// ============================================================================
// SMART BKT × FSRS ADAPTIVE STREAM BUILDER
// ============================================================================

export function getBlitzStreamBatch(options?: {
  filter?: string;
  limit?: number;
}) {
  ensureBlitzInitialized();
  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();
  const settings = getBlitzSettings();
  const filter = options?.filter || settings.activeDeckFilter || "AUTO_BKT";
  const limit = Math.min(60, Math.max(10, options?.limit || 32));

  // Build SQL filter clause if user locked onto a specific Tier or Topic
  let whereExtra = "";
  const params: unknown[] = [];

  if (filter.startsWith("topic:")) {
    whereExtra = " AND topic = ?";
    params.push(filter.slice(6));
  } else if (filter !== "AUTO_BKT" && TIER_META[filter as BlitzPriorityTier]) {
    whereExtra = " AND priority_tier = ?";
    params.push(filter);
  }

  // 1. Fetch Due FSRS Reviews first (reps > 0 AND due <= now)
  const dueRows = db
    .prepare(
      `SELECT * FROM blitz_words
       WHERE is_excluded = 0 AND reps > 0 AND due <= ? ${whereExtra}
       ORDER BY due ASC
       LIMIT ?`
    )
    .all(nowIso, ...params, Math.ceil(limit * 0.55)) as Record<string, unknown>[];

  const pickedIds = new Set(dueRows.map((r) => String(r.id)));
  const combined: Record<string, unknown>[] = [...dueRows];

  // 2. If room remains, use Macro BKT Buckets to pick highest-ROI i+1 new & weak words!
  if (combined.length < limit) {
    const needed = limit - combined.length;

    if (filter === "AUTO_BKT") {
      const buckets = db
        .prepare("SELECT bucket_key, code, kind, p_known FROM blitz_bkt_buckets")
        .all() as { bucket_key: string; code: string; kind: string; p_known: number }[];

      const tierP = new Map<string, number>();
      const topicP = new Map<string, number>();
      for (const b of buckets) {
        if (b.kind === "TIER") tierP.set(b.code, b.p_known);
        if (b.kind === "TOPIC") topicP.set(b.code, b.p_known);
      }

      // Skip A1_A2_BASIC automatically if A1_A2_BASIC BKT >= 0.85, and defer C2_RARE while CORE_538/B2 < 0.85!
      const skipBasic = (tierP.get("A1_A2_BASIC") ?? 0.88) >= 0.85;
      const coreP = tierP.get("CORE_538") ?? 0.38;
      const b2P = tierP.get("B2_MAIN") ?? 0.42;

      const allowedTiers = ["'CORE_538'", "'B2_MAIN'", "'B1_FOUNDATION'", "'C1_ADV'"];
      if (!skipBasic) allowedTiers.push("'A1_A2_BASIC'");
      if (coreP >= 0.82 && b2P >= 0.8) allowedTiers.push("'C2_RARE'");

      // Weakest 6 IELTS topics get extra priority boost so blind spots vanish fast!
      const sortedWeakTopics = Array.from(topicP.entries())
        .filter(([code]) => code !== "daily")
        .sort((a, b) => a[1] - b[1])
        .slice(0, 6)
        .map(([code]) => `'${code}'`);

      const newCandidates = db
        .prepare(
          `SELECT * FROM blitz_words
           WHERE is_excluded = 0 AND reps = 0
             AND priority_tier IN (${allowedTiers.join(",")})
           ORDER BY
             CASE priority_tier
               WHEN 'CORE_538' THEN 1
               WHEN 'B2_MAIN' THEN 2
               WHEN 'B1_FOUNDATION' THEN 3
               WHEN 'C1_ADV' THEN 4
               ELSE 5
             END ASC,
             CASE WHEN topic IN (${sortedWeakTopics.join(",") || "'environment'"}) THEN 0 ELSE 1 END ASC,
             has_ex2_audio DESC,
             id ASC
           LIMIT ?`
        )
        .all(needed + 20) as Record<string, unknown>[];

      for (const row of newCandidates) {
        const rid = String(row.id);
        if (!pickedIds.has(rid)) {
          pickedIds.add(rid);
          combined.push(row);
          if (combined.length >= limit) break;
        }
      }
    } else {
      const filteredNew = db
        .prepare(
          `SELECT * FROM blitz_words
           WHERE is_excluded = 0 AND reps = 0 ${whereExtra}
           ORDER BY
             CASE priority_tier
               WHEN 'CORE_538' THEN 1
               WHEN 'B2_MAIN' THEN 2
               WHEN 'B1_FOUNDATION' THEN 3
               WHEN 'C1_ADV' THEN 4
               ELSE 5
             END ASC,
             has_ex2_audio DESC,
             id ASC
           LIMIT ?`
        )
        .all(...params, needed + 10) as Record<string, unknown>[];

      for (const row of filteredNew) {
        const rid = String(row.id);
        if (!pickedIds.has(rid)) {
          pickedIds.add(rid);
          combined.push(row);
          if (combined.length >= limit) break;
        }
      }
    }
  }

  // Stats summary for sleek top HUD
  const todayPrefix = nowIso.slice(0, 10);
  const todayStats = db
    .prepare(
      `SELECT
        COUNT(*) as todayCount,
        COALESCE(AVG(CASE WHEN latency_ms BETWEEN 200 AND 15000 THEN latency_ms ELSE NULL END), 0) as avgLatencyMs
       FROM blitz_events
       WHERE undone = 0 AND created_at >= ?`
    )
    .get(`${todayPrefix}T00:00:00`) as { todayCount: number; avgLatencyMs: number };

  const globalTotals = db
    .prepare(
      `SELECT
        COUNT(*) as totalWords,
        SUM(CASE WHEN reps > 0 OR is_excluded = 1 THEN 1 ELSE 0 END) as touchedWords,
        SUM(CASE WHEN bkt_p_known >= 0.85 OR is_excluded = 1 THEN 1 ELSE 0 END) as masteredWords,
        SUM(CASE WHEN is_excluded = 0 AND reps > 0 AND due <= ? THEN 1 ELSE 0 END) as dueCount
       FROM blitz_words`
    )
    .get(nowIso) as {
    totalWords: number;
    touchedWords: number;
    masteredWords: number;
    dueCount: number;
  };

  const canUndo = Boolean(
    db.prepare("SELECT id FROM blitz_events WHERE undone = 0 LIMIT 1").get()
  );

  return {
    cards: combined.map((r) => rowToBlitzCard(r, now)),
    hud: {
      todayCount: todayStats.todayCount || 0,
      avgLatencySec: todayStats.avgLatencyMs
        ? Number((todayStats.avgLatencyMs / 1000).toFixed(1))
        : 0,
      totalWords: globalTotals.totalWords || 7298,
      touchedWords: globalTotals.touchedWords || 0,
      masteredWords: globalTotals.masteredWords || 0,
      dueCount: globalTotals.dueCount || 0,
      canUndo,
      activeFilter: filter,
    },
  };
}

// ============================================================================
// SUBMIT ANSWER (COUPLED BKT + FSRS) & ATOMIC CMD+Z UNDO
// ============================================================================

export function submitBlitzAnswer(params: {
  wordId: string;
  rating: 1 | 2 | 3 | 4;
  latencyMs?: number;
  excludeForever?: boolean;
}) {
  ensureBlitzInitialized();
  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();

  const row = db
    .prepare("SELECT * FROM blitz_words WHERE id = ?")
    .get(params.wordId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new Error(`未找到单词: ${params.wordId}`);
  }

  const tierKey = `tier:${row.priority_tier}`;
  const topicKey = `topic:${row.topic}`;

  const tierBucket = db
    .prepare("SELECT p_known FROM blitz_bkt_buckets WHERE bucket_key = ?")
    .get(tierKey) as { p_known: number } | undefined;
  const topicBucket = db
    .prepare("SELECT p_known FROM blitz_bkt_buckets WHERE bucket_key = ?")
    .get(topicKey) as { p_known: number } | undefined;

  const prevTierP = tierBucket?.p_known ?? 0.45;
  const prevTopicP = topicBucket?.p_known ?? 0.45;
  const latencyMs = Math.max(150, Math.min(30000, Math.round(params.latencyMs || 1800)));

  let nextWordPKnown = Number(row.bkt_p_known || 0.35);
  let nextExcluded = Boolean(row.is_excluded);
  let nextTierP = prevTierP;
  let nextTopicP = prevTopicP;

  // FSRS Scheduling
  const reps = Number(row.reps || 0);
  const state = Number(row.fsrs_state || 0) as State;
  const currentFsrs: FSRSCard =
    reps === 0 && state === 0
      ? createEmptyCard(now)
      : {
          due: new Date(String(row.due || nowIso)),
          stability: Number(row.stability || 0),
          difficulty: Number(row.difficulty || 0),
          scheduled_days: Number(row.scheduled_days || 0),
          learning_steps: Number(row.learning_steps || 0),
          reps,
          lapses: Number(row.lapses || 0),
          state,
          last_review: row.last_review ? new Date(String(row.last_review)) : undefined,
        };

  const grade = params.excludeForever ? Rating.Easy : (params.rating as Grade);
  const scheduled = fsrsScheduler.repeat(currentFsrs, now)[grade].card;

  if (params.excludeForever) {
    nextExcluded = true;
    nextWordPKnown = 0.999;
    nextTierP = bktUpdateProbability({
      pKnown: prevTierP,
      pLearn: 0.06,
      pGuess: 0.15,
      pSlip: 0.08,
      isCorrect: true,
    });
    nextTopicP = bktUpdateProbability({
      pKnown: prevTopicP,
      pLearn: 0.06,
      pGuess: 0.15,
      pSlip: 0.08,
      isCorrect: true,
    });
  } else if (params.rating === 1) {
    // Forgot -> sharp BKT drop + short-term 10m re-review
    nextWordPKnown = bktUpdateProbability({
      pKnown: nextWordPKnown,
      pLearn: 0.12,
      pGuess: 0.2,
      pSlip: 0.08,
      isCorrect: false,
    });
    nextTierP = bktUpdateProbability({
      pKnown: prevTierP,
      pLearn: 0.04,
      pGuess: 0.2,
      pSlip: 0.1,
      isCorrect: false,
    });
    nextTopicP = bktUpdateProbability({
      pKnown: prevTopicP,
      pLearn: 0.04,
      pGuess: 0.2,
      pSlip: 0.1,
      isCorrect: false,
    });
  } else if (params.rating === 2) {
    // Fuzzy / slow -> cautious nudge, cap below mastery 0.85
    const nudged = bktUpdateProbability({
      pKnown: nextWordPKnown,
      pLearn: 0.14,
      pGuess: 0.42,
      pSlip: 0.15,
      isCorrect: true,
    });
    nextWordPKnown = Math.min(0.72, nudged);
  } else if (params.rating === 3) {
    // Good -> Latency-calibrated BKT! Fast reflex (<2.5s) jumps fast; slow translation (>3.8s) grows conservatively!
    const isInstantReflex = latencyMs <= 2500;
    nextWordPKnown = bktUpdateProbability({
      pKnown: nextWordPKnown,
      pLearn: isInstantReflex ? 0.28 : 0.16,
      pGuess: isInstantReflex ? 0.12 : 0.34,
      pSlip: 0.08,
      isCorrect: true,
    });
    nextTierP = bktUpdateProbability({
      pKnown: prevTierP,
      pLearn: 0.05,
      pGuess: isInstantReflex ? 0.16 : 0.28,
      pSlip: 0.1,
      isCorrect: true,
    });
    nextTopicP = bktUpdateProbability({
      pKnown: prevTopicP,
      pLearn: 0.05,
      pGuess: isInstantReflex ? 0.16 : 0.28,
      pSlip: 0.1,
      isCorrect: true,
    });
  } else {
    // Easy (4) -> Instant lock
    nextWordPKnown = Math.max(0.95, nextWordPKnown);
    nextTierP = bktUpdateProbability({
      pKnown: prevTierP,
      pLearn: 0.06,
      pGuess: 0.14,
      pSlip: 0.08,
      isCorrect: true,
    });
    nextTopicP = bktUpdateProbability({
      pKnown: prevTopicP,
      pLearn: 0.06,
      pGuess: 0.14,
      pSlip: 0.08,
      isCorrect: true,
    });
  }

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO blitz_events (
        word_id, rating, latency_ms, was_excluded_action,
        prev_word_snapshot_json, prev_tier_p, prev_topic_p, undone, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(
      params.wordId,
      params.rating,
      latencyMs,
      params.excludeForever ? 1 : 0,
      JSON.stringify(row),
      prevTierP,
      prevTopicP,
      nowIso
    );

    db.prepare(
      `UPDATE blitz_words SET
        bkt_p_known = ?,
        fsrs_state = ?,
        stability = ?,
        difficulty = ?,
        scheduled_days = ?,
        learning_steps = ?,
        due = ?,
        reps = ?,
        lapses = ?,
        last_review = ?,
        last_latency_ms = ?,
        is_excluded = ?
       WHERE id = ?`
    ).run(
      nextWordPKnown,
      Number(scheduled.state),
      Number(scheduled.stability.toFixed(4)),
      Number(scheduled.difficulty.toFixed(4)),
      scheduled.scheduled_days,
      scheduled.learning_steps ?? 0,
      scheduled.due.toISOString(),
      scheduled.reps,
      scheduled.lapses,
      nowIso,
      latencyMs,
      nextExcluded ? 1 : 0,
      params.wordId
    );

    db.prepare(
      "UPDATE blitz_bkt_buckets SET p_known = ?, evidence_count = evidence_count + 1, updated_at = ? WHERE bucket_key = ?"
    ).run(nextTierP, nowIso, tierKey);

    db.prepare(
      "UPDATE blitz_bkt_buckets SET p_known = ?, evidence_count = evidence_count + 1, updated_at = ? WHERE bucket_key = ?"
    ).run(nextTopicP, nowIso, topicKey);
  });

  tx();

  return {
    wordId: params.wordId,
    nextWordPKnown,
    nextDue: scheduled.due.toISOString(),
    isExcluded: nextExcluded,
  };
}

export function undoLastBlitzEvent(): BlitzWordCard | null {
  ensureBlitzInitialized();
  const db = getDb();
  const lastEv = db
    .prepare("SELECT * FROM blitz_events WHERE undone = 0 ORDER BY id DESC LIMIT 1")
    .get() as Record<string, unknown> | undefined;

  if (!lastEv) return null;

  const prevRow = JSON.parse(String(lastEv.prev_word_snapshot_json)) as Record<
    string,
    unknown
  >;

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE blitz_words SET
        bkt_p_known = ?,
        fsrs_state = ?,
        stability = ?,
        difficulty = ?,
        scheduled_days = ?,
        learning_steps = ?,
        due = ?,
        reps = ?,
        lapses = ?,
        last_review = ?,
        last_latency_ms = ?,
        is_excluded = ?
       WHERE id = ?`
    ).run(
      Number(prevRow.bkt_p_known),
      Number(prevRow.fsrs_state),
      Number(prevRow.stability),
      Number(prevRow.difficulty),
      Number(prevRow.scheduled_days),
      Number(prevRow.learning_steps),
      String(prevRow.due),
      Number(prevRow.reps),
      Number(prevRow.lapses),
      prevRow.last_review ? String(prevRow.last_review) : null,
      Number(prevRow.last_latency_ms || 0),
      Number(prevRow.is_excluded || 0),
      String(prevRow.id)
    );

    db.prepare(
      "UPDATE blitz_bkt_buckets SET p_known = ?, evidence_count = MAX(0, evidence_count - 1) WHERE bucket_key = ?"
    ).run(Number(lastEv.prev_tier_p), `tier:${prevRow.priority_tier}`);

    db.prepare(
      "UPDATE blitz_bkt_buckets SET p_known = ?, evidence_count = MAX(0, evidence_count - 1) WHERE bucket_key = ?"
    ).run(Number(lastEv.prev_topic_p), `topic:${prevRow.topic}`);

    db.prepare("UPDATE blitz_events SET undone = 1 WHERE id = ?").run(
      Number(lastEv.id)
    );
  });

  tx();

  const restored = db
    .prepare("SELECT * FROM blitz_words WHERE id = ?")
    .get(String(prevRow.id)) as Record<string, unknown>;
  return rowToBlitzCard(restored);
}

// ============================================================================
// BKT RADAR STATS, INSTANT IN-SENTENCE LOOKUP & SEARCH
// ============================================================================

export function getBktRadarOverview() {
  ensureBlitzInitialized();
  const db = getDb();

  const buckets = db
    .prepare("SELECT * FROM blitz_bkt_buckets ORDER BY kind ASC, p_known ASC")
    .all() as Record<string, unknown>[];

  const tierCounts = db
    .prepare(
      `SELECT
        priority_tier as code,
        COUNT(*) as totalWords,
        SUM(CASE WHEN reps > 0 OR is_excluded = 1 THEN 1 ELSE 0 END) as seenWords,
        SUM(CASE WHEN bkt_p_known >= 0.85 OR is_excluded = 1 THEN 1 ELSE 0 END) as masteredWords
       FROM blitz_words
       GROUP BY priority_tier`
    )
    .all() as {
    code: string;
    totalWords: number;
    seenWords: number;
    masteredWords: number;
  }[];

  const topicCounts = db
    .prepare(
      `SELECT
        topic as code,
        COUNT(*) as totalWords,
        SUM(CASE WHEN reps > 0 OR is_excluded = 1 THEN 1 ELSE 0 END) as seenWords,
        SUM(CASE WHEN bkt_p_known >= 0.85 OR is_excluded = 1 THEN 1 ELSE 0 END) as masteredWords
       FROM blitz_words
       GROUP BY topic`
    )
    .all() as {
    code: string;
    totalWords: number;
    seenWords: number;
    masteredWords: number;
  }[];

  const tierMap = new Map(tierCounts.map((t) => [t.code, t]));
  const topicMap = new Map(topicCounts.map((t) => [t.code, t]));

  const mapped: BktBucketStat[] = buckets.map((b) => {
    const kind = String(b.kind) as "TIER" | "TOPIC";
    const code = String(b.code);
    const stat = kind === "TIER" ? tierMap.get(code) : topicMap.get(code);
    return {
      bucketKey: String(b.bucket_key),
      kind,
      code,
      labelZh: String(b.label_zh),
      pKnown: Number(b.p_known),
      evidenceCount: Number(b.evidence_count),
      totalWords: stat?.totalWords || 0,
      seenWords: stat?.seenWords || 0,
      masteredWords: stat?.masteredWords || 0,
    };
  });

  const excludedCount = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM blitz_words WHERE is_excluded = 1")
      .get() as { cnt: number }
  ).cnt;

  return {
    tiers: mapped.filter((m) => m.kind === "TIER"),
    topics: mapped.filter((m) => m.kind === "TOPIC"),
    excludedCount,
  };
}

export function lookupWordInstant(rawToken: string): BlitzWordCard | null {
  ensureBlitzInitialized();
  const db = getDb();
  const clean = rawToken
    .trim()
    .replace(/^[^a-zA-Z-]+|[^a-zA-Z-]+$/g, "")
    .toLowerCase();
  if (!clean) return null;

  const candidates = [clean];
  if (clean.endsWith("ies") && clean.length > 4) candidates.push(clean.slice(0, -3) + "y");
  if (clean.endsWith("ied") && clean.length > 4) candidates.push(clean.slice(0, -3) + "y");
  if (clean.endsWith("ing") && clean.length > 5) {
    candidates.push(clean.slice(0, -3));
    candidates.push(clean.slice(0, -3) + "e");
    candidates.push(clean.slice(0, -4));
  }
  if (clean.endsWith("ed") && clean.length > 4) {
    candidates.push(clean.slice(0, -2));
    candidates.push(clean.slice(0, -1));
    candidates.push(clean.slice(0, -3));
  }
  if (clean.endsWith("es") && clean.length > 4) {
    candidates.push(clean.slice(0, -2));
    candidates.push(clean.slice(0, -1));
  }
  if (clean.endsWith("s") && clean.length > 3) {
    candidates.push(clean.slice(0, -1));
  }

  for (const cand of candidates) {
    const row = db
      .prepare("SELECT * FROM blitz_words WHERE word_lower = ? LIMIT 1")
      .get(cand) as Record<string, unknown> | undefined;
    if (row) return rowToBlitzCard(row);
  }
  return null;
}

export function searchBlitzCatalog(params: {
  query?: string;
  onlyExcluded?: boolean;
  filter?: string;
  limit?: number;
}): BlitzWordCard[] {
  ensureBlitzInitialized();
  const db = getDb();
  const q = (params.query || "").trim().toLowerCase();
  const limit = Math.min(100, params.limit || 50);

  if (params.onlyExcluded) {
    const rows = db
      .prepare(
        "SELECT * FROM blitz_words WHERE is_excluded = 1 ORDER BY last_review DESC LIMIT ?"
      )
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => rowToBlitzCard(r));
  }

  if (q) {
    const rows = db
      .prepare(
        `SELECT * FROM blitz_words
         WHERE word_lower LIKE ? OR senses_json LIKE ?
         ORDER BY CASE WHEN word_lower = ? THEN 0 WHEN word_lower LIKE ? THEN 1 ELSE 2 END, id ASC
         LIMIT ?`
      )
      .all(`%${q}%`, `%${q}%`, q, `${q}%`, limit) as Record<string, unknown>[];
    return rows.map((r) => rowToBlitzCard(r));
  }

  const rows = db
    .prepare(
      "SELECT * FROM blitz_words WHERE is_excluded = 0 ORDER BY reps DESC, bkt_p_known ASC LIMIT ?"
    )
    .all(limit) as Record<string, unknown>[];
  return rows.map((r) => rowToBlitzCard(r));
}

export function restoreExcludedWord(wordId: string) {
  ensureBlitzInitialized();
  const db = getDb();
  db.prepare("UPDATE blitz_words SET is_excluded = 0, bkt_p_known = 0.5 WHERE id = ?").run(
    wordId
  );
}
