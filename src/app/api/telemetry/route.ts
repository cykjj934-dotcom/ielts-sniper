import { NextResponse } from "next/server";
import {
  getAllLexicalSenseCards,
  getDb,
  getGrammarSkills,
} from "@/lib/db";

export async function GET() {
  try {
    const db = getDb();
    const grammarSkills = getGrammarSkills();
    const senses = getAllLexicalSenseCards().filter((s) => !s.isLowPriorityJargon);

    const paramVersions = db
      .prepare("SELECT * FROM model_param_versions ORDER BY id DESC LIMIT 10")
      .all();

    const nonUndoneEvents = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM review_events WHERE undone = 0")
        .get() as { cnt: number }
    ).cnt;

    const undoneEvents = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM review_events WHERE undone = 1")
        .get() as { cnt: number }
    ).cnt;

    const cacheStats = db
      .prepare(
        `SELECT
          COUNT(*) as cachedEntries,
          COALESCE(SUM(hit_count), 0) as totalHits,
          COALESCE(SUM(hit_count * estimated_tokens_saved), 0) as estimatedTokensSaved
        FROM ai_cache`
      )
      .get() as {
      cachedEntries: number;
      totalHits: number;
      estimatedTokensSaved: number;
    };

    const errorDiagnoses = db
      .prepare("SELECT * FROM error_diagnoses ORDER BY id DESC LIMIT 20")
      .all();

    const stageCounts = {
      stage0: senses.filter((s) => (s.skills.written_recognize?.verifiedTransferStage ?? 0) === 0).length,
      stage1: senses.filter((s) => (s.skills.written_recognize?.verifiedTransferStage ?? 0) === 1).length,
      stage2: senses.filter((s) => (s.skills.written_recognize?.verifiedTransferStage ?? 0) === 2).length,
      stage3: senses.filter((s) => (s.skills.written_recognize?.verifiedTransferStage ?? 0) === 3).length,
    };

    return NextResponse.json({
      ok: true,
      grammarSkills,
      paramVersions,
      nonUndoneEvents,
      undoneEvents,
      cacheStats,
      errorDiagnoses,
      stageCounts,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
