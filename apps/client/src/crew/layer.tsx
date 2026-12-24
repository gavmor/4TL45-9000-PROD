import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { readKey, writeKey } from "../storage.js";
import { createPortal } from "react-dom";

// The crew pages' overlays (the design's .layer, C-03-*): above the page, never inside a program, where the F-key bar
// would cover them. Only the top one takes input: while any is open the app (#root: the terminal or C-02, its skip
// link too) and every layer under it are inert (they alone set it: a React prop would reset it on its next change); the
// top one answers Escape; the focus goes back to what had it.

/**
 * What takes the screen as it lands (a panic or a wound of this character, C-03-panic and -wound; the Warden's answer to
 * a safety signal, its ticker): the oldest of `items` that `is` picks and isn't dismissed yet, and how to dismiss it.
 * What the room's state already held when the page opened is past, except, with a `keep` name (a takeover), what this
 * browser was still showing or holding when it reloaded: those come back until they are dismissed.
 */
export function useFresh<T extends { id: string }>(items: T[], is: (x: T) => boolean, keep?: string): [T | undefined, (id: string) => void, number] {
  const [done, setDone] = useState(() => {
    const unread = new Set(keep ? stored(keep) : []);
    return new Set(items.map((x) => x.id).filter((id) => !unread.has(id)));
  });
  const fresh = items.filter((x) => is(x) && !done.has(x.id));
  const unread = fresh.map((x) => x.id).join(" ");
  useEffect(() => {
    // No storage (a private window): a reload drops them, as before; the LOG keeps their lines.
    if (keep) writeKey(UNREAD + keep, unread);
  }, [keep, unread]);
  // The third: how many wait, the one shown included.
  return [fresh[0], (id) => setDone((s) => new Set(s).add(id)), fresh.length];
}

const UNREAD = "atl45.unread.";
const stored = (keep: string): string[] => (readKey(UNREAD + keep) ?? "").split(" ");

/** Each open layer's root → what had the focus outside every layer when it opened. */
const outsideOf = new WeakMap<Element, HTMLElement | null>();
/** The open layers, oldest first (their portals sit in this order at the end of <body>). */
const stack: HTMLElement[] = [];
const settle = () => {
  const app = document.getElementById("root");
  if (app) app.inert = stack.length > 0;
  stack.forEach((layer, i) => (layer.inert = i < stack.length - 1));
};

/**
 * `onClose`: what Escape does (NO CARRIER and a demand have nothing to close). `variant`: "dim", the result card's
 * lighter scrim, which a tap anywhere closes; "full", a takeover. `role`: an alertdialog asks, a dialog only shows.
 */
export function Layer({ onClose, labelledBy, describedBy, variant, role = "alertdialog", children }: {
  onClose?: () => void; labelledBy: string; describedBy?: string; variant?: "dim" | "full"; role?: "alertdialog" | "dialog"; children: ReactNode;
}) {
  const close = useRef(onClose);
  close.current = onClose;
  const root = useRef<HTMLDivElement>(null);
  // What has the focus as this layer opens. A layer opened from another one (the roll panel's card, NO CARRIER over the
  // panel) also keeps what that one would give the focus back to, for when the element it came from is gone.
  const [from] = useState(() => {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const host = active?.closest(".layer");
    return { active, outside: host ? (outsideOf.get(host) ?? null) : active };
  });
  // Escape listens from before the first paint: a layer on screen is one Escape reaches (a passive effect can run
  // after a key pressed on a card already drawn; it bit the e2e).
  useLayoutEffect(() => {
    const layer = root.current!;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || [...document.querySelectorAll(".layer")].at(-1) !== layer) return;
      e.preventDefault();
      close.current?.();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  // Passive, so its cleanup runs once the layer has left the DOM and can tell whether another is still up.
  useEffect(() => {
    const layer = root.current!;
    outsideOf.set(layer, from.outside);
    stack.push(layer);
    settle();
    return () => {
      stack.splice(stack.indexOf(layer), 1);
      settle();
      const back = from.active?.isConnected ? from.active : from.outside;
      // Another layer still up: the focus goes back only into a layer.
      if (stack.length) {
        if (back?.isConnected && back.closest(".layer")) back.focus();
        return;
      }
      if (back?.isConnected) back.focus();
    };
  }, [from]);
  return createPortal(
    <div ref={root} className={variant ? `layer layer--${variant}` : "layer"} onClick={variant === "dim" ? () => close.current?.() : undefined} role={role} aria-modal="true" aria-labelledby={labelledBy} aria-describedby={describedBy}>{children}</div>,
    document.body
  );
}
