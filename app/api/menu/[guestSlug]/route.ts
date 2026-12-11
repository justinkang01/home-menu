import { NextResponse } from "next/server";
import { getMenuBySlug, listMenuItems } from "@/lib/db";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ guestSlug: string }> }
) {
  const { guestSlug } = await params;
  const menu = getMenuBySlug(guestSlug);

  if (!menu) {
    return NextResponse.json({ error: "Menu not found" }, { status: 404 });
  }

  const items = listMenuItems(menu.id, { availableOnly: true }).map(
    ({ id, name, category, description, options, is_available, sort_order }) => ({
      id,
      name,
      category,
      description,
      options,
      is_available,
      sort_order,
    })
  );

  return NextResponse.json({
    menu: { id: menu.id, name: menu.name, guest_slug: menu.guest_slug },
    items,
  });
}
