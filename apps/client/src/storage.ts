// Storage can throw (a private window, blocked site data): a read is then null, and a write lasts until reload. The
// storage itself is read inside the `try` on purpose: in some browsers even that throws.

export function readKey(key: string, session = false): string | null {
  try {
    return (session ? sessionStorage : localStorage).getItem(key);
  } catch {
    return null;
  }
}

export function writeKey(key: string, value: string, session = false): void {
  try {
    (session ? sessionStorage : localStorage).setItem(key, value);
  } catch {
    // The choice lasts until reload.
  }
}
