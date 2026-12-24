# Zenvyro design refresh plan

Date: 24/12/2026. Approved on 24/12/2026 (direction, headline typeface, shorter home page). Steps 1 and 2 are done; steps 3 to 5 follow.

Method: every main screen was captured at 1440 px, and the home page, sign-up, Overview, Rules and Inbox also at 390 px, with mocked sample data. They were compared with the live Stripe, Cloudflare, Intercom, Linear, Vercel and Resend home pages, using the `frontend-design` skill. The widget window, account page, drawers and dialogs were not captured.

## 1. What to keep

- Tokens named by role, plain CSS modules and small components. The refresh can mostly happen in tokens and shared components.
- Self-hosted fonts (#160). No font or style may come from another host.
- No invented customers, numbers or ratings on public pages.
- The rule enforcement demo. It is the best thing on the site, and it currently sits in the fifth section.

## 2. What we found

### Broken

| # | Finding | Evidence |
|---|---|---|
| B1 | **The staff app is not usable on a phone.** The 240 px sidebar never hides, so a 390 px screen has 150 px left for content. Text wraps one word per line and buttons are cut off. | `AppShell.module.css` only changes padding below 720 px. `Sidebar.module.css` has no media query. |
| B2 | **Small text is too pale.** `--color-text-subtle` has a contrast of 2.68 on white; WCAG AA asks for 4.5. It is used in 14 component stylesheets: times, placeholders, counters, menu headings. | `designTokens.css` |
| B3 | **Status pills are too pale.** Resolved 2.98, Open 3.24, Escalated 3.29. | Status colours on their soft backgrounds |
| B4 | **AI replies are hard to read** where the bubble turns light violet: white text at 2.72. | `--gradient-ai` |
| B5 | **The site says Autopilot is "Coming soon", but it is built.** This undersells the main feature. Already part of #191. | `HomePage.jsx:68`, `:101`, `AiSettingsForm.jsx:31` |

### Looks generic

- Eight home page sections repeat the same header: small uppercase label, centred title, often a grey line. Most are then a grid of rounded cards with an icon. Nothing tells the visitor what matters most.
- The page is 7,051 px tall on desktop and 10,500 px on a phone.
- The indigo to violet gradient is the most common look for AI products. Our own rule reserves it for AI output, but the sign-in panel and the closing banner use it too.
- The headline is heavy Inter Bold. None of the six reference sites goes above weight 590.

### Slows staff down

- In the inbox at 1440 x 900, the review panel leaves about 275 px for the conversation. The customer's message, which the agent needs to judge the reply, is cut off.
- Each conversation row uses four lines and repeats "Website chat", the only channel. Five or six rows fit on screen.
- The page header repeats itself: "Business rules" then "Your rules", "Team" then "Team members". The avatar appears both top right and bottom left.
- Overview gives its largest area to "Charts are coming", and explains it with a sentence about the backend.
- Screens use 11 different breakpoint widths and 18 font sizes outside the scale.

## 3. What we take from the reference sites

| Site | What works | How we use it |
|---|---|---|
| Stripe | Headline in dark ink, continuing in a quieter tone. Product cards of different sizes, each showing real interface. | Feature area with one large and several small panels, showing real Zenvyro components instead of icons. |
| Cloudflare | One bold colour block, then calm white sections divided by thin lines. | One strong moment only: the hero. |
| Intercom | Shows the agent's view and the customer's view side by side. | Show the draft and what the customer receives, together. |
| Linear | Left-aligned text, product shown large, dense and quiet app menu. | Left-aligned sections; a tighter sidebar and inbox. |
| Vercel | Few words, much space, neutral main button. | Shorter copy and fewer sections. |
| Resend | A headline typeface with its own character. | A separate headline typeface. |

We borrow principles only. No layout, artwork or text is copied.

## 4. Direction: "the correction"

Zenvyro's unique moment is a risky sentence being struck out and rewritten before the customer sees it. That edit mark becomes the visual identity. Everything around it stays quiet.

**Colour**

| Role | Now | Proposed | Contrast |
|---|---|---|---|
| Main action | `#5b5bf6` | unchanged | 4.92 on white |
| Text | `#1b1d29` | `#14162b` | 17.81 on white |
| Small text | `#9a9db0` | `#686c80` | 5.19 on white |
| Struck out, failed | `#ef4444` | `#c62828` for text | 4.92 on its soft background |
| Approved, resolved | `#16a34a` | `#0f7a37` for text | 4.92 on its soft background |
| Open, info | `#3b82f6` | `#1d5fd1` for text | 5.13 on its soft background |
| AI gradient | `#6366f1` to `#a78bfa` | `#5b5bf6` to `#7c5cf0`, AI output only | 4.92 to 4.52 with white text |

Red and green on the public site mean "removed" and "approved", never decoration.

**Type.** Headlines in Schibsted Grotesk, a typeface drawn for a news publisher, which suits a product about checking words. Weight 500 to 600. Inter stays for body text and the whole staff app. Both are self-hosted.

**Shape.** Controls 8 px, panels 12 px, message bubbles 16 px. Shadows only on things that float (menus, dialogs, the chat window). Panels on the page use a border.

**Motion.** One sequence, in the hero. No fade-in on every section. With reduced motion, the finished state shows at once.

## 5. New home page

Eleven sections, from hero to closing banner, become seven. Text is left-aligned and the uppercase labels go.

```
+--------------------------------------------------------------+
| Zenvyro    How it works  Features  Pricing     Sign in [Start]|
|                                                              |
| Every reply on brand.                                        |
| Every promise on policy.                                     |
| One sentence of explanation.    [Start free now] [Live demo] |
|                                                              |
| +-- Agent's draft -------------+-- What the customer gets --+|
| | We will ~~definitely refund  | We would be happy to       ||
| | you tomorrow~~               | review your refund request ||
| |  ^ breaks: Never promise     | and check its eligibility. ||
| |    refunds without checking  |                            ||
| +------------------------------+----------------------------+|
+--------------------------------------------------------------+
```

1. **Hero:** the live correction, full width. Replaces the current preview and the separate demo section.
2. **Two modes:** Autopilot and Copilot side by side, both fully visible. Today one is faded.
3. **Features:** one large panel (rules) and four smaller ones (inbox, knowledge, customer origin, audit trail), each showing real interface. Replaces nine icon cards.
4. **Security:** four facts in a plain two-column list.
5. **Pricing:** one line and one button, with what is included.
6. **Questions:** the same six, separated by lines instead of boxes.
7. **Closing:** solid dark ink, joined to the footer. No gradient.

Removed: the one-line trust strip (until there are real logos), the problem cards (the hero shows the problem) and the roles cards (the useful points move into Features).

## 6. Staff app

- **Phone and tablet:** below 1024 px the sidebar becomes a menu that slides in from a button in the top bar. `MobileMenuSheet` already does this on the public site. Tables become stacked rows on phones.
- **Sidebar:** rows of 36 px, normal-case group names. Remove the second avatar.
- **Page header:** one title, one line, and the page's main button on the same row.
- **Inbox list:** three lines per row, about 84 px instead of 116. Show the channel only when there is more than one. Show a mode or status only when it needs attention.
- **Review panel:** the three results on one line. Show the suggestion with its edits, and put the original behind "Show my draft". Keep the customer's last message visible above it. When sending is blocked, say why next to the button.
- **Overview:** escalated conversations first, then counts, then setup. Remove "Charts are coming" until #215.
- **Sign-in and sign-up:** replace the gradient panel with the correction example on dark ink.
- **Widget:** colours and readability only. Customisation belongs to #208.

## 7. Order of work

Each step is its own pull request into `frontend`, so it can be reviewed or undone alone.

| Step | Content | Main files | Done when |
|---|---|---|---|
| 1. Foundations | Colours, type, shape, three breakpoints (640, 768, 1024), "Coming soon" text | `designTokens.css`, `ui/*`, `HomePage.jsx`, `AiSettingsForm.jsx` | Every text and background pair reaches 4.5 |
| 2. Phone layout | Sliding menu, stacked tables, inbox on phones | `AppShell`, `Sidebar`, `Navbar`, `DataTable`, inbox panes | Main tasks work at 390 px with nothing cut off |
| 3. Home page | Section 5 | `home/`, `components/sections/` | Seven sections; correct at 390, 768 and 1440 px |
| 4. Inbox and review | List density, review panel | `components/inbox/` | Customer's message visible during review at 1440 x 900 |
| 5. Other screens | Overview, page headers, sign-in, widget colours | `dashboard/`, `AuthCardSection`, `widget/` | One title per page, one avatar |

Every step: lint, tests, build, and before and after screenshots at 390, 768 and 1440 px, including keyboard focus and reduced motion. Update `frontend/DESIGN_GUIDELINES.md` in the same pull request, because it currently prescribes the old layout.

**Overlaps.** #197 (accessibility: menus, table rows) touches the same components as steps 2 and 4. #191 owns the "Coming soon" text. #195 (page layouts and routing) also changes `AppShell`, so it should not run at the same time as step 2.

**Not included:** dark mode, charts, translations, new features.

## 8. Decisions (all approved on 24/12/2026)

1. **Direction:** is "the correction" the right identity, with the gradient kept for AI output only?
2. **Headline typeface:** Schibsted Grotesk, or stay with Inter everywhere?
3. **Shorter home page:** is it fine to remove the problem, roles and trust sections?
