import { NextResponse } from "next/server";
import { deleteMenuItem, getMenuByAdminToken, updateMenuItem } from "@/lib/db";
import { normalizeOptions } from "@/lib/menuJson";
import type { MenuItem } from "@/lib/types";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ adminToken: string; itemId: string }> }
) {
  const { adminToken, itemId } = await params;
  const menu = getMenuByAdminToken(adminToken);

  if (!menu) {
    return NextResponse.json({ error: "Menu not found" }, { status: 404 });
  }

  const body = await request.json();
  const updates: Partial<
    Pick<MenuItem, "name" | "category" | "description" | "options" | "is_available" | "sort_order">
  > = {};

  if (typeof body.name === "string" && body.name.trim()) updates.name = body.name.trim();
  if (typeof body.category === "string") updates.category = body.category.trim() || null;
  if (typeof body.description === "string") updates.description = body.description.trim() || null;
  if (body.options !== undefined) {
    try {
      updates.options = normalizeOptions(body.options);
    } catch (err) {
      return NextResponse.json({ error: (err as Error).message }, { status: 400 });
    }
  }
  if (typeof body.is_available === "boolean") updates.is_available = body.is_available;
  if (typeof body.sort_order === "number") updates.sort_order = body.sort_order;

  const item = updateMenuItem(menu.id, itemId, updates);

  if (!item) {
    return NextResponse.json({ error: "Item not found" }, { status: 404 });
  }

  return NextResponse.json({ item });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ adminToken: string; itemId: string }> }
) {
  const { adminToken, itemId } = await params;
  const menu = getMenuByAdminToken(adminToken);

  if (!menu) {
    return NextResponse.json({ error: "Menu not found" }, { status: 404 });
  }

  deleteMenuItem(menu.id, itemId);
  return NextResponse.json({ ok: true });
}
