# Templates: workout routines and a built-in library (specification)

Status: approved by the owner on 2026-11-30 with the decisions in §8 (Part B left out). Built in round 14.
Target: round 14, `6.8.0-android.14` (versionCode 14), branch `feature/templates` from `fix/day-change-hang`.

## 1. What and why

Nomie's templates (More → Templates) are bundles of trackers, tabs, dashboards, goals and pivots. **Available** lists templates that ship with the app (4: ADHD, Mood, Period, Self Care). **Build** holds your own (`templates.json`): make one from your trackers, download it as a file, upload one, and install it with "Use".

Two gaps:

1. Templates know nothing about what we added: **workout routines** (`exercise.json`) and **Plan** (`plan.json`). A template can carry the Push day Timer and the Bench press tracker, but not "Push day = bench, overhead press, dips, plank".
2. The four built-in templates are thin: a few sliders and a dashboard. They don't show what Nomie can actually do.

The principles:

- **A template only ever adds.** Installing never changes or removes anything on the phone. A tracker, tab, goal, routine or Plan activity already on the phone is kept exactly as it is (Nomie's existing add-missing rule, now also applied to routines and Plan).
- **Built on what exists.** Routines in a template are the same routines (a Timer tracker plus Exercise trackers, by id and tag); Plan activities are the same activities. Nothing parallel, and no copies of names or colours.
- **Never history.** Templates carry setup only: no logs, workout sessions, previous sets, Plan completions or tasks.
- **Honest install.** "Installed" only when every part was saved; otherwise a list of what wasn't. Installing again is safe and finishes the job.

## 2. Part A: workout routines in templates

### Building a template (Build → Create / edit)

- A new **Workout routines** section, under Trackables: "Add a routine" lists your routines (Timer tracker emoji and name, number of exercises).
- Adding a routine also adds its Timer tracker and its Exercise trackers to the template's trackables. This is how combo trackers already bring their parts in.
- A tracker used by a routine in the template can't be removed while the routine is there. It shows "Used by a routine", the same rule as for goals and dashboards today.
- Removing a routine leaves its trackers in the template (remove them separately if you want).

### Shortcut from the Workout page

- A routine's menu gets **Save as template**. It creates a Build template named after the routine, with the routine and its trackers, and opens it in the editor.
- Download (a `.json` file to keep or share) and Upload already exist in Build and carry the routines along. Backups already include `templates.json`.

### The preview ("Use this template")

- A new **Workout routines** section: each routine's emoji, name, and its exercises.
- A short line **"Already on this phone, kept as they are: #water, #mood"** whenever some items already exist.

### Installing

1. **Trackers, tabs, dashboards, goals, pivots:** as today, add-missing only.
2. **Routines:** written through `updateExercise` (the exercise queue), never by writing `exercise.json` as a file, so sessions, previous sets and settings are never touched.
   - A routine keeps the **id it has in the template**. If the phone already has a routine with that id, it is kept, so installing twice never makes two.
   - The routine's trackers are found by id, then tag, as everywhere else (`resolveRef`). So if the phone already has `#bench_press`, the routine uses your tracker, with your history.
   - **Conflicts:**
     - If the routine's Timer tag already exists as another kind of tracker (say a Tick `#push_day`), that routine is not installed and the result says why.
     - An exercise whose tag exists as a non-exercise tracker is left out of the routine, and the result says so too.
3. **Exercise units:** Exercise trackers follow your Metric/Imperial setting on install. This is the same conversion Nomie already applies to units, extended to kg/lb, km/mi and the default weight and distance.
4. **Clean trackers:** A Timer's running state (`started`, `timeTracked`) and an Exercise tracker's `since` are removed when a template is made and again when one is installed.
   - Without this, a template saved while a timer runs would install a running timer.
   - This is a fix for today's templates too.

### Data (`templates.json` and template files, additive)

```json
"routines": [
  { "id": "tpl-ppl-push", "timer": { "trackerId": "…", "tag": "push_day" },
    "exercises": [ { "trackerId": "…", "tag": "bench_press" }, { "trackerId": "…", "tag": "dips" } ] }
]
```

Templates without `routines` work as before. Older app versions ignore the field.

## 3. Part B: Plan schedules in templates (not built)

Proposed, and left out by the owner (§8): templates carry trackers and routines only, and the owner schedules them in Plan. The built-in templates below therefore have no Plan rows.

## 4. Part C: the built-in library

The new templates join **Available**: they ship inside the APK, offline, read-only, and work from the first start. Ten new templates are added, and the four originals stay.

The list is grouped (**Body**, **Mind**, **Life**) and shows each template's one-line description, not just its name. The preview gets **Copy to Build**, so a built-in can be adjusted before installing it, for example changing weights or targets.

Shared trackers have **one definition across all templates**: `#water`, `#mood`, `#energy`, `#headache`, `#sleep_quality`, `#focus`. Templates therefore combine: installing Protein & water after Self Care uses the same `#water`.

Every number below is a starting point:
- Defaults (weights, minutes) and targets can be changed in the tracker or the goal.
- The "how much" values (caffeine mg, grams of protein, standard drinks) live in each button's **Also include** field.
- Exercise trackers already fill in your previous session, so their defaults matter only the first time.

### Body

**🏋️ Push · Pull · Legs**: a 3-day strength split. It shows off Exercise trackers, routines and Plan.

| | |
|---|---|
| Exercise trackers (weights, sets) | Bench press 3×8 @ 40 kg · Overhead press 3×8 @ 25 · Incline dumbbell press 3×10 @ 14 · Barbell row 3×8 @ 40 · Lat pulldown 3×10 @ 35 · Biceps curl 3×10 @ 10 · Squat 3×5 @ 50 · Romanian deadlift 3×8 @ 50 · Calf raise 3×15 @ 20 |
| Bodyweight / timed | Dips 3×8 · Pull-ups 3×5 · Plank 3×45 s |
| Routines (Timer each) | 🔺 Push day: bench, overhead, incline, dips, plank · 🔻 Pull day: row, pulldown, pull-ups, curls · 🦵 Leg day: squat, RDL, calf raise, plank |
| Goals | Each day ≥ 1 per week |
| Tab / dashboard | "Strength": Workouts widget (30 days), bench, squat and row progress (90 days) |

**🪑 Desk reset**: ten minutes that undo sitting.

| | |
|---|---|
| Exercises | Bodyweight squats 2×15 · Push-ups 2×10 · Glute bridge 2×15 · Wall sit 2×45 s · Doorway chest stretch 2×30 s · Cat-cow 1×60 s |
| Routine | 🪑 Desk reset (Timer) |
| Other | Stiffness (neck/back) 0–5, "Loose"…"Locked", counts against the positivity score |
| Goal / dashboard | Desk reset ≥ 5 per week; stiffness trend over 30 days next to this week's resets |

**🏃 Run log**: endurance with a fitness trend.

| | |
|---|---|
| Exercise trackers | Run: distance and time, 5 km / 30 min · Ride: 20 km / 60 min · Strides: timed sets, 6×20 s |
| After a run | Combo **After run** = Effort (RPE 1–10, "Chatting"…"All out") + Legs (1–5, "Heavy"…"Fresh") |
| Morning | **Resting HR** (bpm, average, zeros ignored): a falling 90-day line is fitness improving |
| Goal | Run ≥ 20 km per week |
| Dashboard | Km this week, 12-week bars, resting-HR line, effort min/max |

**🍳 Protein & water**: one tap per food, and the total adds itself up.

| | |
|---|---|
| The trick | Each food is a one-tap button whose *Also include* adds its protein: Eggs ×2 → `#protein(12)`, Greek yogurt 200 g → 20, Chicken breast 150 g → 46, Tuna (can) → 25, Lentils (bowl) → 18, Feta 50 g → 7, Protein shake → 25. `#protein` (g, sum) is also there for anything else |
| Water | Glass: a one-tap `#water` (250 ml) · Bottle → `#water(500)` |
| Goals | Protein ≥ 120 g per day (≈ 1.6 g per kg body weight, change it to yours) · Water ≥ 2000 ml per day |
| Dashboard | Protein and water today, protein over 30 days |

### Mind

**🌙 Sleep & caffeine lab**: what your coffee does to your nights.

| | |
|---|---|
| Caffeine buttons (typical mg, via *Also include*) | Espresso 63 · Double / Freddo espresso 126 · Filter coffee 95 · Greek coffee 60 · Black tea 47 · Green tea 28 · Cola 34 · Energy drink 80 → `#caffeine` (mg, sum) |
| Sleep | Combo **Morning check-in** = Sleep (hours, average) + Sleep quality (0–100 %) + Energy (1–5) · Woke up at night (tap per time) · Screens in bed (counts against positivity) |
| Goal | Caffeine ≤ 400 mg per day (the EFSA safe daily amount) |
| Dashboard | Caffeine today · **Last caffeine** (Last Used: "4 h ago", your cut-off at a glance) · caffeine over 30 days · sleep quality line · sleep hours min/max |

**🤕 Headache detective**: find your triggers, and watch your painkiller count.

| | |
|---|---|
| Trackers | Headache (1–10, the Self Care one) · Painkiller (one tap) · **Possible trigger** picker → `+short_sleep`, `+skipped_meal`, `+stress`, `+screens`, `+weather`, `+alcohol`, `+bright_light`, `+dehydrated` (contexts, so search and Nomie's related view work) |
| Goal | Painkiller ≤ 9 per month. Taking them on 10 or more days a month is where medication-overuse headache starts; doses are counted, so the goal is on the safe side |
| Dashboard | Headache over 90 days, painkillers this month, last painkiller |

**🎯 Deep work**: protected focus time.

| | |
|---|---|
| Trackers | Deep work (Timer) · Shallow work (Timer) · Focus 1–5 · **Pulled away by** picker → `+phone`, `+messages`, `+people`, `+noise`, `+hunger`, `+tired` · Phone in another room (counts towards positivity) |
| Goal | Deep work ≥ 2 h per day |
| Dashboard | Deep work today and this week, focus line |

### Life

**🍷 Mindful drinking**: standard drinks, not "drinks".

| | |
|---|---|
| Buttons (via *Also include*, 1 standard drink = 10 g alcohol) | Beer 330 ml → `#drinks(1.3)` · Pint 500 ml → 2 · Glass of wine → 1.4 · Shot → 1.3 · Ouzo / tsipouro 50 ml → 1.6 · Cocktail → 2 |
| Other | Alcohol-free day (counts towards positivity) · Hangover 0–5 |
| Goals | Drinks ≤ 10 per week (the Australian NHMRC guideline) · Alcohol-free days ≥ 3 per week |
| Dashboard | This week's drinks, 12-week bars, hangover line |

**💸 Spending leaks**: the small spends that add up.

| | |
|---|---|
| The trick | Category buttons (€) each *Also include* `#spent({value})`, so `#spent` is your running total with no extra taps. Categories: Coffee out, Takeaway, Eating out, Taxi, Impulse buy, Treats, Other |
| Verdict | Picker **Worth it?** → `+worth_it`, `+meh`, `+regret`. Search `+regret` at the end of the month |
| Goals | Spent ≤ €100 per week · Takeaway ≤ €30 per week · Impulse buys ≤ €40 per month |
| Dashboard | Spent this week and this month, 30-day bars, takeaway and coffee this week |

**🔁 When did I last…?**: a one-screen "how long ago" board.

| | |
|---|---|
| One-tap buttons | Changed the sheets · Watered the plants · Cleaned the fridge · Descaled the coffee machine · New toothbrush · Haircut · Called family · Backed up the phone · Filled up the car |
| Dashboard | A Last Used widget for each: "Sheets: 9 days ago" |
| Goals | Plants ≥ 2 per week · Sheets ≥ 2 per month · Called family ≥ 1 per week |

## 5. Data integrity

- The order is fixed: trackers, tabs, dashboards, goals and pivots first, then routines (exercise queue).
  - A routine or activity is added only when its trackers exist after step 1.
  - A failure stops the steps that depend on it and is reported. Re-running the install completes it, and nothing is duplicated.
- Templates never write logs, sessions or Plan completions, and never change existing items (`addMissingOnly`).
- After installing, the stores reload as today, plus Exercise and Plan.
- No storage format changes; `routines` in a template is a new optional field.

## 6. Tests and checks (before it is called done)

- **Unit tests:**
  - Template ⇄ routine and Plan conversion.
  - Add-missing and stable ids (install twice → once).
  - Conflicts (Timer tag taken by a Tick, exercise tag taken by a Value).
  - Running timer state stripped, and unit conversion.
  - A failed exercise write is reported, not shown as "installed".
  - New tests must fail on the old code where they cover a change.
- **Every built-in template, in the browser, checked in storage:**
  - Installed into a fresh profile, and on top of all the others.
  - Every button tapped once, checking the totals each produces: two espressos → `#caffeine` 126 today; Takeaway €12 → `#spent` 12. Goals and dashboards also checked.
  - Each routine started and finished.
- **Regression checks:** existing checks (task, plan, exercise, smoke, layout, sweeps Light/Dark, energy).
- **Speed:** start-up, tap → Saved, and opening Templates against Preview 13. The template files are only read when Templates is opened.

Four things I'll confirm in the code before finalising each template:
1. A Timer's *Also include* is saved.
2. The unit a goal on a Timer uses.
3. The "main value" a weights exercise charts.
4. Whether the picker allows several picks.

If something doesn't work as assumed, the template changes, not the app.

## 7. Not included

- Uninstalling a template (Nomie has none; you delete trackers as usual).
- Templates from the internet (the existing "open by URL" stays as it is).
- People in templates.
- Seeding the built-ins into Build. They stay in Available, read-only, with "Copy to Build" to customise (§4).

## 8. Decided by the owner (2026-11-30), and what changed while building

- The built-ins live in **Available** (read-only, in the app), with **Copy to Build**.
- **No Part B:** templates carry trackers and routines, not Plan schedules.
- **All ten** templates are built.
- Building showed (round 14):
  - A value tracker is never a true one-tap button (only Ticks skip the input). So Protein & water has **Glass 250 ml** and **Bottle 500 ml** buttons (`#water(250)`, `#water(500)`), and **Water** stays for any amount.
  - **Weekly goals were wrong across a month boundary** (`YYYY-MM-w` split such a week in two). Fixed: grouped by the week's first day (`goal-week.spec.ts`).
  - **The Last Used widget froze its dashboard** once its tracker had a log (an effect that wrote and read the same state). Fixed with derived values (`widget-last-used.spec.ts`). Last caffeine and When did I last…? depend on it.
  - Goals on Timer trackers are in seconds and show as times ("2h 0m"): Push day ≥ 1800 per week means 30 minutes.
  - The four originals are unchanged, except Self Care's `#water`: in ml since the ready build (250 ml, goal 1500 ml a day; it was 12 fl oz, goal 48), like the new templates. Installed after one of them, the phone's `#water` is kept.
- The templates are made by `scripts/build-templates.mjs` from a readable source; edit there and run it (`--check` verifies the files match).
