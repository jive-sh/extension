import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EXTENSION_PUBLIC_KEY } from "@jive-sh/jive";
import { REDIRECT_PERMISSIONS } from "../src/connect-host/interface";
import { version } from "../package.json";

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
    join(here, "..", "src", "panel", "panel.ts"),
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

/** Jive's mark at each size Chrome asks for, from `src/icons`. */
const ICON_SIZES = [16, 32, 48, 128];
const ICONS = Object.fromEntries(ICON_SIZES.map((size) => [String(size), `icons/jive-${size}.png`]));

const manifest = {
  manifest_version: 3,
  name: "Jive",
  version,
  key: EXTENSION_PUBLIC_KEY,
  permissions: ["nativeMessaging"],
  // Only where a system sends the browser back after a sign-in, asked for by the click that starts one. Never
  // webNavigation or tabs, which see every page. Optional, so an update adding it doesn't disable the extension.
  optional_host_permissions: REDIRECT_PERMISSIONS,
  background: { service_worker: "background.js", type: "module" },
  icons: ICONS,
  action: { default_title: "Connections", default_icon: ICONS },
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

copyFileSync(join(here, "..", "src", "panel", "panel.html"), join(dist, "panel.html"));
mkdirSync(join(dist, "icons"), { recursive: true });
for (const size of ICON_SIZES) copyFileSync(join(here, "..", "src", "icons", `jive-${size}.png`), join(dist, "icons", `jive-${size}.png`));
writeFileSync(join(dist, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
