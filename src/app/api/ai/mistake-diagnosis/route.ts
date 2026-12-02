import { NextResponse } from "next/server";
import { diagnoseReadingMistakeSmart } from "@/lib/ai-client";
import {
  insertOrUpdateCard,
  recordErrorDiagnosis,
  recordGrammarSkillEvidence,
} from "@/lib/db";
import { enrichWordOffline } from "@/lib/nlp-offline";
import { ErrorRootCauseCategory } from "@/types";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      question?: string;
      passageSentence?: string;
      myWrongAnswer?: string;
      correctAnswer?: string;
    };

    if (!body.question || !body.passageSentence) {
      return NextResponse.json(
        { ok: false, error: "请填写题干与原文定位句" },
        { status: 400 }
      );
    }

    const diagnosis = await diagnoseReadingMistakeSmart({
      question: body.question,
      passageSentence: body.passageSentence,
      myWrongAnswer: body.myWrongAnswer || "未填",
      correctAnswer: body.correctAnswer || "未填",
    });

    recordErrorDiagnosis({
      sourceModule: "ReadingMistakeSurgeon",
      questionOrSentence: `${body.question} || ${body.passageSentence}`,
      userAnswer: body.myWrongAnswer || "",
      expectedAnswer: body.correctAnswer || "",
      rootCauseCategory: diagnosis.rootCauseCategory,
      evidenceNoteZh: diagnosis.trapMechanismZh,
      remediationDrills: diagnosis.remediationDrills,
    });

    return NextResponse.json({ ok: true, diagnosis });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}

/**
 * PUT: 5-Second Binary Disambiguation Follow-Up ("这个词在这句里的意思你刚才认出来了吗？")
 */
export async function PUT(req: Request) {
  try {
    const body = (await req.json()) as {
      recognizedWord: boolean;
      ambiguousWord: string;
      passageSentence: string;
    };

    let finalRootCause: ErrorRootCauseCategory;
    let actionSummaryZh: string;

    if (!body.recognizedWord && body.ambiguousWord) {
      finalRootCause = "核心词不认识";
      const enriched = enrichWordOffline(body.ambiguousWord, body.passageSentence);
      insertOrUpdateCard({
        lemma: enriched.lemma,
        surfaceForm: enriched.surfaceForm,
        pos: enriched.pos,
        ipa: enriched.ipa,
        contextSentence: body.passageSentence,
        sentenceTranslationZh: enriched.sentenceTranslationZh,
        contextualMeaningZh: enriched.contextualMeaningZh,
        ieltsSynonyms: enriched.ieltsSynonyms,
        track: "RECOGNIZE_ONLY",
        sourceTag: "错题5秒追问·补漏入库",
      });
      actionSummaryZh = `已确认为【核心词不认识】！「${body.ambiguousWord} (${enriched.contextualMeaningZh})」已自动加入阅读秒认队列，且不扣减你的语法掌握度。`;
    } else {
      finalRootCause = "主干谓语找错（把从句/非谓语当主句）";
      recordGrammarSkillEvidence({
        skillIds: ["svo_core", "reduced_relative"],
        isCorrect: false,
        knownVocabCoverage: 0.95,
      });
      actionSummaryZh =
        "已确认为【词汇全认识但句法串联失误】！已更新 BKT「主干谓语与后置分词修饰」权重并排入句法特训。";
    }

    recordErrorDiagnosis({
      sourceModule: "BinaryFollowUpCheck",
      questionOrSentence: body.passageSentence,
      rootCauseCategory: finalRootCause,
      evidenceNoteZh: actionSummaryZh,
    });

    return NextResponse.json({ ok: true, finalRootCause, actionSummaryZh });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
