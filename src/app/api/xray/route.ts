import { NextResponse } from "next/server";
import { dissectSentenceSmart } from "@/lib/ai-client";
import { recordErrorDiagnosis, recordGrammarSkillEvidence } from "@/lib/db";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      sentence?: string;
      questionStem?: string;
    };
    const sentence = (body.sentence || "").trim();
    if (!sentence) {
      return NextResponse.json({ ok: false, error: "请输入英文句子" }, { status: 400 });
    }

    const analysis = await dissectSentenceSmart(sentence, body.questionStem);
    return NextResponse.json({ ok: true, analysis });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/xray: Active-First Main Verb Prediction Check -> Updates 16-Node BKT Grammar Graph!
 */
export async function PUT(req: Request) {
  try {
    const body = (await req.json()) as {
      sentence: string;
      clickedWord: string;
      expectedMainVerbs: string[];
      skillIds: string[];
      knownVocabCoverage?: number;
    };

    const clickedClean = (body.clickedWord || "")
      .toLowerCase()
      .replace(/[^a-z]/g, "");
    const isHit = (body.expectedMainVerbs || []).some((mv) =>
      mv
        .toLowerCase()
        .split(/\s+/)
        .some((part) => part.replace(/[^a-z]/g, "") === clickedClean)
    );

    const bktUpdate = recordGrammarSkillEvidence({
      skillIds: body.skillIds?.length ? body.skillIds : ["svo_core", "finite_vs_nonfinite"],
      isCorrect: isHit,
      knownVocabCoverage: body.knownVocabCoverage ?? 0.9,
    });

    if (!isHit && !bktUpdate.gatedByVocabGap) {
      recordErrorDiagnosis({
        sourceModule: "XRayActivePredict",
        questionOrSentence: body.sentence,
        userAnswer: body.clickedWord,
        expectedAnswer: (body.expectedMainVerbs || []).join(" / "),
        rootCauseCategory: "主干谓语找错（把从句/非谓语当主句）",
        evidenceNoteZh: `主动点选了「${body.clickedWord}」，而真正的主句限定谓语为「${(body.expectedMainVerbs || []).join(" / ")}」。`,
        remediationDrills: ["区分过去分词后置定语与主句谓语", "先跳过从句引导词 which/although 再找谓语"],
      });
    }

    return NextResponse.json({
      ok: true,
      isCorrect: isHit,
      ...bktUpdate,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
