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
  options      text,                  -- JSON list, e.g. ["iced","hot"]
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
  option       text,                  -- chosen option, e.g. 'iced'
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
    addMissingColumns(conn);
    globalForDb.homeMenuDb = conn;
  }
  return globalForDb.homeMenuDb;
}

// Upgrades database files created before a column existed.
function addMissingColumns(conn: Database.Database) {
  const added: [table: string, column: string, type: string][] = [
    ["menu_items", "options", "text"],
    ["order_items", "option", "text"],
  ];
  for (const [table, column, type] of added) {
    const columns = conn.prepare(`pragma table_info(${table})`).all() as { name: string }[];
    if (!columns.some((c) => c.name === column)) {
      conn.exec(`alter table ${table} add column ${column} ${type}`);
    }
  }
}

const now = () => new Date().toISOString();
const newId = () => crypto.randomUUID();

type MenuItemRow = Omit<MenuItem, "is_available" | "options"> & { is_available: number; options: string | null };
const toMenuItem = (row: MenuItemRow): MenuItem => ({
  ...row,
  options: row.options ? (JSON.parse(row.options) as string[]) : [],
  is_available: row.is_available === 1,
});
const optionsJson = (options: string[]) => (options.length > 0 ? JSON.stringify(options) : null);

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
      items.map((i) => ({ ...i, description: null, options: [], is_available: true }))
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
    `insert into menu_items (id, menu_id, category, name, description, options, is_available, sort_order, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const createdAt = now();
  items.forEach((item, index) =>
    insert.run(
      newId(),
      menuId,
      item.category,
      item.name,
      item.description,
      optionsJson(item.options),
      item.is_available ? 1 : 0,
      startOrder + index,
      createdAt
    )
  );
  return items.length;
}

export function addMenuItem(
  menuId: string,
  item: { name: string; category: string | null; description: string | null; options?: string[] }
): MenuItem {
  const { next } = db()
    .prepare("select coalesce(max(sort_order) + 1, 0) as next from menu_items where menu_id = ?")
    .get(menuId) as { next: number };
  const id = newId();
  db()
    .prepare(
      `insert into menu_items (id, menu_id, category, name, description, options, is_available, sort_order, created_at)
       values (?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(id, menuId, item.category, item.name, item.description, optionsJson(item.options ?? []), next, now());
  return toMenuItem(db().prepare("select * from menu_items where id = ?").get(id) as MenuItemRow);
}

export function updateMenuItem(
  menuId: string,
  itemId: string,
  updates: Partial<Pick<MenuItem, "name" | "category" | "description" | "options" | "is_available" | "sort_order">>
): MenuItem | null {
  const columns = Object.keys(updates) as (keyof typeof updates)[];
  if (columns.length > 0) {
    const values = columns.map((c) =>
      c === "is_available" ? (updates[c] ? 1 : 0) : c === "options" ? optionsJson(updates.options!) : updates[c]
    );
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

// Every ordered item, oldest first, for the CSV export (no 200-order limit).
export type OrderLineRow = {
  order_id: string;
  guest_name: string;
  status: OrderStatus;
  created_at: string;
  item_name: string;
  option: string | null;
  quantity: number;
};

export function listAllOrderLines(menuId: string): OrderLineRow[] {
  return db()
    .prepare(
      `select o.id as order_id, o.guest_name, o.status, o.created_at,
              oi.item_name, oi.option, oi.quantity
       from orders o join order_items oi on oi.order_id = o.id
       where o.menu_id = ?
       order by o.created_at, oi.created_at, oi.rowid`
    )
    .all(menuId) as OrderLineRow[];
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

// Works out which option a line is ordered with. Items with one option always
// get it; items with several need one of them picked; others get none.
function resolveOption(item: MenuItem, requested: string | null): string | null | undefined {
  if (item.options.length === 0) return null;
  if (item.options.length === 1) return item.options[0];
  return item.options.find((o) => o.toLowerCase() === requested?.trim().toLowerCase()); // undefined = invalid
}

// Creates the order from items that are on this menu and available. If any
// item was 86'd (or removed) since the guest added it, nothing is ordered and
// the sold-out names come back so the iPad can tell the guest. A missing or
// unknown option is also an error.
export function createOrder(
  menuId: string,
  guestName: string,
  lines: { menu_item_id: string; option: string | null; quantity: number }[]
): { order: Order } | { error: string; soldOut?: string[] } {
  const allItems = new Map(listMenuItems(menuId).map((i) => [i.id, i]));
  const soldOut = Array.from(
    new Set(
      lines
        .map((l) => allItems.get(l.menu_item_id))
        .filter((item) => !item || !item.is_available)
        .map((item) => item?.name ?? "An item")
    )
  );
  if (soldOut.length > 0) {
    return { error: `${soldOut.join(", ")} just sold out`, soldOut };
  }

  const validLines: { item: MenuItem; option: string | null; quantity: number }[] = [];
  for (const line of lines) {
    const item = allItems.get(line.menu_item_id)!;
    const option = resolveOption(item, line.option);
    if (option === undefined) {
      return { error: `Choose ${item.options.join(" or ")} for ${item.name}` };
    }
    validLines.push({ item, option, quantity: line.quantity });
  }
  if (validLines.length === 0) return { error: "No valid items in order" };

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
      `insert into order_items (id, order_id, menu_item_id, item_name, option, quantity, created_at)
       values (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const line of validLines) {
      insertLine.run(newId(), orderId, line.item.id, line.item.name, line.option, line.quantity, createdAt);
    }
  })();
  return { order: getOrder(menuId, orderId)! };
}

export function setOrderStatus(menuId: string, orderId: string, status: OrderStatus): Order | null {
  db()
    .prepare("update orders set status = ?, updated_at = ? where id = ? and menu_id = ?")
    .run(status, now(), orderId, menuId);
  return getOrder(menuId, orderId);
}
