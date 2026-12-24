import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const api = `http://localhost:${process.env.PORT ?? 8080}`;
const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  plugins: [
    react(),
    // The icon SVGs carry a large provenance manifest in <metadata>; the page needs only the pixels.
    {
      name: "strip-svg-metadata",
      transform: (code, id) => (id.endsWith(".svg?raw") ? code.replace(/<metadata>.*?<\/metadata>/s, "") : undefined)
    }
  ],
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: {
    port: 5173,
    strictPort: true,
    fs: { allow: ["../.."] },
    proxy: { "/api": api, "/healthz": api, "/socket.io": { target: api, ws: true } }
  },
  build: { outDir: "dist", sourcemap: true }
});
