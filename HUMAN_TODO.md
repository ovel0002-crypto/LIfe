# Your to-dos

Life now runs on **Claude Duet**. These are the steps only you can do, in order. I'll walk you
through any of them.

**Never paste passwords or tokens into a chat.** Put the Life token only in the Life app, the
server's `.env`, and Claude's connector "Request headers" field.

## 1. Deploy Life (≈20 min, needed so Duet can reach it)
- [ ] Buy a **BinaryLane** VPS (binarylane.com.au): location **Melbourne**, **1 vCPU / 1 GB** (about A$4/month; resize to 2 GB later if needed), **Ubuntu 24.04**, and add your SSH key. Alternatives: Vultr Melbourne at US$5/month, or Oracle Cloud Always Free (A$0, but often out of capacity).
- [ ] Get a domain or subdomain, and point a DNS **A record** at the VPS IP.
- [ ] SSH in and install Docker plus a 1 GB swapfile:
  ```bash
  curl -fsSL https://get.docker.com | sh
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
  git clone https://github.com/ovel0002-crypto/LIfe.git && cd LIfe
  ```
- [ ] Copy `.env.example` to `infra/.env`. Fill in `LIFE_DOMAIN`, `LIFE_PUBLIC_URL`, and a long random `LIFE_API_TOKEN` (`openssl rand -hex 32`).
- [ ] Run `cd infra && docker compose up -d --build`. Check that `https://<your domain>` opens. Caddy gets the certificate by itself, so ports 80 and 443 must be open.

## 2. Phone (2 min)
- [ ] In Safari, open your Life address, then **Share → Add to Home Screen**. Open Life from the home screen and paste the token in Settings → Server.

## 3. Connect Claude (10 min)
- [ ] claude.ai → **Customize → Connectors**: connect **Gmail** (personal), **Gmail** (Monash), **Google Calendar** and **Notion**. Share your team's action-items board with the Notion connector.
- [ ] **Add custom connector**, using the URL from Life → Settings, plus a request header `Authorization: Bearer <your LIFE_API_TOKEN>`.

## 4. Set up Duet (10 min)
- [ ] Paste `duet/rules.md` into Duet → **Settings → Rules**.
- [ ] Optional: run `node duet/build-plugin.mjs` and upload `duet/dist/life-plugin.zip` in Customize → Plugins.
- [ ] Send each routine in `duet/routines.md` to Duet: daily plan, Moodle, roster, Instagram, close-out, weekly admin hour.
- [ ] Send `duet/onboarding.md` and do the setup conversation.
- [ ] When Duet asks, sign in inside its browser to Humanforce, Moodle (Okta) and Instagram, using its secure sign-in form.
- [ ] Check that after the first daily plan, the Life app's Today shows the same list as Duet's brief.

## 5. Timetable (2 min)
- [ ] If Allocate+ has **"subscribe to your timetable"**, add that link in Google Calendar → **Other calendars → From URL**. Duet then sees your classes.

## 6. Tamarin (team Discord)
- [ ] Tell me: are you a Tamarin admin, or who is? **OK for me to open the PR** on `monashautomation/discordbot`? It's ready on the local branch `feat/webhook-mention-filter`: an optional "only messages about these users" filter, with tests passing.
- [ ] Your admin adds an **Outgoing webhook** in Tamarin's dashboard: URL `https://<your domain>/api/hooks/tamarin`, a secret, your action-item channels, events `message` and `message_edit`. Put the same secret in `TAMARIN_WEBHOOK_SECRET` on the server.
- [ ] In Life → Settings → Team Discord: your Discord user ID and the names people call you.

## Done
- [x] Roster sample, example emails, Instagram inbox and Notion board layout: all built into the Duet playbook
- [x] Engine: your Claude plan, via Duet
- [x] Duet allows custom connectors (you checked)
