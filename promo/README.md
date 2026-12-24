# Zenvyro promo video

A 52 second narrated launch video for LinkedIn, made with the [brag](https://github.com/latent-spaces/brag) skill workflow and rendered with [Hyperframes](https://github.com/heygen-com/hyperframes) (HTML and GSAP rendered to MP4).

| File | What |
|---|---|
| `brag-output/brag-plan.md` | The plan: angle, hook, storyboard, voiceover script, audio direction |
| `brag-output/composition-brief.md` | The brief handed to Hyperframes |
| `brag-output/composition/` | The video itself: `index.html` (timing, music, voice, sound) and one file per scene in `compositions/` |
| `brag-output/share-copy.txt` | The caption to post with the video |
| `brag-output/share-copy-variants.md` | A longer LinkedIn post |

## Render

Needs Node 22+, FFmpeg and Chrome (Hyperframes downloads its own headless Chrome on first render). Telemetry is switched off with the two variables below.

```bash
cd promo/brag-output/composition
export HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1
npx -y hyperframes@0.10.68 check                                   # the gate: must pass with 0 errors
npx -y hyperframes@0.10.68 preview                                 # live preview in the browser
npx -y hyperframes@0.10.68 render --quality delivery -o ../brag.mp4
```

Then, from `promo/brag-output`, pick the poster frame and bake it in as frame 0 (the thumbnail social players show), normalising loudness for social feeds:

```bash
ffmpeg -y -ss 25.0 -i brag.mp4 -frames:v 1 -q:v 2 brag.jpg
ffmpeg -y -i brag.mp4 -i brag.jpg \
  -filter_complex "[0:v][1:v]overlay=0:0:enable='eq(n,0)'[v];[0:a]loudnorm=I=-16:TP=-1.5:LRA=11[a]" \
  -map "[v]" -map "[a]" -c:v libx264 -crf 18 -preset slow -pix_fmt yuv420p \
  -c:a aac -b:a 192k -ar 48000 -movflags +faststart brag.poster.mp4 && mv brag.poster.mp4 brag.mp4
```

## Voice

The narration is generated locally with Kokoro (voice `am_michael`, male, American) through `hyperframes tts`. To regenerate a line, install Kokoro in a virtual environment and point Hyperframes at it:

```bash
python3 -m venv ~/.local/share/kokoro-venv
~/.local/share/kokoro-venv/bin/pip install kokoro-onnx soundfile
export HYPERFRAMES_PYTHON=~/.local/share/kokoro-venv/bin/python
npx -y hyperframes@0.10.68 tts --voice am_michael --output assets/voice/s3.wav -- "Zenvyro checks every message before your customer sees it."
```

If a line's length changes, update its `data-duration` in `index.html` and the scene timings.

## The film: "23:48"

A 59 second short film with real people (Mixkit stock footage) and the Zenvyro screens laid over it: a tired agent at 23:48 promises a refund the policy doesn't allow, then Zenvyro catches it. It lives in `film/`, built the same way as the video above.

| File | What |
|---|---|
| `film/composition/` | `index.html` (shots, captions, music, voice, sound) and one file per overlay in `compositions/` |
| `film/fetch-footage.sh` | Downloads the 10 Mixkit clips (not stored in git) |
| `film/share-copy.txt` | The caption to post with the film, with the credits |

```bash
cd promo/film
./fetch-footage.sh
cd composition
export HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1
npx -y hyperframes@0.10.68 check
npx -y hyperframes@0.10.68 render --quality delivery -o ../film-raw.mp4
cd ..
ffmpeg -y -ss 26.0 -i film-raw.mp4 -frames:v 1 -q:v 2 film.jpg
ffmpeg -y -i film-raw.mp4 -i film.jpg \
  -filter_complex "[0:v][1:v]overlay=0:0:enable='eq(n,0)'[v];[0:a]loudnorm=I=-16:TP=-1.5:LRA=11[a]" \
  -map "[v]" -map "[a]" -c:v libx264 -crf 18 -preset slow -pix_fmt yuv420p \
  -c:a aac -b:a 192k -ar 48000 -movflags +faststart film.mp4
```

Footage is used under the free Mixkit licence, for a personal project post, not an ad: no prices and no call to action. The voice lines `v1`, `v2` and `v7` are new Kokoro lines, the others are reused from the video above.

## Credits and rules

- Music: "Happy Beats / Business Moves Vol. 12" by Sascha Ende, ende.app, CC BY 4.0. The credit must go with the post (it is in `share-copy.txt`).
- Sound effects: Kenney.nl and unicae_games, CC0.
- Film footage: Mixkit (free Mixkit licence). People on screen are stock actors, not customers or staff.
- All conversations on screen are fictional sample data (Acme Shoes is the demo store). No real customer, visitor or staff data.
- Every product claim on screen is quoted from the app's own copy.
