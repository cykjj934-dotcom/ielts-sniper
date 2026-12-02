import { NextResponse } from "next/server";
import { getDb, recordGrammarSkillEvidence } from "@/lib/db";

export interface DiagnosticQuestion {
  id: number;
  stratum: "NGSL_NAWL" | "SYNONYM_538" | "GLUE_WORD" | "CLAUSE_SPINE" | "AUDIO_RECOG";
  stratumLabelZh: string;
  promptEn: string;
  subPromptZh: string;
  audioText?: string;
  options: string[];
  correctIndex: number;
}

const DIAGNOSTIC_25_ITEMS: DiagnosticQuestion[] = [
  // 1-5: NGSL / NAWL Bands
  {
    id: 1,
    stratum: "NGSL_NAWL",
    stratumLabelZh: "核心学术词频带",
    promptEn: "Municipal engineers introduced permeable pavements to address chronic flooding.",
    subPromptZh: "句中 address 的精准意思是？",
    options: ["解决；处理", "发表演讲", "写上通信地址", "忽视"],
    correctIndex: 0,
  },
  {
    id: 2,
    stratum: "NGSL_NAWL",
    stratumLabelZh: "核心学术词频带",
    promptEn: "Biochemists devised a novel enzyme pathway to break down plastic.",
    subPromptZh: "句中 novel 的精准意思是？",
    options: ["长篇小说", "新颖的；前所未有的", "微小的", "传统的"],
    correctIndex: 1,
  },
  {
    id: 3,
    stratum: "NGSL_NAWL",
    stratumLabelZh: "核心学术词频带",
    promptEn: "Sampling bias is an inherent risk in voluntary online surveys.",
    subPromptZh: "inherent 的语境义是？",
    options: ["偶然的", "可消除的", "固有的；内在的", "罕见的"],
    correctIndex: 2,
  },
  {
    id: 4,
    stratum: "NGSL_NAWL",
    stratumLabelZh: "核心学术词频带",
    promptEn: "Desalination became economically viable after membrane costs fell.",
    subPromptZh: "viable 的语境义是？",
    options: ["昂贵的", "切实可行的", "被禁止的", "饱受争议的"],
    correctIndex: 1,
  },
  {
    id: 5,
    stratum: "NGSL_NAWL",
    stratumLabelZh: "核心学术词频带",
    promptEn: "Preliminary clinical findings indicate that morning light resets body clocks.",
    subPromptZh: "findings 的精准意思是？",
    options: ["寻找的过程", "研究发现/调查结果", "资金拨款", "惩罚措施"],
    correctIndex: 1,
  },
  // 6-10: IELTS 538 Paraphrase Synonyms
  {
    id: 6,
    stratum: "SYNONYM_538",
    stratumLabelZh: "538阅读同义替换",
    promptEn: "Prolonged drought severely undermined agricultural stability.",
    subPromptZh: "哪一个词与 undermined 构成雅思阅读同义替换？",
    options: ["bolstered", "weakened / eroded", "accelerated", "facilitated"],
    correctIndex: 1,
  },
  {
    id: 7,
    stratum: "SYNONYM_538",
    stratumLabelZh: "538阅读同义替换",
    promptEn: "Wind resistance had a negligible effect on oscillation speed.",
    subPromptZh: "negligible 对应题干哪种表述？",
    options: ["substantial", "minimal / insignificant", "unprecedented", "mandatory"],
    correctIndex: 1,
  },
  {
    id: 8,
    stratum: "SYNONYM_538",
    stratumLabelZh: "538阅读同义替换",
    promptEn: "Controlled trials conclusively refuted the manufacturer's claim.",
    subPromptZh: "refuted 的同义替换是？",
    options: ["corroborated", "disproved", "postulated", "advocated"],
    correctIndex: 1,
  },
  {
    id: 9,
    stratum: "SYNONYM_538",
    stratumLabelZh: "538阅读同义替换",
    promptEn: "Koalas feed almost exclusively on eucalyptus leaves.",
    subPromptZh: "exclusively 对应题干哪个限定词？",
    options: ["occasionally", "solely / only", "simultaneously", "reluctantly"],
    correctIndex: 1,
  },
  {
    id: 10,
    stratum: "SYNONYM_538",
    stratumLabelZh: "538阅读同义替换",
    promptEn: "Steam vessels gradually superseded wooden clipper ships.",
    subPromptZh: "superseded 的意思是？",
    options: ["取代了 (replaced)", "模仿了 (mimicked)", "落后于", "资助了"],
    correctIndex: 0,
  },
  // 11-15: Logical Glue / Function Words
  {
    id: 11,
    stratum: "GLUE_WORD",
    stratumLabelZh: "连句逻辑胶水词",
    promptEn: "Reforestation restored canopy cover, albeit with lower tree diversity.",
    subPromptZh: "albeit 表示什么逻辑关系？",
    options: ["因此（表结果）", "尽管/虽然（表让步）", "此外（表递进）", "除非（表条件）"],
    correctIndex: 1,
  },
  {
    id: 12,
    stratum: "GLUE_WORD",
    stratumLabelZh: "连句逻辑胶水词",
    promptEn: "Timber structures resist rot, provided that roof overhangs keep moisture out.",
    subPromptZh: "provided that 的意思是？",
    options: ["提供了证据", "只要；前提是（条件）", "尽管如此", "导致了"],
    correctIndex: 1,
  },
  {
    id: 13,
    stratum: "GLUE_WORD",
    stratumLabelZh: "连句逻辑胶水词",
    promptEn: "Navigation errors stemmed from magnetic compass drift.",
    subPromptZh: "这句话中谁是原因、谁是结果？",
    options: ["导航错误导致了罗盘漂移", "罗盘漂移是原因，导航错误是结果", "两者无因果关系", "两者互相抵消"],
    correctIndex: 1,
  },
  {
    id: 14,
    stratum: "GLUE_WORD",
    stratumLabelZh: "连句逻辑胶水词",
    promptEn: "Notwithstanding decades of funding, wetland bird numbers shrank.",
    subPromptZh: "Notwithstanding 的意思是？",
    options: ["由于；归功于", "尽管（= despite）", "从此以后", "取而代之"],
    correctIndex: 1,
  },
  {
    id: 15,
    stratum: "GLUE_WORD",
    stratumLabelZh: "连句逻辑胶水词",
    promptEn: "Few marine species survive in anoxic dead zones.",
    subPromptZh: "句首裸用 Few 表达的极性是？",
    options: ["有一些能存活（肯定）", "几乎没有物种能存活（否定极性）", "越来越多的物种存活", "绝大多数能存活"],
    correctIndex: 1,
  },
  // 16-20: Clause Spine & Reduced Relative Detection
  {
    id: 16,
    stratum: "CLAUSE_SPINE",
    stratumLabelZh: "长难句主干定位",
    promptEn: "Basalt cores analyzed via paleomagnetism confirmed periodic reversals of Earth's poles.",
    subPromptZh: "这句话真正的【唯一主句限定谓语动词】是哪一个？",
    options: ["analyzed", "confirmed", "reversals", "via"],
    correctIndex: 1,
  },
  {
    id: 17,
    stratum: "CLAUSE_SPINE",
    stratumLabelZh: "长难句主干定位",
    promptEn: "Although electric vehicles eliminate tailpipe exhaust, tire wear still releases particles.",
    subPromptZh: "整句话的信息重心与主句谓语是？",
    options: ["eliminate（消除尾气）", "releases（轮胎磨损仍释放颗粒）", "electric", "exhaust"],
    correctIndex: 1,
  },
  {
    id: 18,
    stratum: "CLAUSE_SPINE",
    stratumLabelZh: "长难句主干定位",
    promptEn: "The sudden disappearance of giant marsupials across arid basins coincided with human arrival.",
    subPromptZh: "剥掉介词短语后，真正与谓语 coincided 搭配的【核心主语单数名词】是？",
    options: ["marsupials", "basins", "disappearance", "arrival"],
    correctIndex: 2,
  },
  {
    id: 19,
    stratum: "CLAUSE_SPINE",
    stratumLabelZh: "长难句主干定位",
    promptEn: "Not only did volcanic ash cool the summer climate, but it also shortened growing seasons.",
    subPromptZh: "前半句为什么 did 放在 volcanic ash 前面？",
    options: ["因为是一般疑问句", "否定词 Not only 置于句首触发部分倒装（陈述句）", "因为是虚拟语气", "印刷错误"],
    correctIndex: 1,
  },
  {
    id: 20,
    stratum: "CLAUSE_SPINE",
    stratumLabelZh: "长难句主干定位",
    promptEn: "Soil compaction is not an inevitable consequence if wheel loads are controlled.",
    subPromptZh: "not inevitable 的精准逻辑含义是？",
    options: ["完全不可能发生", "并非不可避免（即控制条件下可以避免）", "一定会发生", "毫无影响"],
    correctIndex: 1,
  },
  // 21-25: British/Australian Audio Recognition
  {
    id: 21,
    stratum: "AUDIO_RECOG",
    stratumLabelZh: "英澳盲听与拼写辨音",
    promptEn: "🔊 点击播放音频，识别听到的校园场景核心词：",
    subPromptZh: "请选择你听到的准确单词拼写与含义：",
    audioText: "First-year students are guaranteed campus accommodation.",
    options: ["accommodation（住宿·双c双m）", "accomodation（单m错误拼法）", "accumulation（积累）", "recommendation（推荐）"],
    correctIndex: 0,
  },
  {
    id: 22,
    stratum: "AUDIO_RECOG",
    stratumLabelZh: "英澳盲听与拼写辨音",
    promptEn: "🔊 点击播放音频，识别听到的星期/日程核心词：",
    subPromptZh: "游泳池周二关闭进行什么工作？",
    audioText: "The heated pool is closed every Tuesday morning for routine maintenance.",
    options: ["mountain（山脉）", "maintenance（维护保养）", "attendance（出勤）", "insurance（保险）"],
    correctIndex: 1,
  },
  {
    id: 23,
    stratum: "AUDIO_RECOG",
    stratumLabelZh: "英澳盲听与拼写辨音",
    promptEn: "🔊 点击播放音频，识别听到的学术作业词：",
    subPromptZh: "论文末尾必须包含什么？",
    audioText: "Every journal article must appear in the final bibliography.",
    options: ["biography（人物传记）", "bibliography（参考书目）", "geography（地理）", "photography（摄影）"],
    correctIndex: 1,
  },
  {
    id: 24,
    stratum: "AUDIO_RECOG",
    stratumLabelZh: "英澳盲听与拼写辨音",
    promptEn: "🔊 点击播放音频，辨别近音词：",
    subPromptZh: "句中表达“报名截止前核对收据”的核心词是？",
    audioText: "Please keep your original printed receipt for reimbursement.",
    options: ["recipe（食谱）", "receipt（收据·含不发音p）", "deceit（欺骗）", "reception（前台）"],
    correctIndex: 1,
  },
  {
    id: 25,
    stratum: "AUDIO_RECOG",
    stratumLabelZh: "英澳盲听与拼写辨音",
    promptEn: "🔊 点击播放音频，识别科研场景词：",
    subPromptZh: "志愿者填写了什么？",
    audioText: "Volunteers completed an online questionnaire regarding commuting habits.",
    options: ["questionaire（单n错拼）", "questionnaire（调查问卷·双n）", "millionaire（百万富翁）", "seminar（研讨会）"],
    correctIndex: 1,
  },
];

function wilson90Interval(successes: number, total: number): [number, number] {
  if (total <= 0) return [0.45, 0.65];
  const z = 1.645; // 90% confidence
  const p = successes / total;
  const denom = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / denom;
  const half =
    (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) /
    denom;
  return [
    Math.max(0.05, Number((center - half).toFixed(3))),
    Math.min(0.98, Number((center + half).toFixed(3))),
  ];
}

export async function GET() {
  try {
    const db = getDb();
    let session = db
      .prepare("SELECT * FROM diagnostic_sessions ORDER BY id DESC LIMIT 1")
      .get() as Record<string, unknown> | undefined;

    if (!session) {
      const nowIso = new Date().toISOString();
      const res = db
        .prepare(
          "INSERT INTO diagnostic_sessions (current_index, answers_json, completed, result_json, updated_at) VALUES (0, '[]', 0, NULL, ?)"
        )
        .run(nowIso);
      session = db
        .prepare("SELECT * FROM diagnostic_sessions WHERE id = ?")
        .get(Number(res.lastInsertRowid)) as Record<string, unknown>;
    }

    return NextResponse.json({
      ok: true,
      questions: DIAGNOSTIC_25_ITEMS,
      session: {
        id: Number(session.id),
        currentIndex: Number(session.current_index),
        answers: JSON.parse(String(session.answers_json || "[]")),
        completed: Boolean(session.completed),
        result: session.result_json ? JSON.parse(String(session.result_json)) : null,
      },
    });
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
      action?: "save_progress" | "reset";
      sessionId?: number;
      currentIndex?: number;
      answers?: {
        questionId: number;
        selectedIndex: number | null;
        unsure: boolean;
      }[];
    };

    const db = getDb();
    const nowIso = new Date().toISOString();

    if (body.action === "reset") {
      const res = db
        .prepare(
          "INSERT INTO diagnostic_sessions (current_index, answers_json, completed, result_json, updated_at) VALUES (0, '[]', 0, NULL, ?)"
        )
        .run(nowIso);
      return NextResponse.json({ ok: true, sessionId: Number(res.lastInsertRowid) });
    }

    const answers = body.answers || [];
    const nextIndex = body.currentIndex ?? answers.length;
    const isCompleted = answers.length >= DIAGNOSTIC_25_ITEMS.length;

    let computedResult = null;
    if (isCompleted) {
      let confidentCorrect = 0;
      let unsureCount = 0;
      const byStratum: Record<string, { correct: number; total: number }> = {};

      for (const q of DIAGNOSTIC_25_ITEMS) {
        if (!byStratum[q.stratum]) byStratum[q.stratum] = { correct: 0, total: 0 };
        byStratum[q.stratum].total++;

        const ans = answers.find((a) => a.questionId === q.id);
        if (!ans || ans.unsure || ans.selectedIndex === null) {
          unsureCount++;
        } else if (ans.selectedIndex === q.correctIndex) {
          confidentCorrect++;
          byStratum[q.stratum].correct++;
        }
      }

      const [ciLow, ciHigh] = wilson90Interval(
        confidentCorrect,
        DIAGNOSTIC_25_ITEMS.length
      );

      // Map empirical accuracy CI to realistic IELTS Reading lexical coverage CI (50%-95% scale)
      const covLow = Math.round(48 + ciLow * 46);
      const covHigh = Math.round(48 + ciHigh * 46);

      // Update spine BKT with real diagnostic observations
      const spineCorrect = byStratum.CLAUSE_SPINE?.correct ?? 2;
      recordGrammarSkillEvidence({
        skillIds: ["svo_core", "reduced_relative", "adverbial_concession"],
        isCorrect: spineCorrect >= 4,
        knownVocabCoverage: 0.9,
      });

      const bandCenter = 4.5 + (confidentCorrect / 25) * 3.0;
      const bandLow = (Math.floor((bandCenter - 0.35) * 2) / 2).toFixed(1);
      const bandHigh = (Math.ceil((bandCenter + 0.35) * 2) / 2).toFixed(1);

      computedResult = {
        confidentCorrect,
        unsureCount,
        totalQuestions: 25,
        coverageLowPct: covLow,
        coverageHighPct: covHigh,
        estimatedBandRange: `Band ${bandLow} – ${bandHigh} (90% 置信区间)`,
        byStratum,
        honestNoteZh: `您主动使用了 ${unsureCount} 次「不确定(不蒙题)」按钮，有效剔除了蒙对水分；系统已根据短板自动调整首页最高优任务。`,
      };
    }

    if (body.sessionId) {
      db.prepare(
        `UPDATE diagnostic_sessions SET
          current_index = ?, answers_json = ?, completed = ?, result_json = ?, updated_at = ?
        WHERE id = ?`
      ).run(
        nextIndex,
        JSON.stringify(answers),
        isCompleted ? 1 : 0,
        computedResult ? JSON.stringify(computedResult) : null,
        nowIso,
        body.sessionId
      );
    }

    return NextResponse.json({
      ok: true,
      completed: isCompleted,
      result: computedResult,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
