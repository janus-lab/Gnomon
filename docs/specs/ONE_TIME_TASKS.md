# One-time tasks in Plan: specification (draft for approval)

Status: approved by the owner on 2026-11-29 (including §13). Built in round 11.
Target: round 11, `6.8.0-android.11` (versionCode 11), branch `feature/one-time-tasks` from `fix/background-energy`.

## 1. What and why

Plan today holds **repeating** activities: an existing tracker, a time, the weekdays. Nomie has no place for things that happen **once**: "Dentist Thursday 15:00", "Call mom", "Buy batteries tomorrow", "a long run on Saturday".

This adds **tasks**: one-time intentions that live in Plan, and that turn into ordinary Nomie notes when you finish them (done) or give up on them (didn't do).

The principles that keep it Nomie:

- **The timeline holds facts, Plan holds intentions.** A task is never logged in advance. Only its outcome is recorded, as a normal note, at the moment you decide it. A failed or cancelled task is a fact like any other: recorded, not hidden.
- **Repeating things are trackers, one-time things are tasks.** Tasks never repeat. Repeating activities do not change at all.
- **Every task has a day.** There is no undated list. Delay is the answer to "not today".
- **No reminders or notifications.** Plan is something you look at. The only nudge is a still dot on Plan's tab.
- **Nothing is recorded by itself.** A forgotten task stays open (red) until you act on it; it never turns into "didn't do" on its own (CLAUDE.md I25).
- **Built on what exists.** Task text is Nomie note syntax with the capture box's suggestions; finishing a task saves through the normal `saveLog`, with Nomie's own "Saved · Undo" message; menus and editors use Nomie's frames (I34).

## 2. The two kinds of task

| Kind | Example | Done |
|---|---|---|
| **Text task** | `Dentist +health`, `Call @mom`, `Slides ^presentation`, `Run 5k #run` | Saves the text as a note, exactly as the capture box would: `@mom` counts towards Mom, `#run` records a run with its typed or default value, `^presentation` joins that pointer |
| **Tracker task** | "Long run" (Running tracker), once on Saturday | Opens the tracker's own input, as Plan does for activities today (`plan-record.ts`); its log is the outcome. "Insert" puts it in the note box and finishes nothing (as now) |

## 3. Where tasks appear

**Plan, on the task's day:**

- **No time (Anytime):** in a new **Anytime** row at the top of the day, above the timeline. The row appears only when the day has something for it.
- **With a time:** on the timeline like an activity, with the same card size and position rules (`plan-layout.ts`). It looks a little different: no repeat line, and the task text with Nomie's chips (tracker emoji, person avatar) in place of a tracker name.
- **Finished:** stays on its day, muted, with ✓ (done) or ✗ (didn't do).
- The day strip's dot also counts days with tasks.

**Today: unfinished tasks from earlier days ("overdue"):**

- Every open task from an earlier day shows in **today's Anytime row**, whatever its time was.
- It has a red outline, plus a red label "from Thu" (or "from 3 Dec" when older than a week), so colour is not the only signal. The red is the same as the running-timer dot (`red-500`; a lighter red in Dark), checked for contrast in Light and Dark.
- Two buttons on the row itself:
  - **Today**: puts it on today's Anytime row as a normal task, with no time. It counts as a delay.
  - **✗**: Didn't do.
- Tapping the row opens the full menu (§4).
- It also still shows on its own day as open, with the same red outline, so going back in Plan tells the truth.

**Plan's tab:** a still red dot (the `Dot` used for running timers on Track, without the pulse) whenever an open task's day is before today. It appears on the bottom tabs and in the wide layout's side navigation.

**Track:** tasks never appear on Track. You can only *add* one from there (§5).

## 4. Tapping a task: the quick menu

Nomie's pop menu. The title is the task text (or the tracker's label); the description reads `Thu 3 Dec · 15:00–16:00 · delayed 2×` (Anytime: `Thu 3 Dec · anytime`).

Open task:

| Row | Does |
|---|---|
| **✓ Done** (tracker task: **Record**) | Text task: saves the note now. Tracker task: the tracker's input |
| **✎ Done, with a note…** (text tasks) | A small sheet with the text, editable (with suggestions), then Save. Stays in Plan |
| **⏱ Delay: 1 hour · 1 day · Custom…** | One row, three buttons (a small component inside the menu; `PopMenuButton.component` already exists) |
| **✗ Didn't do** | Saves the "didn't do" note now (§6) |
| **Edit…** | The task editor (§5), with **Delete task** at its bottom |

Finished task: the description reads `done at 15:42` or `didn't do, 18:10`. Its one row:

- **Reopen…** asks "Reopen this task? This deletes its note '…' from your timeline." (§7)

**Delay:** nothing is written to the timeline; `delays` goes up by 1. "delayed 2×" shows in the menu and, small and muted, on the card.

| Choice | New day and time |
|---|---|
| 1 hour | One hour from now, rounded up to 5 minutes, keeping its duration. An Anytime task gets that time. Past midnight it moves to tomorrow at that time |
| 1 day | Tomorrow (counted from today, never from an old overdue day), keeping its time, or Anytime |
| Custom… | The task editor's day and time controls in a sheet; Save moves it |
| Today (overdue row) | Today, Anytime |

Changing the day through **Edit** is an edit, not a delay: it is not counted.

## 5. Adding and editing a task

**From Track:** the add menu (▾) gets **Add New Task**, after Add New +Context, with Plan's icon. It opens the task editor for **Today, Anytime**. After Save you stay on Track, and a toast says `Task added: Dentist · Thu 3 Dec`.

**From Plan:** the + button asks:

- **Activity**: a tracker that repeats (today's editor, unchanged).
- **Task**: once (the task editor, for the day being viewed).

A tap on free time on the timeline asks the same (owner's decision, §13).

**The task editor** uses Nomie's editor frame: header Cancel · New Task / Edit Task · Save, no footer.

- **What:** a text field, ready to type into, with the capture box's suggestions for `#` `@` `+` `^` (`capture-textarea.svelte`). Choosing a tracker suggestion inserts only its tag. It does *not* open the tracker's input, because the value is known only when the task is done.
- **Or "Record with a tracker…":** the tracker picker (`selectTrackable`). The task becomes a tracker task and the field shows the tracker (emoji, name). It can be switched back to text.
- **Day:** Today · Tomorrow · a date (the same date control Plan uses).
- **Time:** Anytime (the default) · At a time → start time and duration (Plan editor's controls and limits, 5 min to 24 h).
- **Edit mode only:** a **Delete task** row at the bottom, in red text. It asks "Delete this task? Nothing is recorded in your timeline." Delete leaves a tombstone (§8).
- Save is refused with Nomie's message when the text is empty and no tracker is chosen.

## 6. What gets written to the timeline

All of it goes through the normal `saveLog`, so the "Saved: …" toast with **Undo** is Nomie's own (`LedgerStore` save toast), with the same look, the same 2.2 s and the same Undo. Location Lookup, instant save and the pending-save rules apply exactly as for any entry (I23).

- **Done (text task):** the note is the task text, unchanged, saved at the moment of the tap.
- **Done (tracker task):** the tracker's log, as recorded from Plan today.
- **Didn't do:** `✗ Didn't do: <text>`, saved at the moment of the tap. When the task was for an earlier day, `(planned Thu 3 Dec)` is added. Before saving, the text loses everything that counts:

| Token (`tokenizeLite`) | In "didn't do" |
|---|---|
| `#tracker`, `#tracker(80)` | the tracker's tag as a plain word (`weight`), value dropped |
| `@person` | the plain name (`mom`) |
| `+context` | the plain word (`health`) |
| `^pointer` | **kept** (counts nothing; it is how related notes are found later) |
| words, links, line breaks | kept |

  A tracker task's "didn't do" uses the tracker's label: `✗ Didn't do: Long run`. You can edit the note in Timeline afterwards to add context, like any note.
- The words "Didn't do" and "planned" go through `Lang`.

## 7. Undo and deleted notes: a task follows its note

A finished task stores the id of the note that finished it. **A task counts as finished only while that note exists.**

- Plan listens to the ledger's existing `onLogIdsDeleted` hook (as the snapshot scheduler does). It has no other link to the ledger and makes no change to it.
- **Undo** in the "Saved" toast deletes the note through `deleteLogs`, and the task opens again.
- Deleting the note later in Timeline does the same. A task from months ago would come back as overdue; delete it if it no longer matters.
- **Editing** the note keeps its id: the task stays finished.
- **Reopen…** in the menu deletes the note (after the question) and the task opens again: the same path.
- Repeating activities keep today's behaviour ("Mark as not done": only the plan changes, the log stays). That is unchanged on purpose: no existing behaviour changes.

## 8. Data (`plan.json`, additive)

A new top-level map next to `activities`; nothing existing changes:

```ts
tasks: {
  [id]: {
    id: string
    text?: string            // text task (Nomie note syntax)
    trackerId?: string       // tracker task: stable id, tag as fallback (as activities)
    trackerTag?: string
    on: DateKey              // its day (YYYY-MM-DD)
    start?: number           // minutes after midnight; absent = Anytime
    duration?: number        // minutes, when timed
    delays?: number          // Delay presses
    result?: { kind: 'done' | 'missed', at: number, logId: string }
    created: number
    updated: number
    deleted?: number         // tombstone (Delete task)
    [key: string]: any       // unknown fields kept
  }
}
```

**Derived, never stored:**

- open = no `result`, no `deleted`;
- overdue = open and `on` < today;
- the dot = any task is overdue.

**Compatibility:**

- Older builds keep the map untouched. `normalizePlanFile` keeps unknown top-level keys and every change clones the whole file. A test runs the existing reducers over a file with `tasks` and checks it survives.
- Old backups have no `tasks`.

**Restore:**

- "Keep this device" adds the backup's tasks the device does not have (`ITEM_COLLECTIONS['plan.json'].tasks`). A task the device deleted after the backup's version stays deleted.
- "Use backup version" (`mergeFile`) takes a task on both sides **whole** from the side changed last (`updated`), never field by field. A done task must not get the other side's later day. Ties go to the backup, as for routines.

**The log format is unchanged.** Done and didn't-do notes are ordinary notes; the link lives on the task.

**Loading:** `plan.json` is today read when Plan is first opened. For the dot it is read once after start-up has finished (idle, after the first screen), never before the first screen. Start-up is measured against android.10 (§11).

## 9. Pointers: one place for "on that day"

- **A pointer's reminder becomes "Plan a task".** In a pointer's editor, the reminder switch and date are replaced by **Plan a task with ^tag…**, which opens the task editor with `^tag ` already in the text.
  - A pointer can then have any number of planned tasks; a quarterly check is four tasks, each can be delayed or done.
  - The button shows once the pointer has a tag.
- **Existing reminders are kept.** A pointer whose reminder is on (existing data) still shows its switch and date, plus **Move to Plan**.
  - Move to Plan creates the task (`^tag`, Anytime, on the reminder's date) and turns that reminder off. Both happen, or neither.
  - Nothing changes unless you tap it.
  - The "Reminders overdue" popup (`pointer-loader.svelte`) still works for reminders that are left; with none left it finds nothing.
- The pointer editor's explanation text is updated to describe tasks.
- Pointer threads are unchanged. Done and didn't-do notes with `^tag` join the pointer like any note.

## 10. Effects on existing features

| Area | Change | Risk |
|---|---|---|
| Track add menu (`boardActions.ts` `getBoardAddOptions`) | One row, Add New Task | Low |
| Plan + button | Asks Activity or Task | Low: one extra tap for activities |
| Plan page | Anytime row; timed tasks on the timeline (an adapter gives tasks the shape `layoutDay` needs); day-strip dots; empty-state text mentions tasks | Medium: the timeline layout gets a second card type. `plan-check` must still pass unchanged |
| Tabs, side navigation | Still dot on Plan | Low |
| Plan loading | Also once after start-up (idle) | Start-up measured |
| Ledger | One listener on the existing `onLogIdsDeleted` hook; no ledger code changed | Low |
| Pointer editor | Reminder replaced by Plan a task; Move to Plan for existing reminders | Low; existing data untouched |
| Backup and restore | Rules for `tasks` in `smart-merge.ts` | Covered by round-trip tests |
| Repeating activities, recording from Plan, stats, Dash, Goals | None | — |
| Energy (I35) | No new timers: overdue is worked out on load, on plan changes and on the existing new-day check and return to the app | `idle-energy --check` |

## 11. Tests and checks (before it is called done)

**Unit (Vitest), with stored contents read back:**

- **Task model:**
  - Add, edit.
  - Delay 1 hour (rounding, past midnight) and 1 day (from today for overdue). Custom.
  - Today from overdue (time cleared, counted).
  - Delete with a tombstone.
  - Overdue and the dot across midnight.
- **Strip:** every token type in §6. The saved note re-tokenises with no tracker, person or context. `^` kept.
- **Finishing:**
  - Done saves the exact text, then the result with the log id.
  - A failed save leaves the task open and no result.
  - A double tap gives one note.
  - The log is saved but the plan write fails: a toast says so, and the log stays (as `plan-not-updated` today).
- **Follows its note:** `deleteLogs` (as Undo does) reopens; an edited note keeps it finished; unrelated deletes change nothing.
- **Restore:** both modes; deleted task stays deleted; newer side wins whole; old backup without `tasks`; old reducers keep `tasks`.
- **Pointers:** Move to Plan creates the task and turns off the reminder, or does neither.
- New tests fail on android.10's code where they test changed behaviour.

**Browser (`scripts/task-check.mjs`, new, checks read from storage):**

- Add from Track and from Plan.
- Done → Timeline note.
- Didn't do → stripped note.
- Undo → task open.
- Delay ×3 → "delayed 3×".
- Next day (page clock) → overdue row, red, dot. Today / ✗ from the row.
- Timed task on the timeline.
- Edit → Delete leaves no note.
- Pointer: Plan a task.

**Existing checks still pass:**

- `plan-check` 31/31, `exercise-check`, `track-tabs`, `layout-check`, smoke.
- `ui-sweep` Light and Dark with the new editor, menu and overdue row (contrast, gesture bar).
- `idle-energy --check` quiet and busy.

**Speed against android.10, alternating builds:** start-up (`profile-startup`), Plan opening, Track tap → Saved. No slower.

**Phone checklist:** TESTING.md §15.

## 12. Not included

Notifications or reminders · undated tasks · repeating tasks · priorities, lists, subtasks · tasks on Track · typing "dentist thu 3pm" to fill the fields · a pointer's page listing its upcoming tasks (possible later).

## 12b. Round 12 (owner's feedback on Preview 11)

- The empty ring at a task's left looked like a checkbox. Tasks get an emoji and colour with the tracker mechanics: the editor's square opens Nomie's emoji/colour picker (no Image), a new task starts with a random emoji and colour like a new tracker (from a pointer: the pointer's). Old tasks: the first #tracker's emoji, else initials.
- The day strip's arrows go to the adjacent day across the week (Sunday → Monday, Monday ← Sunday).

## 13. Decided by the owner (2026-11-29)

1. The didn't-do wording: `✗ Didn't do: Call mom (planned Thu 3 Dec)`. Yes.
2. **Today** on an overdue task counts as a delay. Yes.
3. "Done, with a note…" edits the text in a small sheet inside Plan. Yes.
4. Tapping free time on the timeline always asks Task or Activity, like +.
5. Pointers: the owner does not use them; the reminder is replaced by "Plan a task with ^tag…", and existing reminders keep working with Move to Plan.
