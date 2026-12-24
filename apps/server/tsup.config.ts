import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node24",
  platform: "node",
  clean: true,
  sourcemap: true,
  // ws probes for these optional native addons inside try/catch; absent is fine.
  external: ["bufferutil", "utf-8-validate"],
  // tsup strips `node:` by default, and `node:sqlite` only exists with the prefix.
  removeNodeProtocol: false,
  // Everything else is inlined: the runtime image carries no node_modules at all (PRD §11.3).
  noExternal: [/./],
  // Inlined CommonJS deps call require() for builtins, which ESM does not have.
  banner: {
    js: "import { createRequire as __cjsRequire } from 'node:module'; const require = __cjsRequire(import.meta.url);"
  }
});
