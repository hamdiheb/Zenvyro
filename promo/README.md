# Zenvyro promo videos

Promo videos for Zenvyro, built with [Remotion](https://www.remotion.dev) (videos written in React). The plan, script and storyboard are in [SCRIPT.md](SCRIPT.md).

## Run

```bash
cd promo
npm install
npm run studio          # live preview in the browser
npm run render:opening  # renders out/opening.mp4
npx remotion still src/index.js Opening out/frame.png --frame=200   # one frame, for quick checks
```

Rendering runs on the CPU. `--concurrency=4` keeps memory use reasonable on a 16 GB laptop.

## What is here

| Path | What |
|---|---|
| `src/Opening.jsx` | Scenes 1 to 4 in order (40 s) |
| `src/scenes/ColdOpen.jsx` | Scene 1: the risky promise is typed, cracks and is stamped SENT |
| `src/scenes/Headline.jsx` | Scene 2: the public Air Canada chatbot case |
| `src/scenes/Problem.jsx` | Scene 3: grammar check versus promise check, then the labelled example maths |
| `src/scenes/LogoReveal.jsx` | Scene 4: the red underline draws the Zenvyro "Z", then the tagline |
| `src/components/DarkStage.jsx` | Shared cinematic background (glow, dust, grain, vignette) |
| `src/theme.js` | Colours from the app's design tokens, fonts, video size |

Rendered videos go to `out/` and raw screen recordings to `captures/`. Both are git-ignored.

## Rules for content

- No real customer, visitor or staff data on screen. Demo businesses only.
- Numbers on screen are either the public case, measured on the real product, or labelled "Example".
