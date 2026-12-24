# Zenvyro Frontend Design Guidelines

Public website, authentication, dashboard and footer. The page-by-page plan for the screens, built on the design system in `Design.md`.

- **Who it is for:** the people who design and build the Zenvyro frontend.
- **Sources:** `Plan.md`, `ROADMAP.md`, `frontend/Design.md`, `frontend/src/styles/designTokens.css`, `backend/README.md` and the backend routes as merged on `backend` up to PR #87 (issue #43).
- **Rule for every number on a public page:** do not invent customer counts, logos, ratings, prices or uptime figures. Where one is needed, the guideline says so and leaves a marked placeholder (`[TO CONFIRM]`) that must be filled with real data before launch.

---

## 1. The product in one page

Zenvyro is an AI customer support platform with **business rule enforcement**. A business adds a chat widget to its website. Its customers chat. Every reply, whether the AI wrote it or a person did, passes through a layer that checks it against the company's rules, tone and brand before it reaches the customer.

**Two modes per conversation** (the backend stores them as `mode: ai | human`):

| Mode | Who writes | What Zenvyro does |
|---|---|---|
| **AI Autopilot** (`ai`) | The AI | Understands the question, searches the knowledge base, checks the rules, replies. Hands over to a person when it is not confident (escalation). |
| **Human Copilot** (`human`) | An agent | The agent writes a draft. The AI reviews grammar, policy and tone and suggests a corrected version that keeps the agent's meaning. The agent approves, edits or discards it. **Nothing is sent without approval** (enforced by the server). |

**The headline example** (from `Plan.md`, use it on the home page):

- Agent draft: "Don't worry, we will definitely refund you tomorrow. Sorry for the inconvenience, your package should arrive soon."
- Review: Grammar **Passed**, Business policy **Failed**, Brand tone **Needs improvement**.
- Suggestion: "We sincerely apologize for the inconvenience. We would be happy to review your refund request and check its eligibility. Regarding your package, we'll provide you with the latest available delivery information."

**Who uses it**

| Person | Where | What they need |
|---|---|---|
| Business owner / admin | Dashboard | Set up the AI (brand voice, rules, knowledge), invite the team, watch quality |
| Support agent | Inbox | Answer fast, with a safety net that stops risky promises |
| End customer | Widget on the business's site | A quick, correct answer |
| Visitor (prospect) | Public website | Understand the product, try it free |

**What exists in the backend today** (so the UI can rely on it):

- Accounts and roles: sign up (creates the business and its owner), sign in, sign out, `GET /me`, invitations by link, roles `owner | admin | agent`.
- Conversations: list with views `mine | unassigned | all`, status filter, cursor pagination, assignment, labels, customer origin (country, flag, languages).
- State machine (#43): statuses `open | pending | escalated | resolved`, commands `takeover` and `hand-to-ai`, audit trail `GET /api/conversations/:id/events`.
- Copilot drafts (#42): create draft, AI review job, revisions, approve, send unreviewed (policy based), discard.
- AI configuration (#40): brand voice, AI instructions, escalation rules, default mode, copilot bypass policy, hand-back policy, model tier; business rules; knowledge articles with search; versioned configuration history.
- Realtime: Socket.IO events for messages, conversation updates and draft review results.
- Widget: session start/resume, visitor messages.

**Not in the backend yet:** analytics endpoints for KPIs, billing and plans, widget appearance settings, password reset, email delivery of invitations. Section 11 lists these gaps.

---

## 2. Visual language

Use the existing tokens in `src/styles/designTokens.css`. Never hard-code a colour, size or radius in a component.

| Role | Token | Value |
|---|---|---|
| Primary action, links, active nav | `--color-primary` | `#5B5BF6` (hover `#4A4AE0`) |
| Links and active items as text | `--color-primary-text` | `#4A4AE0` |
| Soft highlight (active item, table header) | `--color-primary-soft` | `#EEF0FF` |
| App background / surface / border | `--color-app-background`, `--color-surface`, `--color-border` | `#F5F6FB`, `#FFFFFF`, `#E7E8F0` |
| Text / muted text | `--color-text`, `--color-text-muted` | `#14162B`, `#565A6D` |
| Times, placeholders, counters | `--color-text-subtle` | `#686C80` |
| Status: open, pending, escalated, resolved | info, warning, danger, success | `#1D5FD1`, `#F59E0B` (text `#B45309`), `#C62828`, `#0F7A37` |
| **AI only** | `--gradient-ai` | `#5B5BF6` to `#7C5CF0` |

**Rules**

1. **The AI gradient marks AI output and nothing else**: AI messages, the review panel, the AI mode badge, the "AI Activity" card, the rule-enforcement demo on the home page. A user must always be able to tell AI text from human text at a glance.
2. **Status colours keep one meaning everywhere** (list, thread header, charts, home page illustrations).
3. **Typography:** Inter for the staff app, the widget and all body text. Schibsted Grotesk, semibold, for headlines on the public website and the auth pages (`--font-family-headline`). Both are self-hosted. Sizes 12 / 13 / 14 / 16 / 20 / 28 in the app, plus 11 for counts and tags inside a small badge. The public website adds two display sizes: 40px (section titles) and 56px (hero, 36px on mobile). Add them as `--font-size-section-title` and `--font-size-hero` in `designTokens.css`.
4. **Spacing** on the 4px scale. Marketing sections use `--space-16` (64px) top and bottom on desktop, `--space-10` (40px) on mobile.
5. **Radius:** controls 8px, panels 12px, message bubbles, dialogs and the chat window 16px, pills for badges and chips. Shadows only on things that float; panels on the page use a border.
6. **Icons:** `lucide-react` only, 16px in forms, 18 to 20px in navigation, 24px in feature cards.
7. **Imagery:** real product screenshots or illustrations built from our own components. Never copy the art, names or layouts of the inspiration products (Relay, Crisp, Chatwoot).
8. **Dark mode** stays deferred. Tokens are named by role, so it is a token override later.

**Voice and copy**

- Clear, direct, warm. Short sentences. Talk about outcomes ("No risky promise reaches your customer"), not technology ("LLM pipeline").
- Use the product words consistently: *AI Autopilot*, *Human Copilot*, *business rules*, *knowledge base*, *draft*, *review*, *approve*, *escalate*, *take over*, *hand back to AI*.
- Dates in European format (15/03/2027) and 24-hour time.
- No em dashes in UI copy.

---

## 3. Site map and routes

| Area | Route | Access | Status |
|---|---|---|---|
| Home (landing page) | `/` | Public | **New**. Today `*` redirects to `/agent`; change `/` to the home page and keep the redirect only for unknown app routes. |
| Sign up | `/sign-up` | Public (signed-in users go to `/dashboard`) | Exists, restyle per §5 |
| Sign in | `/sign-in` | Public | Exists, restyle per §5 |
| Accept invitation | `/accept-invitation#token=...` | Public | **New** (backend ready) |
| Live demo | `/demo-store` | Public | Exists |
| Legal pages | `/privacy`, `/terms` | Public | **New**, content from the founders, not invented |
| Overview | `/dashboard` | Staff | Placeholder today |
| Inbox | `/agent`, `/agent/conversations/:conversationId` | Staff | Exists |
| Business rules | `/dashboard/rules` | Staff read, owner/admin write | **New** (backend ready) |
| Knowledge base | `/dashboard/knowledge` | Staff read, owner/admin write | **New** (backend ready) |
| AI settings | `/dashboard/settings/ai` | Staff read, owner/admin write | **New** (backend ready) |
| Configuration history | `/dashboard/settings/versions` | Staff | **New** (backend ready) |
| Team | `/dashboard/team` | Staff read, owner/admin manage | **New** (backend ready) |
| Install widget | `/dashboard/settings/widget` | Owner/admin | **New** (needs the widget key, see §11) |
| Data and privacy | `/dashboard/data-privacy` | Owner/admin; workspace deletion owner only | Exists (#203). Customer export and deletion live in the inbox details pane (Customer data card) |
| Widget iframe | `/widget?key=...` | Customers | Exists |

After sign-up and sign-in, go to `/dashboard` (Overview with the onboarding checklist) instead of `/agent`, so a new owner sees what to set up first.

---

## 4. Home page (`/`)

One long page, sections in this order. Build each one as a component in `src/components/sections/` and compose them in `src/home/HomePage.jsx`. All copy below is a starting draft.

### 4.1 Top navigation bar

- Sticky, white with a 1px bottom border once the page scrolls; transparent over the hero before that.
- Left: `BrandLogo` (wordmark).
- Centre links (anchor scroll): **Product**, **How it works**, **Rule enforcement**, **Features**, **Pricing**, **FAQ**.
- Right: **Sign in** (text button, `/sign-in`) and **Start free** (primary button, `/sign-up`).
- If a session exists (`GET /me` succeeds), replace both with **Open dashboard**.
- Mobile (below 768px): logo, **Start free**, and a menu icon that opens a full-height sheet with the links.

### 4.2 Hero

- Eyebrow pill: "AI customer support with business rule enforcement".
- Headline (56px, Schibsted Grotesk semibold): **"Every reply on brand. Every promise on policy."**
- Sub-headline (18px, muted, max 600px): "Zenvyro answers your customers with AI, and checks every message your team writes before it is sent. Grammar, tone and your business rules, in one review."
- Primary CTA: **Start free now** (`/sign-up`). Secondary CTA: **See the live demo** (`/demo-store`, opens the Acme Shoes store with the widget).
- Under the CTAs, a small muted line: "Free during early access. No credit card." (true today: there is no billing).
- Right side (stacks under the copy on mobile): a product preview card with radius 12px and `--shadow-popover`. It shows an inbox thread with a customer message, the agent's risky draft and the review panel opening with the three verdict badges. Build it from the real `MessageBubble` and review components with static data, not a screenshot, so it stays in sync with the product.
- Background: `--color-app-background` with a soft radial wash of `--color-primary-soft` behind the preview.

### 4.3 Trust strip

- One line: "Built for support teams who cannot afford a wrong promise."
- **Do not show customer logos, ratings or user counts** until they are real. Reserve the slot (a row of 5 logos, greyscale) and keep it hidden behind a flag until `[TO CONFIRM]`.

### 4.4 The problem

Three short cards, icon + title + one sentence:

1. **Agents make promises under pressure.** "Refund tomorrow", "arrives Monday": one sentence can cost money or trust.
2. **Chatbots go off script.** A generic AI does not know your refund policy.
3. **Brand voice drifts.** Ten agents write in ten styles.

### 4.5 How it works: two modes

Two side-by-side panels (stacked on mobile) with a toggle above them: **AI Autopilot** | **Human Copilot**.

- **AI Autopilot** panel (AI gradient border): steps as a vertical timeline: Customer asks, AI understands the request, AI searches your knowledge base, AI checks your business rules, AI replies, **Escalates to a person when it is not sure**.
- **Human Copilot** panel (primary border): Customer asks, Agent writes a draft, Zenvyro reviews grammar, policy and tone, Agent approves, edits or discards, **Only the approved reply is sent**.
- Below both: "Switch any conversation between modes in one click: **Take over** or **Hand back to AI**. Every switch is recorded."

### 4.6 Rule enforcement showcase (the signature section)

The most important section. Interactive, using the headline example from §1.

- Left column: "Your rules" card listing the five example rules as `LabelChip`-style rows (Never promise refunds without checking eligibility, Never guarantee delivery dates, Always stay professional and friendly, Never disclose internal information, Follow the official refund policy).
- Centre: the agent's draft in a human bubble, with the risky phrases underlined in `--color-danger` ("definitely refund you tomorrow", "should arrive soon").
- A **Review** button. On click (or automatically when scrolled into view, once), show the three verdicts with the right colours: Grammar Passed (success), Business policy Failed (danger), Brand tone Needs improvement (warning). Then the suggested version appears in an AI bubble with a word-level diff (removed words struck through in red, added words highlighted in green).
- Buttons under the suggestion, non-functional on the home page but styled as in the app: **Approve and send**, **Edit**, **Discard**.
- Caption: "The AI keeps the agent's intent and removes the promise you cannot keep."
- Respect `prefers-reduced-motion`: show the final state without animation.

### 4.7 Features grid

Six to nine cards (3 columns desktop, 2 tablet, 1 mobile). Each one maps to something the backend already does:

| Card | Copy (draft) | Backed by |
|---|---|---|
| Business rules | Write your policies in plain language. Every reply is checked against them. | Business rules, rule enforcement |
| Approval before send | Agents approve every AI-reviewed reply. Nothing slips through. | Copilot drafts (#42) |
| AI Autopilot with escalation | The AI answers routine questions and hands hard ones to your team. | Modes, escalation rules, Autopilot replies (#44) |
| Knowledge base | Give the AI your FAQs, return policy and shipping info. | Knowledge articles with search |
| Shared inbox | Mine, Unassigned and All views, labels, assignment, live updates. | Conversations, labels, realtime |
| Know your customer | See the visitor's country, languages and currency at a glance. | Customer origin |
| Full audit trail | Who took over, who handed back, who approved what, and when. | Conversation events (#43) |
| Versioned AI settings | Every change to rules and tone is saved as a version you can review. | Config versions (#40) |
| Team roles | Owners, admins and agents, invited by link. | Roles, invitations |

### 4.8 Built for your whole team

Three columns, one per role, each with three bullets:

- **Owners and admins:** set the brand voice and rules, decide who may hand conversations back to AI, review the configuration history.
- **Agents:** a fast inbox, a review that catches mistakes, one-click takeover.
- **Your customers:** a clean chat widget on your site, quick and correct answers.

### 4.9 Security and trust

Short, factual list. Only state what is true in the code:

- Each business's data is isolated (every query is scoped to the business, enforced by the database).
- Staff sessions use secure, HttpOnly cookies.
- Every mode, status and assignment change is recorded in an append-only audit trail.
- Nothing a human agent writes reaches a customer without approval in Human Copilot mode.

Do not add certifications (GDPR compliant, SOC 2, ISO) unless legally confirmed `[TO CONFIRM]`.

### 4.10 Pricing: "Free use now"

There is no billing in the product. Do not invent prices.

- Section title: **"Start free today"**. Sub: "Zenvyro is free while we are in early access. Create your workspace in a minute."
- One highlighted plan card (primary border, "Early access" pill):
  - Name: **Free**. Price line: "Free during early access".
  - Included (only what exists): Website chat widget, Shared inbox with assignment and labels, Human Copilot review and approval, Business rules and knowledge base, Team members with roles, Audit trail.
  - Button: **Start free now** (`/sign-up`).
  - Footnote: "Usage limits may apply during early access." Limits themselves are `[TO CONFIRM]`.
- Optional second card, greyed: **Team / Business**, "Paid plans coming later", button **Join the waitlist** (mailto or form, `[TO CONFIRM]`). Show it only if the founders want it.

### 4.11 FAQ

Accordion, one open at a time, keyboard accessible (`button` with `aria-expanded`). Draft questions:

1. Does the AI send messages without my team seeing them? (In Human Copilot mode, never. In AI Autopilot mode the AI replies within your rules and escalates when unsure.)
2. Can an agent skip the review? (Only if the business allows it, and only when the review could not run. Every skipped review is recorded.)
3. How do I add the chat to my website? (One script tag, from the Install widget page.)
4. Can I switch a conversation between AI and a person? (Yes: Take over and Hand back to AI.)
5. What does the AI know about my business? (Only your knowledge base, rules and settings.)
6. Is it really free? (Yes, during early access.)

### 4.12 Final call to action band

Full-width band with the AI gradient background and white text: "Give your support team a safety net." Button (white, primary text): **Start free now**. Secondary link: **See the live demo**.

### 4.13 Footer (public website)

Four columns plus a bottom bar. Use the existing `Footer` component, extended so links take `{ label, href }` (today they all point to `#top`).

| Column | Links |
|---|---|
| Brand | Wordmark, one-line tagline "AI support that follows your rules.", **Start free** button |
| Product | Features, Rule enforcement, How it works, Pricing, Live demo |
| Account | Sign in, Sign up, Accept an invitation |
| Company | About `[TO CONFIRM]`, Contact (mailto `[TO CONFIRM]`), Privacy policy, Terms of use |

- Bottom bar: "© {current year} Zenvyro. All rights reserved." left; social icons right only if accounts exist `[TO CONFIRM]`.
- Background `--color-text` (near black) with white and muted-white text, or white with a top border. Pick one and use it on all public pages.
- The app (dashboard, inbox) has no marketing footer; it ends with the sidebar user menu.

---

## 5. Sign up, sign in and invitations

All three use `AuthCardSection`: a split layout on desktop (form card left, a calm brand panel right with the AI gradient, one quote-style line "Every reply checked before it is sent." and a small preview of the verdict badges). Mobile shows only the form card.

### 5.1 Sign up (`/sign-up`)

- Title "Create your workspace", sub "Free during early access. No credit card."
- Fields, in order (rules mirror the backend validator):

| Field | Rule | Error text |
|---|---|---|
| Business name | 2 to 120 characters | "Business name must be at least 2 characters." |
| Your name | 1 to 120 characters | "Enter your name." |
| Work email | valid email | "Enter a valid email." |
| Password | 8 to 72 characters, show/hide toggle | "Password must be at least 8 characters." |

- Add a password strength hint under the field (length only; the backend enforces no other rule).
- Consent line under the button: "By creating an account you agree to the Terms and Privacy policy" (links to `/terms`, `/privacy`).
- Server errors: `409` "An account with this email already exists." under the email field with a link **Sign in instead**.
- On success go to `/dashboard`. Sign-up already creates the owner, the business and configuration version 1.

### 5.2 Sign in (`/sign-in`)

- Title "Welcome back". Fields: email, password (show/hide).
- `401`: one message above the button, never saying which field was wrong.
- "Forgot password?" link under the password field goes to `/forgot-password`; the emailed link opens `/reset-password#token=...` (#201). After a reset, sign-in shows a notice that the password changed.
- Footer: "New to Zenvyro? **Create a workspace**".
- After sign-in, return to the page the user came from (`ProtectedRoute` passes it in the location state), else `/dashboard`.

### 5.3 Accept invitation (`/accept-invitation#token=...`)

- Read the token from the URL fragment (never send it in a query string).
- On load, ask the invitation preview (`POST /api/authentication/invitation-preview`, #207) and say who invites them: title "Join {business name} on Zenvyro", then "{inviter} invited {email} to join as an {role}." If the preview fails for another reason than an invalid link, keep "Join your team on Zenvyro" and show the form.
- Fields: your name, password (same rules as sign up). The email and role are fixed by the invitation.
- Any invalid, used or expired token gets the same message: "This invitation link is not valid any more. Ask your admin for a new one." It shows as soon as the preview says so, before the form.
- On success go to `/agent` (invited people are usually agents).

### 5.4 Shared auth rules

- Inline errors under each field, `aria-describedby` linking field and error, focus moves to the first invalid field.
- The submit button shows a spinner and is disabled while the request runs.
- A signed-in user who opens `/sign-in` or `/sign-up` goes straight to `/dashboard`.

---

## 6. Dashboard (staff app)

### 6.1 App shell

Keep the existing `AppShell` (sidebar 240px, collapsible to 72px, top bar 72px). Below 1024px the sidebar is hidden and a menu button in the top bar opens it as a drawer (`NavigationDrawer`). Tables become stacked rows below 640px. Update the sidebar sections:

- **Main:** Overview, Inbox, Assigned to me, Escalated (new, `/agent?status=escalated`, with a red count badge).
- **AI and knowledge:** Business rules, Knowledge base, AI settings (remove the "Soon" tags as each page ships).
- **Workspace:** Team, Install widget, Configuration history, Data and privacy.
- While a workspace waits to be deleted (#203), every staff page shows a red banner under the top bar with the date; the owner's banner links to Data and privacy to cancel.
- **Channels:** Website Chat.
- Bottom: user card (name, role, sign out).

Hide or disable write actions by role (see §7), but always rely on the server answer (403) as the final check.

### 6.2 Overview (`/dashboard`)

Header: "Good morning, {first name}" and "Here's what's happening with your support team today."

**A. Onboarding checklist** (shown until all steps are done, dismissible by owners/admins). Each step links to its page and shows a check when done:

1. Set your brand voice (AI settings saved at least once).
2. Add your first business rule (rules list not empty).
3. Add a knowledge article (articles list not empty).
4. Install the chat widget (first widget conversation received).
5. Invite a teammate (more than one staff member).

Every step can be checked with existing endpoints.

**B. KPI cards** (4 across desktop, 2 tablet, 1 mobile): Open conversations, Escalated now, Waiting for approval (drafts awaiting the agent), Resolved today. Each with the change since yesterday. These need an analytics endpoint (gap §11). Until it exists, show counts built from the conversation list filters and hide the "change since yesterday" line. **Never show sample numbers in production.**

**C. Conversation volume** line chart (last 7 / 30 days), **AI activity** card (AI gradient: replies by AI, escalations, reviews run, suggestions accepted), **Rule hits** bar chart (which rules the review flags most), **Recent conversations** table (customer, status pill, mode badge, assignee, last activity). B and C wait for the analytics endpoint; show an `EmptyState` with a short explanation meanwhile.

### 6.3 Inbox (`/agent`)

Keep the three-pane layout in `Design.md` §3.3, with these additions from the newer backend:

- **Thread header:** status pill, mode badge, and the mode controls:
  - In AI mode: **Take over** button (primary). Calls `POST /takeover`.
  - In Human mode: **Hand back to AI** button (secondary, AI gradient outline). Calls `POST /hand-to-ai`. Hidden for agents when the business sets `handBackPolicy: managers_only`.
  - Status menu: only the allowed moves (open to pending / escalated / resolved; pending to open / escalated / resolved; escalated to open / pending / resolved; resolved to open). Choosing **Escalate** opens a small dialog for an optional reason (500 characters).
  - Never send `PATCH { mode }`: the backend refuses it since #43.
- **Escalated banner** above the thread when status is `escalated`: red soft background, the reason and the time ("Escalated 15/03/2027 14:05: Asked for a refund").
- **Reply composer in Human mode** becomes the Copilot flow:
  1. Agent writes, clicks **Review** (not Send). The draft goes `in_review`; show a skeleton review panel.
  2. The panel slides up above the composer when `draft:review_completed` arrives (or by polling `GET /api/drafts/:id` every 2 to 3 seconds while `in_review`).
  3. Panel content: three verdict badges (Grammar, Policy, Tone), issue list with severity, original and suggestion side by side with a word diff, a warning if the customer wrote again since the review.
  4. Actions: **Approve and send** (sends the stored suggestion), **Edit** (puts the suggestion back in the composer as a new revision), **Discard**. Blocking issues disable Approve and explain why.
  5. If the review failed: show "The AI review could not run." and **Send without review** only if the business policy allows it for this role.
- **Reply composer in AI mode:** the AI owns the reply. Show a calm notice "The AI is handling this conversation" with the **Take over** button.
- **Details pane:** add an **Activity** card that lists `GET /api/conversations/:id/events` as a timeline ("Ada took over · 14:05", "Status: escalated to open", "Draft approved"). Translate event types into plain sentences.

### 6.4 Business rules (`/dashboard/rules`)

- Table: title, severity pill (low, medium, high, critical; high and critical in red tones), enabled switch, last updated.
- **New rule** opens a right-side drawer: title (200), description (2000), severity, enabled.
- Every save shows a toast "Saved as configuration version {n}".
- Agents see the table read-only, without the button or switches.

### 6.5 Knowledge base (`/dashboard/knowledge`)

- Search box (server full-text search, `?q=`), table: title, tags, language, preview, updated.
- Drawer editor: title (200), body (20000, plain text with line breaks), tags (up to 20), language (two letters, default `en`).
- Empty state with a short example ("Return policy: customers can return items within 30 days...") and a **Write your first article** button.

### 6.6 AI settings (`/dashboard/settings/ai`)

One form, saved as a whole (the API replaces all fields), grouped into cards:

1. **Brand voice:** brand voice guidelines (5000), AI instructions (5000), each with a character counter.
2. **Modes:** default mode for new conversations (AI Autopilot / Human Copilot, as two large selectable cards); who may hand conversations back to AI (Any staff member / Owners and admins only).
3. **Copilot review:** send without review allowed for: Nobody / Owners and admins / All staff.
4. **Escalation rules:** list builder (max 20). Each row: condition (keyword / sentiment), value, action (switch to human / escalate conversation).
5. **Model tier:** Economy / Standard / Premium, with one plain-language line each.

Sticky save bar appears when the form is dirty: **Discard changes** and **Save** ("Saved as configuration version {n}").

### 6.7 Configuration history (`/dashboard/settings/versions`)

Newest first: version number, saved by, date and time, an "Active" pill on the current one. Clicking a row shows its snapshot (settings and rules) read-only. Comparison between two versions is a later improvement.

### 6.8 Team (`/dashboard/team`)

- Table: name, email, role, and for owners/admins a role menu (admin / agent) and **Remove**.
- **Invite teammate** dialog: email, role. Today the API returns the invitation link (no email provider yet), so show it with a **Copy link** button and the note "Send this link to your teammate. It is valid for 7 days."
- You cannot change your own role or the owner's: hide those controls.
- **Pending invitations** (owners and admins, #207): a second table under the team, hidden while empty. Email, role, "Link valid until" (European date) or an **Expired** tag, and **Send again** (new link and expiry; with email off, show the new link) and **Cancel** (confirm; "Keep it" / "Cancel invitation").
- **Make owner** (the owner only, #207): on admin rows with a confirmed email; other admins show "Email not confirmed". A dialog explains that the owner becomes an admin and the new owner is signed out once, and asks for the owner's password. After it, the page treats you as an admin.

### 6.9 Install widget (`/dashboard/settings/widget`)

- The embed snippet in a code box with **Copy**, a short three-step guide (copy, paste before `</body>`, open your site), and a **Test on the demo store** link.
- Needs the business's widget key from the API (gap §11).

---

## 7. Role visibility

| Feature | Owner | Admin | Agent |
|---|---|---|---|
| Inbox, reply through Copilot, take over | Yes | Yes | Yes |
| Hand back to AI | Yes | Yes | Yes, unless policy is managers only |
| Assign to someone else / take from another agent | Yes | Yes | Only themselves |
| Send without review | By policy | By policy | By policy |
| Edit rules, knowledge, AI settings | Yes | Yes | Read only |
| Invite, change roles, remove staff | Yes | Yes | No |
| Configuration history | Read | Read | Read |

---

## 8. Shared states and errors

| Situation | UI |
|---|---|
| Loading a page | Skeletons in the shape of the content, not a full-page spinner |
| Empty list | `EmptyState` with an icon, one sentence and one action |
| `400` | Message under the field it names, else above the submit button |
| `401` | Go to `/sign-in`, keep the return path |
| `403` | Toast "You do not have permission to do this." and refresh the controls |
| `404` | "Not found" empty state with a link back to the list |
| `409` | Show the server message (for example an invalid status move, a stale draft, a resolved conversation) and reload the item |
| `422` | Blocking review result: explain what to change |
| `500` / network | Toast "Something went wrong. Please try again." with a **Retry** action |
| Realtime disconnected | Small amber pill in the top bar "Reconnecting...", lists refetch on reconnect |

---

## 9. Responsive and accessibility

- Breakpoints: 640, 768, 1024px, written as `min-width: N` or `max-width: N - 1`. The inbox adds 1200px, below which its details pane opens over the thread. The public website is mobile first. The inbox below 1024px shows one pane at a time (list, then thread, details as a sheet).
- Contrast at least 4.5:1 for text. This includes white text on the AI gradient.
- Every interactive element is reachable by keyboard and has the `--focus-ring`.
- Badges never rely on colour alone: always a text label (Passed, Failed, Needs improvement, Escalated).
- `prefers-reduced-motion` disables the hero and showcase animations.
- Images and icons that carry meaning have text alternatives; decorative icons get `aria-hidden`.
- Each page has one `h1`; home sections use `h2`.
- Page titles: "Zenvyro: AI support that follows your rules" on the home page, "{Page} · Zenvyro" elsewhere.

---

## 10. New components to build

| Folder | Components |
|---|---|
| `components/layout/` | `PublicNavbar`, `PublicFooter` (extended `Footer`), `MobileMenuSheet` |
| `components/sections/` | `HeroSection` (extend with a preview slot), `TrustStripSection`, `ProblemSection`, `TwoModesSection`, `RuleEnforcementShowcaseSection`, `FeatureGridSection`, `RolesSection`, `SecuritySection`, `PricingSection`, `FaqSection`, `CallToActionBand`, `KpiCardsSection`, `OnboardingChecklistSection` |
| `components/inbox/` | `ModeControls`, `EscalatedBanner`, `EscalateDialog`, `SuggestedReplyReviewPanel`, `VerdictBadge`, `WordDiff`, `ConversationActivityCard` |
| `components/ui/` | `Drawer`, `Dialog`, `Switch`, `Accordion`, `CodeBlock`, `CharacterCounter`, `Skeleton`, `SelectableCard` |
| Pages | `src/home/HomePage.jsx`, `src/auth/AcceptInvitationPage.jsx`, `src/dashboard/RulesPage.jsx`, `KnowledgePage.jsx`, `AiSettingsPage.jsx`, `ConfigVersionsPage.jsx`, `TeamPage.jsx`, `InstallWidgetPage.jsx`, `src/legal/PrivacyPage.jsx`, `TermsPage.jsx` |
| API modules | `businessRulesApi.js`, `knowledgeArticlesApi.js`, `businessSettingsApi.js`, `usersApi.js`, `draftsApi.js`; add `takeOver`, `handToAi`, `listEvents` to `conversationsApi.js` |

Follow the naming rules in `ROADMAP.md` §5b and the folder pattern in `Design.md` (one folder per component with `.jsx`, `.module.css`, `index.js`).

---

## 11. Backend gaps the frontend needs

| Need | For | Suggested endpoint |
|---|---|---|
| KPIs and charts | Overview §6.2 B and C | `GET /api/analytics/overview?range=7d` (counts by status, escalations, drafts approved, rule hits by rule, volume per day) |
| Widget key and snippet | Install widget §6.9 | `GET /api/business` returning `{ name, widgetKey }` |
| Business name on the invitation page | Accept invitation §5.3 | `GET /api/authentication/invitations/preview` (by token, returns business name and role) |
| Password reset | Sign in §5.2 | request and confirm endpoints, plus an email provider |
| Invitation emails | Team §6.8 | a real mail adapter (the port already exists) |
| AI Autopilot replies | Home §4.7 card, inbox AI mode | issue #44 |
| Plans and limits | Pricing §4.10 | only when the founders decide on pricing |
| Frontend still sends `PATCH { mode }` | Inbox §6.3 | frontend change to `takeover` / `hand-to-ai` (backend done in #43) |

---

## 12. Build order

One feature per commit, on the `frontend` branch:

1. `fix(agent-inbox): use takeover and hand-to-ai instead of PATCH mode` (the inbox mode toggle is broken until this lands)
2. `feat(ui): drawer, dialog, switch, accordion, skeleton and code block components`
3. `feat(home): public navbar, hero, two modes and rule enforcement showcase`
4. `feat(home): features, roles, security, pricing, FAQ, call to action and public footer`
5. `feat(auth-ui): restyled sign-up and sign-in, accept invitation page, redirect to dashboard`
6. `feat(agent-inbox): Copilot review panel with verdicts, diff, approve, edit and discard`
7. `feat(agent-inbox): escalated banner, escalate dialog and activity timeline`
8. `feat(dashboard): business rules and knowledge base pages`
9. `feat(dashboard): AI settings and configuration history`
10. `feat(dashboard): team page with invitations`
11. `feat(dashboard): overview onboarding checklist` (KPIs and charts after the analytics endpoint)
12. `docs(frontend): update README with the new routes and components`

---

## 13. Decisions to confirm

1. Home page headline and tagline (drafts in §4.2 and §4.13).
2. Whether to show a second, "coming later" paid plan card, and the waitlist contact.
3. Public footer style: dark or light.
4. Company details for the footer and legal pages (contact email, company name, address).
5. Whether the trust strip appears at launch (only with real, consented logos).
6. Landing destination after sign-in for agents: `/dashboard` for everyone, or `/agent` for agents.
