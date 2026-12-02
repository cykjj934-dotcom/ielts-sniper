import { NextResponse } from "next/server";
import {
  buildChatGptTutorContextPack,
  validateAndImportExternalPack,
} from "@/lib/ai-client";

export async function GET() {
  try {
    const pack = buildChatGptTutorContextPack();
    return NextResponse.json({ ok: true, pack });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { rawJsonText?: string };
    if (!body.rawJsonText) {
      return NextResponse.json(
        { ok: false, error: "请粘贴结构化 JSON 内容" },
        { status: 400 }
      );
    }
    const imported = validateAndImportExternalPack(body.rawJsonText);
    return NextResponse.json({ ok: true, ...imported });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 400 }
    );
  }
}
