import { NextResponse } from "next/server";
import { extractVisionOcrWordsSmart } from "@/lib/ai-client";
import { enrichWordOffline } from "@/lib/nlp-offline";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { imageDataUrl?: string };
    if (!body.imageDataUrl) {
      return NextResponse.json({ ok: false, error: "缺少图像数据" }, { status: 400 });
    }
    const vision = await extractVisionOcrWordsSmart(body.imageDataUrl);
    const candidates = vision.items.map((it) => ({
      ...enrichWordOffline(it.word, it.sentence),
      contextSentence: it.sentence,
    }));
    return NextResponse.json({
      ok: true,
      usedVisionLlm: vision.usedVisionLlm,
      candidates,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
