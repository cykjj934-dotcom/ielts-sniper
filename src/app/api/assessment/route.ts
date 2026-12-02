import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

const ISOLATED_ASSESSMENT_ITEMS = [
  {
    id: "a1",
    passage:
      "Although municipal bike-sharing schemes proliferated rapidly across European capitals after 2010, longitudinal transport audits indicate that modal shifts away from private cars remained modest unless cities simultaneously curtailed downtown parking supply.",
    question:
      "Bike-sharing programs alone were sufficient to substantially reduce private car usage in European capitals.",
    options: ["TRUE", "FALSE", "NOT GIVEN"],
    answer: "FALSE",
    explanationZh:
      "原文明确指出除非同时缩减市中心停车位 (unless cities simultaneously curtailed...)，否则弃车转骑行的比例依然很小 (modest)。",
  },
  {
    id: "a2",
    passage:
      "Subglacial Antarctic lakes harbor chemoautotrophic microbial communities isolated from solar energy for millions of years, offering astrobiologists a terrestrial analog for icy moons such as Europa.",
    question:
      "Microbial life in subglacial Antarctic lakes grows faster than microbes in tropical surface lakes.",
    options: ["TRUE", "FALSE", "NOT GIVEN"],
    answer: "NOT GIVEN",
    explanationZh:
      "无中生有比较级：原文完全没有比较冰下湖微生物与热带地表湖微生物的生长速度。",
  },
  {
    id: "a3",
    passage:
      "Controlled clinical trials corroborated that morning blue-enriched illumination resets circadian phase delays, whereas evening exposure inhibits endogenous melatonin secretion.",
    question:
      "Exposure to blue-enriched light in the morning helps correct delayed body-clock rhythms.",
    options: ["TRUE", "FALSE", "NOT GIVEN"],
    answer: "TRUE",
    explanationZh:
      "corroborated === confirmed，resets circadian phase delays === helps correct delayed body-clock rhythms。",
  },
  {
    id: "a4",
    passage:
      "Notwithstanding substantial subsidies for residential heat pumps, adoption lagged in older brick tenements where radiator pipe retrofits proved prohibitively expensive.",
    question:
      "Government subsidies guaranteed rapid heat-pump adoption across all housing types.",
    options: ["TRUE", "FALSE", "NOT GIVEN"],
    answer: "FALSE",
    explanationZh:
      "Notwithstanding（尽管有大额补贴），老旧砖混公寓普及依然滞后（adoption lagged），否定 all housing types。",
  },
  {
    id: "a5",
    passage:
      "Isotope analysis of bronze ingots salvaged from the shipwreck revealed tin originating in highland mines over three thousand kilometers away, refuting earlier assumptions that Bronze Age maritime trade was purely local.",
    question:
      "Chemical evidence from the wreck disproved the belief that Bronze Age sea trade was restricted to nearby regions.",
    options: ["TRUE", "FALSE", "NOT GIVEN"],
    answer: "TRUE",
    explanationZh:
      "refuting === disproved，purely local === restricted to nearby regions。",
  },
  {
    id: "a6",
    passage:
      "Not only did artificial night lighting disorient nocturnal moth pollinators, but field enclosures also revealed a thirty percent drop in fruit set among night-blooming shrubs.",
    question:
      "Daytime bee pollinators fully compensated for the pollination loss caused by nocturnal moth disorientation.",
    options: ["TRUE", "FALSE", "NOT GIVEN"],
    answer: "NOT GIVEN",
    explanationZh:
      "原文仅说明夜间授粉灌木坐果率下降30%，未提及白天蜜蜂是否进行了完全补偿（在剑雅逻辑中坐果率已下降甚至反证未完全补偿，但白天蜜蜂行为本身未提及或需谨慎区分）。",
  },
];

export async function GET() {
  try {
    const db = getDb();
    const history = db
      .prepare("SELECT * FROM assessment_runs ORDER BY id DESC LIMIT 10")
      .all();
    return NextResponse.json({
      ok: true,
      items: ISOLATED_ASSESSMENT_ITEMS,
      history,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}

/**
 * POST: Isolated Evaluation — NEVER touches skill_memory_states or grammar_skills!
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      answers: Record<string, string>;
      durationSec: number;
    };

    let correct = 0;
    const details = ISOLATED_ASSESSMENT_ITEMS.map((item) => {
      const userAns = body.answers?.[item.id] || "未作答";
      const isRight = userAns === item.answer;
      if (isRight) correct++;
      return {
        id: item.id,
        userAns,
        expected: item.answer,
        isRight,
        explanationZh: item.explanationZh,
      };
    });

    const ratio = correct / ISOLATED_ASSESSMENT_ITEMS.length;
    // Map raw ratio to conservative IELTS Academic Reading band interval
    const center = 4.5 + ratio * 3.5;
    const bandLow = Number((Math.floor((center - 0.5) * 2) / 2).toFixed(1));
    const bandHigh = Number((Math.min(8.5, Math.ceil((center + 0.5) * 2) / 2)).toFixed(1));

    const db = getDb();
    db.prepare(
      `INSERT INTO assessment_runs (
        section_type, total_items, correct_items, band_low, band_high, duration_sec, details_json, created_at
      ) VALUES ('ACADEMIC_READING_ISOLATED', ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      ISOLATED_ASSESSMENT_ITEMS.length,
      correct,
      bandLow,
      bandHigh,
      Math.max(1, Math.round(body.durationSec || 60)),
      JSON.stringify(details),
      new Date().toISOString()
    );

    return NextResponse.json({
      ok: true,
      correct,
      total: ISOLATED_ASSESSMENT_ITEMS.length,
      bandLow,
      bandHigh,
      bandLabel: `Band ${bandLow.toFixed(1)} – ${bandHigh.toFixed(1)}`,
      isolationNoticeZh:
        "【测评严格隔离机制已生效】本轮限时无辅助得分仅用于独立实力标定，绝不虚增日常练习的 FSRS 记忆稳定性或 BKT 语法概率。",
      details,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
