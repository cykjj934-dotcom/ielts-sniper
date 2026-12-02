import { NextResponse } from "next/server";
import {
  buildAdaptiveReviewQueue,
  submitSkillReview,
} from "@/lib/db";
import { ErrorRootCauseCategory, SkillType } from "@/types";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const modeParam = searchParams.get("mode");
    const mode =
      modeParam === "exam_refresher" || modeParam === "transfer_stage2"
        ? modeParam
        : "standard";
    const skillParam = searchParams.get("skill") || "ALL";
    const skillFilter: SkillType | "ALL" =
      skillParam === "written_recognize" ||
      skillParam === "auditory_recognize" ||
      skillParam === "active_spell_produce"
        ? skillParam
        : "ALL";
    const limit = Math.min(80, Math.max(1, Number(searchParams.get("limit") || 35)));

    const queue = buildAdaptiveReviewQueue({ mode, skillFilter, limit });
    return NextResponse.json({ ok: true, ...queue });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      senseId?: number;
      cardId?: number; // legacy compatibility alias
      skillType?: SkillType;
      rating: 1 | 2 | 3 | 4;
      latencyMs?: number;
      usedHint?: boolean;
      hadSpellingError?: boolean;
      wrongSpellingInput?: string;
      confidenceFlag?: string;
      errorCategory?: ErrorRootCauseCategory;
      drillStage?: 1 | 2 | 3;
      isRefresherOnly?: boolean;
    };

    const senseId = Number(body.senseId ?? body.cardId);
    if (!senseId || ![1, 2, 3, 4].includes(Number(body.rating))) {
      return NextResponse.json(
        { ok: false, error: "senseId 或 rating 参数无效" },
        { status: 400 }
      );
    }

    const result = submitSkillReview({
      senseId,
      skillType: body.skillType || "written_recognize",
      rating: Number(body.rating) as 1 | 2 | 3 | 4,
      latencyMs: body.latencyMs,
      usedHint: body.usedHint,
      hadSpellingError: body.hadSpellingError,
      wrongSpellingInput: body.wrongSpellingInput,
      confidenceFlag: body.confidenceFlag,
      errorCategory: body.errorCategory,
      drillStage: body.drillStage || 1,
      isRefresherOnly: body.isRefresherOnly,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
