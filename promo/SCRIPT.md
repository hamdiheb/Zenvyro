# Zenvyro promo: script and storyboard (draft 1, 24/12/2026)

Audience: business owners, support leads and founders on LinkedIn, plus developers who care about the build.
Posted on: the creator's personal LinkedIn profile. No website or domain on screen.

## Look and sound

- **Colours from the app itself:** primary `#5b5bf6`, AI gradient `#6366f1` to `#a78bfa`, dark `#1b1d29`, danger `#ef4444`, light background `#f5f6fb`.
- **Type:** Inter (the app font). Headlines in bold, tight letter spacing.
- **Camera language:** slow push-ins, then a zoom to the cursor on every important click. Product footage sits in a floating browser frame with soft shadow and a light 3D tilt.
- **Tagline:** "Support that keeps its promises."
- **Voice:** ElevenLabs, male, American accent, calm and confident, not "salesy". About 150 words per minute.
- **Music:** one royalty-free track (Pixabay), quiet under the voice, with a lift at the logo reveal and the close.
- **Captions:** burned in, 2 lines maximum, key words in primary colour.
- **Numbers rule:** only (1) the public Air Canada case, (2) numbers we time on the real product, (3) example maths labelled "Example".

---

## 1. Main video: "One reply can cost you" (16:9, about 2:15)

| # | Time | Picture | Voiceover (VO) and on-screen text |
|---|---|---|---|
| 1 | 0:00 to 0:08 | **Cinematic opening (Remotion 3D).** Dark space. One chat bubble drifts toward camera while text types: *"Don't worry, we'll definitely refund you tomorrow."* The words "definitely refund you tomorrow" heat up to red. The bubble freezes, cracks, and a stamp hits: **SENT.** | VO: "One friendly sentence. Typed in a hurry. Sent." |
| 2 | 0:08 to 0:20 | Newspaper-style card slides in, letter by letter: **14/02/2024. A tribunal orders an airline to honour a refund its chatbot promised.** Small source line under it. | VO: "In 2024, a tribunal made an airline pay a refund its chatbot had promised. The bot was polite. It was also wrong." |
| 3 | 0:20 to 0:34 | Split screen. Left: a grammar checker, all green ticks. Right: the same reply with the promise underlined in red. Then the example maths builds up as counters. | VO: "Spell checkers fix spelling. Nobody checks what your replies promise." On screen: **Example: 2,000 chats a month. 1 in 100 makes a risky promise. That's 20 promises a month you never meant to make.** |
| 4 | 0:34 to 0:40 | The red underline turns into a line that draws the Zenvyro logo. Light sweep. | On screen: **Zenvyro. Support that keeps its promises.** VO: "Zenvyro checks every reply, from AI or from a person, before your customer sees it." |
| 5 | 0:40 to 1:02 | **Scenario 1, Online shop (real capture).** Agent inbox. Customer: "My order hasn't arrived, I want my money back." Agent types the risky draft. Copilot panel opens: Grammar *passed*, Policy *failed*, Tone *needs improvement*. Zoom to the diff, the broken rules light up, the agent clicks **Approve**. | Tag: **Online shop**. VO: "Your agent writes the reply. Zenvyro reviews it first: grammar, tone, and your business rules. It keeps what they meant and removes what they can't promise. They approve, edit, or discard. Nothing risky goes out." On screen: **Checked in about X s** *(timed during capture)*. |
| 6 | 1:02 to 1:20 | **Scenario 2, After hours.** A clock reads 03:12. The demo store's widget opens, a customer asks about returns, "AI is writing" shows, and the answer arrives, built from the knowledge base. | Tag: **Any business, 3 am**. VO: "At three in the morning, Autopilot answers from your own rules and help articles, and goes through the same checks." |
| 7 | 1:20 to 1:34 | **Scenario 3, "I want a real person."** The customer types it. The escalated banner appears in the inbox with the reason, and the agent clicks to take over. | VO: "And when a customer asks for a person, they get one. Straight away, with the reason, so your agent starts with the full picture." |
| 8 | 1:34 to 1:48 | **Industry montage.** Four fast cards, each a risky line crossed out and a safe version writing itself in: **Travel** "Your booking is guaranteed", **SaaS** "Sure, we'll refund the whole year", **Finance** "Guaranteed returns", **Clinic** "That sounds like nothing serious". Ends on the real Rules page. | VO: "Travel, software, finance, healthcare. Write your rules once, in plain language, and every reply follows them." |
| 9 | 1:48 to 2:00 | **Everything else, quick cuts with labels:** one-line widget install, team invitations, AI settings with version history, customer origin card, MCP server. | VO: "Install it with one line. Invite your team. See every change to your AI settings. And let AI tools read your rules through MCP." |
| 10 | 2:00 to 2:08 | **Tech.** An animated architecture diagram assembles itself: widget, inbox and dashboard into the API, then the enforcement layer, AI provider, PostgreSQL, job worker. Stack chips pop in. | On screen: React 19 · Node.js · Express 5 · Socket.IO · PostgreSQL 16 · OpenRouter · MCP · Docker · GitHub Actions · Google Cloud · Grafana Cloud. VO: "Built from the ground up, tested against a real database, and monitored in production." |
| 11 | 2:08 to 2:15 | The scene 1 bubble comes back, this time it turns green and reads the safe reply. Logo. | On screen: **Zenvyro. Support that keeps its promises.** Then: **Built by Iheb Hamdi, Founder** and **Want a demo? Message me.** VO: "One reply can cost you. Zenvyro. Support that keeps its promises." |

About 330 words of narration. That's about 2,000 ElevenLabs characters, well inside the Starter plan's 30,000, with room for several takes.

---

## 2. Full walkthrough (16:9, 4 to 5 minutes)

Same opening (scenes 1 to 4), then chapters with on-screen titles, so it can be posted as a separate "deep dive":

1. **Install:** widget snippet, allowed websites, key replacement, demo store.
2. **Rules and knowledge:** writing rules, adding help articles, version history.
3. **Copilot:** draft, review, verdicts, diff, approve, edit, discard.
4. **Autopilot:** asynchronous replies, "AI is writing", answers from rules.
5. **Hand-over:** escalation, reason, takeover, hand back to AI, activity timeline.
6. **Inbox:** views, filters, labels, assignment, live updates, customer origin.
7. **Team:** invitations, roles.
8. **MCP:** asking Claude about a business's rules.
9. **Under the hood (about 60 s):** architecture, job queue, enforcement test set, read-only MCP role and rate limits, CI and deploy, OpenTelemetry and Grafana.
10. **Close.**

I'll write the full narration once draft 1 of the main video is approved, so its style carries over.

## 3. Teasers (4:5 or 1:1, 20 to 30 s each)

- **Teaser A, the promise:** scenes 1 to 5 cut down. Built in Remotion.
- **Teaser B, 3 am:** scenario 2.
- **Teaser C, "I want a person":** scenario 3.
- **Teaser D, the build:** an automatic launch clip from the brag skill, for the developer audience.

---

## Before capture

- **Demo data:** a fictional business for each industry, with its own rules and help articles. No real people, no real customer data.
- **AI responses:** use real AI calls through OpenRouter, not the mock. We cut waiting time in the edit, but the "about X s" figure is the real measured time, uncut.
- **Verify the Air Canada details** (date, tribunal, wording) against the published decision before rendering.
- **Clean screens:** no real emails, keys or internal URLs visible. Browser at 1440p with a 2x pixel ratio.
- **Only show merged features.** The data privacy page is on an unmerged branch right now, so it stays out unless it's merged before capture.

## Decided (24/12/2026)

- Tagline: "Support that keeps its promises."
- Closing card: name and role ("Built by Iheb Hamdi, Founder"; role to confirm).
- Voice: ElevenLabs, male, American.
- Opening: free, built in Remotion (no Higgsfield).
- Numbers: public case, measured numbers, labelled example maths.
