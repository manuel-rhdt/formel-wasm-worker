# formel-wasm-worker

A Cloudflare Worker that renders LaTeX to a standalone SVG with [formel](https://github.com/manuel-rhdt/formel),
using New Computer Modern Math, which is bundled. Prototype.

    npm install
    npm run dev          # http://localhost:8787
    npm run deploy       # needs `wrangler login`

    GET /?tex=\frac{a}{b}      ->  image/svg+xml
    GET /?tex=D&inline=1       ->  image/svg+xml sized for a text line

`tex` is required and limited to 2000 characters. Style and colour go in the LaTeX itself:
`\displaystyle`, `\textcolor{red}{x}`. Without `\displaystyle` the formula is set in inline style.
`inline=1` returns the formula's box only (no margin, `currentColor`, its own `vertical-align`),
which is what an inline formula in a page needs; the default is the standalone image with a margin.
Errors are plain text: 400 missing `tex`, 413 too long or an SVG over 512 KiB, 422 LaTeX error. The SVG is drawn in black, so a
formula meant for a dark page needs a colour in the LaTeX.

The wasm comes from the published [`@manuel-rhdt/formel-wasm`](https://www.npmjs.com/package/@manuel-rhdt/formel-wasm)
package (pinned in `package.json`), imported as a precompiled module and instantiated once per isolate with
`initSync`. The renderer, which parses the font, is also built once per isolate. Responses go into the Cache API
under a normalised key and are sent `immutable`.

Not done yet: rate limiting, a CPU or nesting cap for hostile input, PNG output, other fonts, and
measurements on Cloudflare itself. To serve it from your own hostname, add a `routes` entry to `wrangler.toml`.

## Licence

The code is MIT (see `LICENSE`). `fonts/newcomputermodern-math.otf` is New Computer Modern Math,
© 2019-2026 Antonis Tsolomitis, under the GUST Font License (`fonts/GUST-FONT-LICENSE.txt`).
