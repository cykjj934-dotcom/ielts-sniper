import { NextResponse } from "next/server";
import { generateAnkiTsv } from "@/lib/db";

export async function GET() {
  try {
    const tsv = generateAnkiTsv();
    return new NextResponse(tsv, {
      status: 200,
      headers: {
        "Content-Type": "text/tab-separated-values; charset=utf-8",
        "Content-Disposition": 'attachment; filename="ielts-sniper-v2-anki.tsv"',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
