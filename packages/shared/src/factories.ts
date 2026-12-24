/** Strips control characters but keeps tabs and line breaks: for text written at length (notes). */
export function stripControl(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
}

/** Strips control characters and trims. Length caps live in Zod, escaping in React. */
export function sanitizeText(input: string): string {
  return stripControl(input).trim();
}

const ROOM_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** 6 chars from 36 = 2.17e9 codes. The caller checks for collisions. */
export function roomCode(random: (max: number) => number): string {
  let out = "";
  for (let i = 0; i < 6; i += 1) out += ROOM_ALPHABET[random(ROOM_ALPHABET.length)];
  return out;
}
