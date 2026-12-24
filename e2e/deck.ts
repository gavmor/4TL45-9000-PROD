import { crc32, deflateSync } from "node:zlib";
import { expect, type Page } from "@playwright/test";

// The deckplan the map tests upload (W-05, NAV): deck B of the boards, painted in code.

/** An RGB PNG painted pixel by pixel: the deckplans these tests upload. */
export function png(width: number, height: number, paint: (x: number, y: number) => readonly [number, number, number]): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set(paint(x, y), y * (width * 3 + 1) + 1 + x * 3);
  const chunk = (type: string, data: Buffer) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, "ascii");
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length);
    return b;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8; // 8 bits a channel
  head[9] = 2; // RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** The board's deck B: 600 × 480, its rooms where W-05's mock zones are. */
export const ROOMS = { airlock: [24, 192, 96, 288], corridor: [120, 216, 576, 264], cargo: [144, 48, 312, 192], medbay: [336, 48, 432, 192], quarters: [456, 48, 576, 192], galley: [144, 288, 264, 432], reactor: [456, 288, 576, 432] } as const;
export const DECK = png(600, 480, (x, y) => {
  const room = Object.values(ROOMS).find(([x1, y1, x2, y2]) => x >= x1 && x < x2 && y >= y1 && y < y2);
  if (!room) return [13, 17, 19];
  const [x1, y1, x2, y2] = room;
  return x < x1 + 2 || x >= x2 - 2 || y < y1 + 2 || y >= y2 - 2 ? [74, 88, 92] : [26, 34, 37];
});
export const square = ([x1, y1, x2, y2]: readonly number[]) => [{ x: x1!, y: y1! }, { x: x2!, y: y1! }, { x: x2!, y: y2! }, { x: x1!, y: y2! }];

/** The deckplan uploaded through W-05 (the page on /warden/room/:id/map): sliced in the browser into its 6 tiles. */
export async function upload(page: Page, name = "kestrel-b.png", buffer = DECK) {
  await page.locator('input[type="file"][accept^="image/"]').setInputFiles({ name, mimeType: "image/png", buffer });
  await expect(page.locator(".map-stage image")).toHaveCount(6);
}
