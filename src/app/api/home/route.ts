import { NextResponse } from "next/server";
import {
  getDashboardData,
  getHomeCommandPayload,
  rollbackFsrsParamsToDefault,
  toggleDailyScheduleBlock,
  triggerFsrsCalibration,
} from "@/lib/db";

export async function GET() {
  try {
    const home = getHomeCommandPayload();
    const dashboard = getDashboardData();
    return NextResponse.json({ ok: true, home, dashboard });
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
      action?: string;
      dateKey?: string;
      blockId?: string;
      completed?: boolean;
    };

    if (body.action === "toggle_block" && body.blockId) {
      const dk = body.dateKey || new Date().toISOString().slice(0, 10);
      toggleDailyScheduleBlock(dk, body.blockId, Boolean(body.completed));
      return NextResponse.json({ ok: true });
    }

    if (body.action === "calibrate_fsrs") {
      const result = triggerFsrsCalibration();
      return NextResponse.json({ ok: true, calibration: result });
    }

    if (body.action === "rollback_fsrs") {
      rollbackFsrsParamsToDefault();
      return NextResponse.json({
        ok: true,
        messageZh: "已安全回滚至官方 FSRS 默认记忆权重 (v0-default)。",
      });
    }

    return NextResponse.json({ ok: false, error: "未知操作" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
