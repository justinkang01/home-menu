import { NextResponse } from "next/server";
import { getMenuByAdminToken } from "@/lib/adminAuth";
import { listPresets } from "@/lib/menuPresets";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ adminToken: string }> }
) {
  const { adminToken } = await params;
  const menu = await getMenuByAdminToken(adminToken);

  if (!menu) {
    return NextResponse.json({ error: "Menu not found" }, { status: 404 });
  }

  return NextResponse.json({ presets: await listPresets() });
}
