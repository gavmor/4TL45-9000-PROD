import { useRef, useState, type ChangeEvent, type ClipboardEvent, type FocusEvent, type KeyboardEvent } from "react";

// A room code typed into six cells (ACC-01), for Home's JOIN (H-01) and crew access (C-01): A–Z and 0–9 only, upper-cased
// as typed; a paste fills from the cell it lands in; Backspace on an empty cell steps back; the arrows move.

export const CELLS = 6;
/** A–Z and 0–9 only, upper-cased (ACC-01). */
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** `onEdit` runs on every change (to clear an error shown for the old code). */
export function useCodeCells(initial: string, onEdit?: () => void) {
  const [cells, setCells] = useState<string[]>(() => Array.from({ length: CELLS }, (_, i) => cleanCode(initial)[i] ?? ""));
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const next = cells.findIndex((c) => !c);

  /** Writes `text` from cell `at` onward and moves focus to the next empty cell. */
  function fill(at: number, text: string) {
    const chars = cleanCode(text).slice(0, CELLS - at).split("");
    const out = [...cells];
    chars.forEach((c, i) => (out[at + i] = c));
    if (!chars.length) out[at] = "";
    setCells(out);
    onEdit?.();
    const empty = out.findIndex((c) => !c);
    refs.current[chars.length ? (empty === -1 ? CELLS - 1 : empty) : at]?.focus();
  }

  /** The props of cell `i`. */
  const cell = (i: number) => ({
    ref: (el: HTMLInputElement | null) => {
      refs.current[i] = el;
    },
    value: cells[i]!,
    onChange: (e: ChangeEvent<HTMLInputElement>) => fill(i, e.target.value.slice(-1)),
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Backspace" && !cells[i] && i > 0) {
        e.preventDefault();
        fill(i - 1, "");
      } else if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus();
      else if (e.key === "ArrowRight" && i < CELLS - 1) refs.current[i + 1]?.focus();
    },
    onPaste: (e: ClipboardEvent<HTMLInputElement>) => {
      e.preventDefault();
      fill(i, e.clipboardData.getData("text"));
    },
    onFocus: (e: FocusEvent<HTMLInputElement>) => e.target.select()
  });

  /** Focus the first empty cell (or the last). */
  const focus = (at = next === -1 ? CELLS - 1 : next) => refs.current[at]?.focus();

  return { cells, code: cells.join(""), next, cell, focus, clear: () => setCells(Array.from({ length: CELLS }, () => "")) };
}
