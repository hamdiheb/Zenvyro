# Zenvyro frontend

One React + Vite app serves every Zenvyro screen: the public home page and sign-in, the agent inbox, the dashboard, the customer chat widget and a demo storefront. It uses plain CSS modules with design tokens (no Tailwind), JavaScript only, and `useState`, `useEffect` and context (no Redux or React Query). The design rules are in [DESIGN_GUIDELINES.md](DESIGN_GUIDELINES.md). [Design.md](Design.md) is the first design plan, kept for its history.

## Setup

```bash
cd frontend
cp .env.example .env      # already holds the key of the demo shop
npm install
npm run dev               # http://localhost:5173
```

The backend must run on `http://localhost:4000` (see the root README). Vite proxies `/api` and `/socket.io` (WebSocket included) to it, so the staff HttpOnly session cookie is same-origin in development. The backend's `CORS_ALLOWED_ORIGINS` must include `http://localhost:5173`.

| Script | What it does |
|---|---|
| `npm run dev` | Dev server with the API proxy |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serves the production build |
| `npm run lint` | ESLint with the naming rules from ROADMAP.md §5b (`id-length`, `camelcase`) plus React hooks and accessibility rules |
| `npm run typecheck` | Checks the JavaScript with TypeScript |
| `npm test` | Unit and component tests (Vitest) |
| `npm run test:e2e` | One real browser run, see below |

## Deploying to Vercel

Set the Vercel project's root directory to `frontend`. [vercel.json](vercel.json) does in production what the Vite proxy does in development: it forwards `/api/*` and `/socket.io/*` to the deployed backend, so the browser only ever talks to the Vercel origin and the `SameSite=lax` session cookie stays first-party. Calling the backend directly from the browser would make the cookie cross-site, and it would be dropped. Every other path falls back to `index.html` for client-side routing.

- The backend address is written in `vercel.json` (rewrites cannot read environment variables). Change it there when the backend moves.
- The backend's `CORS_ALLOWED_ORIGINS` must include the Vercel URL, and production runs with `NODE_ENV=production` (both set in `docker-compose.prod.yml`). The session cookie is always `Secure`.
- Vercel rewrites do not carry WebSocket upgrades, so Socket.IO falls back to HTTP long-polling through the proxy. It works, with a little more latency. For real WebSockets, give the backend its own HTTPS domain under the same site (for example `api.` next to `app.`) later.

## Environment variables

Only `VITE_` variables reach the browser, so this file never holds secrets.

| Variable | Default | Purpose |
|---|---|---|
| `VITE_BACKEND_ORIGIN` | `http://localhost:4000` | Where the dev proxy sends `/api` and `/socket.io` |
| `VITE_DEMO_WIDGET_KEY` | none | Widget key that `/demo-store` embeds. `.env.example` holds the seeded Acme Shoes key; any value from `businesses.widget_key` works. |

## Routes

| Route | Screen | Access |
|---|---|---|
| `/` | Home page (product story, rule enforcement showcase, pricing, FAQ) | Public |
| `/privacy`, `/terms` | Placeholder legal pages. The legal text is still to be provided. | Public |
| `/sign-in`, `/sign-up` | Auth cards. Signed-in users go to `/dashboard`. | Public |
| `/accept-invitation#token=…` | Accept a staff invitation (name and password). Signs the person in and goes to `/agent`. | Public |
| `/forgot-password`, `/reset-password#token=…`, `/verify-email#token=…`, `/confirm-email-change#token=…` | Links from our emails | Public |
| `/agent` | Agent inbox. `?view=mine\|unassigned\|all` and `?status=…` are kept in the URL | Staff |
| `/agent/conversations/:conversationId` | Inbox with a conversation open | Staff |
| `/dashboard` | Overview: onboarding checklist and live conversation counts | Staff |
| `/dashboard/rules` | Business rules table and form drawer | Staff read, owner and admin write |
| `/dashboard/knowledge` | Knowledge articles with search and form drawer | Staff read, owner and admin write |
| `/dashboard/requests` | Refunds, cancellations and other requests, by state | Staff; owner and admin approve and reject |
| `/dashboard/customers`, `/dashboard/customers/:customerId` | Customer list with search, one customer with past conversations | Staff; owner and admin also block, export and delete |
| `/dashboard/canned-responses` | Saved replies | Staff read, owner and admin write |
| `/dashboard/labels` | Labels table and form drawer | Staff read and add, owner and admin change and delete |
| `/dashboard/settings/ai` | AI settings form (brand voice, modes, copilot review, escalation rules, model tier) | Staff read, owner and admin write |
| `/dashboard/settings/versions` | Configuration history: read a version, compare two, restore an old one as a new version | Staff (restoring: owner, admin) |
| `/dashboard/integrations` | API keys and webhooks | Owner, admin |
| `/dashboard/install` | Embed code, install check, look of the chat, allowed websites, signed identity, online shop | Owner, admin |
| `/dashboard/analytics` | Numbers per period | Owner, admin |
| `/dashboard/audit-log` | Activity log | Owner, admin |
| `/dashboard/data-privacy` | Retention, data requests, deleting the workspace | Owner, admin |
| `/account` | Name, email, password, two-step sign-in, sessions, notifications | Staff |
| `/dashboard/team` | People, invitations, role changes, removal, teams, automatic assignment | Staff read, owner and admin write |
| `/widget?key=wk_…&lang=…` | Chat widget page, loaded inside the embed iframe | Visitors |
| `/demo-store` | Fictional Acme Shoes store that embeds the widget | Public |

Unknown paths show a "page not found" page.

## Embedding the widget

```html
<script src="https://YOUR-ZENVYRO-ORIGIN/zenvyro-widget.js"
        data-widget-key="wk_…" async></script>
```

[public/zenvyro-widget.js](public/zenvyro-widget.js) adds one fixed iframe at the bottom-right. The iframe keeps the host site's CSS out. The widget and the loader talk through `postMessage`:

- `zenvyro:widget-ready` (widget → host): the widget asks for the host's viewport.
- `zenvyro:host-viewport` (host → widget): `{ isCompactLayout }`, true at 480px wide or less. The window then fills the screen.
- `zenvyro:widget-state` (widget → host): `{ isOpen }`. The loader resizes the iframe to 88×88 when closed and 402×660 when open (full screen on phones).

It works in `<head>` or `<body>`. The chat shows the business name saved in Zenvyro; the page cannot change it (#158). `window.ZenvyroWidget.destroy()` removes the widget. The visitor's 30-day session token is stored in the iframe's `localStorage` under `zenvyro.widgetSession.{widgetKey}` and resumed with `GET /api/widget/session`. The visitor socket connects with `auth: { widgetSessionToken }`. The visitor can download the chat as a text file, made in the browser. The Help tab shows the public articles when the business switched it on (#228).

## Design tokens

[src/styles/designTokens.css](src/styles/designTokens.css) defines every colour, radius, spacing step, font size and shadow as a CSS custom property on `:root`. Tokens are named by role (`--color-surface`, `--color-text-muted`), not by colour, so a later dark mode only overrides this block.

| Group | Tokens |
|---|---|
| Brand | `--color-primary` and its `-hover`, `-text` and `-soft` variants |
| Surfaces | `--color-app-background`, `--color-surface`, `--color-border` |
| Text | `--color-text`, `--color-text-muted`, `--color-text-subtle`, all readable on white (WCAG AA) |
| Status | `--color-success`, `--color-warning`, `--color-danger`, `--color-info`, each with a `-soft` background |
| AI | `--gradient-ai`. Only AI surfaces use it |
| Shape and type | `--radius-*`, `--space-*`, `--font-size-*`, Inter |

## Components

Each component has its own folder with `ComponentName.jsx`, `ComponentName.module.css` and an `index.js` re-export. Pages in `src/home`, `src/legal`, `src/agent`, `src/auth`, `src/dashboard`, `src/widget` and `src/demoStore` only compose them. The visual rules are in [DESIGN_GUIDELINES.md](DESIGN_GUIDELINES.md).

| Folder | Components |
|---|---|
| `components/ui` | Accordion, Avatar, BrandLogo, Button (and ButtonLink), Card, CharacterCounter, CodeBlock, ConfirmDialog, CountryFlag, DataTable, Dialog, Drawer, EmptyState, IconButton, LabelChip, ModeBadge, PasswordInput, PasswordStrengthHint, RelativeTime, Select, SelectableCard, SeverityPill, Skeleton, Spinner, StatusPill, Switch, Tabs, TagInput, TextArea, TextInput, Toast |
| `components/layout` | AppShell, StaffPage, UnsavedChangesPrompt, Sidebar, SidebarNavItem, Navbar, UserMenu, Footer, PublicNavbar, MobileMenuSheet, PublicFooter |
| `components/sections` | Marketing sections for the home page (CorrectionHeroSection, CorrectionDemo, TwoModesSection, FeaturesSection, SecuritySection, PricingSection, FaqSection, CallToActionBand, MarketingSection) and AuthCardSection, HeroSection, ProductGridSection, FeatureHighlightsSection |
| `components/inbox` | ConversationListPane, ConversationFilters, ConversationListItem, ConversationThreadPane, ThreadHeader, ModeControls, EscalatedBanner, EscalateDialog, MessageBubble, DaySeparator, ReplyComposer, SuggestedReplyReviewPanel, VerdictBadge, WordDiff, ConversationDetailsPane, ConversationActionsCard, ConversationActivityCard, LabelPickerPopover, CustomerOriginCard, AiSignalsCard, HandoffSummaryBanner, CustomerRatingCard |
| `components/integrations` | ApiKeysCard, WebhooksCard, WebhookItem, CheckboxGroup |
| `components/requests` | ActionRequestItem, NewActionRequestDialog, ConversationRequestsCard |
| `components/rules`, `knowledge`, `settings`, `team`, `overview` | RuleFormDrawer, RuleTemplatesDialog, ArticleFormDrawer, AiSettingsForm, EscalationRulesEditor, StickySaveBar, ConfigVersionDrawer, InviteTeammateDialog, TeamsCard, TeamFormDrawer, RoutingCard, OnboardingChecklist, ConversationCountCards |
| `components/widget` | ChatLauncherButton, ChatWindow, ChatWindowHeader, ChatMessageList, ChatMessageBubble, ChatComposer, ChatRatingPrompt, HelpCenter, PreChatForm |

Notes:

- **Modes.** A conversation is in `ai` or `human` mode. Staff switch with Take over and Hand back to AI (`ModeControls`). The UI never sends `PATCH { mode }`. Hand back is hidden for agents when the business sets `handBackPolicy: managers_only`.
- **Copilot.** In human mode the composer has a Review button. The draft goes through `SuggestedReplyReviewPanel` (verdicts, issues, word diff) and is sent with Approve and send. `useCopilotDraft` listens for `draft:review_completed` and `draft:review_failed` and polls while a review runs. Sending without review follows `copilotBypassPolicy`.
- **Escalation.** Status moves follow the backend transitions. Escalate asks for an optional reason (500 characters). The Escalated sidebar item shows a count badge.
- **Roles.** `utils/staffRoles.js` hides what a role may not do. The server's 403 is still the final check.
- **Routing.** All routes are in `src/routing/routes.jsx`. Each page is its own file, loaded when it is first opened. Every group of routes has an error page, and a page file that is gone after a release causes one reload. Staff pages render a `StaffPage`; the `AppShell` around them stays mounted.
- **Unsaved changes.** Put `UnsavedChangesPrompt` in a page with a form that is not in a dialog, so leaving asks first.
- **Forms.** Drawers and dialogs trap focus and return it on close (`useModalFocus`). After a failed submit the first invalid field gets focus (`useFocusFirstInvalidField`).

## Data layer

- [src/api/apiClient.js](src/api/apiClient.js): a `fetch` wrapper with `credentials: 'include'`. Every error becomes one `ApiRequestError` with `statusCode` and the server's message. There is one module per domain, for example `conversationsApi` and `widgetApi`.
- Hooks in `src/hooks`:
  - Session and feedback: `useCurrentUser` (`SessionProvider`), `useToast`, `useDocumentTitle`
  - Inbox: `useConversationList` (cursor pages; refetches every 20s and on realtime events), `useConversation`, `useConversationMessages`, `useConversationEvents`, `useEscalatedCount`, `useCopilotDraft`, `useStaffMembers`, `useLabels`, `useTeams`, `useActionRequests`
  - Dashboard: `useBusinessRules`, `useKnowledgeArticles`, `useAiSettings`, `useConfigVersions`, `useTeamMembers`, `useOnboardingProgress`, `useConversationCounts`
  - Realtime: `useRealtimeSocket`, `useRealtimeEventListener`, `useConversationRoom`, `useMessageCreatedListener`
  - Widget: `useWidgetChat`
  - UI helpers: `useModalFocus`, `useFocusFirstInvalidField`
- Every rule and AI settings write returns a `configVersion`. The UI shows "Saved as configuration version N".
- Dates are shown in European format (15/03/2027) through `utils/dateFormatting.js`.

## Languages

The app is in English, Spanish and Catalan (#220).

- **Staff app and public pages.** The English text is the key: `t('Invite teammate')`, `t('For {{email}}.', { email })`, from [src/i18n/staffTexts.js](src/i18n/staffTexts.js). The translations are in `src/i18n/staff/es.json` and `ca.json`, and are downloaded only in those languages. When you add or change a text, add both translations: the tests fail until you do. Give `t` a plain text, never a variable, and write whole sentences instead of joining pieces.
- **Messages from the API** arrive in English and are translated when they are shown. The ones staff can see are listed in `src/i18n/staff/serverMessages.json`. Code that needs to know which error it is reads `error.englishMessage`.
- **The chat widget** has its own texts in `src/i18n/locales`, with named keys, so visitors do not download the staff texts.
- **Which language.** A person picks theirs in Account settings or in the footer of the public pages, for this device. Before that, the browser decides. The widget follows `data-language` in the embed code, then the visitor's browser.

## Type checking

`npm run typecheck` checks the JavaScript with TypeScript, without changing or compiling it. Shapes are written as JSDoc
(`/** @param {{ title: string }} props */`) where they are defined; anything not described yet counts as `any`. Start with
shared components, hooks and `src/api`. Test files are not checked.

## End-to-end tests

`npm run test:e2e` drives a real browser through the path every customer takes: sign up, add a rule, a visitor writes, the
owner takes over, and the approved reply reaches the visitor. It also checks each page for accessibility problems with axe.

It starts the API (port 4170, mock AI, no emails) and the app (port 5170) by itself. Give it an **empty** database of its own:

```sh
createdb zenvyro_e2e
npx playwright install chromium
E2E_DATABASE_URL=postgres://user:password@localhost:5432/zenvyro_e2e npm run test:e2e
```

To use the Chrome already on your computer, skip the install and add `E2E_BROWSER_CHANNEL=chrome`. Drop and create the
database again before each run, because the test signs up the same owner every time.

## Not available yet

- **Legal and company pages.** `/privacy` and `/terms` are placeholders until the legal texts exist (#204).
- **Other languages for emails, legal pages and the demo shop.** They are in English. Everything else speaks English, Spanish and Catalan.
