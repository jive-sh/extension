import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EXTENSION_PUBLIC_KEY } from "@jive-sh/jive";

/**
 * Writes the unpacked extension into `dist/`: the service worker, the isolated relay, the page script, and a
 * manifest whose `key` is the daemon protocol's public key, so Chrome gives the extension the id the daemon allows.
 * The page script is a content script in the page's own world, from the first moment, so it wraps
 * `navigator.credentials` before the page's own scripts and is not subject to the page's script policy.
 */

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, "..", "dist");
mkdirSync(dist, { recursive: true });

const built = await Bun.build({
  entrypoints: [
    join(here, "..", "src", "security-key", "background.ts"),
    join(here, "..", "src", "security-key", "bridge.ts"),
    join(here, "..", "src", "security-key", "page.ts"),
  ],
  outdir: dist,
  naming: {
    entry: "[name].js",
  },
  target: "browser",
  format: "esm",
});

if (!built.success) {
  for (const log of built.logs) process.stderr.write(`${log.message}\n`);
  process.exit(1);
}

const manifest = {
  manifest_version: 3,
  name: "Jive",
  version: "0.1.0",
  key: EXTENSION_PUBLIC_KEY,
  permissions: ["nativeMessaging"],
  background: { service_worker: "background.js", type: "module" },
  content_scripts: [
    {
      matches: ["https://www.npmjs.com/*", "https://npmjs.com/*"],
      js: ["page.js"],
      run_at: "document_start",
      world: "MAIN",
    },
    {
      matches: ["https://www.npmjs.com/*", "https://npmjs.com/*"],
      js: ["bridge.js"],
      run_at: "document_start",
    },
  ],
};

writeFileSync(join(dist, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
