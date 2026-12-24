# Hyperframes Composition Brief: Zenvyro

## Objective
Create a launch-style brag video for Zenvyro, narrated, for the creator's LinkedIn profile.

## Output
- Composition directory: `promo/brag-output/composition/`
- Rendered video: `promo/brag-output/brag.mp4`
- Format: landscape — 1920x1080, 30 fps
- Duration: 52 s (explicit, fitted to the narration; see brag-plan.md)

## Source Material
- Project root: the Zenvyro repo (`frontend/`, `backend/`, `README.md`)
- Primary files read: `frontend/src/home/HomePage.jsx` and `components/sections/*`, `frontend/src/home/ruleEnforcementExample.js`, `components/inbox/SuggestedReplyReviewPanel`, `VerdictBadge`, `ReplyComposer`, `ConversationThreadPane`, `widget/`, `frontend/src/styles` tokens, `frontend/public/zenvyro-mark.svg`, `README.md`
- Product name: Zenvyro
- Tagline / strongest claim: "Every reply on brand. Every promise on policy." (closing tagline chosen by the user: "Support that keeps its promises.")
- Key UI moment to recreate: the Zenvyro review panel (verdicts, word diff, Approve and send)
- Copy that must appear verbatim:
  - "Don't worry, we'll definitely refund you tomorrow."
  - "One wrong sentence can cost you a customer"
  - "Agents make promises under pressure." / "Chatbots go off script." / "Brand voice drifts."
  - "Every reply on brand. Every promise on policy."
  - "Reviewing your reply…", "Zenvyro review", "Grammar", "Policy", "Tone", "Passed", "Failed", "Needs improvement", "Your draft", "Suggested reply", "Approve and send"
  - "Zenvyro AI is writing a reply", "Conversation escalated."
  - "Write your policies in plain language.", "Who took over, who handed back, who approved what, and when.", "Mine, Unassigned and All views, labels, assignment, live updates."

## Creative Direction
- Tone preset: cinematic
- Creative direction: quiet premium product film; one risky reply, caught before it is sent
- Interpretation: dark stage, big confident Inter type, slow arrivals, dead-still holds; the product UI does the acting
- Angle: one risky sentence followed from draft to review to safe send, then Autopilot answering and handing over
- Hook: the risky draft typing into the real composer at night
- Outro / punchline: logo, "Support that keeps its promises."
- Avoid: generic SaaS language, abstract filler visuals, invented numbers, unrelated redesign of the UI

## Visual Identity
- Background: #0b0c14 (stage), app surfaces #ffffff / #f5f6fb, borders #e7e8f0
- Text: #ffffff on stage, #1b1d29 on surfaces, muted #6b6f85
- Accent: #5b5bf6, AI gradient #6366f1 → #a78bfa, danger #ef4444, success #16a34a
- Display font: Inter 900/700 (bundled); body Inter 400
- Visual references: review panel, verdict badges, message bubbles (agent bubble #5b5bf6, customer #f1f2f7), Zenvyro "Z" mark

## Storyboard
Use `brag-plan.md` as the contract. Scene summary:
1. The promise — 6.0 s — composer types the risky draft
2. One wrong sentence — 7.0 s — problem headline and three problem lines
3. Reveal — 4.5 s — logo and hero line
4. Caught — 11.5 s — review panel, verdicts, diff, Approve and send
5. Autopilot and hand-over — 10.0 s — widget answer, "Conversation escalated."
6. Everything else — 6.5 s — four feature cards and the stack line
7. Outro — 6.5 s — logo, tagline, early access, built by

## Audio
- Audio role: cinematic support under voiceover
- Audio arc: low bed, lift at reveal, steady through demo, resolve at logo
- Music: `assets/music/happy-beats-business-moves-vol-12-by-ende-dot-app.mp3`, base 0.3, ducked to 0.13 under voice, fade out last 2 s
- Music cue guidance: preset cues; logo near 13.11 s; badges on every other beat from 17.47 s
- Audio-reactive treatment: none (intentional: keep UI readable)
- Audio-coupled moments: typing ticks (scene 1), badge drops (scene 4), approve click (scene 4), logo impact (scenes 3 and 7)
- Voice: `assets/voice/s1.wav` … `s7.wav`, Kokoro am_michael, each on the voice track at its scene's start + 0.2-0.4 s
- Exact SFX choice: chosen against the implemented animation, from brag's approved CC0 set

## Hyperframes Instructions
Composition contract from the `hyperframes` skill; `check` is the gate. Keep creation and rendering local; telemetry off (`HYPERFRAMES_NO_TELEMETRY=1`).
