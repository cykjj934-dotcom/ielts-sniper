import { NextResponse } from "next/server";
import { undoLastReviewEvent } from "@/lib/db";

export async function POST() {
  try {
    const undone = undoLastReviewEvent();
    if (!undone) {
      return NextResponse.json(
        { ok: false, error: "当前没有可撤销的复习记录" },
        { status: 404 }
      );
    }
    return NextResponse.json({
      ok: true,
      messageZh: "已原子回滚上一题的 FSRS 与迁移状态！",
      ...undone,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
