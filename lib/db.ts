import "server-only";
import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { generateAdminToken, generateGuestSlug } from "@/lib/ids";
import type { MenuJsonItem } from "@/lib/menuJson";
import type { Menu, MenuItem, Order, OrderItem, OrderStatus } from "@/lib/types";

// Local SQLite database: a single file on the computer running the app.
// Default location is ./data/home-menu.db; set DATABASE_PATH to move it.
const DB_PATH = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "home-menu.db");

const SCHEMA = `
create table if not exists menus (
  id          text primary key,
  admin_token text not null unique,   -- long random secret in the admin URL
  guest_slug  text not null unique,   -- short public id in the iPad URL
  name        text not null,
  created_at  text not null
);

create table if not exists menu_items (
  id           text primary key,
  menu_id      text not null references menus(id) on delete cascade,
  category     text,
  name         text not null,
  description  text,
  is_available integer not null default 1,
  sort_order   integer not null default 0,
  created_at   text not null
);
create index if not exists menu_items_menu on menu_items (menu_id, sort_order);

create table if not exists orders (
  id         text primary key,
  menu_id    text not null references menus(id) on delete cascade,
  guest_name text not null,
  status     text not null default 'pending' check (status in ('pending','preparing','served')),
  note       text,
  created_at text not null,
  updated_at text not null
);
create index if not exists orders_menu on orders (menu_id, created_at desc);

create table if not exists order_items (
  id           text primary key,
  order_id     text not null references orders(id) on delete cascade,
  menu_item_id text references menu_items(id) on delete set null,
  item_name    text not null,         -- copy of the name, survives menu changes
  quantity     integer not null default 1 check (quantity > 0),
  created_at   text not null
);
create index if not exists order_items_order on order_items (order_id);
`;

// One connection per server process (kept on globalThis so dev reloads reuse it).
const globalForDb = globalThis as unknown as { homeMenuDb?: Database.Database };

function db(): Database.Database {
  if (!globalForDb.homeMenuDb) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const conn = new Database(DB_PATH);
    conn.pragma("journal_mode = WAL");
    conn.pragma("foreign_keys = ON");
    conn.exec(SCHEMA);
    globalForDb.homeMenuDb = conn;
  }
  return globalForDb.homeMenuDb;
}

const now = () => new Date().toISOString();
const newId = () => crypto.randomUUID();

type MenuItemRow = Omit<MenuItem, "is_available"> & { is_available: number };
const toMenuItem = (row: MenuItemRow): MenuItem => ({ ...row, is_available: row.is_available === 1 });

// ---- Menus ----

export function getMenuByAdminToken(adminToken: string): Menu | null {
  return (db().prepare("select * from menus where admin_token = ?").get(adminToken) as Menu) ?? null;
}

export function getMenuBySlug(guestSlug: string): Menu | null {
  return (db().prepare("select * from menus where guest_slug = ?").get(guestSlug) as Menu) ?? null;
}

export function createMenu(name: string, items: { name: string; category: string | null }[]): Menu {
  const menu: Menu = {
    id: newId(),
    admin_token: generateAdminToken(),
    guest_slug: generateGuestSlug(),
    name,
    created_at: now(),
  };
  db().transaction(() => {
    db()
      .prepare("insert into menus (id, admin_token, guest_slug, name, created_at) values (?, ?, ?, ?, ?)")
      .run(menu.id, menu.admin_token, menu.guest_slug, menu.name, menu.created_at);
    insertItems(
      menu.id,
      items.map((i) => ({ ...i, description: null, is_available: true }))
    );
  })();
  return menu;
}

// ---- Menu items ----

export function listMenuItems(menuId: string, { availableOnly = false } = {}): MenuItem[] {
  const rows = db()
    .prepare(
      `select * from menu_items where menu_id = ? ${availableOnly ? "and is_available = 1" : ""}
       order by sort_order, created_at`
    )
    .all(menuId) as MenuItemRow[];
  return rows.map(toMenuItem);
}

function insertItems(menuId: string, items: MenuJsonItem[], startOrder = 0): number {
  const insert = db().prepare(
    `insert into menu_items (id, menu_id, category, name, description, is_available, sort_order, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const createdAt = now();
  items.forEach((item, index) =>
    insert.run(newId(), menuId, item.category, item.name, item.description, item.is_available ? 1 : 0, startOrder + index, createdAt)
  );
  return items.length;
}

export function addMenuItem(
  menuId: string,
  item: { name: string; category: string | null; description: string | null }
): MenuItem {
  const { next } = db()
    .prepare("select coalesce(max(sort_order) + 1, 0) as next from menu_items where menu_id = ?")
    .get(menuId) as { next: number };
  const id = newId();
  db()
    .prepare(
      `insert into menu_items (id, menu_id, category, name, description, is_available, sort_order, created_at)
       values (?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(id, menuId, item.category, item.name, item.description, next, now());
  return toMenuItem(db().prepare("select * from menu_items where id = ?").get(id) as MenuItemRow);
}

export function updateMenuItem(
  menuId: string,
  itemId: string,
  updates: Partial<Pick<MenuItem, "name" | "category" | "description" | "is_available" | "sort_order">>
): MenuItem | null {
  const columns = Object.keys(updates) as (keyof typeof updates)[];
  if (columns.length > 0) {
    const values = columns.map((c) => (c === "is_available" ? (updates[c] ? 1 : 0) : updates[c]));
    db()
      .prepare(`update menu_items set ${columns.map((c) => `${c} = ?`).join(", ")} where id = ? and menu_id = ?`)
      .run(...values, itemId, menuId);
  }
  const row = db().prepare("select * from menu_items where id = ? and menu_id = ?").get(itemId, menuId);
  return row ? toMenuItem(row as MenuItemRow) : null;
}

export function deleteMenuItem(menuId: string, itemId: string) {
  db().prepare("delete from menu_items where id = ? and menu_id = ?").run(itemId, menuId);
}

// Swap the whole menu in one transaction. Past orders keep their item names.
export function replaceMenuItems(menuId: string, items: MenuJsonItem[]): number {
  return db().transaction(() => {
    db().prepare("delete from menu_items where menu_id = ?").run(menuId);
    return insertItems(menuId, items);
  })();
}

// ---- Orders ----

const MAX_ORDERS_SHOWN = 200;

export function listOrders(menuId: string): Order[] {
  const orders = db()
    .prepare("select * from orders where menu_id = ? order by created_at desc limit ?")
    .all(menuId, MAX_ORDERS_SHOWN) as Omit<Order, "order_items">[];
  if (orders.length === 0) return [];

  const items = db()
    .prepare(
      `select oi.* from order_items oi join orders o on o.id = oi.order_id
       where o.menu_id = ? order by oi.created_at`
    )
    .all(menuId) as OrderItem[];
  const itemsByOrder = new Map<string, OrderItem[]>();
  for (const item of items) {
    itemsByOrder.set(item.order_id, [...(itemsByOrder.get(item.order_id) ?? []), item]);
  }
  return orders.map((o) => ({ ...o, order_items: itemsByOrder.get(o.id) ?? [] }));
}

function getOrder(menuId: string, orderId: string): Order | null {
  const order = db()
    .prepare("select * from orders where id = ? and menu_id = ?")
    .get(orderId, menuId) as Omit<Order, "order_items"> | undefined;
  if (!order) return null;
  const items = db()
    .prepare("select * from order_items where order_id = ? order by created_at")
    .all(orderId) as OrderItem[];
  return { ...order, order_items: items };
}

// Creates the order from items that are on this menu and available.
// Returns null if none of the requested items qualify.
export function createOrder(
  menuId: string,
  guestName: string,
  lines: { menu_item_id: string; quantity: number }[]
): Order | null {
  const available = new Map(listMenuItems(menuId, { availableOnly: true }).map((i) => [i.id, i]));
  const validLines = lines.filter((l) => available.has(l.menu_item_id));
  if (validLines.length === 0) return null;

  const orderId = newId();
  const createdAt = now();
  db().transaction(() => {
    db()
      .prepare(
        `insert into orders (id, menu_id, guest_name, status, created_at, updated_at)
         values (?, ?, ?, 'pending', ?, ?)`
      )
      .run(orderId, menuId, guestName, createdAt, createdAt);
    const insertLine = db().prepare(
      `insert into order_items (id, order_id, menu_item_id, item_name, quantity, created_at)
       values (?, ?, ?, ?, ?, ?)`
    );
    for (const line of validLines) {
      insertLine.run(newId(), orderId, line.menu_item_id, available.get(line.menu_item_id)!.name, line.quantity, createdAt);
    }
  })();
  return getOrder(menuId, orderId);
}

export function setOrderStatus(menuId: string, orderId: string, status: OrderStatus): Order | null {
  db()
    .prepare("update orders set status = ?, updated_at = ? where id = ? and menu_id = ?")
    .run(status, now(), orderId, menuId);
  return getOrder(menuId, orderId);
}
