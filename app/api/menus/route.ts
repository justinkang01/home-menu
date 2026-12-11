import { NextRequest, NextResponse } from "next/server";
import { createMenu } from "@/lib/db";

type CreateMenuBody = {
  name: string;
  items?: { name: string; category?: string }[];
};

export async function POST(request: NextRequest) {
  const body = (await request.json()) as CreateMenuBody;
  const name = body.name?.trim();

  if (!name) {
    return NextResponse.json({ error: "Menu name is required" }, { status: 400 });
  }

  const items = (body.items ?? [])
    .map((item) => ({ name: item.name?.trim(), category: item.category?.trim() || null }))
    .filter((item): item is { name: string; category: string | null } => !!item.name);

  const menu = createMenu(name, items);
  return NextResponse.json({ adminToken: menu.admin_token, guestSlug: menu.guest_slug });
}
