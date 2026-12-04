// The request handler, shared by every worker in this repository.
//
// Each worker is one font: the font bytes are a build-time import, so the bundle
// contains exactly the face that worker serves.
//
//   import { createWorker } from "./core.js";
//   import font from "../fonts/newcomputermodern-math.otf";
//   export default createWorker(font, "New Computer Modern Math");

import wasmModule from "@manuel-rhdt/formel-wasm/formel_wasm_bg.wasm";
import { initSync, MathRenderer } from "@manuel-rhdt/formel-wasm";

const MAX_TEX = 2000;
const MAX_SVG_BYTES = 512 * 1024;
const CACHE_CONTROL = "public, max-age=31536000, immutable";

// Instantiated once per isolate, not per request.
initSync({ module: wasmModule });

const error = (status, message) =>
  new Response(message, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "access-control-allow-origin": "*",
    },
  });

export function createWorker(fontBytes, fontName) {
  // Parsing the font is the expensive part of a cold start, so it happens once
  // per isolate as well, at module evaluation.
  const renderer = new MathRenderer(new Uint8Array(fontBytes));

  return {
    async fetch(request, env, ctx) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return error(405, "Method not allowed");
      }
      const url = new URL(request.url);
      const tex = url.searchParams.get("tex");
      if (!tex) return error(400, "Missing ?tex=");
      if (tex.length > MAX_TEX) {
        return error(413, `LaTeX is limited to ${MAX_TEX} characters`);
      }

      // `inline=1` returns the box-sized SVG that sits on a text baseline (it
      // carries its own `vertical-align`); the default is the standalone image.
      const inline = ["1", "true"].includes(url.searchParams.get("inline") ?? "");

      // Normalised key, so equivalent URLs share one entry.
      const key = new Request(
        `${url.origin}/?tex=${encodeURIComponent(tex)}${inline ? "&inline=1" : ""}`,
      );
      const cache = caches.default;
      const hit = await cache.match(key);
      if (hit) return hit;

      let svg;
      try {
        const r = renderer.render_latex(tex, false);
        svg = inline ? r.inline_svg : r.svg;
        r.free();
      } catch (e) {
        return error(422, String(e?.message ?? e));
      }

      // A short input can still expand into a huge SVG, so cap what goes out.
      const body = new TextEncoder().encode(svg);
      if (body.byteLength > MAX_SVG_BYTES) {
        return error(413, `Rendered SVG exceeds ${MAX_SVG_BYTES / 1024} KiB`);
      }

      const response = new Response(body, {
        headers: {
          "content-type": "image/svg+xml; charset=utf-8",
          "cache-control": CACHE_CONTROL,
          "access-control-allow-origin": "*",
          "access-control-expose-headers": "x-formel-font",
          "x-formel-font": fontName,
        },
      });
      ctx.waitUntil(cache.put(key, response.clone()));
      return response;
    },
  };
}
