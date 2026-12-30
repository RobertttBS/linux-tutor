# Figure spec format

A figure is one JS file that exports **plain data** (JSON-serialisable: no functions, no HTML strings). The player
draws it, animates between steps, and builds the buttons.

```js
module.exports = {
  title: '…', alt: '…', width: 680, height: 330,
  legend: '…',                       // optional, HTML text under the drawing
  code: { cite: 'lib/rbtree.c', lines: ['…', '…'] },   // optional
  items: { G: { shape: 'circle', x: 270, y: 80, label: 'G', tone: 'black' }, … },
  edges: { 'G-P': { from: 'G', to: 'P' }, … },
  steps: [ { say: '…', line: 0, set: {…}, show: […], hide: […], hot: […] }, … ],
};
```

## Top level

| field | rule |
|---|---|
| `title` | required; says what the reader will understand, not the function name |
| `alt` | required; one sentence for screen readers |
| `width`, `height` | required; SVG viewBox units. Width 360–760. Up to 390 fits a phone whole; wider scrolls sideways there |
| `legend` | optional plain text |
| `code.lines` | optional, at most 12 lines; `code.cite` is required with it (path in the source tree) |
| `hidden` | optional list of item/edge ids that start hidden |

## Items

`x`,`y` is the **centre**, except `bar` and `text` with `anchor: 'start'`, where `x` is the left end.

| shape | fields | use for |
|---|---|---|
| `circle` | `r` (default 26) | tree or list node |
| `box` | `w` (120), `h` (44) | object, page, PTE, CPU |
| `tri` | `w` (64), `h` (54) | a whole subtree |
| `bar` | `w`, `h` (24) | an interval on a timeline; animate `w` to make it grow to the right |
| `vline` | `h` | a moment on a timeline |
| `text` | `size` (16), `anchor` (`middle`) | free label |

Bar labels are not checked for width: keep them short, or put a `text` beside the bar.
Common fields: `label`, `sub` (second line, circle/box only), `tone`.
Tones: `plain` (default), `accent`, `ok`, `warn`, `red`, `black`, `mute` (dashed: freed, absent or out of scope).

## Edges

`{ from, to, label, dashed }`. Straight arrow from border to border; it follows both items when they move.

## Steps

State accumulates: a step lists only what changes from the previous step. The first step is the starting picture.

| field | meaning |
|---|---|
| `say` | required; one or two sentences, at most 90 characters |
| `line` | index into `code.lines`, or omitted when no line is running |
| `set` | `{ itemId: { x, y, w, h, r, label, sub, tone } }`; numbers move smoothly, the rest switches halfway |
| `show`, `hide` | item or edge ids; an edge is also hidden while either end is hidden |
| `hot` | ids to emphasise in this step only (does not accumulate) |

2–8 steps. More than 8 means the figure teaches two things: split it.

## Using it

- `node scripts/build.js spec.js out.html` writes one self-contained page.
- `node scripts/export.js out.html --gif a.gif --mp4 a.mp4 --sheet a.png` renders the same page to other formats
  (light theme unless `--theme dark`).
- To embed in another generator: inline `assets/player.css` and `assets/player.js` once, then call
  `AnimFigure.mount(element, spec)` for each figure. `scripts/lib.js` exports `validate(spec)` → list of problems.
- `mount` returns `{ seek(t), steps }`; `seek(1.5)` draws halfway between step 1 and step 2 with no timers.
- Colours come from CSS variables `--panel --ink --mute --line --accent --active --chg`; a host page that defines them
  wins, otherwise the player's own light/dark defaults apply.
