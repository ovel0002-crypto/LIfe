# Life

Your to-do list, built to work with **Claude Duet**.

**Duet is the brain.**
- It reads your email (personal and Monash), Google Calendar and Notion.
- It reads Moodle, your Humanforce roster and Instagram in its own browser.
- It plans your calendar, sends the morning brief, checks in, and runs your weekly admin hour.

**Life is the list Duet works from.**
- Your to-dos, projects and steps, and the day Duet planned.
- Your profile, and a team Discord inbox (via Tamarin).
- Everything is undoable.
- You see it in Duet's brief and chat, and in the Life app (iPhone home-screen app and web), which is built for working through a list.

```
  Gmail ×2 · Google Calendar · Notion          Moodle · Humanforce · Instagram
        (Duet's connectors)                       (Duet's cloud browser)
                         \                         /
                          ▼                       ▼
                    ┌──────────── Claude Duet ────────────┐
                    │ plans the day · routines · check-ins │
                    └───────────────┬──────────────────────┘
                                    │  Life connector (custom MCP connector)
  Tamarin (team Discord) ──webhook──►  Life server  ◄── Life app (Today · Projects · Inbox · Settings)
```

The Life server runs **no AI and no planner**, so it's small and cheap. Duet runs on your Claude plan.

## What's here

| Path | What it is |
|---|---|
| `duet/` | Everything you give Duet. `rules.md` goes in Duet's Settings → Rules. `playbook.md` is the full instructions. `routines.md` holds the routines to send it, `onboarding.md` is the setup conversation, and `build-plugin.mjs` packages the playbook as a skill or plugin. |
| `apps/server` | The Life server. It exposes the **Life connector** for Duet at `/mcp`, the app's JSON API, and the Tamarin webhook. Uses an embedded database. |
| `apps/app` | The Life app: an Expo app exported as an installable PWA (native iPhone app later from the same code). |
| `packages/core` | Data model: tasks, projects, day plan, profile, inbox, and undoable changes. |
| `packages/today` | Builds the Today list (Now, Must, Should, Could, Waiting, Up in the air) from Duet's day plan. |
| `infra/` | `docker-compose.yml`: Life plus Caddy (HTTPS). |
| `e2e/smoke.cjs` | Browser check of the app at iPhone size. |
| `HUMAN_TODO.md` | What you need to do next. |

## The Life connector (what Duet can do in Life)
- **Today:** `get_today`, `set_today_plan` (save the planned day, so the app shows it).
- **Tasks:** `list_tasks`, `add_task`, `update_task`, `complete_task`, `log_progress`, `defer_task`, `break_down_task`.
- **Projects:** `list_projects`, `add_project`, `update_project`.
- **Questions:** `ask_question`, `answer_question`, `list_questions`. Open questions show in the app as "Up in the air".
- **Team Discord:** `get_inbox`, `ack_inbox`.
- **You:** `get_profile`, `update_profile`.
- **Rules:** `get_playbook`. The short rules are also sent as the connector's instructions.
- **Undo:** `undo_last` reverses Duet's whole last turn. In the app, any change can be undone from the Inbox tab.

## Set up

1. **Deploy Life.** Get a small Melbourne VPS (e.g. BinaryLane, 1–2 GB) and a domain pointing at it. Then:
   - copy `.env.example` to `infra/.env`
   - set `LIFE_DOMAIN`, `LIFE_PUBLIC_URL` and `LIFE_API_TOKEN`
   - run:
     ```bash
     cd infra && docker compose up -d --build
     ```
2. **Phone.** Open `https://LIFE_DOMAIN` in Safari, choose **Share → Add to Home Screen**, open Life from the home screen, and paste your token in Settings → Server.
3. **Connect your accounts to Claude** (claude.ai → Customize → Connectors): Gmail (personal and Monash), Google Calendar, Notion.
4. **Add the Life connector:** Add custom connector, using the URL from Life → Settings (`https://LIFE_DOMAIN/mcp`). Under Request headers add `Authorization: Bearer <LIFE_API_TOKEN>`.
5. **In Duet:**
   - paste `duet/rules.md` into Settings → Rules
   - optionally upload the plugin from `node duet/build-plugin.mjs`
   - send each message in `duet/routines.md`
   - send `duet/onboarding.md`
6. **Sign in inside Duet's browser** (its secure sign-in form) to Humanforce, Moodle (Okta) and Instagram, when Duet first asks.
7. **Team Discord (optional).** A Tamarin admin adds an Outgoing webhook to `https://LIFE_DOMAIN/api/hooks/tamarin` with a secret. Put the secret in `TAMARIN_WEBHOOK_SECRET`, then fill in your Discord ID and names in Life → Settings.

## Develop

```bash
pnpm install
```

```bash
LIFE_DATA_DIR=./data-demo pnpm --filter @life/server seed
```

```bash
pnpm --filter @life/app build:web
```

```bash
LIFE_APP_DIR=../app/dist LIFE_DATA_DIR=./data-demo pnpm --filter @life/server start
```

Tests:

```bash
pnpm test
```

```bash
node e2e/smoke.cjs http://localhost:8787
```

**Duet stand-in:** runs Claude via `claude -p` against the connector, with only `duet/rules.md` as instructions. It tests the connector and playbook, not Duet itself.

```bash
pnpm --filter @life/server standin
```

## Limits to know about
- **Duet's docs** don't yet say whether uploaded skills are used during routines. That's why the rules live in three places: Duet's Settings → Rules, the connector's own instructions, and `get_playbook`.
- **Sites can block Duet's browser.** If Instagram or Humanforce refuse it, send Duet screenshots, or the roster file you downloaded, in chat.
- **Check-ins** happen every few hours, not at the exact start of each block.
- **Usage:** Duet's background work counts toward your Pro weekly limit.

## History
Earlier versions of Life ran their own AI, planner, Gmail/Calendar sync and browser automation. That's all in git history (before the "Life on Claude Duet" commit) if it's ever needed again.
