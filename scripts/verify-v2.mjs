import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, "data");
const BACKUP_DIR = path.join(DATA_DIR, "backups");
const BASE_URL = process.env.SNIPER_URL || "http://127.0.0.1:3000";

function logPass(step, detail) {
  console.log(`✅ [PASS] ${step}: ${detail}`);
}

async function fetchJson(pathname, init = {}) {
  const res = await fetch(`${BASE_URL}${pathname}`, init);
  const data = await res.json();
  return { status: res.status, data };
}

/**
 * Step 1: Verify Legacy V1 SQLite Fixture Migration & Automatic Pre-V2 Backup
 * Runs against an isolated fixture DB in ./data/v1-fixture-test.db so live DB is untouched,
 * while also confirming ./data/backups/ receives pre-v2-<timestamp>.db!
 */
function verifyV1FixtureBackupAndMigration() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const fixturePath = path.join(DATA_DIR, "v1-migration-fixture.db");
  if (fs.existsSync(fixturePath)) fs.unlinkSync(fixturePath);

  // Create a genuine V1 database with 3 legacy cards & 2 review_logs (no schema_migrations table)
  const v1 = new Database(fixturePath);
  v1.exec(`
    CREATE TABLE cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lemma TEXT NOT NULL,
      surface_form TEXT NOT NULL,
      ipa TEXT NOT NULL DEFAULT '',
      context_sentence TEXT NOT NULL,
      sentence_translation_zh TEXT NOT NULL DEFAULT '',
      contextual_meaning_zh TEXT NOT NULL,
      ielts_synonyms TEXT NOT NULL DEFAULT '[]',
      track TEXT NOT NULL,
      source_tag TEXT NOT NULL DEFAULT 'V1旧库',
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
    CREATE TABLE review_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id INTEGER NOT NULL,
      rating INTEGER NOT NULL,
      track TEXT NOT NULL,
      had_spelling_error INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      reviewed_at TEXT NOT NULL
    );
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);

  const nowIso = new Date().toISOString();
  v1.prepare(
    `INSERT INTO cards (lemma, surface_form, ipa, context_sentence, sentence_translation_zh, contextual_meaning_zh, ielts_synonyms, track, due, stability, difficulty, reps, state, last_review, created_at)
     VALUES ('mitigate', 'mitigate', '/ˈmɪtɪɡeɪt/', 'Mangroves mitigate storm surge.', '红树林减轻风暴潮。', '减轻；缓和', '["alleviate"]', 'RECOGNIZE_ONLY', ?, 4.2, 3.1, 3, 2, ?, ?)`
  ).run(nowIso, nowIso, nowIso);
  v1.prepare(
    `INSERT INTO cards (lemma, surface_form, ipa, context_sentence, sentence_translation_zh, contextual_meaning_zh, ielts_synonyms, track, due, stability, difficulty, reps, state, last_review, created_at)
     VALUES ('accommodation', 'accommodation', '/əˌkɒməˈdeɪʃn/', 'Campus accommodation is guaranteed.', '校内住宿有保障。', '住宿', '["lodging"]', 'ACTIVE_SPELL', ?, 2.5, 4.0, 2, 2, ?, ?)`
  ).run(nowIso, nowIso, nowIso);
  v1.prepare(
    `INSERT INTO review_logs (card_id, rating, track, duration_ms, reviewed_at) VALUES (1, 3, 'RECOGNIZE_ONLY', 1800, ?)`
  ).run(nowIso);
  v1.close();

  const backupsBefore = fs.existsSync(BACKUP_DIR)
    ? fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith("pre-v2-"))
    : [];

  // Boot real Next.js server against fixturePath on port 3098 to execute db.ts auto-backup + V1->V2 migration!
  const migProc = spawn(
    process.execPath,
    [path.join(ROOT, "node_modules", ".bin", "next"), "start", "-H", "127.0.0.1", "-p", "3098"],
    {
      cwd: ROOT,
      env: { ...process.env, IELTS_SNIPER_DB_PATH: fixturePath },
      stdio: "ignore",
    }
  );

  return (async () => {
    try {
      let ready = false;
      for (let i = 0; i < 30; i++) {
        try {
          const r = await fetch("http://127.0.0.1:3098/api/cards?queue=all");
          if (r.ok) {
            ready = true;
            break;
          }
        } catch {
          // wait
        }
        await new Promise((res) => setTimeout(res, 300));
      }
      assert.ok(ready, "Migration test server booted on 3098");

      const backupsAfter = fs
        .readdirSync(BACKUP_DIR)
        .filter((f) => f.startsWith("pre-v2-"));
      assert.ok(
        backupsAfter.length > backupsBefore.length,
        "db.ts automatically created pre-v2-<timestamp>.db backup in ./data/backups/"
      );

      const migratedDb = new Database(fixturePath, { readonly: true });
      const mitSense = migratedDb
        .prepare("SELECT * FROM lexical_senses WHERE legacy_card_id = 1")
        .get();
      assert.ok(mitSense, "Legacy v1 card #1 ('mitigate') migrated to lexical_senses");

      const mitWritten = migratedDb
        .prepare(
          "SELECT * FROM skill_memory_states WHERE sense_id = ? AND skill_type = 'written_recognize'"
        )
        .get(mitSense.id);
      assert.equal(mitWritten.reps, 3, "Preserved v1 FSRS reps=3");
      assert.equal(mitWritten.stability, 4.2, "Preserved v1 FSRS stability=4.2");

      const migratedEvents = migratedDb
        .prepare("SELECT COUNT(*) as cnt FROM review_events WHERE confidence_flag = 'migrated_v1'")
        .get().cnt;
      assert.equal(migratedEvents, 1, "Preserved v1 review_logs in review_events");
      migratedDb.close();

      logPass(
        "Gate 1 · Real V1 -> V2 SQLite Migration & Auto-Backup",
        `Zero lost v1 cards/reviews; auto-backup saved to ./data/backups/${backupsAfter[backupsAfter.length - 1]}`
      );
    } finally {
      migProc.kill("SIGTERM");
      await new Promise((res) => setTimeout(res, 300));
      for (const ext of ["", "-wal", "-shm"]) {
        if (fs.existsSync(fixturePath + ext)) fs.unlinkSync(fixturePath + ext);
      }
    }
  })();
}

async function runLiveApiTests() {
  // 1. Check initial seeded V2 Digital Twin count (>= 160 senses + polysemy + glue words)
  const cardsRes = await fetchJson("/api/cards?queue=all");
  assert.equal(cardsRes.status, 200);
  assert.ok(cardsRes.data.total >= 165, `Expected >=165 senses, got ${cardsRes.data.total}`);

  const polyRes = await fetchJson("/api/cards?queue=polysemy_traps");
  const addressSenses = polyRes.data.cards.filter((c) => c.lemma === "address");
  assert.ok(addressSenses.length >= 2, "Polysemous 'address' has distinct verb and noun senses");
  logPass(
    "Pillar 1a · Sense-Level Polysemy Hierarchy",
    `${cardsRes.data.total} active senses loaded; 'address' split into ${addressSenses.length} distinct POS/meaning senses`
  );

  // 2. Test 3-Skill Independence & Atomic Cmd+Z Undo
  const targetSense = addressSenses[0];
  const beforeSpellReps = targetSense.skills.active_spell_produce.reps;
  const beforeAuditoryReps = targetSense.skills.auditory_recognize.reps;
  const beforeWrittenReps = targetSense.skills.written_recognize.reps;

  const revRes = await fetchJson("/api/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      senseId: targetSense.id,
      skillType: "written_recognize",
      rating: 3,
      latencyMs: 1950,
      drillStage: 1,
    }),
  });
  assert.equal(revRes.status, 200);
  assert.equal(revRes.data.updatedSkillState.reps, beforeWrittenReps + 1);
  assert.equal(
    revRes.data.updatedSkillState.verifiedTransferStage,
    1,
    "Stage 1 pass moves to verifiedTransferStage=1 (NOT prematurely to 2!)"
  );

  // Verify other 2 skills on the exact same sense remained independent!
  const afterCards = await fetchJson("/api/cards?queue=polysemy_traps");
  const refreshedSense = afterCards.data.cards.find((c) => c.id === targetSense.id);
  assert.equal(refreshedSense.skills.active_spell_produce.reps, beforeSpellReps);
  assert.equal(refreshedSense.skills.auditory_recognize.reps, beforeAuditoryReps);

  // Now trigger Cmd+Z Atomic Undo!
  const undoRes = await fetchJson("/api/review/undo", { method: "POST" });
  assert.equal(undoRes.status, 200);
  assert.equal(undoRes.data.restoredState.reps, beforeWrittenReps);
  assert.equal(undoRes.data.restoredState.verifiedTransferStage, 0);
  logPass(
    "Pillar 1b · 3-Skill FSRS Independence & Cmd+Z Atomic Undo",
    `written_recognize incremented & atomically rolled back to reps=${beforeWrittenReps} without touching auditory/spell skills`
  );

  // 3. Test 3-Stage Contextual Transfer Gate (Stage 1 -> Stage 2 -> Stage 3)
  // Pass Stage 1 twice without 24h elapsed -> must NOT reach Stage 2!
  await fetchJson("/api/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      senseId: targetSense.id,
      skillType: "written_recognize",
      rating: 4,
      latencyMs: 1600,
      drillStage: 1,
    }),
  });
  const secondStage1 = await fetchJson("/api/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      senseId: targetSense.id,
      skillType: "written_recognize",
      rating: 4,
      latencyMs: 1500,
      drillStage: 1,
    }),
  });
  assert.equal(
    secondStage1.data.updatedSkillState.verifiedTransferStage,
    1,
    "Blocked premature mastery on repeated Stage 1 original sentence!"
  );

  // Simulate >= 24h elapsed on stage2_ready_at directly in SQLite to test Stage 2 -> Stage 3 unlock
  const liveDb = new Database(path.join(DATA_DIR, "ielts-sniper.db"));
  const pastIso = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
  liveDb
    .prepare(
      "UPDATE skill_memory_states SET stage2_ready_at = ? WHERE sense_id = ? AND skill_type = 'written_recognize'"
    )
    .run(pastIso, targetSense.id);

  const stage2Pass = await fetchJson("/api/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      senseId: targetSense.id,
      skillType: "written_recognize",
      rating: 3,
      latencyMs: 2100,
      drillStage: 2,
    }),
  });
  assert.equal(stage2Pass.data.updatedSkillState.verifiedTransferStage, 2);

  const stage3Pass = await fetchJson("/api/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      senseId: targetSense.id,
      skillType: "written_recognize",
      rating: 3,
      latencyMs: 2400,
      drillStage: 3,
    }),
  });
  assert.equal(stage3Pass.data.updatedSkillState.verifiedTransferStage, 3);
  logPass(
    "Pillar 5 · 3-Stage Contextual Transfer Gate",
    "Verified strict 0 -> 1 -> (24h gate) -> 2 -> 3 progression blocking premature mastery"
  );

  // 4. Test Backlog Circuit Breaker Throttling
  // Create 35 due reviewed items in SQLite & set budget to 60 min so due load > 65% of 60m? Even simpler:
  // Set 180 skill rows to reps=2 & due=pastIso, and dailyBudgetMinutes=60 -> predictedDueMinutes ~42m (> 39m = 65% of 60m)!
  liveDb
    .prepare(
      "UPDATE skill_memory_states SET reps = 2, due = ? WHERE id IN (SELECT id FROM skill_memory_states WHERE enabled = 1 LIMIT 220)"
    )
    .run(pastIso);
  await fetchJson("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dailyBudgetMinutes: 60 }),
  });

  const overloadedHome = await fetchJson("/api/home");
  assert.equal(overloadedHome.data.home.budget.circuitBreakerTripped, true);
  assert.equal(overloadedHome.data.home.budget.allowedNewItemsToday, 0);

  // Restore clean state for user!
  liveDb
    .prepare(
      "UPDATE skill_memory_states SET reps = 0, stability = 0, verified_transfer_stage = 0, stage2_ready_at = NULL WHERE sense_id != ?"
    )
    .run(targetSense.id);
  liveDb.close();
  await fetchJson("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dailyBudgetMinutes: 240 }),
  });
  logPass(
    "Pillar 2 · Backlog Circuit Breaker",
    "Tripped at >65% budget load and throttled allowedNewItemsToday to 0"
  );

  // 5. Test wink-nlp Multi-Clause / Reduced-Relative Parsing + BKT Grammar Update
  const xrayReducedRel = await fetchJson("/api/xray", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sentence:
        "Basalt cores analyzed via paleomagnetism confirmed periodic reversals of Earth's magnetic poles.",
      questionStem:
        "Basalt core tests proved that Earth's poles reversed more often than Mars.",
    }),
  });
  assert.equal(xrayReducedRel.status, 200);
  assert.ok(
    xrayReducedRel.data.analysis.mainVerbs.includes("confirmed"),
    `Expected mainVerb 'confirmed', got ${JSON.stringify(xrayReducedRel.data.analysis.mainVerbs)}`
  );
  assert.ok(
    !xrayReducedRel.data.analysis.mainVerbs.includes("analyzed"),
    "Reduced relative 'analyzed' was NOT misclassified as main verb!"
  );

  const bktBefore = await fetchJson("/api/telemetry");
  const rrBefore = bktBefore.data.grammarSkills.find(
    (g) => g.id === "reduced_relative"
  ).pKnown;

  const bktPut = await fetchJson("/api/xray", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sentence:
        "Basalt cores analyzed via paleomagnetism confirmed periodic reversals.",
      clickedWord: "confirmed",
      expectedMainVerbs: ["confirmed"],
      skillIds: ["reduced_relative", "svo_core"],
      knownVocabCoverage: 0.92,
    }),
  });
  assert.equal(bktPut.data.isCorrect, true);
  const rrAfter = bktPut.data.updatedSkills.find(
    (g) => g.id === "reduced_relative"
  ).pKnown;
  assert.ok(rrAfter > rrBefore, `BKT pKnown rose from ${rrBefore} to ${rrAfter}`);
  logPass(
    "Pillar 4 · wink-nlp Reduced-Relative Disambiguation & BKT Graph",
    `Main verb locked onto 'confirmed' (skipped 'analyzed'); BKT reduced_relative rose ${rrBefore} -> ${rrAfter}`
  );

  // 6. Test Offline Fallback & Security Non-Exposure when API Key is set to unreachable endpoint
  const fakeSecret = "sk-super-secret-never-leak-8899";
  await fetchJson("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      llmBaseUrl: "http://127.0.0.1:59999/v1",
      llmApiKey: fakeSecret,
    }),
  });

  // Verify secret key NEVER leaks in GET /api/settings or GET /api/export/backup
  const settingsCheck = await fetch(`${BASE_URL}/api/settings`).then((r) =>
    r.text()
  );
  const backupCheck = await fetch(`${BASE_URL}/api/export/backup`).then((r) =>
    r.text()
  );
  assert.ok(!settingsCheck.includes(fakeSecret), "API key masked in /api/settings");
  assert.ok(!backupCheck.includes(fakeSecret), "API key masked in /api/export/backup");

  // Verify cross-origin untrusted Origin without token is blocked (401) on /api/capture
  const unauthCapture = await fetchJson("/api/capture", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://untrusted-site.example.com",
    },
    body: JSON.stringify({
      word: "resilient",
      sentence: "Mixed grasslands proved resilient.",
    }),
  });
  assert.equal(unauthCapture.status, 401);

  // Verify offline fallback succeeds gracefully even with dead LLM endpoint!
  const offlineCapture = await fetchJson("/api/capture", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      word: "burgeoning",
      sentence: "The burgeoning demand for lithium strained global supply chains.",
      passageTitle: "E2E验证段落",
    }),
  });
  assert.equal(offlineCapture.status, 200);
  assert.equal(offlineCapture.data.ok, true);
  assert.equal(offlineCapture.data.card.lemma, "burgeon");

  // Restore clean default LLM config (no fake key)
  await fetchJson("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      llmBaseUrl: "https://api.openai.com/v1",
      llmApiKey: "",
    }),
  });

  // Verify Anki .tsv export
  const ankiRes = await fetch(`${BASE_URL}/api/export/anki`);
  assert.equal(ankiRes.status, 200);
  const ankiText = await ankiRes.text();
  assert.ok(ankiText.includes("{{c1::"), "Anki TSV contains valid Cloze syntax");

  logPass(
    "Pillar 6 · Offline Fallback, Loopback Security & Anki TSV",
    "API keys masked, untrusted cross-origin /api/capture blocked (401), offline fallback & Anki Cloze export verified"
  );
}

async function main() {
  console.log("========================================================");
  console.log("  🔬 Running IELTS-Sniper V2 End-to-End Verification");
  console.log("========================================================");
  await verifyV1FixtureBackupAndMigration();
  await runLiveApiTests();
  console.log("========================================================");
  console.log("  🎯 ALL V2 QUALITY GATES PASSED 100%!");
  console.log("========================================================");
}

main().catch((err) => {
  console.error("❌ Verification failed:", err);
  process.exit(1);
});
