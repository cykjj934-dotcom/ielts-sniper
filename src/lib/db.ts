import Database from "better-sqlite3";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { default_w } from "ts-fsrs";
import {
  DailyScheduleBlock,
  DashboardPayload,
  ErrorRootCauseCategory,
  GrammarSkillNode,
  HomeCommandPayload,
  LexemeItemType,
  LexicalSenseCard,
  NextBestActionRecommendation,
  QueueReviewItem,
  SkillMemoryState,
  SkillType,
  SpellingErrorStat,
  SprintSettings,
  TrackType,
  TransferStage,
  VocabCard,
} from "@/types";
import { INITIAL_ICEBREAKER_SEED } from "./seed-data";
import {
  buildDeterministicStage2Transfer,
  V2_POLYSEMY_AND_GLUE_SEED,
} from "./v2-seed-expansion";
import { enrichWordOffline, splitSentenceIntoChunks } from "./nlp-offline";
import {
  computeBktPosterior,
  GRAMMAR_SKILL_GRAPH_SEED,
  lemmatizeWithWink,
} from "./syntax-bkt";
import {
  computeDaysUntilExam,
  computeExpectedUtility,
  computeRetrievability,
  evaluateAndCalibrateFsrs,
  previewSkillRatings,
  scheduleSkillReview,
} from "./fsrs-engine";

declare global {
  // eslint-disable-next-line no-var
  var __ieltsSniperDbMap: Map<string, Database.Database> | undefined;
}

export function resolveDbPath(): string {
  if (process.env.IELTS_SNIPER_DB_PATH) {
    return path.resolve(process.env.IELTS_SNIPER_DB_PATH);
  }
  return path.join(process.cwd(), "data", "ielts-sniper.db");
}

function defaultExamDateString(): string {
  const d = new Date();
  d.setDate(d.getDate() + 28);
  return d.toISOString().slice(0, 10);
}

const DEFAULT_DAILY_BLOCKS: Omit<DailyScheduleBlock, "completed">[] = [
  {
    id: "block-01",
    timeRange: "08:00 - 09:15",
    titleZh: "早间三技能 FSRS 过筛 + 听写唤醒",
    detailZh: "清空高优到期队列，慢反应词(>4s)与拼错词精准回炉",
    moduleLink: "review",
  },
  {
    id: "block-02",
    timeRange: "09:30 - 11:30",
    titleZh: "精听 A-B 切片舱 + 听音/拼写双因分流",
    detailZh: "用 [ / ] 键循环盲听连读吞音句，严格区分没听出 vs 拼写错",
    moduleLink: "juicer",
  },
  {
    id: "block-03",
    timeRange: "11:30 - 12:15",
    titleZh: "长难句主动点谓语 + BKT 语法图谱闯关",
    detailZh: "先自己点出主句谓语再展开五层渐进解析与 i+1 分级阶梯",
    moduleLink: "xray",
  },
  {
    id: "block-04",
    timeRange: "14:00 - 16:00",
    titleZh: "真题榨汁零手输采词 + 熟词僻义入库",
    detailZh: "导入段落自动计算已知词覆盖率，优先抓取 85%-96% i+1 高优句",
    moduleLink: "juicer",
  },
  {
    id: "block-05",
    timeRange: "16:15 - 17:30",
    titleZh: "错题根因十类归因 + 5秒词法/句法二分追问",
    detailZh: "锁定范围偷换/无中生有比较/主干找错，自动派发微修复卡",
    moduleLink: "coaches",
  },
  {
    id: "block-06",
    timeRange: "18:30 - 20:00",
    titleZh: "词汇缺口雷达 (逻辑胶水词 + 一词多义坑词)",
    detailZh: "补齐 albeit / provided that / stem from 等连句命脉词",
    moduleLink: "deck",
  },
  {
    id: "block-07",
    timeRange: "20:15 - 21:15",
    titleZh: "口写 2000 熟词改写 + AI 私教上下文同步",
    detailZh: "导出薄弱点快照配合网课复盘，严防生僻词拼错扣分",
    moduleLink: "coaches",
  },
  {
    id: "block-08",
    timeRange: "21:15 - 22:30",
    titleZh: "延迟异构迁移验收 (Stage 2/3) & 晚间清零",
    detailZh: "通过跨学科新句验收真掌握度，保护每日作息不透支",
    moduleLink: "review",
  },
];

export function getDb(): Database.Database {
  const dbPath = resolveDbPath();
  if (!global.__ieltsSniperDbMap) {
    global.__ieltsSniperDbMap = new Map();
  }
  const existing = global.__ieltsSniperDbMap.get(dbPath);
  if (existing && existing.open) {
    return existing;
  }

  const dbDir = path.dirname(dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  // Check if pre-existing v1 DB needs pre-v2 backup BEFORE opening/migrating!
  backupPreV2DatabaseIfNeeded(dbPath);

  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");

  runIdempotentMigrations(db);
  seedV2DataIfNeeded(db);

  global.__ieltsSniperDbMap.set(dbPath, db);
  return db;
}

function backupPreV2DatabaseIfNeeded(dbPath: string) {
  if (!fs.existsSync(dbPath)) return;
  try {
    const probe = new Database(dbPath, { readonly: true });
    const hasCardsTable = probe
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='cards'"
      )
      .get();
    const hasMigrationsTable = probe
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'"
      )
      .get();

    let alreadyV2 = false;
    if (hasMigrationsTable) {
      const row = probe
        .prepare("SELECT version FROM schema_migrations WHERE version = 'v2_digital_twin'")
        .get();
      alreadyV2 = Boolean(row);
    }

    let cardCount = 0;
    if (hasCardsTable) {
      const c = probe.prepare("SELECT COUNT(*) as cnt FROM cards").get() as { cnt: number };
      cardCount = c.cnt;
    }
    probe.close();

    if (hasCardsTable && !alreadyV2 && cardCount > 0) {
      const backupDir = path.join(path.dirname(dbPath), "backups");
      fs.mkdirSync(backupDir, { recursive: true });
      const ts = new Date().toISOString().replace(/[:.]/g, "-");
      const backupFile = path.join(backupDir, `pre-v2-${ts}.db`);
      fs.copyFileSync(dbPath, backupFile);
    }
  } catch {
    // Non-fatal if DB file was empty/new
  }
}

function runIdempotentMigrations(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );

    -- Legacy v1 compatibility tables (preserved so zero v1 queries/data break)
    CREATE TABLE IF NOT EXISTS cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lemma TEXT NOT NULL,
      surface_form TEXT NOT NULL,
      ipa TEXT NOT NULL DEFAULT '',
      context_sentence TEXT NOT NULL,
      sentence_translation_zh TEXT NOT NULL DEFAULT '',
      contextual_meaning_zh TEXT NOT NULL,
      ielts_synonyms TEXT NOT NULL DEFAULT '[]',
      track TEXT NOT NULL CHECK(track IN ('RECOGNIZE_ONLY', 'ACTIVE_SPELL')),
      source_tag TEXT NOT NULL DEFAULT '剑雅真题采词',
      word_root TEXT NOT NULL DEFAULT '',
      homophones TEXT NOT NULL DEFAULT '[]',
      confusables TEXT NOT NULL DEFAULT '[]',
      nuance_note TEXT NOT NULL DEFAULT '',
      mnemonic_note TEXT NOT NULL DEFAULT '',
      is_mastered INTEGER NOT NULL DEFAULT 0,
      due TEXT NOT NULL,
      stability REAL NOT NULL DEFAULT 0,
      difficulty REAL NOT NULL DEFAULT 0,
      elapsed_days INTEGER NOT NULL DEFAULT 0,
      scheduled_days INTEGER NOT NULL DEFAULT 0,
      learning_steps INTEGER NOT NULL DEFAULT 0,
      reps INTEGER NOT NULL DEFAULT 0,
      lapses INTEGER NOT NULL DEFAULT 0,
      state INTEGER NOT NULL DEFAULT 0,
      last_review TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS review_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id INTEGER NOT NULL,
      rating INTEGER NOT NULL,
      track TEXT NOT NULL,
      had_spelling_error INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      reviewed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS spelling_errors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id INTEGER NOT NULL,
      expected_word TEXT NOT NULL,
      wrong_input TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_schedule (
      date_key TEXT NOT NULL,
      block_id TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (date_key, block_id)
    );

    CREATE TABLE IF NOT EXISTS xray_cache (
      cache_key TEXT PRIMARY KEY,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- ==================== V2 PILLAR 1: 3-SKILL DIGITAL TWIN ====================
    CREATE TABLE IF NOT EXISTS lexemes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lemma TEXT NOT NULL,
      pos TEXT NOT NULL DEFAULT 'NOUN',
      item_type TEXT NOT NULL DEFAULT 'word',
      ipa TEXT NOT NULL DEFAULT '',
      frequency_band TEXT NOT NULL DEFAULT 'IELTS-538',
      word_root TEXT NOT NULL DEFAULT '',
      homophones_json TEXT NOT NULL DEFAULT '[]',
      confusables_json TEXT NOT NULL DEFAULT '[]',
      is_low_priority_jargon INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(lemma, pos, item_type)
    );

    CREATE TABLE IF NOT EXISTS lexical_senses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lexeme_id INTEGER NOT NULL,
      legacy_card_id INTEGER,
      sense_key TEXT NOT NULL,
      surface_form TEXT NOT NULL,
      pos TEXT NOT NULL DEFAULT 'NOUN',
      concise_meaning_zh TEXT NOT NULL,
      context_sentence TEXT NOT NULL,
      sentence_translation_zh TEXT NOT NULL DEFAULT '',
      stage2_transfer_sentence TEXT NOT NULL DEFAULT '',
      stage2_transfer_translation_zh TEXT NOT NULL DEFAULT '',
      stage2_domain_tag TEXT NOT NULL DEFAULT '跨学科迁移',
      stage3_question_stem TEXT NOT NULL DEFAULT '',
      stage3_passage_snippet TEXT NOT NULL DEFAULT '',
      stage3_expected_label TEXT NOT NULL DEFAULT 'TRUE',
      stage3_explanation_zh TEXT NOT NULL DEFAULT '',
      ielts_synonyms_json TEXT NOT NULL DEFAULT '[]',
      nuance_note TEXT NOT NULL DEFAULT '',
      mnemonic_note TEXT NOT NULL DEFAULT '',
      source_tag TEXT NOT NULL DEFAULT '剑雅真题采词',
      primary_track TEXT NOT NULL DEFAULT 'RECOGNIZE_ONLY',
      is_polysemy_trap INTEGER NOT NULL DEFAULT 0,
      is_mastered INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (lexeme_id) REFERENCES lexemes(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_senses_lexeme ON lexical_senses(lexeme_id);

    CREATE TABLE IF NOT EXISTS skill_memory_states (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sense_id INTEGER NOT NULL,
      skill_type TEXT NOT NULL CHECK(skill_type IN ('written_recognize', 'auditory_recognize', 'active_spell_produce')),
      enabled INTEGER NOT NULL DEFAULT 1,
      fsrs_state INTEGER NOT NULL DEFAULT 0,
      stability REAL NOT NULL DEFAULT 0,
      difficulty REAL NOT NULL DEFAULT 0,
      elapsed_days INTEGER NOT NULL DEFAULT 0,
      scheduled_days INTEGER NOT NULL DEFAULT 0,
      learning_steps INTEGER NOT NULL DEFAULT 0,
      due TEXT NOT NULL,
      reps INTEGER NOT NULL DEFAULT 0,
      lapses INTEGER NOT NULL DEFAULT 0,
      last_review TEXT,
      median_latency_ms INTEGER NOT NULL DEFAULT 0,
      recent_latencies_json TEXT NOT NULL DEFAULT '[]',
      hint_dependency_rate REAL NOT NULL DEFAULT 0,
      hint_uses INTEGER NOT NULL DEFAULT 0,
      context_diversity_count INTEGER NOT NULL DEFAULT 1,
      verified_transfer_stage INTEGER NOT NULL DEFAULT 0,
      stage2_ready_at TEXT,
      FOREIGN KEY (sense_id) REFERENCES lexical_senses(id) ON DELETE CASCADE,
      UNIQUE(sense_id, skill_type)
    );

    CREATE INDEX IF NOT EXISTS idx_skill_due ON skill_memory_states(enabled, due);

    -- Append-only immutable review log with atomic Undo support
    CREATE TABLE IF NOT EXISTS review_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sense_id INTEGER NOT NULL,
      skill_type TEXT NOT NULL,
      rating INTEGER NOT NULL,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      used_hint INTEGER NOT NULL DEFAULT 0,
      confidence_flag TEXT NOT NULL DEFAULT 'normal',
      error_category TEXT,
      drill_stage INTEGER NOT NULL DEFAULT 1,
      is_refresher_only INTEGER NOT NULL DEFAULT 0,
      prev_state_snapshot_json TEXT NOT NULL,
      new_state_snapshot_json TEXT NOT NULL,
      undone INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (sense_id) REFERENCES lexical_senses(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_review_events_created ON review_events(created_at);

    -- ==================== V2 PILLAR 2: FSRS PARAM VERSIONS ====================
    CREATE TABLE IF NOT EXISTS model_param_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version_tag TEXT NOT NULL,
      weights_json TEXT NOT NULL,
      val_log_loss REAL,
      default_log_loss REAL,
      event_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- ==================== V2 PILLAR 4: BKT GRAMMAR GRAPH ====================
    CREATE TABLE IF NOT EXISTS grammar_skills (
      id TEXT PRIMARY KEY,
      name_zh TEXT NOT NULL,
      category_zh TEXT NOT NULL,
      description_zh TEXT NOT NULL,
      prerequisites_json TEXT NOT NULL DEFAULT '[]',
      p_known REAL NOT NULL,
      p_learn REAL NOT NULL,
      p_guess REAL NOT NULL,
      p_slip REAL NOT NULL,
      evidence_count INTEGER NOT NULL DEFAULT 0,
      last_updated_at TEXT NOT NULL
    );

    -- ==================== V2 PILLAR 5 & 6: ERROR DIAGNOSIS, CACHE, DIAGNOSTIC ====================
    CREATE TABLE IF NOT EXISTS error_diagnoses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_module TEXT NOT NULL,
      question_or_sentence TEXT NOT NULL,
      user_answer TEXT NOT NULL DEFAULT '',
      expected_answer TEXT NOT NULL DEFAULT '',
      root_cause_category TEXT NOT NULL,
      evidence_note_zh TEXT NOT NULL DEFAULT '',
      remediation_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_cache (
      cache_key TEXT PRIMARY KEY,
      task_type TEXT NOT NULL,
      response_json TEXT NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 0,
      estimated_tokens_saved INTEGER NOT NULL DEFAULT 280,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS diagnostic_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      current_index INTEGER NOT NULL DEFAULT 0,
      answers_json TEXT NOT NULL DEFAULT '[]',
      completed INTEGER NOT NULL DEFAULT 0,
      result_json TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assessment_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section_type TEXT NOT NULL,
      total_items INTEGER NOT NULL,
      correct_items INTEGER NOT NULL,
      band_low REAL NOT NULL,
      band_high REAL NOT NULL,
      duration_sec INTEGER NOT NULL,
      details_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Transactional V1 -> V2 data migration if not yet applied
  const applied = db
    .prepare("SELECT version FROM schema_migrations WHERE version = 'v2_digital_twin'")
    .get();

  if (!applied) {
    const migrateTx = db.transaction(() => {
      const legacyCards = db.prepare("SELECT * FROM cards ORDER BY id ASC").all() as Record<
        string,
        unknown
      >[];
      const nowIso = new Date().toISOString();

      for (const row of legacyCards) {
        const rawSurface = String(row.surface_form || row.lemma || "");
        const { lemma: winkLem, pos } = lemmatizeWithWink(String(row.lemma || rawSurface));
        const finalLemma = String(row.lemma || winkLem || rawSurface).toLowerCase();
        const track = row.track === "ACTIVE_SPELL" ? "ACTIVE_SPELL" : "RECOGNIZE_ONLY";
        const freqBand =
          track === "ACTIVE_SPELL" ? "IELTS-179" : "IELTS-538";

        db.prepare(
          `INSERT OR IGNORE INTO lexemes (
            lemma, pos, item_type, ipa, frequency_band, word_root,
            homophones_json, confusables_json, is_low_priority_jargon, created_at
          ) VALUES (?, ?, 'word', ?, ?, ?, ?, ?, 0, ?)`
        ).run(
          finalLemma,
          pos,
          String(row.ipa || ""),
          freqBand,
          String(row.word_root || ""),
          String(row.homophones || "[]"),
          String(row.confusables || "[]"),
          String(row.created_at || nowIso)
        );

        const lexRow = db
          .prepare("SELECT id FROM lexemes WHERE lemma = ? AND pos = ? AND item_type = 'word'")
          .get(finalLemma, pos) as { id: number };

        const conciseZh = String(row.contextual_meaning_zh || "");
        const origSent = String(row.context_sentence || "");
        const stage2 = buildDeterministicStage2Transfer(finalLemma, pos, conciseZh, origSent);

        const senseInsert = db
          .prepare(
            `INSERT INTO lexical_senses (
              lexeme_id, legacy_card_id, sense_key, surface_form, pos, concise_meaning_zh,
              context_sentence, sentence_translation_zh,
              stage2_transfer_sentence, stage2_transfer_translation_zh, stage2_domain_tag,
              stage3_question_stem, stage3_passage_snippet, stage3_expected_label, stage3_explanation_zh,
              ielts_synonyms_json, nuance_note, mnemonic_note, source_tag, primary_track,
              is_polysemy_trap, is_mastered, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
          )
          .run(
            lexRow.id,
            Number(row.id),
            `${finalLemma}.${pos.toLowerCase()}.v1_${row.id}`,
            rawSurface,
            pos,
            conciseZh,
            origSent,
            String(row.sentence_translation_zh || ""),
            stage2.sentence,
            stage2.translationZh,
            stage2.domainTag,
            stage2.qStem,
            origSent,
            stage2.expected,
            stage2.explanationZh,
            String(row.ielts_synonyms || "[]"),
            String(row.nuance_note || ""),
            String(row.mnemonic_note || ""),
            String(row.source_tag || "V1迁移词卡"),
            track,
            row.is_mastered ? 1 : 0,
            String(row.created_at || nowIso)
          );

        const senseId = Number(senseInsert.lastInsertRowid);
        const reps = Number(row.reps || 0);
        const initTransferStage = reps > 0 ? 1 : 0;
        const stage2ReadyAt =
          reps > 0
            ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
            : null;

        // Create all 3 per-sense skill states!
        const skills: { type: SkillType; enabled: number; copyFsrs: boolean }[] = [
          { type: "written_recognize", enabled: 1, copyFsrs: true },
          { type: "auditory_recognize", enabled: 1, copyFsrs: track === "ACTIVE_SPELL" },
          {
            type: "active_spell_produce",
            enabled: track === "ACTIVE_SPELL" ? 1 : 0,
            copyFsrs: track === "ACTIVE_SPELL",
          },
        ];

        for (const sk of skills) {
          db.prepare(
            `INSERT INTO skill_memory_states (
              sense_id, skill_type, enabled, fsrs_state, stability, difficulty,
              elapsed_days, scheduled_days, learning_steps, due, reps, lapses, last_review,
              median_latency_ms, recent_latencies_json, hint_dependency_rate, hint_uses,
              context_diversity_count, verified_transfer_stage, stage2_ready_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', 0, 0, 1, ?, ?)`
          ).run(
            senseId,
            sk.type,
            sk.enabled,
            sk.copyFsrs ? Number(row.state || 0) : 0,
            sk.copyFsrs ? Number(row.stability || 0) : 0,
            sk.copyFsrs ? Number(row.difficulty || 0) : 0,
            sk.copyFsrs ? Number(row.elapsed_days || 0) : 0,
            sk.copyFsrs ? Number(row.scheduled_days || 0) : 0,
            sk.copyFsrs ? Number(row.learning_steps || 0) : 0,
            sk.copyFsrs ? String(row.due || nowIso) : nowIso,
            sk.copyFsrs ? reps : 0,
            sk.copyFsrs ? Number(row.lapses || 0) : 0,
            sk.copyFsrs && row.last_review ? String(row.last_review) : null,
            sk.copyFsrs ? initTransferStage : 0,
            sk.copyFsrs ? stage2ReadyAt : null
          );
        }
      }

      // Also migrate legacy review_logs into review_events so history is preserved
      const legacyLogs = db
        .prepare("SELECT * FROM review_logs ORDER BY id ASC")
        .all() as Record<string, unknown>[];
      for (const lg of legacyLogs) {
        const mappedSense = db
          .prepare("SELECT id FROM lexical_senses WHERE legacy_card_id = ?")
          .get(Number(lg.card_id)) as { id: number } | undefined;
        if (mappedSense) {
          db.prepare(
            `INSERT INTO review_events (
              sense_id, skill_type, rating, latency_ms, used_hint, confidence_flag,
              error_category, drill_stage, is_refresher_only,
              prev_state_snapshot_json, new_state_snapshot_json, undone, created_at
            ) VALUES (?, ?, ?, ?, 0, 'migrated_v1', NULL, 1, 0, '{}', '{}', 0, ?)`
          ).run(
            mappedSense.id,
            lg.track === "ACTIVE_SPELL" ? "active_spell_produce" : "written_recognize",
            Number(lg.rating || 3),
            Number(lg.duration_ms || 2000),
            String(lg.reviewed_at || nowIso)
          );
        }
      }

      db.prepare(
        "INSERT INTO schema_migrations (version, applied_at) VALUES ('v2_digital_twin', ?)"
      ).run(nowIso);
    });

    migrateTx();
  }
}

function seedV2DataIfNeeded(db: Database.Database) {
  const nowIso = new Date().toISOString();

  // 1. If fresh DB (0 senses), seed all 161 Icebreaker items + V2 Polysemy & Glue items
  const senseCount = (
    db.prepare("SELECT COUNT(*) as cnt FROM lexical_senses").get() as { cnt: number }
  ).cnt;

  if (senseCount === 0) {
    const seedAllTx = db.transaction(() => {
      for (const item of INITIAL_ICEBREAKER_SEED) {
        const enriched = enrichWordOffline(item.surfaceForm, item.contextSentence);
        const { pos } = lemmatizeWithWink(item.lemma);
        const stage2 = buildDeterministicStage2Transfer(
          item.lemma,
          pos,
          item.contextualMeaningZh,
          item.contextSentence
        );
        insertSenseDigitalTwinInternal(db, {
          lemma: item.lemma.toLowerCase(),
          surfaceForm: item.surfaceForm,
          pos,
          senseKey: `${item.lemma.toLowerCase()}.${pos.toLowerCase()}.core`,
          itemType: "word",
          ipa: item.ipa || enriched.ipa,
          conciseMeaningZh: item.contextualMeaningZh,
          contextSentence: item.contextSentence,
          sentenceTranslationZh: item.sentenceTranslationZh,
          stage2TransferSentence: stage2.sentence,
          stage2TransferTranslationZh: stage2.translationZh,
          stage2DomainTag: stage2.domainTag,
          stage3QuestionStem: stage2.qStem,
          stage3PassageSnippet: item.contextSentence,
          stage3ExpectedLabel: stage2.expected,
          stage3ExplanationZh: stage2.explanationZh,
          ieltsSynonyms: item.ieltsSynonyms,
          nuanceNote: enriched.nuanceNote,
          wordRoot: enriched.wordRoot,
          homophones: enriched.homophones,
          confusables: enriched.confusables,
          track: item.track,
          sourceTag: item.sourceTag,
          frequencyBand: item.track === "ACTIVE_SPELL" ? "IELTS-179" : "IELTS-538",
          isPolysemyTrap: false,
          isLowPriorityJargon: false,
        });
      }
    });
    seedAllTx();
  }

  // Always ensure V2 Polysemy Traps & Foundation Glue Words exist (even after v1 migration!)
  const hasGlue = db
    .prepare("SELECT COUNT(*) as cnt FROM lexical_senses WHERE sense_key = 'address.v.solve'")
    .get() as { cnt: number };

  if (hasGlue.cnt === 0) {
    const glueTx = db.transaction(() => {
      for (const v2Item of V2_POLYSEMY_AND_GLUE_SEED) {
        const enriched = enrichWordOffline(v2Item.surfaceForm, v2Item.contextSentence);
        insertSenseDigitalTwinInternal(db, {
          lemma: v2Item.lemma.toLowerCase(),
          surfaceForm: v2Item.surfaceForm,
          pos: v2Item.pos,
          senseKey: v2Item.senseKey,
          itemType: v2Item.itemType,
          ipa: v2Item.ipa || enriched.ipa,
          conciseMeaningZh: v2Item.conciseMeaningZh,
          contextSentence: v2Item.contextSentence,
          sentenceTranslationZh: v2Item.sentenceTranslationZh,
          stage2TransferSentence: v2Item.stage2TransferSentence,
          stage2TransferTranslationZh: v2Item.stage2TransferTranslationZh,
          stage2DomainTag: v2Item.stage2DomainTag,
          stage3QuestionStem: v2Item.stage3QuestionStem,
          stage3PassageSnippet: v2Item.stage3PassageSnippet,
          stage3ExpectedLabel: v2Item.stage3ExpectedLabel,
          stage3ExplanationZh: v2Item.stage3ExplanationZh,
          ieltsSynonyms: v2Item.ieltsSynonyms,
          nuanceNote: enriched.nuanceNote,
          wordRoot: enriched.wordRoot,
          homophones: enriched.homophones,
          confusables: enriched.confusables,
          track: v2Item.track,
          sourceTag: v2Item.sourceTag,
          frequencyBand: v2Item.frequencyBand,
          isPolysemyTrap: Boolean(v2Item.isPolysemyTrap),
          isLowPriorityJargon: Boolean(v2Item.isLowPriorityJargon),
        });
      }
    });
    glueTx();
  }

  // 2. Seed 16-Node BKT Grammar Graph
  const upsertGrammar = db.prepare(`
    INSERT OR IGNORE INTO grammar_skills (
      id, name_zh, category_zh, description_zh, prerequisites_json,
      p_known, p_learn, p_guess, p_slip, evidence_count, last_updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);
  const gramTx = db.transaction(() => {
    for (const g of GRAMMAR_SKILL_GRAPH_SEED) {
      upsertGrammar.run(
        g.id,
        g.nameZh,
        g.categoryZh,
        g.descriptionZh,
        JSON.stringify(g.prerequisites),
        g.pKnown,
        g.pLearn,
        g.pGuess,
        g.pSlip,
        nowIso
      );
    }
  });
  gramTx();

  // 3. Seed default FSRS parameter version v0-default
  const paramCount = (
    db.prepare("SELECT COUNT(*) as cnt FROM model_param_versions").get() as { cnt: number }
  ).cnt;
  if (paramCount === 0) {
    db.prepare(
      `INSERT INTO model_param_versions (
        version_tag, weights_json, val_log_loss, default_log_loss, event_count, is_active, created_at
      ) VALUES ('v0-default', ?, NULL, NULL, 0, 1, ?)`
    ).run(JSON.stringify([...default_w]), nowIso);
  }

  // 4. Default settings (with random loopback captureToken!)
  const defaults: SprintSettings = {
    examDate: defaultExamDateString(),
    targetBand: "6.5",
    dailyBudgetMinutes: 240,
    restIntervalMinutes: 50,
    llmBaseUrl: "https://api.openai.com/v1",
    llmApiKey: "",
    llmModel: "gpt-4o-mini",
    llmVisionModel: "gpt-4o",
    speechAccent: "en-GB",
    speechRate: 1.0,
    enableSoundEffects: true,
    enableSlowReplayOnError: true,
    desiredRetention: 0.9,
    captureToken: `sniper_${crypto.randomBytes(12).toString("hex")}`,
    courseProgressNote: "剑雅阅读同义替换精讲 第4讲 / 听力 Section 3 学术讨论跟读",
  };

  const upsertSetting = db.prepare(
    "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)"
  );
  const setTx = db.transaction(() => {
    for (const [k, v] of Object.entries(defaults)) {
      upsertSetting.run(k, JSON.stringify(v));
    }
  });
  setTx();
}

interface InternalInsertSenseParams {
  lemma: string;
  surfaceForm: string;
  pos: string;
  senseKey: string;
  itemType: LexemeItemType;
  ipa: string;
  conciseMeaningZh: string;
  contextSentence: string;
  sentenceTranslationZh: string;
  stage2TransferSentence: string;
  stage2TransferTranslationZh: string;
  stage2DomainTag: string;
  stage3QuestionStem: string;
  stage3PassageSnippet: string;
  stage3ExpectedLabel: "TRUE" | "FALSE" | "NOT_GIVEN";
  stage3ExplanationZh: string;
  ieltsSynonyms: string[];
  nuanceNote: string;
  wordRoot: string;
  homophones: string[];
  confusables: string[];
  track: TrackType;
  sourceTag: string;
  frequencyBand: string;
  isPolysemyTrap: boolean;
  isLowPriorityJargon: boolean;
}

function insertSenseDigitalTwinInternal(
  db: Database.Database,
  p: InternalInsertSenseParams
): number {
  const nowIso = new Date().toISOString();

  // Also insert into legacy `cards` table to maintain 100% v1 backward compatibility
  const cardRes = db
    .prepare(
      `INSERT INTO cards (
        lemma, surface_form, ipa, context_sentence, sentence_translation_zh,
        contextual_meaning_zh, ielts_synonyms, track, source_tag,
        word_root, homophones, confusables, nuance_note, mnemonic_note, is_mastered,
        due, stability, difficulty, elapsed_days, scheduled_days, learning_steps,
        reps, lapses, state, last_review, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, NULL, ?)`
    )
    .run(
      p.lemma,
      p.surfaceForm,
      p.ipa,
      p.contextSentence,
      p.sentenceTranslationZh,
      p.conciseMeaningZh,
      JSON.stringify(p.ieltsSynonyms),
      p.track,
      p.sourceTag,
      p.wordRoot,
      JSON.stringify(p.homophones),
      JSON.stringify(p.confusables),
      p.nuanceNote,
      p.isLowPriorityJargon ? 1 : 0,
      nowIso,
      nowIso
    );

  const legacyCardId = Number(cardRes.lastInsertRowid);

  db.prepare(
    `INSERT OR IGNORE INTO lexemes (
      lemma, pos, item_type, ipa, frequency_band, word_root,
      homophones_json, confusables_json, is_low_priority_jargon, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    p.lemma,
    p.pos,
    p.itemType,
    p.ipa,
    p.frequencyBand,
    p.wordRoot,
    JSON.stringify(p.homophones),
    JSON.stringify(p.confusables),
    p.isLowPriorityJargon ? 1 : 0,
    nowIso
  );

  const lexRow = db
    .prepare("SELECT id FROM lexemes WHERE lemma = ? AND pos = ? AND item_type = ?")
    .get(p.lemma, p.pos, p.itemType) as { id: number };

  const senseRes = db
    .prepare(
      `INSERT INTO lexical_senses (
        lexeme_id, legacy_card_id, sense_key, surface_form, pos, concise_meaning_zh,
        context_sentence, sentence_translation_zh,
        stage2_transfer_sentence, stage2_transfer_translation_zh, stage2_domain_tag,
        stage3_question_stem, stage3_passage_snippet, stage3_expected_label, stage3_explanation_zh,
        ielts_synonyms_json, nuance_note, mnemonic_note, source_tag, primary_track,
        is_polysemy_trap, is_mastered, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?)`
    )
    .run(
      lexRow.id,
      legacyCardId,
      p.senseKey,
      p.surfaceForm,
      p.pos,
      p.conciseMeaningZh,
      p.contextSentence,
      p.sentenceTranslationZh,
      p.stage2TransferSentence,
      p.stage2TransferTranslationZh,
      p.stage2DomainTag,
      p.stage3QuestionStem,
      p.stage3PassageSnippet,
      p.stage3ExpectedLabel,
      p.stage3ExplanationZh,
      JSON.stringify(p.ieltsSynonyms),
      p.nuanceNote,
      p.sourceTag,
      p.track,
      p.isPolysemyTrap ? 1 : 0,
      p.isLowPriorityJargon ? 1 : 0,
      nowIso
    );

  const senseId = Number(senseRes.lastInsertRowid);
  const enabledSpell = p.track === "ACTIVE_SPELL" && !p.isLowPriorityJargon ? 1 : 0;
  const enabledRecog = p.isLowPriorityJargon ? 0 : 1;

  const insertSkill = db.prepare(`
    INSERT INTO skill_memory_states (
      sense_id, skill_type, enabled, fsrs_state, stability, difficulty,
      elapsed_days, scheduled_days, learning_steps, due, reps, lapses, last_review,
      median_latency_ms, recent_latencies_json, hint_dependency_rate, hint_uses,
      context_diversity_count, verified_transfer_stage, stage2_ready_at
    ) VALUES (?, ?, ?, 0, 0, 0, 0, 0, 0, ?, 0, 0, NULL, 0, '[]', 0, 0, 1, 0, NULL)
  `);

  insertSkill.run(senseId, "written_recognize", enabledRecog, nowIso);
  insertSkill.run(senseId, "auditory_recognize", enabledRecog, nowIso);
  insertSkill.run(senseId, "active_spell_produce", enabledSpell, nowIso);

  return senseId;
}

// ============================================================================
// SETTINGS (SERVER INTERNAL VS MASKED CLIENT SAFE)
// ============================================================================

export function getSprintSettingsInternal(): SprintSettings {
  const db = getDb();
  const rows = db.prepare("SELECT key, value FROM settings").all() as {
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

  const rawKey = typeof map.llmApiKey === "string" ? map.llmApiKey : "";

  return {
    examDate: typeof map.examDate === "string" ? map.examDate : defaultExamDateString(),
    targetBand: typeof map.targetBand === "string" ? map.targetBand : "6.5",
    dailyBudgetMinutes:
      typeof map.dailyBudgetMinutes === "number" ? map.dailyBudgetMinutes : 240,
    restIntervalMinutes:
      typeof map.restIntervalMinutes === "number" ? map.restIntervalMinutes : 50,
    llmBaseUrl:
      typeof map.llmBaseUrl === "string" ? map.llmBaseUrl : "https://api.openai.com/v1",
    llmApiKey: rawKey,
    hasApiKey: rawKey.trim().length > 3,
    llmModel: typeof map.llmModel === "string" ? map.llmModel : "gpt-4o-mini",
    llmVisionModel: typeof map.llmVisionModel === "string" ? map.llmVisionModel : "gpt-4o",
    speechAccent:
      map.speechAccent === "en-GB" ||
      map.speechAccent === "en-AU" ||
      map.speechAccent === "en-US"
        ? map.speechAccent
        : "en-GB",
    speechRate: typeof map.speechRate === "number" ? map.speechRate : 1.0,
    enableSoundEffects:
      typeof map.enableSoundEffects === "boolean" ? map.enableSoundEffects : true,
    enableSlowReplayOnError:
      typeof map.enableSlowReplayOnError === "boolean"
        ? map.enableSlowReplayOnError
        : true,
    desiredRetention:
      typeof map.desiredRetention === "number" ? map.desiredRetention : 0.9,
    captureToken: typeof map.captureToken === "string" ? map.captureToken : "sniper_local",
    courseProgressNote:
      typeof map.courseProgressNote === "string" ? map.courseProgressNote : "",
  };
}

/**
 * Security Gate: Never expose raw llmApiKey in client HTTP responses!
 */
export function getSprintSettingsForClient(): SprintSettings {
  const internal = getSprintSettingsInternal();
  const hasKey = internal.llmApiKey.trim().length > 3;
  const masked = hasKey
    ? `${internal.llmApiKey.slice(0, 3)}••••••••${internal.llmApiKey.slice(-2)}`
    : "";
  return {
    ...internal,
    llmApiKey: masked,
    hasApiKey: hasKey,
  };
}

// Keep legacy alias pointing to internal for server-side callers, while /api/settings uses ForClient
export const getSprintSettings = getSprintSettingsInternal;

export function updateSprintSettings(partial: Partial<SprintSettings>): SprintSettings {
  const db = getDb();
  const current = getSprintSettingsInternal();
  const nextKey =
    partial.llmApiKey !== undefined && !partial.llmApiKey.includes("••••")
      ? partial.llmApiKey
      : current.llmApiKey;

  const merged: SprintSettings = {
    ...current,
    ...partial,
    llmApiKey: nextKey,
  };
  delete merged.hasApiKey;

  const stmt = db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  );
  const tx = db.transaction(() => {
    for (const [k, v] of Object.entries(merged)) {
      if (v !== undefined) stmt.run(k, JSON.stringify(v));
    }
  });
  tx();
  return getSprintSettingsForClient();
}

export function getActiveFsrsWeights(): number[] {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT weights_json FROM model_param_versions WHERE is_active = 1 ORDER BY id DESC LIMIT 1"
    )
    .get() as { weights_json: string } | undefined;
  if (!row) return [...default_w];
  try {
    const arr = JSON.parse(row.weights_json);
    return Array.isArray(arr) && arr.length === default_w.length ? arr : [...default_w];
  } catch {
    return [...default_w];
  }
}

// ============================================================================
// HYDRATE SENSE DIGITAL TWIN CARDS & QUEUES
// ============================================================================

function parseJsonArray(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

function parseNumberArray(raw: unknown): number[] {
  if (typeof raw !== "string") return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(Number) : [];
  } catch {
    return [];
  }
}

export function getAllLexicalSenseCards(now: Date = new Date()): LexicalSenseCard[] {
  const db = getDb();
  const settings = getSprintSettingsInternal();
  const daysUntilExam = computeDaysUntilExam(settings.examDate, now);

  const senseRows = db
    .prepare(
      `SELECT
        s.*,
        l.lemma, l.item_type, l.ipa, l.frequency_band, l.word_root,
        l.homophones_json, l.confusables_json, l.is_low_priority_jargon
      FROM lexical_senses s
      JOIN lexemes l ON l.id = s.lexeme_id
      ORDER BY s.id DESC`
    )
    .all() as Record<string, unknown>[];

  const skillRows = db
    .prepare("SELECT * FROM skill_memory_states")
    .all() as Record<string, unknown>[];

  const skillsBySense = new Map<number, Record<SkillType, SkillMemoryState>>();
  for (const sk of skillRows) {
    const senseId = Number(sk.sense_id);
    const skillType = String(sk.skill_type) as SkillType;
    const stability = Number(sk.stability || 0);
    const lastRev = sk.last_review ? String(sk.last_review) : null;
    const reps = Number(sk.reps || 0);
    const retrievability = computeRetrievability(stability, lastRev, reps, now);

    const mapped: SkillMemoryState = {
      id: Number(sk.id),
      senseId,
      skillType,
      enabled: Boolean(sk.enabled),
      fsrsState: Number(sk.fsrs_state || 0),
      stability,
      difficulty: Number(sk.difficulty || 0),
      elapsedDays: Number(sk.elapsed_days || 0),
      scheduledDays: Number(sk.scheduled_days || 0),
      learningSteps: Number(sk.learning_steps || 0),
      due: String(sk.due || now.toISOString()),
      reps,
      lapses: Number(sk.lapses || 0),
      lastReview: lastRev,
      medianLatencyMs: Number(sk.median_latency_ms || 0),
      recentLatencies: parseNumberArray(sk.recent_latencies_json),
      hintDependencyRate: Number(sk.hint_dependency_rate || 0),
      hintUses: Number(sk.hint_uses || 0),
      contextDiversityCount: Number(sk.context_diversity_count || 1),
      verifiedTransferStage: Math.min(3, Math.max(0, Number(sk.verified_transfer_stage || 0))) as TransferStage,
      stage2ReadyAt: sk.stage2_ready_at ? String(sk.stage2_ready_at) : null,
      retrievability,
    };

    if (!skillsBySense.has(senseId)) {
      skillsBySense.set(senseId, {} as Record<SkillType, SkillMemoryState>);
    }
    skillsBySense.get(senseId)![skillType] = mapped;
  }

  return senseRows.map((r) => {
    const senseId = Number(r.id);
    const skillMap = skillsBySense.get(senseId) || ({} as Record<SkillType, SkillMemoryState>);
    const primarySkill =
      r.primary_track === "ACTIVE_SPELL"
        ? skillMap.active_spell_produce || skillMap.written_recognize
        : skillMap.written_recognize;

    const util = computeExpectedUtility({
      frequencyBand: String(r.frequency_band || "IELTS-538"),
      itemType: String(r.item_type || "word"),
      isPolysemyTrap: Boolean(r.is_polysemy_trap),
      isLowPriorityJargon: Boolean(r.is_low_priority_jargon),
      track: String(r.primary_track || "RECOGNIZE_ONLY"),
      wordLength: String(r.lemma || "").length,
      retrievability: primarySkill?.retrievability ?? 0,
      verifiedTransferStage: primarySkill?.verifiedTransferStage ?? 0,
      daysUntilExam,
      lapses: primarySkill?.lapses ?? 0,
    });

    return {
      id: senseId,
      lexemeId: Number(r.lexeme_id),
      lemma: String(r.lemma),
      surfaceForm: String(r.surface_form),
      pos: String(r.pos || "NOUN"),
      senseKey: String(r.sense_key),
      itemType: String(r.item_type || "word") as LexemeItemType,
      ipa: String(r.ipa || ""),
      conciseMeaningZh: String(r.concise_meaning_zh),
      contextualMeaningZh: String(r.concise_meaning_zh),
      contextSentence: String(r.context_sentence),
      sentenceTranslationZh: String(r.sentence_translation_zh || ""),
      stage2TransferSentence: String(r.stage2_transfer_sentence || ""),
      stage2TransferTranslationZh: String(r.stage2_transfer_translation_zh || ""),
      stage2DomainTag: String(r.stage2_domain_tag || "跨学科迁移"),
      stage3QuestionStem: String(r.stage3_question_stem || ""),
      stage3PassageSnippet: String(r.stage3_passage_snippet || r.context_sentence),
      stage3ExpectedLabel:
        r.stage3_expected_label === "FALSE" || r.stage3_expected_label === "NOT_GIVEN"
          ? r.stage3_expected_label
          : "TRUE",
      stage3ExplanationZh: String(r.stage3_explanation_zh || ""),
      ieltsSynonyms: parseJsonArray(r.ielts_synonyms_json),
      track: r.primary_track === "ACTIVE_SPELL" ? "ACTIVE_SPELL" : "RECOGNIZE_ONLY",
      sourceTag: String(r.source_tag || ""),
      wordRoot: String(r.word_root || ""),
      homophones: parseJsonArray(r.homophones_json),
      confusables: parseJsonArray(r.confusables_json),
      nuanceNote: String(r.nuance_note || ""),
      mnemonicNote: String(r.mnemonic_note || ""),
      isPolysemyTrap: Boolean(r.is_polysemy_trap),
      isLowPriorityJargon: Boolean(r.is_low_priority_jargon),
      isMastered: Boolean(r.is_mastered),
      frequencyBand: String(r.frequency_band || "IELTS-538"),
      utilityScore: util.utilityScore,
      utilityBreakdown: util.breakdown,
      skills: skillMap,
      createdAt: String(r.created_at),
    };
  });
}

/**
 * Pillar 2.3: Backlog Circuit Breaker & Due Queue Builder
 */
export function computeBudgetAndCircuitBreaker(now: Date = new Date()) {
  const db = getDb();
  const settings = getSprintSettingsInternal();
  const nowIso = now.toISOString();
  const todayPrefix = nowIso.slice(0, 10);

  const dueCounts = db
    .prepare(
      `SELECT
        sk.skill_type as skillType,
        COUNT(*) as dueCount,
        SUM(CASE WHEN sk.reps > 0 THEN 1 ELSE 0 END) as reviewDueCount,
        SUM(CASE WHEN sk.reps = 0 THEN 1 ELSE 0 END) as unseenCount
      FROM skill_memory_states sk
      JOIN lexical_senses s ON s.id = sk.sense_id
      JOIN lexemes l ON l.id = s.lexeme_id
      WHERE sk.enabled = 1 AND s.is_mastered = 0 AND l.is_low_priority_jargon = 0 AND sk.due <= ?
      GROUP BY sk.skill_type`
    )
    .all(nowIso) as {
    skillType: SkillType;
    dueCount: number;
    reviewDueCount: number;
    unseenCount: number;
  }[];

  let reviewSeconds = 0;
  let dueWritten = 0;
  let dueAuditory = 0;
  let dueSpell = 0;

  for (const row of dueCounts) {
    const revCnt = row.reviewDueCount || 0;
    if (row.skillType === "written_recognize") {
      dueWritten = revCnt;
      reviewSeconds += revCnt * 9;
    } else if (row.skillType === "auditory_recognize") {
      dueAuditory = revCnt;
      reviewSeconds += revCnt * 13;
    } else {
      dueSpell = revCnt;
      reviewSeconds += revCnt * 26;
    }
  }

  const predictedDueMinutes = Math.ceil(reviewSeconds / 60);
  const budgetMin = Math.max(60, settings.dailyBudgetMinutes || 240);
  const utilizationPct = Math.min(100, Math.round((predictedDueMinutes / budgetMin) * 100));

  // Circuit breaker trips when due reviews exceed 65% of daily study budget!
  const circuitBreakerTripped = predictedDueMinutes > budgetMin * 0.65;
  const remainingForNewMin = Math.max(0, Math.floor(budgetMin * 0.65) - predictedDueMinutes);
  const allowedNewItemsToday = circuitBreakerTripped
    ? 0
    : Math.min(35, Math.max(8, Math.floor(remainingForNewMin * 1.4)));

  const todayLatencyRow = db
    .prepare(
      "SELECT COALESCE(SUM(latency_ms), 0) as totalMs, COUNT(*) as cnt FROM review_events WHERE undone = 0 AND created_at >= ?"
    )
    .get(`${todayPrefix}T00:00:00`) as { totalMs: number; cnt: number };

  return {
    dailyBudgetMinutes: budgetMin,
    predictedDueMinutes,
    completedMinutesToday: Math.round((todayLatencyRow.totalMs || 0) / 60000),
    utilizationPct,
    circuitBreakerTripped,
    allowedNewItemsToday,
    restIntervalMinutes: settings.restIntervalMinutes || 50,
    dueWritten,
    dueAuditory,
    dueSpell,
    reviewedEventsToday: todayLatencyRow.cnt || 0,
  };
}

export function buildAdaptiveReviewQueue(options?: {
  mode?: "standard" | "exam_refresher" | "transfer_stage2";
  skillFilter?: SkillType | "ALL";
  limit?: number;
  now?: Date;
}): {
  items: QueueReviewItem[];
  circuitBreakerTripped: boolean;
  allowedNewItemsToday: number;
  canUndoLastReview: boolean;
} {
  const now = options?.now || new Date();
  const nowIso = now.toISOString();
  const mode = options?.mode || "standard";
  const skillFilter = options?.skillFilter || "ALL";
  const limit = options?.limit || 30;

  const db = getDb();
  const settings = getSprintSettingsInternal();
  const weights = getActiveFsrsWeights();
  const budgetInfo = computeBudgetAndCircuitBreaker(now);
  const allSenses = getAllLexicalSenseCards(now).filter(
    (s) => !s.isMastered && !s.isLowPriorityJargon
  );

  const candidates: QueueReviewItem[] = [];
  let newAdded = 0;

  // Sort senses by Expected Utility descending so highest-ROI items always come first!
  const sortedSenses = [...allSenses].sort((a, b) => b.utilityScore - a.utilityScore);

  for (const sense of sortedSenses) {
    const skillList: SkillType[] =
      skillFilter !== "ALL"
        ? [skillFilter]
        : sense.track === "ACTIVE_SPELL"
        ? ["written_recognize", "auditory_recognize", "active_spell_produce"]
        : ["written_recognize", "auditory_recognize"];

    for (const skType of skillList) {
      const sk = sense.skills[skType];
      if (!sk || !sk.enabled) continue;

      if (mode === "exam_refresher") {
        // Exam Refresher Pool: daysUntilExam <= 21 & fragile retrievability < 0.88 or slow/error-prone
        if (
          sk.reps > 0 &&
          (sk.retrievability < 0.88 || sk.lapses >= 1 || sk.medianLatencyMs > 4000)
        ) {
          candidates.push({
            sense,
            activeSkill: skType,
            skillState: sk,
            isRefresherOnly: true,
            drillStage: sk.verifiedTransferStage >= 1 ? 2 : 1,
            intervals: previewSkillRatings(
              sk,
              settings.examDate,
              settings.desiredRetention,
              weights,
              now
            ),
            chunks: splitSentenceIntoChunks(sense.contextSentence),
          });
        }
        continue;
      }

      if (mode === "transfer_stage2") {
        // Stage 2/3 Contextual Transfer Gate queue (>= 24h after Stage 1)
        const stage2Ready =
          sk.verifiedTransferStage === 1 &&
          (!sk.stage2ReadyAt || sk.stage2ReadyAt <= nowIso);
        const stage3Ready = sk.verifiedTransferStage === 2;
        if (stage2Ready || stage3Ready) {
          const drillStage = stage2Ready ? 2 : 3;
          candidates.push({
            sense,
            activeSkill: skType,
            skillState: sk,
            isRefresherOnly: false,
            drillStage,
            intervals: previewSkillRatings(
              sk,
              settings.examDate,
              settings.desiredRetention,
              weights,
              now
            ),
            chunks: splitSentenceIntoChunks(
              drillStage === 2 && sense.stage2TransferSentence
                ? sense.stage2TransferSentence
                : sense.contextSentence
            ),
          });
        }
        continue;
      }

      // Standard FSRS Mode with Circuit Breaker throttling
      const isDueReview = sk.reps > 0 && sk.due <= nowIso;
      const isNewUnseen = sk.reps === 0 && sk.due <= nowIso;

      if (isDueReview) {
        const readyForStage2 =
          sk.verifiedTransferStage === 1 &&
          sk.stage2ReadyAt !== null &&
          sk.stage2ReadyAt <= nowIso;
        const drillStage: 1 | 2 | 3 = readyForStage2
          ? 2
          : sk.verifiedTransferStage === 2
          ? 3
          : 1;
        candidates.push({
          sense,
          activeSkill: skType,
          skillState: sk,
          isRefresherOnly: false,
          drillStage,
          intervals: previewSkillRatings(
            sk,
            settings.examDate,
            settings.desiredRetention,
            weights,
            now
          ),
          chunks: splitSentenceIntoChunks(
            drillStage === 2 && sense.stage2TransferSentence
              ? sense.stage2TransferSentence
              : sense.contextSentence
          ),
        });
      } else if (isNewUnseen && newAdded < budgetInfo.allowedNewItemsToday) {
        newAdded++;
        candidates.push({
          sense,
          activeSkill: skType,
          skillState: sk,
          isRefresherOnly: false,
          drillStage: 1,
          intervals: previewSkillRatings(
            sk,
            settings.examDate,
            settings.desiredRetention,
            weights,
            now
          ),
          chunks: splitSentenceIntoChunks(sense.contextSentence),
        });
      }

      if (candidates.length >= limit) break;
    }
    if (candidates.length >= limit) break;
  }

  const lastEvent = db
    .prepare("SELECT id FROM review_events WHERE undone = 0 ORDER BY id DESC LIMIT 1")
    .get();

  return {
    items: candidates.slice(0, limit),
    circuitBreakerTripped: budgetInfo.circuitBreakerTripped,
    allowedNewItemsToday: budgetInfo.allowedNewItemsToday,
    canUndoLastReview: Boolean(lastEvent),
  };
}

// ============================================================================
// SUBMIT SKILL REVIEW & ATOMIC CMD+Z UNDO
// ============================================================================

export function submitSkillReview(params: {
  senseId: number;
  skillType: SkillType;
  rating: 1 | 2 | 3 | 4;
  latencyMs?: number;
  usedHint?: boolean;
  hadSpellingError?: boolean;
  wrongSpellingInput?: string;
  confidenceFlag?: string;
  errorCategory?: ErrorRootCauseCategory;
  drillStage?: 1 | 2 | 3;
  isRefresherOnly?: boolean;
  now?: Date;
}) {
  const db = getDb();
  const now = params.now || new Date();
  const nowIso = now.toISOString();
  const settings = getSprintSettingsInternal();
  const weights = getActiveFsrsWeights();

  const skRow = db
    .prepare("SELECT * FROM skill_memory_states WHERE sense_id = ? AND skill_type = ?")
    .get(params.senseId, params.skillType) as Record<string, unknown> | undefined;

  if (!skRow) {
    throw new Error(`未找到对应的词义技能记忆状态 (senseId=${params.senseId}, skill=${params.skillType})`);
  }

  const prevSnapshot: SkillMemoryState = {
    id: Number(skRow.id),
    senseId: Number(skRow.sense_id),
    skillType: String(skRow.skill_type) as SkillType,
    enabled: Boolean(skRow.enabled),
    fsrsState: Number(skRow.fsrs_state || 0),
    stability: Number(skRow.stability || 0),
    difficulty: Number(skRow.difficulty || 0),
    elapsedDays: Number(skRow.elapsed_days || 0),
    scheduledDays: Number(skRow.scheduled_days || 0),
    learningSteps: Number(skRow.learning_steps || 0),
    due: String(skRow.due || nowIso),
    reps: Number(skRow.reps || 0),
    lapses: Number(skRow.lapses || 0),
    lastReview: skRow.last_review ? String(skRow.last_review) : null,
    medianLatencyMs: Number(skRow.median_latency_ms || 0),
    recentLatencies: parseNumberArray(skRow.recent_latencies_json),
    hintDependencyRate: Number(skRow.hint_dependency_rate || 0),
    hintUses: Number(skRow.hint_uses || 0),
    contextDiversityCount: Number(skRow.context_diversity_count || 1),
    verifiedTransferStage: Number(skRow.verified_transfer_stage || 0) as TransferStage,
    stage2ReadyAt: skRow.stage2_ready_at ? String(skRow.stage2_ready_at) : null,
    retrievability: 0,
  };

  const nextFsrs = scheduleSkillReview({
    skillState: prevSnapshot,
    rating: params.rating,
    hadSpellingError: params.hadSpellingError,
    usedHint: params.usedHint,
    latencyMs: params.latencyMs,
    isRefresherOnly: params.isRefresherOnly,
    desiredRetention: settings.desiredRetention,
    customWeights: weights,
    now,
  });

  // Pillar 5.1: 3-Stage Contextual Transfer Progression Gate!
  // A word CANNOT reach verifiedTransferStage >= 2 ("已真掌握") on Stage 1 alone;
  // Stage 1 clean pass unlocks Stage 2 scheduled >= 24h later!
  const drillStage = params.drillStage || 1;
  const passedUnassisted =
    nextFsrs.effectiveRating >= 3 && !params.usedHint && !params.hadSpellingError;

  let nextTransferStage = prevSnapshot.verifiedTransferStage;
  let nextStage2ReadyAt = prevSnapshot.stage2ReadyAt;
  let nextContextDiversity = prevSnapshot.contextDiversityCount;

  if (nextFsrs.effectiveRating === 1) {
    // Drop back 1 stage on failure
    nextTransferStage = Math.max(0, prevSnapshot.verifiedTransferStage - 1) as TransferStage;
  } else if (passedUnassisted) {
    if (drillStage === 1 && prevSnapshot.verifiedTransferStage === 0) {
      nextTransferStage = 1;
      // Schedule Stage B delayed heterogeneous transfer >= 24h later!
      nextStage2ReadyAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
    } else if (
      drillStage === 2 &&
      prevSnapshot.verifiedTransferStage >= 1 &&
      (!prevSnapshot.stage2ReadyAt || prevSnapshot.stage2ReadyAt <= nowIso)
    ) {
      nextTransferStage = 2;
      nextContextDiversity = Math.max(2, prevSnapshot.contextDiversityCount + 1);
    } else if (drillStage === 3 && prevSnapshot.verifiedTransferStage >= 2) {
      nextTransferStage = 3;
      nextContextDiversity = Math.max(3, prevSnapshot.contextDiversityCount + 1);
    }
  }

  const newSnapshot = {
    ...prevSnapshot,
    fsrsState: nextFsrs.fsrsState,
    stability: nextFsrs.stability,
    difficulty: nextFsrs.difficulty,
    elapsedDays: nextFsrs.elapsedDays,
    scheduledDays: nextFsrs.scheduledDays,
    learningSteps: nextFsrs.learningSteps,
    due: nextFsrs.due,
    reps: nextFsrs.reps,
    lapses: nextFsrs.lapses,
    lastReview: nextFsrs.lastReview,
    medianLatencyMs: nextFsrs.medianLatencyMs,
    recentLatencies: nextFsrs.recentLatencies,
    hintUses: nextFsrs.hintUses,
    hintDependencyRate: nextFsrs.hintDependencyRate,
    contextDiversityCount: nextContextDiversity,
    verifiedTransferStage: nextTransferStage,
    stage2ReadyAt: nextStage2ReadyAt,
  };

  let eventId = 0;

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE skill_memory_states SET
        fsrs_state = ?, stability = ?, difficulty = ?,
        elapsed_days = ?, scheduled_days = ?, learning_steps = ?,
        due = ?, reps = ?, lapses = ?, last_review = ?,
        median_latency_ms = ?, recent_latencies_json = ?,
        hint_uses = ?, hint_dependency_rate = ?,
        context_diversity_count = ?, verified_transfer_stage = ?, stage2_ready_at = ?
      WHERE id = ?`
    ).run(
      newSnapshot.fsrsState,
      newSnapshot.stability,
      newSnapshot.difficulty,
      newSnapshot.elapsedDays,
      newSnapshot.scheduledDays,
      newSnapshot.learningSteps,
      newSnapshot.due,
      newSnapshot.reps,
      newSnapshot.lapses,
      newSnapshot.lastReview,
      newSnapshot.medianLatencyMs,
      JSON.stringify(newSnapshot.recentLatencies),
      newSnapshot.hintUses,
      newSnapshot.hintDependencyRate,
      newSnapshot.contextDiversityCount,
      newSnapshot.verifiedTransferStage,
      newSnapshot.stage2ReadyAt,
      prevSnapshot.id
    );

    const evRes = db
      .prepare(
        `INSERT INTO review_events (
          sense_id, skill_type, rating, latency_ms, used_hint, confidence_flag,
          error_category, drill_stage, is_refresher_only,
          prev_state_snapshot_json, new_state_snapshot_json, undone, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        params.senseId,
        params.skillType,
        nextFsrs.effectiveRating,
        Math.round(params.latencyMs || 2000),
        params.usedHint ? 1 : 0,
        params.confidenceFlag || "normal",
        params.errorCategory || null,
        drillStage,
        params.isRefresherOnly ? 1 : 0,
        JSON.stringify(prevSnapshot),
        JSON.stringify(newSnapshot),
        nowIso
      );
    eventId = Number(evRes.lastInsertRowid);

    // Sync legacy `cards` row if linked
    const senseRow = db
      .prepare("SELECT legacy_card_id, surface_form FROM lexical_senses WHERE id = ?")
      .get(params.senseId) as { legacy_card_id: number | null; surface_form: string } | undefined;

    if (senseRow?.legacy_card_id && params.skillType !== "auditory_recognize") {
      db.prepare(
        `UPDATE cards SET
          due = ?, stability = ?, difficulty = ?, elapsed_days = ?, scheduled_days = ?,
          learning_steps = ?, reps = ?, lapses = ?, state = ?, last_review = ?
        WHERE id = ?`
      ).run(
        newSnapshot.due,
        newSnapshot.stability,
        newSnapshot.difficulty,
        newSnapshot.elapsedDays,
        newSnapshot.scheduledDays,
        newSnapshot.learningSteps,
        newSnapshot.reps,
        newSnapshot.lapses,
        newSnapshot.fsrsState,
        newSnapshot.lastReview,
        senseRow.legacy_card_id
      );
    }

    if (params.hadSpellingError && params.wrongSpellingInput && senseRow) {
      db.prepare(
        "INSERT INTO spelling_errors (card_id, expected_word, wrong_input, created_at) VALUES (?, ?, ?, ?)"
      ).run(
        senseRow.legacy_card_id || params.senseId,
        senseRow.surface_form,
        params.wrongSpellingInput.trim(),
        nowIso
      );
    }
  });

  tx();

  return {
    eventId,
    updatedSkillState: newSnapshot,
    effectiveRating: nextFsrs.effectiveRating,
  };
}

/**
 * Pillar 1.3: Atomic 1-Key Undo (Cmd+Z / Ctrl+Z)
 */
export function undoLastReviewEvent(): {
  undoneEventId: number;
  senseId: number;
  skillType: SkillType;
  restoredState: SkillMemoryState;
} | null {
  const db = getDb();
  const lastEv = db
    .prepare(
      "SELECT * FROM review_events WHERE undone = 0 AND prev_state_snapshot_json != '{}' ORDER BY id DESC LIMIT 1"
    )
    .get() as Record<string, unknown> | undefined;

  if (!lastEv) return null;

  const prevSnapshot = JSON.parse(
    String(lastEv.prev_state_snapshot_json)
  ) as SkillMemoryState;

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE skill_memory_states SET
        fsrs_state = ?, stability = ?, difficulty = ?,
        elapsed_days = ?, scheduled_days = ?, learning_steps = ?,
        due = ?, reps = ?, lapses = ?, last_review = ?,
        median_latency_ms = ?, recent_latencies_json = ?,
        hint_uses = ?, hint_dependency_rate = ?,
        context_diversity_count = ?, verified_transfer_stage = ?, stage2_ready_at = ?
      WHERE id = ?`
    ).run(
      prevSnapshot.fsrsState,
      prevSnapshot.stability,
      prevSnapshot.difficulty,
      prevSnapshot.elapsedDays,
      prevSnapshot.scheduledDays,
      prevSnapshot.learningSteps,
      prevSnapshot.due,
      prevSnapshot.reps,
      prevSnapshot.lapses,
      prevSnapshot.lastReview,
      prevSnapshot.medianLatencyMs,
      JSON.stringify(prevSnapshot.recentLatencies || []),
      prevSnapshot.hintUses,
      prevSnapshot.hintDependencyRate,
      prevSnapshot.contextDiversityCount,
      prevSnapshot.verifiedTransferStage,
      prevSnapshot.stage2ReadyAt,
      prevSnapshot.id
    );

    db.prepare("UPDATE review_events SET undone = 1 WHERE id = ?").run(Number(lastEv.id));

    const senseRow = db
      .prepare("SELECT legacy_card_id FROM lexical_senses WHERE id = ?")
      .get(prevSnapshot.senseId) as { legacy_card_id: number | null } | undefined;
    if (senseRow?.legacy_card_id) {
      db.prepare(
        `UPDATE cards SET
          due = ?, stability = ?, difficulty = ?, elapsed_days = ?, scheduled_days = ?,
          learning_steps = ?, reps = ?, lapses = ?, state = ?, last_review = ?
        WHERE id = ?`
      ).run(
        prevSnapshot.due,
        prevSnapshot.stability,
        prevSnapshot.difficulty,
        prevSnapshot.elapsedDays,
        prevSnapshot.scheduledDays,
        prevSnapshot.learningSteps,
        prevSnapshot.reps,
        prevSnapshot.lapses,
        prevSnapshot.fsrsState,
        prevSnapshot.lastReview,
        senseRow.legacy_card_id
      );
    }
  });

  tx();

  return {
    undoneEventId: Number(lastEv.id),
    senseId: prevSnapshot.senseId,
    skillType: prevSnapshot.skillType,
    restoredState: prevSnapshot,
  };
}

// ============================================================================
// UPSERT NEW SENSE CARD FROM PASSAGE JUICER / WEBHOOK / AI COACH
// ============================================================================

export interface UpsertCardInput {
  lemma: string;
  surfaceForm: string;
  pos?: string;
  itemType?: LexemeItemType;
  ipa?: string;
  contextSentence: string;
  sentenceTranslationZh?: string;
  contextualMeaningZh: string;
  ieltsSynonyms?: string[];
  track: TrackType;
  sourceTag?: string;
  wordRoot?: string;
  homophones?: string[];
  confusables?: string[];
  nuanceNote?: string;
  mnemonicNote?: string;
  isPolysemyTrap?: boolean;
  frequencyBand?: string;
}

export function insertOrUpdateCard(input: UpsertCardInput): {
  card: LexicalSenseCard;
  created: boolean;
} {
  const db = getDb();
  const { lemma: winkLemma, pos: winkPos } = lemmatizeWithWink(
    input.lemma || input.surfaceForm
  );
  const cleanLemma = (input.lemma || winkLemma || input.surfaceForm).trim().toLowerCase();
  const pos = input.pos || winkPos || "NOUN";
  const concise = input.contextualMeaningZh.trim();

  // Sense-level deduplication: same (lemma, pos, concise_meaning_zh) or same context_sentence
  const existing = db
    .prepare(
      `SELECT s.id FROM lexical_senses s
       JOIN lexemes l ON l.id = s.lexeme_id
       WHERE l.lemma = ? AND s.pos = ? AND (s.concise_meaning_zh = ? OR s.context_sentence = ?)
       LIMIT 1`
    )
    .get(cleanLemma, pos, concise, input.contextSentence.trim()) as
    | { id: number }
    | undefined;

  if (existing) {
    db.prepare(
      `UPDATE lexical_senses SET
        surface_form = ?,
        concise_meaning_zh = ?,
        sentence_translation_zh = COALESCE(NULLIF(?, ''), sentence_translation_zh),
        ielts_synonyms_json = ?,
        primary_track = ?,
        context_diversity_count_note = NULL
      WHERE id = ?`
    ); // keep safe SQL below
    db.prepare(
      `UPDATE lexical_senses SET
        surface_form = ?,
        concise_meaning_zh = ?,
        sentence_translation_zh = COALESCE(NULLIF(?, ''), sentence_translation_zh),
        ielts_synonyms_json = ?,
        primary_track = ?
      WHERE id = ?`
    ).run(
      input.surfaceForm.trim(),
      concise,
      input.sentenceTranslationZh || "",
      JSON.stringify(input.ieltsSynonyms || []),
      input.track,
      existing.id
    );

    // Enable active_spell_produce if track upgraded to ACTIVE_SPELL
    if (input.track === "ACTIVE_SPELL") {
      db.prepare(
        "UPDATE skill_memory_states SET enabled = 1 WHERE sense_id = ? AND skill_type = 'active_spell_produce'"
      ).run(existing.id);
    }

    const hydrated = getAllLexicalSenseCards().find((c) => c.id === existing.id)!;
    return { card: hydrated, created: false };
  }

  // Check if another sense for same lemma already exists -> mark both as polysemy traps!
  const otherSenseForLemma = db
    .prepare(
      `SELECT s.id FROM lexical_senses s
       JOIN lexemes l ON l.id = s.lexeme_id
       WHERE l.lemma = ? LIMIT 1`
    )
    .get(cleanLemma) as { id: number } | undefined;

  const isPolysemy = Boolean(input.isPolysemyTrap || otherSenseForLemma);
  if (otherSenseForLemma) {
    db.prepare("UPDATE lexical_senses SET is_polysemy_trap = 1 WHERE id = ?").run(
      otherSenseForLemma.id
    );
  }

  const stage2 = buildDeterministicStage2Transfer(
    cleanLemma,
    pos,
    concise,
    input.contextSentence.trim()
  );

  const senseId = insertSenseDigitalTwinInternal(db, {
    lemma: cleanLemma,
    surfaceForm: input.surfaceForm.trim(),
    pos,
    senseKey: `${cleanLemma}.${pos.toLowerCase()}.${Date.now().toString(36)}`,
    itemType: input.itemType || (cleanLemma.includes(" ") ? "phrasal_verb" : "word"),
    ipa: input.ipa || "",
    conciseMeaningZh: concise,
    contextSentence: input.contextSentence.trim(),
    sentenceTranslationZh: input.sentenceTranslationZh || "",
    stage2TransferSentence: stage2.sentence,
    stage2TransferTranslationZh: stage2.translationZh,
    stage2DomainTag: stage2.domainTag,
    stage3QuestionStem: stage2.qStem,
    stage3PassageSnippet: input.contextSentence.trim(),
    stage3ExpectedLabel: stage2.expected,
    stage3ExplanationZh: stage2.explanationZh,
    ieltsSynonyms: input.ieltsSynonyms || [],
    nuanceNote: input.nuanceNote || "",
    wordRoot: input.wordRoot || "",
    homophones: input.homophones || [],
    confusables: input.confusables || [],
    track: input.track,
    sourceTag: input.sourceTag || "剑雅真题采词",
    frequencyBand:
      input.frequencyBand ||
      (input.track === "ACTIVE_SPELL" ? "IELTS-179" : "NAWL-Academic"),
    isPolysemyTrap: isPolysemy,
    isLowPriorityJargon: false,
  });

  const hydrated = getAllLexicalSenseCards().find((c) => c.id === senseId)!;
  return { card: hydrated, created: true };
}

// ============================================================================
// BKT GRAMMAR GRAPH & VOCAB-VS-GRAMMAR ATTRIBUTION GATE
// ============================================================================

export function getGrammarSkills(): GrammarSkillNode[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM grammar_skills ORDER BY id ASC")
    .all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    nameZh: String(r.name_zh),
    categoryZh: String(r.category_zh),
    descriptionZh: String(r.description_zh),
    prerequisites: parseJsonArray(r.prerequisites_json),
    pKnown: Number(r.p_known),
    pLearn: Number(r.p_learn),
    pGuess: Number(r.p_guess),
    pSlip: Number(r.p_slip),
    evidenceCount: Number(r.evidence_count),
    lastUpdatedAt: String(r.last_updated_at),
  }));
}

export function recordGrammarSkillEvidence(params: {
  skillIds: string[];
  isCorrect: boolean;
  knownVocabCoverage?: number; // Gate: if < 0.80 and !isCorrect, do NOT penalize grammar mastery!
}): {
  updatedSkills: GrammarSkillNode[];
  gatedByVocabGap: boolean;
} {
  const coverage = params.knownVocabCoverage ?? 1.0;
  if (!params.isCorrect && coverage < 0.8) {
    return {
      updatedSkills: getGrammarSkills().filter((g) => params.skillIds.includes(g.id)),
      gatedByVocabGap: true,
    };
  }

  const db = getDb();
  const nowIso = new Date().toISOString();
  const tx = db.transaction(() => {
    for (const id of params.skillIds) {
      const row = db
        .prepare("SELECT * FROM grammar_skills WHERE id = ?")
        .get(id) as Record<string, unknown> | undefined;
      if (!row) continue;

      const nextPKnown = computeBktPosterior(
        {
          pKnown: Number(row.p_known),
          pLearn: Number(row.p_learn),
          pGuess: Number(row.p_guess),
          pSlip: Number(row.p_slip),
        },
        params.isCorrect
      );

      db.prepare(
        "UPDATE grammar_skills SET p_known = ?, evidence_count = evidence_count + 1, last_updated_at = ? WHERE id = ?"
      ).run(nextPKnown, nowIso, id);
    }
  });
  tx();

  return {
    updatedSkills: getGrammarSkills().filter((g) => params.skillIds.includes(g.id)),
    gatedByVocabGap: false,
  };
}

// ============================================================================
// MINIMALIST "NEXT BEST ACTION" HOME COMMAND ENGINE (PILLAR 6.4)
// ============================================================================

export function getHomeCommandPayload(now: Date = new Date()): HomeCommandPayload {
  const db = getDb();
  const settings = getSprintSettingsInternal();
  const nowIso = now.toISOString();
  const daysRemaining = computeDaysUntilExam(settings.examDate, now);
  const budget = computeBudgetAndCircuitBreaker(now);
  const senses = getAllLexicalSenseCards(now);
  const grammar = getGrammarSkills();

  const stage2PendingCount = senses.filter((s) => {
    const sk = s.skills.written_recognize;
    return (
      !s.isMastered &&
      sk &&
      ((sk.verifiedTransferStage === 1 && (!sk.stage2ReadyAt || sk.stage2ReadyAt <= nowIso)) ||
        sk.verifiedTransferStage === 2)
    );
  }).length;

  const examRefresherCount =
    daysRemaining <= 21
      ? senses.filter((s) => {
          const sk = s.skills.written_recognize;
          return sk && sk.reps > 0 && (sk.retrievability < 0.88 || sk.lapses >= 1);
        }).length
      : 0;

  const dueTotalCount = budget.dueWritten + budget.dueAuditory + budget.dueSpell;
  const weakestGrammar = [...grammar].sort((a, b) => a.pKnown - b.pKnown)[0];
  const unlearnedGlue = senses.filter(
    (s) => s.frequencyBand === "Glue-Function" && (s.skills.written_recognize?.reps ?? 0) === 0
  ).length;

  const diagDone = db
    .prepare("SELECT id FROM diagnostic_sessions WHERE completed = 1 LIMIT 1")
    .get();

  let nextBestAction: NextBestActionRecommendation;

  if (budget.circuitBreakerTripped || dueTotalCount >= 12) {
    nextBestAction = {
      actionId: "review_due",
      titleZh: `立即消化最高效用待复习队列（共 ${dueTotalCount} 项到期）`,
      durationMinutes: 15,
      whySelectedZh: budget.circuitBreakerTripped
        ? `防崩盘熔断器已触发（到期负荷占今日预算 ${budget.utilizationPct}%）：已自动将今日新词配额压至 0，优先保住高价值核心词记忆留存。`
        : "到期记忆曲线处于临界遗忘点，此时用 15 分钟快速过筛性价比最高。",
      expectedGainZh: "巩固核心阅读同义词秒认速度 (≤3.5s) 与听力必拼零失误率",
      targetTab: "review",
      ctaTextZh: "Enter · 一键启动高优复习舱",
      secondaryParam: "standard",
    };
  } else if (stage2PendingCount > 0) {
    nextBestAction = {
      actionId: "transfer_stage2",
      titleZh: `完成 ${stage2PendingCount} 个词义的「跨学科异构新句迁移验收」`,
      durationMinutes: 12,
      whySelectedZh:
        "这些词已在原句认出，但尚未在陌生话题句子中验证真迁移能力（严防“背了原句换篇真题又不认识”）。",
      expectedGainZh: "解锁 Stage 2/3 真掌握认证，直接转化为剑雅生篇阅读理解分",
      targetTab: "review",
      ctaTextZh: "Enter · 进入异构语境迁移验收",
      secondaryParam: "transfer_stage2",
    };
  } else if (daysRemaining <= 21 && examRefresherCount >= 5) {
    nextBestAction = {
      actionId: "exam_refresher",
      titleZh: `考前靶向冲刺池快刷（${examRefresherCount} 个易忘脆弱点）`,
      durationMinutes: 15,
      whySelectedZh: `距考试仅剩 ${daysRemaining} 天：已为您隔离提取提取度 <88% 的高频考点词，独立加练不污染长期 FSRS 间隔。`,
      expectedGainZh: "考前消除高价值盲点与慢速卡壳词",
      targetTab: "review",
      ctaTextZh: "Enter · 启动考前靶向冲刺池",
      secondaryParam: "exam_refresher",
    };
  } else if (unlearnedGlue > 0) {
    nextBestAction = {
      actionId: "gap_foundation",
      titleZh: `攻克 ${unlearnedGlue} 个「连不成句元凶：逻辑胶水词与熟词僻义」`,
      durationMinutes: 15,
      whySelectedZh:
        "55% 词汇起步期最致命的不是学科大词，而是 albeit / provided that / stem from / address(解决) 导致整句方向读反。",
      expectedGainZh: "打通长难句前后半句逻辑流向，单分钟提分收益最高",
      targetTab: "gap",
      ctaTextZh: "Enter · 扫除逻辑胶水词缺口",
    };
  } else if (weakestGrammar && weakestGrammar.pKnown < 0.55) {
    nextBestAction = {
      actionId: "syntax_bkt_drill",
      titleZh: `主攻语法短板：${weakestGrammar.nameZh}`,
      durationMinutes: 15,
      whySelectedZh: `BKT 语法追踪显示该节点掌握概率仅 ${Math.round(
        weakestGrammar.pKnown * 100
      )}%，是造成“词都认识但连不成句”的首要结构卡点。`,
      expectedGainZh: "训练主动点选主句谓语与剥离后置分词修饰，3 秒抓准句子脊梁",
      targetTab: "xray",
      ctaTextZh: "Enter · 进入主动谓语预测特训",
    };
  } else if (!diagDone) {
    nextBestAction = {
      actionId: "baseline_diagnostic",
      titleZh: "完成 10 分钟分层自适应摸底雷达（支持随时暂停）",
      durationMinutes: 10,
      whySelectedZh: "抽样评估阅读词频带、长难句主干定位与英澳盲听辨音，建立诚实的置信区间画像。",
      expectedGainZh: "校准个人 i+1 选句难度与每日优先队列权重",
      targetTab: "diagnostic",
      ctaTextZh: "Enter · 开启 10 分钟摸底雷达",
    };
  } else {
    nextBestAction = {
      actionId: "review_due",
      titleZh: "新学 15 分钟高价值 IELTS 核心同义词与听写词",
      durationMinutes: 15,
      whySelectedZh: `今日复习负荷健康（仅占预算 ${budget.utilizationPct}%），系统已按预期效用公式筛出最高性价比词义。`,
      expectedGainZh: "稳步推升剑雅阅读文本覆盖率向 95% 顺畅线迈进",
      targetTab: "review",
      ctaTextZh: "Enter · 开始今日高优学习队列",
      secondaryParam: "standard",
    };
  }

  // Top 3 Active Bottlenecks
  const topBottlenecks: HomeCommandPayload["topBottlenecks"] = [];
  if (weakestGrammar) {
    topBottlenecks.push({
      kind: "GRAMMAR",
      titleZh: weakestGrammar.nameZh,
      metricZh: `BKT 掌握度 ${Math.round(weakestGrammar.pKnown * 100)}%`,
      actionTab: "xray",
    });
  }
  const polysemyUnmastered = senses.filter(
    (s) => s.isPolysemyTrap && (s.skills.written_recognize?.verifiedTransferStage ?? 0) < 2
  ).length;
  topBottlenecks.push({
    kind: "VOCAB_GAP",
    titleZh: "一词多义高频坑词 & 逻辑功能词",
    metricZh: `${polysemyUnmastered + unlearnedGlue} 项待迁移通关`,
    actionTab: "gap",
  });

  const topErr = db
    .prepare(
      "SELECT root_cause_category, COUNT(*) as cnt FROM error_diagnoses GROUP BY root_cause_category ORDER BY cnt DESC LIMIT 1"
    )
    .get() as { root_cause_category: string; cnt: number } | undefined;

  if (topErr) {
    topBottlenecks.push({
      kind: "ERROR_ROOT",
      titleZh: `高频丢分根因：${topErr.root_cause_category}`,
      metricZh: `累计触发 ${topErr.cnt} 次`,
      actionTab: "coaches",
    });
  } else {
    const slowCount = senses.filter(
      (s) => (s.skills.written_recognize?.medianLatencyMs || 0) > 4000
    ).length;
    topBottlenecks.push({
      kind: "LATENCY",
      titleZh: "阅读认词超时 (>4.0秒慢反应词)",
      metricZh: `${slowCount} 个词需提速`,
      actionTab: "review",
    });
  }

  const verifiedStage2Count = senses.filter(
    (s) => (s.skills.written_recognize?.verifiedTransferStage ?? 0) >= 2
  ).length;
  const verifiedStage3Count = senses.filter(
    (s) => (s.skills.written_recognize?.verifiedTransferStage ?? 0) >= 3
  ).length;
  const stage1Count = senses.filter(
    (s) => (s.skills.written_recognize?.verifiedTransferStage ?? 0) >= 1
  ).length;

  const baseCov = 55.0 + Math.min(37.0, verifiedStage2Count * 0.16 + stage1Count * 0.06);
  const lowPct = Number(Math.max(52.0, baseCov - 3.2).toFixed(1));
  const highPct = Number(Math.min(97.5, baseCov + 3.2).toFixed(1));

  const lastEv = db
    .prepare("SELECT id FROM review_events WHERE undone = 0 ORDER BY id DESC LIMIT 1")
    .get();

  return {
    examDate: settings.examDate,
    daysRemaining,
    nextBestAction,
    budget: {
      dailyBudgetMinutes: budget.dailyBudgetMinutes,
      predictedDueMinutes: budget.predictedDueMinutes,
      completedMinutesToday: budget.completedMinutesToday,
      utilizationPct: budget.utilizationPct,
      circuitBreakerTripped: budget.circuitBreakerTripped,
      allowedNewItemsToday: budget.allowedNewItemsToday,
      restIntervalMinutes: budget.restIntervalMinutes,
    },
    queues: {
      dueWrittenCount: budget.dueWritten,
      dueAuditoryCount: budget.dueAuditory,
      dueSpellCount: budget.dueSpell,
      dueTotalCount,
      stage2PendingCount,
      examRefresherCount,
      reviewedEventsToday: budget.reviewedEventsToday,
      canUndoLastReview: Boolean(lastEv),
    },
    topBottlenecks,
    coverageSummary: {
      estimatedReadingCoverageLowPct: lowPct,
      estimatedReadingCoverageHighPct: highPct,
      verifiedStage2Count,
      verifiedStage3Count,
      totalSenses: senses.filter((s) => !s.isLowPriorityJargon).length,
    },
  };
}

// ============================================================================
// EXPERT TELEMETRY, CALIBRATION, ANKI EXPORT & BACKUP
// ============================================================================

export function triggerFsrsCalibration() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT prev_state_snapshot_json, rating
       FROM review_events
       WHERE undone = 0 AND prev_state_snapshot_json != '{}'`
    )
    .all() as { prev_state_snapshot_json: string; rating: number }[];

  const parsedEvents = rows
    .map((r) => {
      try {
        const snap = JSON.parse(r.prev_state_snapshot_json) as SkillMemoryState;
        return {
          elapsedDays: Math.max(0.1, snap.elapsedDays || 0.5),
          prevStability: Math.max(0.2, snap.stability || 1.2),
          recalled: r.rating >= 2,
        };
      } catch {
        return null;
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const evalRes = evaluateAndCalibrateFsrs(parsedEvents);

  if (evalRes.unlocked && evalRes.improved) {
    const nowIso = new Date().toISOString();
    const tx = db.transaction(() => {
      db.prepare("UPDATE model_param_versions SET is_active = 0").run();
      db.prepare(
        `INSERT INTO model_param_versions (
          version_tag, weights_json, val_log_loss, default_log_loss, event_count, is_active, created_at
        ) VALUES (?, ?, ?, ?, ?, 1, ?)`
      ).run(
        `v-cal-${Date.now().toString(36)}`,
        JSON.stringify(evalRes.calibratedWeights),
        evalRes.calibratedLogLoss,
        evalRes.defaultLogLoss,
        evalRes.eventCount,
        nowIso
      );
    });
    tx();
  }

  return evalRes;
}

export function rollbackFsrsParamsToDefault() {
  const db = getDb();
  const tx = db.transaction(() => {
    db.prepare("UPDATE model_param_versions SET is_active = 0").run();
    db.prepare(
      "UPDATE model_param_versions SET is_active = 1 WHERE version_tag = 'v0-default'"
    ).run();
  });
  tx();
}

export function recordErrorDiagnosis(params: {
  sourceModule: string;
  questionOrSentence: string;
  userAnswer?: string;
  expectedAnswer?: string;
  rootCauseCategory: ErrorRootCauseCategory;
  evidenceNoteZh: string;
  remediationDrills?: string[];
}) {
  const db = getDb();
  db.prepare(
    `INSERT INTO error_diagnoses (
      source_module, question_or_sentence, user_answer, expected_answer,
      root_cause_category, evidence_note_zh, remediation_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.sourceModule,
    params.questionOrSentence,
    params.userAnswer || "",
    params.expectedAnswer || "",
    params.rootCauseCategory,
    params.evidenceNoteZh,
    JSON.stringify(params.remediationDrills || []),
    new Date().toISOString()
  );
}

export function getDashboardData(): DashboardPayload {
  const db = getDb();
  const home = getHomeCommandPayload();
  const todayPrefix = new Date().toISOString().slice(0, 10);

  const completedRows = db
    .prepare("SELECT block_id, completed FROM daily_schedule WHERE date_key = ?")
    .all(todayPrefix) as { block_id: string; completed: number }[];
  const completedMap = new Map(completedRows.map((r) => [r.block_id, Boolean(r.completed)]));

  const blacklistRows = db
    .prepare(
      `SELECT
        se.card_id as cardId,
        se.expected_word as lemma,
        se.expected_word as surfaceForm,
        COALESCE((SELECT concise_meaning_zh FROM lexical_senses WHERE id = se.card_id OR legacy_card_id = se.card_id LIMIT 1), '重点必拼词') as contextualMeaningZh,
        COUNT(se.id) as errorCount,
        MAX(se.created_at) as lastErrorAt,
        (SELECT se2.wrong_input FROM spelling_errors se2 WHERE se2.expected_word = se.expected_word ORDER BY se2.id DESC LIMIT 1) as lastWrongInput
      FROM spelling_errors se
      GROUP BY se.expected_word
      ORDER BY errorCount DESC, lastErrorAt DESC
      LIMIT 12`
    )
    .all() as SpellingErrorStat[];

  const senses = getAllLexicalSenseCards().filter((s) => !s.isLowPriorityJargon);
  const recognizeCount = senses.filter((s) => s.track === "RECOGNIZE_ONLY").length;
  const activeSpellCount = senses.filter((s) => s.track === "ACTIVE_SPELL").length;
  const reviewedCards = senses.filter((s) => (s.skills.written_recognize?.reps ?? 0) > 0).length;

  return {
    examDate: home.examDate,
    daysRemaining: home.daysRemaining,
    sprintCompressionFactor: 1.0,
    lexicalCoverage: {
      baselinePct: 55.0,
      icebreakTargetPct: 78.0,
      lauferTargetPct: 95.0,
      currentEstimatedPct: Number(
        (
          (home.coverageSummary.estimatedReadingCoverageLowPct +
            home.coverageSummary.estimatedReadingCoverageHighPct) /
          2
        ).toFixed(1)
      ),
      totalCards: senses.length,
      recognizeCount,
      activeSpellCount,
      reviewedCards,
      matureCards: home.coverageSummary.verifiedStage2Count,
      masteredShieldedCount: getAllLexicalSenseCards().filter((s) => s.isMastered).length,
    },
    queues: {
      dueNowTotal: home.queues.dueTotalCount,
      dueRecognize: home.queues.dueWrittenCount + home.queues.dueAuditoryCount,
      dueActiveSpell: home.queues.dueSpellCount,
      newUnseenCount: senses.length - reviewedCards,
      reviewedTodayCount: home.queues.reviewedEventsToday,
      morningQueueCount: Math.ceil(home.queues.dueTotalCount * 0.6),
      nightQueueCount: Math.floor(home.queues.dueTotalCount * 0.4),
    },
    dailySchedule: DEFAULT_DAILY_BLOCKS.map((b) => ({
      ...b,
      completed: completedMap.get(b.id) ?? false,
    })),
    spellingBlacklist: blacklistRows,
  };
}

export function toggleDailyScheduleBlock(
  dateKey: string,
  blockId: string,
  completed: boolean
) {
  const db = getDb();
  db.prepare(
    `INSERT INTO daily_schedule (date_key, block_id, completed)
     VALUES (?, ?, ?)
     ON CONFLICT(date_key, block_id) DO UPDATE SET completed = excluded.completed`
  ).run(dateKey, blockId, completed ? 1 : 0);
}

export function generateAnkiTsv(): string {
  const senses = getAllLexicalSenseCards().filter(
    (s) => !s.isMastered && !s.isLowPriorityJargon
  );
  const escapeTsv = (s: string) => s.replace(/[\t\r\n]+/g, " ").trim();

  const lines: string[] = [
    "#separator:tab",
    "#html:true",
    "#columns:ClozeSentence\tTargetSpelling\tContextualMeaningZh\tIPA\tSentenceTranslationZh\tIeltsSynonyms\tStage2TransferSentence\tTrackTag",
  ];

  for (const card of senses) {
    const escapedSurface = card.surfaceForm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`\\b${escapedSurface}\\b`, "i");
    const clozeToken = `{{c1::${card.surfaceForm}::${card.conciseMeaningZh}}}`;
    const clozeSentence = regex.test(card.contextSentence)
      ? card.contextSentence.replace(regex, clozeToken)
      : `${card.contextSentence} (${clozeToken})`;

    lines.push(
      [
        escapeTsv(clozeSentence),
        escapeTsv(card.surfaceForm),
        escapeTsv(card.conciseMeaningZh),
        escapeTsv(card.ipa),
        escapeTsv(card.sentenceTranslationZh),
        escapeTsv(card.ieltsSynonyms.join(" === ")),
        escapeTsv(card.stage2TransferSentence),
        escapeTsv(`IELTS-Sniper-V2::${card.track}::${card.pos}`),
      ].join("\t")
    );
  }
  return lines.join("\n");
}

export function exportFullJsonBackup() {
  const db = getDb();
  return {
    exportedAt: new Date().toISOString(),
    app: "IELTS-Sniper",
    version: "2.0.0",
    settings: getSprintSettingsForClient(),
    lexemes: db.prepare("SELECT * FROM lexemes ORDER BY id ASC").all(),
    lexicalSenses: db.prepare("SELECT * FROM lexical_senses ORDER BY id ASC").all(),
    skillMemoryStates: db.prepare("SELECT * FROM skill_memory_states ORDER BY id ASC").all(),
    reviewEvents: db.prepare("SELECT * FROM review_events ORDER BY id ASC").all(),
    grammarSkills: db.prepare("SELECT * FROM grammar_skills ORDER BY id ASC").all(),
    errorDiagnoses: db.prepare("SELECT * FROM error_diagnoses ORDER BY id ASC").all(),
  };
}

export function mapSenseToLegacyVocabCard(s: LexicalSenseCard): VocabCard {
  const sk = s.skills.written_recognize;
  return {
    id: s.id,
    lemma: s.lemma,
    surfaceForm: s.surfaceForm,
    ipa: s.ipa,
    contextSentence: s.contextSentence,
    sentenceTranslationZh: s.sentenceTranslationZh,
    contextualMeaningZh: s.conciseMeaningZh,
    ieltsSynonyms: s.ieltsSynonyms,
    track: s.track,
    sourceTag: s.sourceTag,
    wordRoot: s.wordRoot,
    homophones: s.homophones,
    confusables: s.confusables,
    nuanceNote: s.nuanceNote,
    mnemonicNote: s.mnemonicNote,
    isMastered: s.isMastered,
    due: sk?.due || s.createdAt,
    stability: sk?.stability || 0,
    difficulty: sk?.difficulty || 0,
    elapsedDays: sk?.elapsedDays || 0,
    scheduledDays: sk?.scheduledDays || 0,
    reps: sk?.reps || 0,
    lapses: sk?.lapses || 0,
    state: sk?.fsrsState || 0,
    lastReview: sk?.lastReview || null,
    createdAt: s.createdAt,
  };
}
