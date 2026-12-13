# Routines to set up in Claude Duet

Send each message below to Duet once, in your main thread. Duet turns it into a scheduled
routine, and you can pause or change any of them later by asking it. The times are suggestions;
change them to suit you.

---

## 1. Daily plan (every morning)
```
Every day at 7:30am, plan my day with Life:
read get_playbook if you haven't today, then get_today, my Google Calendar for today, new email in both Gmail accounts since yesterday, my Notion action items, and get_inbox.
Turn anything that matters into Life tasks (update rather than duplicate), plan the day following the playbook (musts first, about 65% of free time, "[Life]" calendar blocks for work, never move anything you didn't create), call set_today_plan, then send me a short brief: the musts, the first thing to do, and anything that won't fit with options.
If my calendar says I'm working or it's a weekend, keep it light.
```

## 2. Moodle deadlines (Sunday and Wednesday)
```
Every Sunday at 3pm and Wednesday at 6pm: open https://learning.monash.edu/calendar/view.php?view=upcoming in your browser (and the Timeline block on https://learning.monash.edu/my/), read only.
For every assessment in the next 4 weeks, make sure Life has a uni task ("Do <quiz>", "Finish <assignment>", "Revise for <exam>") with the exact due date and the link. Update existing ones rather than adding duplicates.
If Moodle or Okta asks me to sign in, stop and tell me.
```

## 3. Work roster (Sunday)
```
Every Sunday at 5pm: open https://lunapark.humanforce.com/Roster in your browser, read only. Never accept, swap or change shifts.
Make sure every shift in the next 3 weeks is in my Google Calendar as a fixed event titled like "Luna Park · Cafe Cook (Food Cafe)" (add " — <event>" if there is one), in Melbourne time. Update shifts that moved. If a shift I had has disappeared, ask me before removing it. Offered/open shifts: ask me, don't add them.
Then re-plan any "[Life]" blocks that now clash, and update set_today_plan for today if it changed.
If Humanforce asks me to sign in, use the secure sign-in prompt.
```

## 4. Instagram DMs (weekly, read only)
```
Every Saturday at 11am: open https://www.instagram.com/direct/inbox/ in your browser, read only. Never type, send, react, like or accept anything.
Open chats with new messages from the last 7 days (at most 25, including group chats). Plans become tentative calendar holds (ask me if the time is unclear, using ask_question), things people asked me become "Reply to <name> about <topic>" tasks, and things I said I'd do become tasks.
If Instagram shows a login, checkpoint or captcha, stop and ask me for screenshots instead.
```

## 5. Evening close-out
```
Every day at 9pm (skip if I'm working a late shift — message me after it instead): look at what was on today's Life plan and isn't done. Ask me in ONE message, one line per item, whether each goes to tomorrow, later this week, gets broken down, or dropped, then apply my answers with defer_task / break_down_task / update_task. Keep it to one minute. No guilt.
```

## 6. Weekly admin hour (Sunday afternoon, flexible)
```
Every Sunday around 4pm (move it if my calendar is busy, and offer a 15-minute short version if the week is hectic), run my weekly admin hour with me, one step at a time, saving as we go so I can stop any time:
1) anything I want to screenshot for you (group chats, posters),
2) inbox sweep: open questions, Tamarin inbox, anything uncertain,
3) projects: for each active project, what happened and what's blocking, then update the stage and the next 2–3 steps,
4) uni look-ahead: next 3 weeks of assessments and whether the plan is realistic,
5) week shape: what deserves more or less of me this week,
6) then plan Monday.
Every step is skippable.
```

## Check-ins
Duet checks your accounts every few hours. The rules (`duet/rules.md`) tell it to look at the
Tamarin inbox on those check-ins too, so you don't need a separate routine for Discord.
