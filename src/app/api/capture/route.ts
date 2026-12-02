import { NextResponse } from "next/server";
import {
  getSprintSettingsInternal,
  insertOrUpdateCard,
} from "@/lib/db";
import { enrichWordSmart } from "@/lib/ai-client";
import { TrackType } from "@/types";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Capture-Token",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  try {
    const origin = req.headers.get("origin") || "";
    const isLocalSameOrigin =
      !origin ||
      origin.startsWith("http://127.0.0.1:") ||
      origin.startsWith("http://localhost:");

    const { searchParams } = new URL(req.url);
    const providedToken =
      req.headers.get("x-capture-token") || searchParams.get("token") || "";
    const settings = getSprintSettingsInternal();

    if (!isLocalSameOrigin && providedToken !== settings.captureToken) {
      return NextResponse.json(
        { ok: false, error: "外部跨源划词需附带有效 X-Capture-Token" },
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const body = (await req.json()) as {
      word?: string;
      sentence?: string;
      translation?: string;
      source?: string;
      passageTitle?: string;
      track?: TrackType;
      force?: boolean;
    };

    const word = (body.word || "").trim();
    const sentence = (body.sentence || word).trim();
    if (!word) {
      return NextResponse.json(
        { ok: false, error: "缺少 word 参数" },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const enriched = await enrichWordSmart(word, sentence);

    if (enriched.skipWarning && !body.force) {
      return NextResponse.json(
        {
          ok: true,
          skipped: true,
          skipWarning: enriched.skipWarning,
          enriched,
        },
        { headers: CORS_HEADERS }
      );
    }

    const saved = insertOrUpdateCard({
      lemma: enriched.lemma,
      surfaceForm: enriched.surfaceForm,
      pos: enriched.pos,
      itemType: enriched.itemType,
      ipa: enriched.ipa,
      contextSentence: sentence,
      sentenceTranslationZh: body.translation || enriched.sentenceTranslationZh,
      contextualMeaningZh: enriched.contextualMeaningZh,
      ieltsSynonyms: enriched.ieltsSynonyms,
      track: body.track || enriched.recommendedTrack,
      sourceTag: body.passageTitle || body.source || "剑雅真题一键采词",
      wordRoot: enriched.wordRoot,
      homophones: enriched.homophones,
      confusables: enriched.confusables,
      nuanceNote: enriched.nuanceNote,
      isPolysemyTrap: enriched.isPolysemyTrap,
      frequencyBand: enriched.frequencyBand,
    });

    return NextResponse.json(
      {
        ok: true,
        skipped: false,
        created: saved.created,
        card: saved.card,
        enriched,
      },
      { headers: CORS_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
