import { NextResponse } from "next/server";
import {
  BlitzSettings,
  getBktRadarOverview,
  getBlitzSettings,
  getBlitzStreamBatch,
  lookupWordInstant,
  restoreExcludedWord,
  searchBlitzCatalog,
  submitBlitzAnswer,
  undoLastBlitzEvent,
  updateBlitzSettings,
} from "@/lib/blitz-engine";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const action = searchParams.get("action") || "stream";

    if (action === "stream") {
      const filter = searchParams.get("filter") || undefined;
      const limit = Number(searchParams.get("limit") || 32);
      const batch = getBlitzStreamBatch({ filter, limit });
      const settings = getBlitzSettings();
      return NextResponse.json({ ok: true, settings, ...batch });
    }

    if (action === "radar") {
      const radar = getBktRadarOverview();
      const settings = getBlitzSettings();
      return NextResponse.json({ ok: true, settings, ...radar });
    }

    if (action === "lookup") {
      const word = searchParams.get("word") || "";
      const card = lookupWordInstant(word);
      return NextResponse.json({ ok: true, card });
    }

    if (action === "search") {
      const query = searchParams.get("q") || "";
      const onlyExcluded = searchParams.get("excluded") === "1";
      const cards = searchBlitzCatalog({ query, onlyExcluded, limit: 60 });
      return NextResponse.json({ ok: true, cards });
    }

    return NextResponse.json({ ok: false, error: "未知 action" }, { status: 400 });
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
      action: "answer" | "undo" | "settings" | "restore";
      wordId?: string;
      rating?: 1 | 2 | 3 | 4;
      latencyMs?: number;
      excludeForever?: boolean;
      settings?: Partial<BlitzSettings>;
    };

    if (body.action === "answer" && body.wordId) {
      const res = submitBlitzAnswer({
        wordId: body.wordId,
        rating: body.rating || 3,
        latencyMs: body.latencyMs,
        excludeForever: body.excludeForever,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (body.action === "undo") {
      const restored = undoLastBlitzEvent();
      if (!restored) {
        return NextResponse.json(
          { ok: false, error: "当前没有可撤销的记录" },
          { status: 404 }
        );
      }
      return NextResponse.json({ ok: true, restoredCard: restored });
    }

    if (body.action === "settings" && body.settings) {
      const updated = updateBlitzSettings(body.settings);
      return NextResponse.json({ ok: true, settings: updated });
    }

    if (body.action === "restore" && body.wordId) {
      restoreExcludedWord(body.wordId);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: "参数无效" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
