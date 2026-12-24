import { buildReleases } from "@4tl45/shared";

// Bundled at build time (HOM-02): the notes ship with the app and stay readable offline (OQ-16).
export const RELEASES = buildReleases(
  import.meta.glob("../../../content/updates/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>
);
