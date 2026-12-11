# formel-wasm-worker

Cloudflare Workers that render LaTeX to SVG with [formel](https://github.com/manuel-rhdt/formel).
One worker per math font, so the bundle holds exactly one face. Prototype.

    npm install          # also fetches the fonts (see below)
    npm run dev          # http://localhost:8787, New Computer Modern Math
    npm run deploy       # all of them: needs `wrangler login`

    GET /?tex=\frac{a}{b}      ->  image/svg+xml
    GET /?tex=D&inline=1       ->  image/svg+xml sized for a text line

`tex` is required and limited to 2000 characters. Style and colour go in the LaTeX itself:
`\displaystyle`, `\textcolor{red}{x}`. Without `\displaystyle` the formula is set in inline style.
`inline=1` returns the formula's box only (no margin, `currentColor`, its own `vertical-align`),
which is what an inline formula in a page needs; the default is the standalone image with a margin.
Errors are plain text: 400 missing `tex`, 413 too long or an SVG over 512 KiB, 422 LaTeX error.
The SVG is drawn in black, so a formula meant for a dark page needs a colour in the LaTeX.

Each response carries `x-formel-font` with the face the worker serves.

## Limits

A formula is bounded three ways, all checked before the renderer runs and all answered with a plain
text error:

| limit | value | measured reason |
| --- | --- | --- |
| `tex` length | 2000 chars | — |
| commands | 150 | each nesting level costs one command |
| root commands (`\sqrt`, `\binom`, `\dbinom`, `\tbinom`) | 10 | their layout is superlinear in depth |

The root commands are the only shape that costs real CPU: nested 80 deep, `\binom` takes 420 ms and
`\tbinom` 461 ms (`\dbinom` is already at 78 ms by 20), while `\frac`, `\dfrac`, `\cfrac` and
`\genfrac` stay linear — 6 ms at 80 levels. `\sqrt` is in between: 113 ms at 250. Ten is comfortably
above real use: the largest of the 1832 formulas in the thesis source is 580 characters and 54
commands, with one radical.

`MAX_TEX` bounds the input and `MAX_SVG_BYTES` (512 KiB) bounds the output, but the output cap can
only fire *after* a render, so the command and root caps are what bound the work.

## Caching

Every config has

```toml
[cache]
enabled = true
```

which is [Workers Cache](https://developers.cloudflare.com/workers/cache/): Cloudflare answers a hit
**before the worker runs**, so a cached formula costs a request and no CPU. There is no cache code in
`src/core.js` — the `Cache-Control: public, max-age=31536000, immutable` header is the entire contract.

- The cache key includes the **worker version**, so a deploy starts cold. That is the behaviour we
  want: a new formel release or a refetched font changes every render, and nothing stale survives.
- It is **tiered by default**: the first request for a formula anywhere populates an upper tier that
  every data centre consults, and simultaneous misses collapse into one worker invocation.
- Measured: `MISS` 0.24 s, `HIT` 0.03 s; a tail showed three requests to one fresh URL producing one
  invocation.
- Only `GET`/`HEAD` are cached; a 422 on unparsable LaTeX is cached too — an unparseable formula
  stays unparseable for the life of a build, and the version key retires it on the next deploy.

## The workers

| key | worker | font |
| --- | --- | --- |
| `newcm` | `formel-render` | New Computer Modern Math |
| `stix` | `formel-stix` | STIX Two Math |
| `noto` | `formel-noto` | Noto Sans Math |
| `fira` | `formel-fira` | Fira Math |
| `pagella` | `formel-pagella` | TeX Gyre Pagella Math |
| `termes` | `formel-termes` | TeX Gyre Termes Math |
| `schola` | `formel-schola` | TeX Gyre Schola Math |
| `bonum` | `formel-bonum` | TeX Gyre Bonum Math |
| `concrete` | `formel-concrete` | Concrete Math |

`src/core.js` is the whole request path; `workers/<key>.js` is three lines that hand it one
font; `wrangler.toml` and `wrangler.<key>.toml` give each worker its name and entry point.

## Fonts are not in the repository

`fonts/fonts.json` pins the commit of the formel repository the fonts come from and the sha256
of each file. An entry may carry its own `source` instead, which is how Concrete Math is fetched
from CTAN (`fonts/concmath-otf`, Daniel Flipo's OpenType conversion of the concmath fonts, OFL):
the bytes come from someone else's archive, the sha256 is still ours. `scripts/fetch-fonts.mjs`
downloads them into `fonts/`, which is gitignored:

    node scripts/fetch-fonts.mjs            # all of them, skipping files that already match
    node scripts/fetch-fonts.mjs stix fira  # just those

It runs from `postinstall`, so `npm install` and a CI build both get the fonts without an extra
step, and it fails loudly on a hash mismatch — a changed upstream font would otherwise change
every formula silently.

## Deploying

Locally, one at a time: `npm run deploy:stix`. From Git, each worker is its own Workers Builds
entry on this repository, so that a push rebuilds only what it touched:

| setting | value |
| --- | --- |
| deploy command | `npx wrangler deploy -c wrangler.<key>.toml` (`npx wrangler deploy` for `newcm`) |
| build watch paths | `src/**`, `workers/**`, `scripts/**`, `fonts/fonts.json`, `wrangler*.toml` |

The build command can stay empty: the font fetch happens in `postinstall`.

## Licence

The code is MIT (see `LICENSE`). The bundled fonts are not in this repository; they are downloaded
from [formel](https://github.com/manuel-rhdt/formel)'s `web/fonts`. New Computer Modern Math is
© 2019-2026 Antonis Tsolomitis under the GUST Font License (`fonts/GUST-FONT-LICENSE.txt`); the TeX
Gyre faces are GUST-licensed too, the rest are under the SIL Open Font License.

Not done yet: rate limiting, a CPU or nesting cap for hostile input, PNG output, and measurements
on Cloudflare itself. To serve a worker from your own hostname, add a `routes` entry to its config.
