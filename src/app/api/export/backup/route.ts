import { NextResponse } from "next/server";
import { exportFullJsonBackup } from "@/lib/db";

export async function GET() {
  try {
    const backup = exportFullJsonBackup();
    return new NextResponse(JSON.stringify(backup, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="ielts-sniper-v2-backup.json"',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
