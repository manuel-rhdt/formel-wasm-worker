// Download the math fonts each worker bundles, from a pinned formel commit.
//
//   node scripts/fetch-fonts.mjs            # all fonts in fonts/fonts.json
//   node scripts/fetch-fonts.mjs stix fira  # just those
//
// A file that already exists with the right hash is left alone, so this is cheap
// to run on every build. A hash mismatch is fatal: a changed upstream font would
// silently change every formula the worker renders.

import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FONT_DIR = path.join(ROOT, "fonts");

const manifest = JSON.parse(await readFile(path.join(FONT_DIR, "fonts.json"), "utf8"));
const wanted = process.argv.slice(2);
const fonts = wanted.length
  ? manifest.fonts.filter((f) => wanted.includes(f.key))
  : manifest.fonts;

if (!fonts.length) {
  console.error(`No such font. Known keys: ${manifest.fonts.map((f) => f.key).join(", ")}`);
  process.exit(1);
}

await mkdir(FONT_DIR, { recursive: true });

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

let failed = 0;
await Promise.all(
  fonts.map(async (font) => {
    const target = path.join(FONT_DIR, font.file);
    if (existsSync(target)) {
      const have = sha(await readFile(target));
      if (have === font.sha256) {
        console.log(`ok       ${font.file}`);
        return;
      }
      console.warn(`stale    ${font.file} (hash ${have.slice(0, 12)}), refetching`);
    }

    const url = `${font.source ?? manifest.source}/${font.file}`;
    const res = await fetch(url);
    if (!res.ok) {
      console.error(`FAILED   ${font.file}: ${res.status} from ${url}`);
      failed++;
      return;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    const have = sha(bytes);
    if (have !== font.sha256) {
      console.error(
        `FAILED   ${font.file}: sha256 ${have} does not match the pinned ${font.sha256}`,
      );
      failed++;
      return;
    }
    await writeFile(target, bytes);
    console.log(`fetched  ${font.file} (${(bytes.length / 1024).toFixed(0)} KiB)`);
  }),
);

if (failed) {
  console.error(`\n${failed} font(s) could not be fetched; the bundle would be incomplete.`);
  process.exit(1);
}
