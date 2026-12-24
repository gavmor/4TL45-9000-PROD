import js from "@eslint/js";
import ts from "typescript-eslint";

export default ts.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/.turbo/**",
      "test-results/**",
      "playwright-report/**",
      "docs/**",
      "private/**",
      "reference/**"
    ]
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-console": ["warn", { allow: ["warn", "error"] }]
    }
  },
  {
    files: ["scripts/**/*.mjs", "e2e/**/*.{ts,mjs}", "**/*.test.ts"],
    rules: { "no-console": "off", "no-undef": "off" }
  },
  {
    // PWA-01's service worker runs in a ServiceWorkerGlobalScope, not a page.
    files: ["apps/client/public/sw.js"],
    languageOptions: { globals: { self: "readonly", caches: "readonly", fetch: "readonly", URL: "readonly", Response: "readonly" } }
  }
);
