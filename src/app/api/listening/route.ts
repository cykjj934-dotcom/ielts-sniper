import fs from "fs";
import { NextResponse } from "next/server";
import {
  insertOrUpdateCard,
  recordErrorDiagnosis,
  submitSkillReview,
} from "@/lib/db";
import { enrichWordOffline } from "@/lib/nlp-offline";

function detectWhisperCli(): { available: boolean; binaryPath: string | null } {
  const candidates = [
    "/opt/homebrew/bin/whisper-cli",
    "/opt/homebrew/bin/whisper-cpp",
    "/usr/local/bin/whisper-cli",
    "/usr/local/bin/whisper-cpp",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return { available: true, binaryPath: p };
    }
  }
  return { available: false, binaryPath: null };
}

const DEMO_LISTENING_SEGMENTS = [
  {
    id: "seg-1",
    startSec: 0,
    endSec: 5.5,
    transcript:
      "Good morning, everyone. Before we tour the marine laboratory, please collect your visitor badges at reception.",
    translationZh: "大家早上好。在我们参观海洋实验室之前，请先在前台领取访客胸牌。",
    spotWords: ["laboratory", "reception"],
  },
  {
    id: "seg-2",
    startSec: 5.5,
    endSec: 11.5,
    transcript:
      "First-year postgraduate students are guaranteed campus accommodation, provided that deposits arrive before Friday.",
    translationZh: "研一新生保证安排校内住宿，前提是押金在周五前到账。",
    spotWords: ["accommodation", "deposits"],
  },
  {
    id: "seg-3",
    startSec: 11.5,
    endSec: 17.5,
    transcript:
      "Please note that the heated pool is closed on Tuesday mornings for routine maintenance.",
    translationZh: "请注意恒温泳池每周二上午关闭进行例行维护保养。",
    spotWords: ["maintenance"],
  },
  {
    id: "seg-4",
    startSec: 17.5,
    endSec: 24.0,
    transcript:
      "Every journal source cited in your group report must appear in the final bibliography.",
    translationZh: "小组报告中引用的每篇期刊文献都必须列在最终参考书目中。",
    spotWords: ["bibliography"],
  },
];

export async function GET() {
  try {
    const whisper = detectWhisperCli();
    return NextResponse.json({
      ok: true,
      whisper,
      demoSegments: DEMO_LISTENING_SEGMENTS,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}

/**
 * POST: Split Attribution between Auditory Decoding Failure vs. Spelling Slip!
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      word: string;
      sentence: string;
      failureType: "AUDITORY_DECODE" | "SPELLING_SLIP";
      wrongInput?: string;
    };

    const word = (body.word || "").trim();
    const sentence = (body.sentence || word).trim();
    if (!word) {
      return NextResponse.json({ ok: false, error: "缺少目标词" }, { status: 400 });
    }

    const enriched = enrichWordOffline(word, sentence);
    const { card } = insertOrUpdateCard({
      lemma: enriched.lemma,
      surfaceForm: enriched.surfaceForm,
      pos: enriched.pos,
      ipa: enriched.ipa,
      contextSentence: sentence,
      sentenceTranslationZh: enriched.sentenceTranslationZh,
      contextualMeaningZh: enriched.contextualMeaningZh,
      ieltsSynonyms: enriched.ieltsSynonyms,
      track: "ACTIVE_SPELL",
      sourceTag:
        body.failureType === "AUDITORY_DECODE"
          ? "精听切片·盲听吞音漏听"
          : "精听切片·听出但拼写失误",
      wordRoot: enriched.wordRoot,
      homophones: enriched.homophones,
      confusables: enriched.confusables,
      nuanceNote: enriched.nuanceNote,
    });

    if (body.failureType === "AUDITORY_DECODE") {
      submitSkillReview({
        senseId: card.id,
        skillType: "auditory_recognize",
        rating: 1,
        latencyMs: 4500,
        errorCategory: "听音连读吞音未切分",
      });
      recordErrorDiagnosis({
        sourceModule: "ListeningABWorkspace",
        questionOrSentence: sentence,
        userAnswer: body.wrongInput || "[盲听未辨出]",
        expectedAnswer: word,
        rootCauseCategory: "听音连读吞音未切分",
        evidenceNoteZh: `已单独打回「听音辨词轨 (auditory_recognize)」重点循环英澳发音，不混同于纯拼写错。`,
      });
    } else {
      submitSkillReview({
        senseId: card.id,
        skillType: "active_spell_produce",
        rating: 1,
        hadSpellingError: true,
        wrongSpellingInput: body.wrongInput || "[拼错]",
        latencyMs: 5000,
        errorCategory: "听懂但拼写/单复数失误",
      });
      recordErrorDiagnosis({
        sourceModule: "ListeningABWorkspace",
        questionOrSentence: sentence,
        userAnswer: body.wrongInput || "[拼写失误]",
        expectedAnswer: word,
        rootCauseCategory: "听懂但拼写/单复数失误",
        evidenceNoteZh: `耳朵已辨出但手头拼写失误：已打入「主动拼写产出轨 (active_spell_produce)」与高频拼错黑名单。`,
      });
    }

    return NextResponse.json({
      ok: true,
      card,
      messageZh:
        body.failureType === "AUDITORY_DECODE"
          ? `已将「${word}」精准记入【听音辨词轨】10分钟回炉！`
          : `已将「${word}」精准记入【拼写产出轨】与拼错黑名单！`,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
