import { NextResponse } from "next/server";
import { rewriteLowVocabCoachSmart } from "@/lib/ai-client";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      input?: string;
      mode?: "WRITING_TASK2" | "SPEAKING_PART23";
    };
    const input = (body.input || "").trim();
    if (!input) {
      return NextResponse.json(
        { ok: false, error: "请输入中文思路或英文草稿" },
        { status: 400 }
      );
    }

    const result = await rewriteLowVocabCoachSmart({
      input,
      mode: body.mode === "SPEAKING_PART23" ? "SPEAKING_PART23" : "WRITING_TASK2",
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
