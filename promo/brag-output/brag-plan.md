# Brag Plan: Zenvyro

## What is this app?
AI customer support that checks every reply, from the AI or from a person, against the business's own rules before the customer sees it.

## The angle
One risky sentence, caught live. The whole film follows a single reply ("Don't worry, we'll definitely refund you tomorrow") from the moment an agent types it under pressure, through the Zenvyro review that flags it, to the safe version that is actually sent. Then the AI side: Autopilot answering, and handing over the moment a customer asks for a person. Specific to Zenvyro because the drama is the product's own review panel, with its own verdicts and its own wording.

## Hook (first 2-3 seconds)
A chat composer at night. The agent types, fast: "Don't worry, we'll definitely refund you tomorrow." The cursor hovers over Send. Narrator: "It's late. The queue is long." The viewer sees the mistake before the narrator names it.

## Key moments (the middle)
- The Copilot review: "Reviewing your reply…" skeletons, then three verdict badges land one by one: Grammar Passed, Policy Failed, Tone Needs improvement.
- "Your draft" beside "Suggested reply": the risky words strike through in red and the safe wording writes in, then the cursor clicks "Approve and send".
- The widget on the demo storefront: "Zenvyro AI is writing a reply", the answer arrives; the customer asks for a real person and the inbox shows "Conversation escalated."

## Outro / punchline
Logo. "Support that keeps its promises." Then the product's own line: "Zenvyro is free while we are in early access." and "Built by Iheb Hamdi".

## User flow worth showing
1. Agent writes a risky draft and presses Enter to review.
2. Zenvyro review returns verdicts, issues and a suggested reply with a word diff.
3. Agent approves; only the approved message is sent.
Second flow: customer asks the widget a question, Autopilot answers, customer asks for a person, conversation is escalated to the team.

## Tone
- Preset: cinematic
- Creative direction: quiet premium product film; one risky reply, caught before it is sent
- Interpretation: dark stage, big confident type, slow arrivals and dead-still holds; the drama comes from the product UI acting, not from effects. Restrained audio: one steady bed, a few UI sounds that match visible actions.

## Format: landscape — 1920x1080
## Duration: 52 seconds
Explicit length, longer than brag's 15-25 s default: the user asked for a decent length that walks through the features. Scene lengths are fitted to the generated narration (43.9 s of speech).

## Visual identity (from the project)
- Background: #0b0c14 stage (dark take on the app's ink #1b1d29); app surfaces in #ffffff and #f5f6fb
- Accent: #5b5bf6 (primary), AI gradient #6366f1 to #a78bfa
- Text: #ffffff on stage; #1b1d29 on app surfaces
- Danger: #ef4444; success: #22c55e
- Display font: Inter (the app's font), 700/900
- Body font: Inter 400
- Strongest visual element: the Zenvyro review panel (verdict badges, "Your draft" vs "Suggested reply" word diff, "Approve and send")

## Share copy (draft)
One wrong sentence can cost you a customer. I built Zenvyro so every reply, from AI or from your team, is checked against your rules before it's sent.

## Audio direction
- Role: cinematic support under a voiceover
- Music: happy-beats-business-moves-vol-12-by-ende-dot-app.mp3 (steady and clean, 110 BPM)
- Music treatment: starts low at 0 s, ducked to 0.13 while the narrator speaks, lifts slightly into the outro, fades out over the last 2 s
- Music cue guidance: preset `assets/music/cues/happy-beats-business-moves-vol-12-by-ende-dot-app.music-cues.json`; strong cue at 13.11 s for the logo reveal; beat grid 17.47-24.02 s for the verdict badges (every other beat, so each badge holds long enough to read)
- Audio-reactive treatment: none; the narration carries the energy and the UI must stay still and readable
- SFX posture: sparse, motion-matched
- Audio-coupled moments: per-character key ticks on the hook typing; a soft drop on each verdict badge; a click on "Approve and send"; a soft impact on the logo reveal
- Restraint rule: no sound on every card; never louder than the voice

## Voiceover script
- s1 (0.4 s): "It's late. The queue is long. And your agent just promised a refund you can't give."
- s2 (6.2 s): "Under pressure, people over-promise. Chatbots go off script. And every reply carries your name."
- s3 (13.4 s): "Zenvyro checks every message before your customer sees it."
- s4 (17.8 s): "Grammar, tone, and your own business rules, in one review. It keeps what your agent meant, removes what they can't promise, and nothing is sent until they approve it."
- s5 (29.3 s): "When nobody's online, the AI answers from your rules and help articles. And when a customer asks for a person, it hands over straight away."
- s6 (39.2 s): "Rules in plain language. A full audit trail. One shared inbox for your whole team."
- s7 (45.9 s): "Zenvyro. Support that keeps its promises."

Voice: Kokoro `am_michael` (male, American), speed 1.0, generated locally.

## Storyboard

### Scene 1 — The promise — 6.0s
A dark stage with the Zenvyro reply composer floating in it ("Reply to customer", placeholder "Write a reply to the customer…"). Above it, the customer's message from the product's sample: "Hi, my order still hasn't arrived and I'd like my money back." The agent's draft types out: "Don't worry, we'll definitely refund you tomorrow." The cursor moves toward the send hint "Enter to review".
Sequential/interaction: yes, typed text character by character; cursor moves to the composer.
Audio intent: tension, quiet.
Audio-coupled idea: key ticks on the typing.
Music: low steady bed.
Transition mood: hard cut on the keypress → Scene 2

### Scene 2 — One wrong sentence — 7.0s
Text-forward. The project's problem headline "One wrong sentence can cost you a customer" lands big. Then three of the product's own problem lines arrive one by one under it: "Agents make promises under pressure." "Chatbots go off script." "Brand voice drifts."
Sequential/interaction: yes, three lines, each held at least 1.2 s.
Audio intent: weight.
Audio-coupled idea: one soft drop on the first line only.
Transition mood: dramatic, the headline blurs out as the logo arrives → Scene 3

### Scene 3 — Reveal — 4.5s
Zenvyro mark (from frontend/public/zenvyro-mark.svg) and wordmark, then the hero line "Every reply on brand. Every promise on policy."
Sequential/interaction: none.
Audio intent: lift.
Audio-coupled idea: soft impact on the logo, beat-locked near 13.11 s.
Transition mood: the review panel rises into frame → Scene 4

### Scene 4 — Caught — 11.5s
Recreated Zenvyro review panel on a white app surface. "Reviewing your reply…" with skeleton bars, then "Zenvyro review" and the three verdict badges: Grammar Passed, Policy Failed, Tone Needs improvement. Then "Your draft" and "Suggested reply" side by side: "definitely refund you tomorrow" strikes through in red, "would be happy to review your refund request and check its eligibility" writes in green. Cursor clicks "Approve and send"; a small confirmation, the safe reply lands in the thread as sent.
Sequential/interaction: yes, three badges one by one; diff reveal; simulated click.
Audio intent: precise, reassuring.
Audio-coupled idea: soft drop per badge; click on approve.
Transition mood: slide → Scene 5

### Scene 5 — Autopilot and hand-over — 10.0s
Left: the customer widget on the fictional Acme Shoes demo store. Visitor: "Can I return shoes I've worn once?" "Zenvyro AI is writing a reply" then an answer drawn from the return policy. Visitor: "Can I talk to a real person?" Right: the agent inbox thread header flips to the escalated state, "Conversation escalated." 
Sequential/interaction: yes, chat bubbles one by one; typing indicator.
Audio intent: calm, then a small turn.
Audio-coupled idea: soft UI pop on each incoming bubble (first and last only).
Transition mood: clean slide → Scene 6

### Scene 6 — Everything else — 6.5s
Four feature cards from the product's own feature grid, one by one: "Business rules: Write your policies in plain language." "Full audit trail: Who took over, who handed back, who approved what, and when." "Shared inbox: Mine, Unassigned and All views, labels, assignment, live updates." "Versioned AI settings". Under them a quiet stack line: React · Node.js · Express · PostgreSQL · Socket.IO · MCP.
Sequential/interaction: yes, four cards, quick in, then held together.
Audio intent: momentum.
Audio-coupled idea: one card sound on the first and last card.
Transition mood: cards fold away to the logo → Scene 7

### Scene 7 — Outro — 6.5s
Zenvyro logo, "Support that keeps its promises." Below, small: "Free while in early access · Built by Iheb Hamdi". Holds dead still for the last 2+ seconds.
Sequential/interaction: none.
Audio intent: resolve.
Audio-coupled idea: one bell on the logo, music fades.
Transition mood: hold, end.

**Music mood for this video:** cinematic, steady
**Audio summary:** a quiet steady bed under a calm narrator, small UI sounds only where the product visibly acts, one lift at the reveal and a clean resolve on the logo.

## Notes
- All conversation content is fictional sample data from the project (`ruleEnforcementExample.js`) or written for the demo store. No real customers, staff or businesses.
- The tagline "Support that keeps its promises." is the user's choice; every product claim on screen is quoted from the project's own copy.
