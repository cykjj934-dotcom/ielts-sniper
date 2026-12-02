import { NextResponse } from "next/server";
import { enrichWordSmart } from "@/lib/ai-client";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { word?: string; sentence?: string };
    const word = (body.word || "").trim();
    const sentence = (body.sentence || word).trim();
    if (!word) {
      return NextResponse.json({ ok: false, error: "缺少单词" }, { status: 400 });
    }
    const enriched = await enrichWordSmart(word, sentence);
    return NextResponse.json({ ok: true, enriched });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
