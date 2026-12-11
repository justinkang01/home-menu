"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Image from "next/image";

type PublicMenuItem = {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  options: string[];
  is_available: boolean;
  sort_order: number;
};

type Step = "menu" | "name" | "done";

const RESET_SECONDS = 6;
const MAX_QUANTITY = 20;
const MENU_REFRESH_MS = 3000; // how often the iPad checks for 86'd / changed items
const SOLD_OUT_NOTICE_MS = 5000;

// Items with two or more options (e.g. iced / hot) are picked per option;
// an item with one option always uses it; others have no option.
const choicesFor = (item: PublicMenuItem): (string | null)[] =>
  item.options.length >= 2 ? item.options : [item.options[0] ?? null];
const cartKey = (itemId: string, option: string | null) => `${itemId}|${option ?? ""}`;

// Kiosk-style ordering page, meant to stay open on a shared iPad at the counter.
// Flow: pick items -> enter name -> confirmation -> back to the menu after 6s.
export default function KioskMenuPage() {
  const { guestSlug } = useParams<{ guestSlug: string }>();

  const [menuName, setMenuName] = useState("");
  const [items, setItems] = useState<PublicMenuItem[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);

  const [step, setStep] = useState<Step>("menu");
  const [cart, setCart] = useState<Record<string, number>>({}); // cartKey -> quantity
  const [pickingFor, setPickingFor] = useState<PublicMenuItem | null>(null); // option popup
  const [pickDraft, setPickDraft] = useState<Record<string, number>>({}); // option -> qty, not yet in cart
  const [name, setName] = useState("");
  const [placingOrder, setPlacingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [confirmedName, setConfirmedName] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(RESET_SECONDS);
  const [soldOutNotice, setSoldOutNotice] = useState<string | null>(null);

  // Latest cart/items for loadMenu, which runs on a timer.
  const cartRef = useRef(cart);
  const itemsRef = useRef(items);
  useEffect(() => {
    cartRef.current = cart;
    itemsRef.current = items;
  }, [cart, items]);

  const loadMenu = useCallback(async () => {
    try {
      const res = await fetch(`/api/menu/${guestSlug}`, { cache: "no-store" });
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      const loaded = data.items as PublicMenuItem[];
      setMenuName(data.menu.name);
      setItems(loaded);

      // Drop anything from the cart that was 86'd or whose options changed,
      // and tell the guest what happened.
      const validKeys = new Set(loaded.flatMap((item) => choicesFor(item).map((o) => cartKey(item.id, o))));
      const removedKeys = Object.keys(cartRef.current).filter((key) => !validKeys.has(key));
      if (removedKeys.length > 0) {
        const names = Array.from(
          new Set(
            removedKeys.map((key) => itemsRef.current.find((i) => i.id === key.split("|")[0])?.name ?? "An item")
          )
        );
        setCart((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => validKeys.has(key))));
        setSoldOutNotice(`Sorry, ${names.join(" and ")} just sold out and ${names.length === 1 ? "was" : "were"} removed from your order.`);
      }
    } finally {
      setLoading(false);
    }
  }, [guestSlug]);

  useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  // Keep the iPad in sync when the host 86's an item or loads a new menu:
  // check every few seconds while ordering, and right away when the iPad wakes.
  useEffect(() => {
    if (step === "done") return;
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") loadMenu();
    };
    const interval = setInterval(refreshIfVisible, MENU_REFRESH_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener("focus", refreshIfVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener("focus", refreshIfVisible);
    };
  }, [step, loadMenu]);

  useEffect(() => {
    if (!soldOutNotice) return;
    const timer = setTimeout(() => setSoldOutNotice(null), SOLD_OUT_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [soldOutNotice]);

  const resetForNextGuest = useCallback(() => {
    setCart({});
    setPickingFor(null);
    setSoldOutNotice(null);
    setName("");
    setConfirmedName("");
    setOrderError(null);
    setStep("menu");
    loadMenu(); // pick up any items the host added or 86'd
  }, [loadMenu]);

  // After an order goes through, count down and return to the menu.
  useEffect(() => {
    if (step !== "done") return;
    if (secondsLeft <= 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- countdown finished
      resetForNextGuest();
      return;
    }
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [step, secondsLeft, resetForNextGuest]);

  function updateCartQuantity(key: string, delta: number) {
    setCart((prev) => {
      const next = Math.min(MAX_QUANTITY, Math.max(0, (prev[key] ?? 0) + delta));
      const updated = { ...prev, [key]: next };
      if (next === 0) delete updated[key];
      return updated;
    });
  }

  const cartLines = useMemo(
    () =>
      items.flatMap((item) =>
        choicesFor(item)
          .map((option) => ({ item, option, quantity: cart[cartKey(item.id, option)] ?? 0 }))
          .filter((line) => line.quantity > 0)
      ),
    [items, cart]
  );
  const cartCount = cartLines.reduce((sum, line) => sum + line.quantity, 0);

  // If everything in the order sold out while reviewing it, go back to the menu.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to items selling out
    if (step === "name" && cartCount === 0) setStep("menu");
  }, [step, cartCount]);

  // Close the iced/hot popup if that drink sells out while it's open.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to items selling out
    if (pickingFor && !items.some((i) => i.id === pickingFor.id)) setPickingFor(null);
  }, [pickingFor, items]);

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (placingOrder || cartCount === 0) return;
    if (!trimmedName) {
      setOrderError("Please enter your name.");
      return;
    }

    setPlacingOrder(true);
    setOrderError(null);
    try {
      const res = await fetch(`/api/menu/${guestSlug}/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          items: cartLines.map(({ item, option, quantity }) => ({ menu_item_id: item.id, option, quantity })),
        }),
      });

      if (res.status === 409) {
        // Something sold out while the guest was ordering: refresh the menu,
        // which removes it from the order and shows the sold-out message.
        setOrderError("Part of your order just sold out. Please check it and send again.");
        await loadMenu();
        return;
      }
      if (!res.ok) {
        setOrderError("Something went wrong placing your order. Please try again.");
        return;
      }

      setConfirmedName(trimmedName);
      setSecondsLeft(RESET_SECONDS);
      setStep("done");
    } catch {
      setOrderError("Couldn't reach the server. Check the Wi-Fi and try again.");
    } finally {
      setPlacingOrder(false);
    }
  }

  if (loading) {
    return (
      <main className="flex flex-1 items-center justify-center px-6">
        <p className="text-lg text-muted">Loading menu...</p>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
        <h1 className="text-2xl font-semibold">Menu not found</h1>
        <p className="text-base text-muted">Double check the link for this iPad.</p>
      </main>
    );
  }

  if (step === "done") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
        <div className="flex h-24 w-24 items-center justify-center rounded-full bg-accent text-5xl text-accent-foreground">
          &#10003;
        </div>
        <div className="flex flex-col gap-2">
          <h1 className="text-4xl font-semibold">Thanks, {confirmedName}!</h1>
          <p className="text-xl text-muted">Your order is in. We&apos;ll call your name when it&apos;s ready.</p>
        </div>
        <p className="text-base text-muted">Back to the menu in {secondsLeft}s</p>
        <button
          onClick={resetForNextGuest}
          className="rounded-xl border border-border bg-white px-6 py-3 text-lg font-medium active:bg-border-soft"
        >
          Start a new order
        </button>
      </main>
    );
  }

  const categories = Array.from(new Set(items.map((i) => i.category || "Menu")));

  // Landscape: categories sit side by side (Drinks | Food) so the whole menu fits
  // on screen without scrolling. Portrait: categories stack, items in two columns.
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-8 pt-10 pb-36 landscape:gap-5 landscape:pt-6 landscape:pb-28">
      <header className="flex flex-col gap-3 landscape:flex-row landscape:items-end landscape:gap-6">
        <h1>
          <Image
            src="/cafe-205-logo.svg"
            alt={menuName || "cafe 205"}
            width={96}
            height={91}
            preload
            className="h-24 w-auto landscape:h-16"
          />
        </h1>
        <p className="text-lg text-muted">Tap what you&apos;d like, then place your order.</p>
      </header>

      <section
        className="flex flex-col gap-8 landscape:grid landscape:grid-cols-[repeat(var(--columns),minmax(0,1fr))] landscape:items-start landscape:gap-6"
        style={{ "--columns": Math.max(1, Math.min(categories.length, 3)) } as React.CSSProperties}
      >
        {categories.map((category) => (
          <div key={category} className="flex flex-col gap-3">
            <h2 className="text-base font-semibold tracking-wide text-muted uppercase">
              {category}
            </h2>
            <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 landscape:grid-cols-1">
              {items
                .filter((i) => (i.category || "Menu") === category)
                .map((item) => (
                  <MenuItemCard
                    key={item.id}
                    item={item}
                    quantityFor={(option) => cart[cartKey(item.id, option)] ?? 0}
                    onChange={(option, delta) => updateCartQuantity(cartKey(item.id, option), delta)}
                    onPickOption={() => {
                      setPickDraft({});
                      setPickingFor(item);
                    }}
                  />
                ))}
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <p className="text-lg text-muted">Nothing on the menu right now.</p>
        )}
      </section>

      {soldOutNotice && (
        <div
          role="status"
          className="fixed inset-x-0 top-6 z-20 mx-auto w-fit max-w-[90vw] rounded-xl bg-foreground px-6 py-4 text-lg text-white shadow-lg"
        >
          {soldOutNotice}
        </div>
      )}

      {cartCount > 0 && step === "menu" && (
        <div className="fixed inset-x-0 bottom-0 border-t border-border bg-white px-8 py-4">
          <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4">
            <span className="text-xl">
              {cartCount} {cartCount === 1 ? "item" : "items"}
            </span>
            <div className="flex items-center gap-3">
              <button
                onClick={() => setCart({})}
                className="rounded-xl px-5 py-3 text-lg text-muted active:bg-border-soft"
              >
                Clear
              </button>
              <button
                onClick={() => {
                  setOrderError(null);
                  setStep("name");
                }}
                className="rounded-xl bg-accent px-8 py-3 text-lg font-semibold text-accent-foreground active:bg-accent-hover"
              >
                Place order
              </button>
            </div>
          </div>
        </div>
      )}

      {pickingFor && step === "menu" && (
        <div
          className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 px-6"
          onClick={() => setPickingFor(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-md flex-col gap-5 rounded-2xl bg-background p-8 shadow-xl"
          >
            <div>
              <h2 className="text-2xl font-semibold">{pickingFor.name}</h2>
              <p className="mt-1 text-lg text-muted">How would you like it?</p>
            </div>
            <div className="flex flex-col gap-3">
              {pickingFor.options.map((option) => {
                const quantity = pickDraft[option] ?? 0;
                const change = (delta: number) =>
                  setPickDraft((prev) => ({
                    ...prev,
                    [option]: Math.min(MAX_QUANTITY, Math.max(0, (prev[option] ?? 0) + delta)),
                  }));
                return (
                  <div
                    key={option}
                    className={`flex min-h-20 items-center justify-between gap-3 rounded-xl border-2 bg-white px-5 py-3 ${
                      quantity > 0 ? "border-accent" : "border-border"
                    }`}
                  >
                    <button
                      onClick={() => change(1)}
                      className="min-w-0 flex-1 self-stretch text-left text-2xl font-medium capitalize"
                    >
                      {option}
                    </button>
                    <Stepper label={`${option} ${pickingFor.name}`} quantity={quantity} onChange={change} />
                  </div>
                );
              })}
            </div>
            {(() => {
              const draftCount = Object.values(pickDraft).reduce((sum, qty) => sum + qty, 0);
              return (
                <div className="flex gap-3">
                  <button
                    onClick={() => setPickingFor(null)}
                    className="flex-1 rounded-xl border border-border bg-white px-4 py-3 text-lg active:bg-border-soft"
                  >
                    Cancel
                  </button>
                  <button
                    disabled={draftCount === 0}
                    onClick={() => {
                      for (const [option, qty] of Object.entries(pickDraft)) {
                        if (qty > 0) updateCartQuantity(cartKey(pickingFor.id, option), qty);
                      }
                      setPickingFor(null);
                    }}
                    className="flex-[2] rounded-xl bg-accent px-4 py-3 text-lg font-semibold text-accent-foreground active:bg-accent-hover disabled:bg-border disabled:text-muted"
                  >
                    Add to order
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {step === "name" && (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 px-6">
          <form
            onSubmit={placeOrder}
            className="flex w-full max-w-lg flex-col gap-5 rounded-2xl bg-background p-8 shadow-xl"
          >
            <h2 className="text-2xl font-semibold">Your order</h2>
            <ul className="flex flex-col gap-1 text-lg">
              {cartLines.map(({ item, option, quantity }) => (
                <li key={cartKey(item.id, option)} className="flex justify-between gap-4">
                  <span>
                    {item.name}
                    {option && <span className="text-muted"> ({option})</span>}
                  </span>
                  <span className="text-muted">&times;{quantity}</span>
                </li>
              ))}
            </ul>
            <label className="flex flex-col gap-2">
              <span className="text-lg font-medium">Name for the order</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                maxLength={40}
                autoFocus
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="words"
                spellCheck={false}
                enterKeyHint="send"
                className="rounded-xl border-2 border-border bg-white px-4 py-3 text-xl"
              />
            </label>
            {orderError && <p className="text-base text-danger">{orderError}</p>}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep("menu")}
                className="flex-1 rounded-xl border border-border bg-white px-4 py-3 text-lg active:bg-border-soft"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={placingOrder || !name.trim()}
                className="flex-[2] rounded-xl bg-accent px-4 py-3 text-lg font-semibold text-accent-foreground active:bg-accent-hover disabled:opacity-50"
              >
                {placingOrder ? "Sending..." : "Send order"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}

function MenuItemCard({
  item,
  quantityFor,
  onChange,
  onPickOption,
}: {
  item: PublicMenuItem;
  quantityFor: (option: string | null) => number;
  onChange: (option: string | null, delta: number) => void;
  onPickOption: () => void; // opens the iced/hot popup for items with options
}) {
  const pickOne = item.options.length >= 2;
  const fixedOption = pickOne ? null : (item.options[0] ?? null);
  const total = choicesFor(item).reduce((sum, option) => sum + quantityFor(option), 0);
  const add = () => (pickOne ? onPickOption() : onChange(fixedOption, 1));

  const title = (
    <>
      <p className="flex flex-wrap items-center gap-2 text-xl font-medium">
        {item.name}
        {fixedOption && (
          <span className="rounded-full bg-border-soft px-2.5 py-0.5 text-sm font-medium tracking-wide text-muted uppercase">
            {fixedOption}
          </span>
        )}
      </p>
      {item.description && <p className="mt-1 text-base text-muted">{item.description}</p>}
      {/* Show the choices up front, e.g. "iced | hot", so guests know before tapping. */}
      {pickOne && <p className="mt-1 text-base text-muted">{item.options.join(" | ")}</p>}
    </>
  );

  return (
    <div
      className={`flex min-h-20 items-center justify-between gap-3 rounded-xl border-2 bg-white px-5 py-3 transition-colors ${
        total > 0 ? "border-accent" : "border-border"
      }`}
    >
      <button onClick={add} className="min-w-0 flex-1 self-stretch text-left">
        {title}
      </button>
      {pickOne ? (
        <div className="flex shrink-0 items-center gap-2">
          {/* One tag per chosen option, e.g. "Iced 1 −"; tapping it removes one. */}
          {item.options
            .filter((option) => quantityFor(option) > 0)
            .map((option) => (
              <button
                key={option}
                onClick={() => onChange(option, -1)}
                aria-label={`Remove one ${option} ${item.name}`}
                className="flex h-10 items-center gap-1.5 rounded-full border border-accent bg-background pr-2 pl-3 text-base capitalize active:bg-border-soft"
              >
                {option}
                <span className="font-semibold">{quantityFor(option)}</span>
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-muted">
                  &minus;
                </span>
              </button>
            ))}
          <button
            onClick={onPickOption}
            aria-label={`Add ${item.name}`}
            className="h-12 w-12 rounded-full bg-accent text-2xl text-accent-foreground active:bg-accent-hover"
          >
            +
          </button>
        </div>
      ) : (
        <Stepper
          label={item.name}
          quantity={quantityFor(fixedOption)}
          onChange={(delta) => onChange(fixedOption, delta)}
        />
      )}
    </div>
  );
}

function Stepper({
  label,
  quantity,
  onChange,
}: {
  label: string;
  quantity: number;
  onChange: (delta: number) => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-3">
      {quantity > 0 && (
        <>
          <button
            onClick={() => onChange(-1)}
            aria-label={`Remove one ${label}`}
            className="h-12 w-12 rounded-full border border-border bg-white text-2xl active:bg-border-soft"
          >
            &minus;
          </button>
          <span className="w-6 text-center text-xl font-semibold">{quantity}</span>
        </>
      )}
      <button
        onClick={() => onChange(1)}
        aria-label={`Add one ${label}`}
        className="h-12 w-12 rounded-full bg-accent text-2xl text-accent-foreground active:bg-accent-hover"
      >
        +
      </button>
    </div>
  );
}
