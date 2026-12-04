// GET /?tex=<LaTeX>  ->  image/svg+xml
// Style and colour belong in the LaTeX itself (\displaystyle, \textcolor{…}{…}).
import wasmModule from "@manuel-rhdt/formel-wasm/formel_wasm_bg.wasm";
import fontBytes from "../fonts/newcomputermodern-math.otf";
import { initSync, MathRenderer } from "@manuel-rhdt/formel-wasm";

const MAX_TEX = 2000;
const CACHE_CONTROL = "public, max-age=31536000, immutable";

// Instantiated once per isolate, not per request.
initSync({ module: wasmModule });
const renderer = new MathRenderer(new Uint8Array(fontBytes));

const error = (status, message) =>
  new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*" } });

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "GET" && request.method !== "HEAD") return error(405, "Method not allowed");
    const url = new URL(request.url);
    const tex = url.searchParams.get("tex");
    if (!tex) return error(400, "Missing ?tex=");
    if (tex.length > MAX_TEX) return error(413, `LaTeX is limited to ${MAX_TEX} characters`);

    // Normalised key, so equivalent URLs share one entry.
    const key = new Request(`${url.origin}/?tex=${encodeURIComponent(tex)}`);
    const cache = caches.default;
    const hit = await cache.match(key);
    if (hit) return hit;

    let svg;
    try {
      const r = renderer.render_latex(tex, false);
      svg = r.svg;
      r.free();
    } catch (e) {
      return error(422, String(e?.message ?? e));
    }

    const response = new Response(svg, {
      headers: {
        "content-type": "image/svg+xml; charset=utf-8",
        "cache-control": CACHE_CONTROL,
        "access-control-allow-origin": "*",
      },
    });
    ctx.waitUntil(cache.put(key, response.clone()));
    return response;
  },
};
