import { NextResponse } from "next/server";
import { getMenuByAdminToken, listMenuItems, listOrders } from "@/lib/db";
import { isLocalNetworkHost, lanBaseUrls } from "@/lib/network";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ adminToken: string }> }
) {
  const { adminToken } = await params;
  const menu = getMenuByAdminToken(adminToken);

  if (!menu) {
    return NextResponse.json({ error: "Menu not found" }, { status: 404 });
  }

  // The host the dashboard was opened on. Behind a proxy (Railway) the public
  // domain arrives in x-forwarded-host.
  const host = request.headers.get("x-forwarded-host")?.split(",")[0].trim() || request.headers.get("host") || "";
  const hostname = new URL(`http://${host}`).hostname;

  // Running on the laptop: give the iPad this computer's Wi-Fi addresses.
  // Hosted (e.g. Railway): return none, so the dashboard uses its own web
  // address, which is what the iPad should open too.
  const port = process.env.PORT || new URL(request.url).port || "3000";
  const ipadBaseUrls = isLocalNetworkHost(hostname) ? lanBaseUrls(port) : [];

  return NextResponse.json({
    menu,
    items: listMenuItems(menu.id),
    orders: listOrders(menu.id),
    ipadBaseUrls,
  });
}
