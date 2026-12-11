import { NextResponse } from "next/server";
import { addMenuItem, getMenuByAdminToken } from "@/lib/db";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ adminToken: string }> }
) {
  const { adminToken } = await params;
  const menu = getMenuByAdminToken(adminToken);

  if (!menu) {
    return NextResponse.json({ error: "Menu not found" }, { status: 404 });
  }

  const body = await request.json();
  const name = body.name?.trim();

  if (!name) {
    return NextResponse.json({ error: "Item name is required" }, { status: 400 });
  }

  const item = addMenuItem(menu.id, {
    name,
    category: body.category?.trim() || null,
    description: body.description?.trim() || null,
  });

  return NextResponse.json({ item });
}
