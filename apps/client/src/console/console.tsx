import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { readKey, writeKey } from "../storage.js";
import { createPortal } from "react-dom";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { displayName, signOut, type WardenView } from "../session.js";
import { LangSwitch, usePageTitle } from "../shell.js";

// The Warden console's chrome (design docs/design/v2/warden, signed off at Gate 1): the plain system bar of the pages
// outside a room (W-01, W-10), the pieces every system bar shares, the desk gate (W-00) and the in-page modal.

/** Where a console's panels open: inside `.console` (their positioned ancestor), outside what they make inert. */
export const PANELS = "console-panels";

/**
 * A modifier, typing, or a panel open: the console's single-key shortcuts stand down. AltGr is no modifier here: it
 * reports Ctrl+Alt, and it is how a Spanish keyboard types "[".
 */
export const shortcutsOff = (e: KeyboardEvent) =>
  ((e.ctrlKey || e.altKey) && !e.getModifierState("AltGraph")) || e.metaKey ||
  (e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) ||
  !!document.getElementById(PANELS)?.firstChild;

/** WAI-ARIA tabs: one tab stop; arrows, Home and End move along the strip, select the tab and focus it (`${prefix}${id}`). */
export const tabKeys = <T extends string>(ids: readonly T[], current: T, select: (id: T) => void, prefix: string) => (e: ReactKeyboardEvent) => {
  const at = ids.indexOf(current);
  const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: ids.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  const id = ids[(next + ids.length) % ids.length]!;
  select(id);
  document.getElementById(`${prefix}${id}`)?.focus();
};

/** The plain console: system bar, then the page. , opens settings and ? the shortcut sheet, as inside a room. */
export function PlainConsole({ me, title, children }: { me: WardenView | null; title: string; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (shortcutsOff(e) || (e.key !== "?" && e.key !== ",")) return;
      e.preventDefault();
      const to = e.key === "?" ? "/warden/settings#shortcuts" : "/warden/settings";
      // Already there: the sheet is a scroll away.
      if (location.pathname === "/warden/settings") document.getElementById("shortcuts")?.scrollIntoView();
      else location.assign(to);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <>
      <a className="skip-link" href="#main">{t("shell.skip")}</a>
      <div className="console console--plain">
        <header className="sysbar">
          <a className="sysbar__mark" href="/warden" aria-label={t("console.markLabel")}>4TL45</a>
          <span className="sysbar__item">
            <span className="sysbar__label">{t("console.label")}</span>
            <strong className="sysbar__value">{title}</strong>
          </span>
          <span className="sysbar__spacer" />
          <WardenBadge me={me} />
          <LangSwitch compact />
          <ConsoleMenu me={me} />
        </header>
        <div className="console__body">
          <main id="main" className="console__main">
            <div className="module module--flush">{children}</div>
          </main>
        </div>
        <div id={PANELS} />
      </div>
    </>
  );
}

/** WARDEN M.HALE, or the anonymous Warden's reminder that the rooms live in this browser. */
export function WardenBadge({ me }: { me: WardenView | null }) {
  if (!me) return null;
  return (
    <span className="sysbar__item">
      <Icon id="sys.warden" className="px-icon" />
      {me.email ? (
        <>
          <span className="sysbar__label">{t("shell.warden")}</span>
          <strong className="sysbar__value">{displayName(me.email)}</strong>
        </>
      ) : (
        <span className="sysbar__label">{t("console.anonymous")}</span>
      )}
    </span>
  );
}

export { LangSwitch } from "../shell.js";

/**
 * A menu button's keys (WAI-ARIA), for `box` holding the button ([aria-haspopup]) and its [role=menuitem]s: the first
 * item takes focus; arrows, Home and End move; Esc closes back onto the button; a click outside, or focus leaving,
 * closes it.
 */
export function useMenu(menu: boolean, setMenu: (open: boolean) => void, menuRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!menu) return;
    const box = menuRef.current!;
    const items = () => [...box.querySelectorAll<HTMLElement>("[role=menuitem]")];
    const key = (e: KeyboardEvent) => {
      const all = items();
      const at = all.indexOf(document.activeElement as HTMLElement);
      const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
      if (e.key === "Escape") {
        setMenu(false);
        box.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
      } else if (next !== undefined) {
        e.preventDefault();
        all[(next + all.length) % all.length]?.focus();
      }
    };
    const outside = (e: Event) => {
      const to = e instanceof FocusEvent ? e.relatedTarget : e.target;
      if (!(to instanceof Node && box.contains(to))) setMenu(false);
    };
    items()[0]?.focus();
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    box.addEventListener("focusout", outside);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside);
      box.removeEventListener("focusout", outside);
    };
  }, [menu, setMenu, menuRef]);
}

export function ConsoleMenu({ me }: { me: WardenView | null }) {
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useMenu(menu, setMenu, menuRef);

  return (
    <div className="sysbar__menu" ref={menuRef}>
      <button className="icon-btn" type="button" aria-haspopup="true" aria-expanded={menu} aria-controls="sys-menu" aria-label={t("console.menu")} onClick={() => setMenu((m) => !m)}>
        <Icon id="act.menu" className="px-icon" />
      </button>
      <ul className="menu" id="sys-menu" role="menu" hidden={!menu}>
        <li role="none">
          <a className="menu__item" role="menuitem" href="/warden"><Icon id="mod.registry" className="px-icon" /><span>{t("registry.title")}</span></a>
        </li>
        <li role="none">
          <a className="menu__item" role="menuitem" href="/warden/settings"><Icon id="mod.config" className="px-icon" /><span>{t("console.settings")}</span></a>
        </li>
        <li role="none" className="menu__sep" />
        <li role="none">
          {/* An anonymous Warden's rooms live in this browser's cookie: signing out would lose them, so it signs in instead. */}
          {me?.email ? (
            <button className="menu__item" role="menuitem" type="button" onClick={signOut}><Icon id="act.kick" className="px-icon" /><span>{t("shell.signOut")}</span></button>
          ) : (
            <a className="menu__item" role="menuitem" href="/signin"><Icon id="sys.warden" className="px-icon" /><span>{t("shell.signIn")}</span></a>
          )}
        </li>
      </ul>
    </div>
  );
}

const DESK = 1280;
const ANYWAY = "atl45.desk-anyway";

/**
 * W-00: below 1280 px the console shows only this notice, until CONTINUE ANYWAY (for this tab) or a wider window. It
 * decides on entry: once open, the console stays open when the window narrows, so a Warden snapping it aside mid-session
 * never loses the page (or, inside a room, the live connection).
 */
export function DeskGate({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState(() => innerWidth);
  const [open, setOpen] = useState(() => innerWidth >= DESK || readKey(ANYWAY, true) === "1");
  useEffect(() => {
    if (open) return;
    const resize = () => {
      setWidth(innerWidth);
      if (innerWidth >= DESK) setOpen(true);
    };
    addEventListener("resize", resize);
    return () => removeEventListener("resize", resize);
  }, [open]);
  if (open) return children;
  return (
    <DeskNotice
      width={width}
      onContinue={() => {
        writeKey(ANYWAY, "1", true);
        setOpen(true);
      }}
    />
  );
}

/**
 * Names the tab only while it shows. React runs a page's effects before its parent's, so a title set by DeskGate itself
 * would overwrite every page's.
 */
function DeskNotice({ width, onContinue }: { width: number; onContinue: () => void }) {
  usePageTitle(t("console.label"));
  return (
    <>
      <a className="skip-link" href="#main">{t("shell.skip")}</a>
      <main id="main" className="desk-gate">
        <section className="desk-gate__panel frame" aria-labelledby="gate-h">
          <span className="kicker">{t("console.label")}</span>
          <h1 id="gate-h" className="desk-gate__title">{t("gate.title")}</h1>
          <div className="desk-gate__ruler" style={{ "--p": `${Math.round((width / DESK) * 100)}%` } as CSSProperties}>
            <span>{t("gate.window", { width })}</span><span>1280 PX</span>
            <span className="desk-gate__bar" aria-hidden="true" />
          </div>
          <p className="panel__text">{t("gate.text")}</p>
          <div className="btn-row">
            <a className="btn btn--primary frame" href="/"><Icon id="nav.prev" className="px-icon" /><span>{t("gate.home")}</span></a>
            <button className="btn btn--secondary" type="button" onClick={onContinue}><span>{t("gate.anyway")}</span></button>
          </div>
          <p className="panel__foot">{t("gate.foot")}</p>
        </section>
      </main>
    </>
  );
}

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex='-1'])";
/** What a panel makes inert while it is open (the design's data-inert-when regions). */
const BEHIND = ".console .sysbar, .console .rail, .console .dock, #main";

/**
 * An in-page panel (no native dialogs), opened into the console's panel slot from anywhere in a page: makes the console
 * behind it inert, takes focus (its [data-autofocus] first), keeps Tab inside, closes on Esc and gives focus back to what
 * opened it, or to `fallback` when that is gone (a deleted card's button) or was nothing (a keyboard shortcut). A
 * `drawer` slides in from the right instead of centering.
 */
export function Modal({ onClose, fallback, drawer, sheet, children }: { onClose: () => void; fallback?: () => HTMLElement | null; drawer?: boolean; sheet?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const back = useRef(fallback);
  back.current = fallback;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const behind = [...document.querySelectorAll<HTMLElement>(BEHIND)].filter((el) => !el.inert);
    behind.forEach((el) => (el.inert = true));
    const box = ref.current!;
    (box.querySelector<HTMLElement>("[data-autofocus]") ?? box.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
      } else if (e.key === "Tab") {
        const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const [first, last] = [all[0], all[all.length - 1]];
        const wrap = e.shiftKey ? (document.activeElement === first ? last : null) : document.activeElement === last ? first : null;
        if (wrap) {
          e.preventDefault();
          wrap.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      behind.forEach((el) => (el.inert = false));
      // Runs after the DOM update, so a button removed in the same render is already disconnected.
      (opener?.isConnected && opener !== document.body ? opener : back.current?.())?.focus();
    };
  }, []);

  const panel = <div className={drawer ? "overlay" : sheet ? "overlay overlay--sheet" : "overlay overlay--center"} ref={ref}>{children}</div>;
  const slot = document.getElementById(PANELS);
  return slot ? createPortal(panel, slot) : panel;
}

