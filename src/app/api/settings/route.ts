import { NextResponse } from "next/server";
import {
  getSprintSettingsForClient,
  updateSprintSettings,
} from "@/lib/db";
import { SprintSettings } from "@/types";

export async function GET() {
  try {
    const settings = getSprintSettingsForClient();
    return NextResponse.json({ ok: true, settings });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    const body = (await req.json()) as Partial<SprintSettings>;
    const updated = updateSprintSettings(body);
    return NextResponse.json({ ok: true, settings: updated });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 }
    );
  }
}
