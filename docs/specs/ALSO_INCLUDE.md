# Also Include 2: formulas, chaining and quick amounts

Status: **BUILT in Preview 20** (approved 2026-11-30, one round). The food form was dropped in favour of the amount sheet in §5. §12 lists where the build differs in detail from the draft.
Branch: `feature/also-include` from `personal/main` (Preview 19).

## 1. Why

Food tracking works today with ordinary trackers. The owner's setup:

- Nutrient trackers: `#protein #calories #fat #carbs`.
- One Save-on-tap tracker per food, whose Also Include holds that food's nutrients.
- A combo tracker, "eat…", for an unknown food.

It runs out in three places, and each is a limit of Also Include itself, not of food:

1. **Amounts don't scale well.** `{value}` maths already works, but only because the note *stores the formula* (`#protein(180*0.027)`). The value is worked out every time the note is read. Nothing outside this tracker's own value can be used.
2. **Includes don't chain.** `#egg(2)` inside a Breakfast tracker stays text, so the eggs' nutrients are not counted.
3. **Writing includes is fiddly.** Tags are typed by hand, a typo silently tracks a new tag, there's no preview, and the tip's example (`#alcohol({value}*0.5)`) is unexplained and its wording is garbled.

So the upgrade goes into Also Include, where it helps every tracker. Making a food is just using the improved Also Include box (§5). There is no new section and no parallel system: a food is a normal tracker, and its logs are normal notes.

## 2. Code as it is (verified 2026-11-30)

- **Live expansion:** `TrackerClass.getIncluded(value)` replaces `{value}`, or else the first `*`. It is called from:
  - `TrackerInputStore.getTrackerInputAsString` (with `expandNote`: board taps, the note box's autocomplete, Plan, the log list, plugins);
  - `Trackable.getNoteValue`;
  - `input-modal.svelte` (twice);
  - `StreakStore`.
- `src/modules/tracker/tracker-inputer.ts` is not imported anywhere. It is dead code with its own, different rules.
- **Reading values:** `tokenizer/lite.ts parseStringValue` evaluates `( ) + - * /` with math-expression-evaluator **each time a note is read**.
- **A tag twice in one note:** `NLog.getTrackerValue(tag, 'sum'|'mean')` combines the values by the tracker's maths. Some other read paths may only see the first. This needs checking per path in the build, which is why §4.5 writes each sum tracker once.
- **Value input:** starts at `tracker.default || 0`. It does not remember the last amount.
- **Usage data:** `UsageStore` knows each trackable's last value and date. Whether that is in memory at tap time without an extra read must be verified.
- **Editor:** the Also Include block (a textarea plus Nomie's AutoComplete) is shown only with Advanced on, and not for Combo or Picker trackers.

## 3. What stays exactly as it is

- **Existing notes:** never rewritten. Old notes that store formulas keep being read the same way.
- **Existing includes:** fixed text (`#protein(6) @anna +home`) saves exactly what it saves today.
- **Typed notes:** typing `#egg(2)` by hand in the note box is not expanded, as today. Expansion happens when a tracker is *used*: a tap, an autocomplete pick, Plan, a streak, a plugin.
- **No new storage files:** tracker fields are additive. Logs keep the same format.

## 4. The engine: one function for every path

New module `src/modules/tracker/include-expand.ts`:

```
expandInclude(tracker, value, ctx) → { text, tokens, problems }
```

Every caller listed in §2 uses it, and `getIncluded` becomes a thin wrapper. After that there is one set of rules everywhere.

### 4.1 Worked out when saving

- **Stored note:** a formula is calculated at save time and the note stores the result: `#rice(180) #protein(4.9) #calories(234)`. It never stores `#protein(180*0.027)`.
- **Rounding:** to **1 decimal**, written without a trailing `.0` (6, not 6.0). Rounding happens after adding up (§4.5).

### 4.2 What can appear in a formula

The text inside a tag's brackets, for example `#protein({value}*0.027)`:

| Piece | Means |
|---|---|
| numbers, `+ - * /`, `( )` | maths |
| `{value}` | this tracker's value for this entry. A tick with no default counts as 1; a timer counts in seconds |
| `{#tag.last}` | the last value recorded for `#tag` (any day) |
| `{#tag.today}` | today's total for `#tag`, by its own maths (sum or average), *before* this entry |

- **References:** `.last` and `.today` are the set (owner, 2026-11-30). More (`.week`, a person's or a context's count) only if a real use comes up.
- **Missing values:** if a referenced value doesn't exist (never tracked), or the result isn't a number (division by 0), that one tag is **left out of the note** and the preview warns. A wrong number is never written.
- **Outside formulas,** text is copied as it is, as today (`@people`, `+context`, `^pointers`, words).

### 4.3 Chaining

When an include names a tracker that has its own include, that tracker's include is expanded too, with that tracker's value. Example:

```
Egg:        Also Include  #protein({value}*6) #calories({value}*78)
Toast:      Also Include  #protein({value}*3) #calories({value}*80)
Breakfast:  Also Include  #egg(2) #toast(1)
```

Tapping Breakfast saves:

```
#breakfast #egg(2) #toast(1) #protein(15) #calories(236)
```

**The foods stay in the note** (owner's choice): egg counts and egg charts include breakfast eggs. Nutrients are counted once: the stored note is never expanded again when read.

**Limits:**
- Chains go at most 4 deep.
- A loop (A includes B includes A) is refused in the editor (Save disabled, with a message). If one arrives anyway (sync, restore), the loop stops at the repeat and the preview says so.

**Fixed amounts of a tick count per item** (round 22, replacing "Make it per egg"). A tick's value is a count, so Egg with `#protein(6)` included as `#egg(2)` adds 12, as the owner means it. Only trackers that add up are multiplied (a rating like `#headache(8)` stays); counts multiply down a chain (`#breakfast(2)` of `#egg(2)` = 4 eggs). Tapping Egg alone, or a meal with `#egg` or `#egg(1)`, saves exactly as before, and no tracker is rewritten. A **value** tracker's fixed amounts (oats in grams with `#protein(5)`) are still added once, because it isn't clear whether they're per serving: the editor says so and explains how to make them grow (per 1 or per 100), with no fix-up button.

### 4.4 Values of other trackers

These come from data already in memory, with no storage read at tap time:
- `.today` from today's loaded logs;
- `.last` from usage, if it is in memory (to verify, §2). Otherwise from a small last-value index kept up to date on save and loaded with the trackers.

The aim is that tapping stays as fast as Preview 19. That is measured, not assumed.

### 4.5 The same tag more than once

When several parts add the same tag (egg and toast both add `#protein`):

- **sum trackers** are written once, with the total (`#protein(15)`);
- **average trackers** keep each value as its own tag. Nomie already combines those by average, the same as if they were typed twice.

The tracker being tapped is never merged into its nutrients (`#breakfast` stays as it is).

## 5. Editor: Also Include box

- **Quick buttons under the box:**
  - **+ Tracker:** pick a tracker (those already used in any tracker's Also Include come first, so a food's nutrients are at the top). A small sheet then asks for the amount:
    - **Always** (e.g. 6 → `#protein(6)`);
    - **Per 1 of this** (6 → `#protein({value}*6)`);
    - **Per 100 of this** (2.7 → `#protein({value}/100*2.7)`);
    - **No value** (→ `#protein`).
    The per-1 and per-100 choices are offered only when this tracker has a value (not a plain tick without a default).
  - **{value}:** inserts this tracker's value.
  - **Another value:** pick a tracker, then Last or Today; inserts `{#tag.last}` or `{#tag.today}`.
  - **@ Person** and **+ Context:** Nomie's existing pickers.
  Typing still works, and autocomplete stays.
- **Live preview** under the buttons:
  - Shows "Saving with **180** records: `#rice(180) #protein(4.9) #calories(234)`". The 180 is editable, so other amounts can be tried.
  - Problems are listed in the danger colour: unknown tag (a typo becomes visible), missing reference, loop, fixed include in a chain (with **Make it per egg**).
- **New tip** with three real examples:
  - per-gram food: `#protein({value}*0.027)`;
  - a meal: `#egg(2) #toast(1)`;
  - a reference: `#protein_per_kg({#protein.today}/{#weight.last})`, with one line on what each does.
- **Visibility:** the box keeps its current visibility rules (Advanced; not for Combo or Picker).

## 6. Quick amounts (any value tracker)

- **Quick amounts:** a value tracker can have named amounts, for example "My bowl = 180", "Can = 330". They are a new additive tracker field `portions: [{label, value}]`, edited in the tracker editor.
- **In the value input:** the portions show as chips above the number pad. Tapping a chip fills the value; the usual Save button then saves.
- **Last amount filled in:** the value input starts at the last amount used for that tracker (falling back to the default, then 0). Source as in §4.4.

This isn't food-specific: any value tracker can use it.

## 7. Food (no separate form)

A food is an ordinary tracker whose Also Include is written with §5:
- per item: a tick (value 1) or a count, nutrients per 1;
- per 100 g: a value tracker in grams, nutrients per 100;
- quick amounts for portions (§6).

A meal is a tracker whose include lists foods; the preview shows its totals. "Make it per egg" (§4.3) converts existing fixed foods. "eat…" stays a Combo tracker, unchanged. A separate food form was considered and dropped (owner, 2026-11-30): it would duplicate the include box, add a second way to edit the same thing, and need a formula-to-form reader.

## 8. Sync and older versions

- **Older Previews:** a Preview older than this one can't work out formulas or chains. The sync level goes up by one, so an older device stops with "update Nomie" (round 18 rule). No new synced file.
- **Original Nomie:** a backup opened in the original Nomie keeps working for all notes, which hold plain numbers. Trackers using the new formulas would save unexpanded text there. That's accepted for personal use.

## 9. Tests (each new test fails on Preview 19)

- **Engine (`include-expand.spec.ts`):**
  - `{value}` maths and rounding;
  - a tick's value 1;
  - timers in seconds;
  - `.last` and `.today`;
  - a missing reference leaves the tag out;
  - chain depth and loops;
  - fixed includes in a chain;
  - sum merge and average kept;
  - text copied as is;
  - old-style includes give byte-identical notes (guard).
- **Every caller path** writes the same note: board tap (tick and value), autocomplete, Plan, streak, input modal. Checked by reading the **stored** book.
- **Stats read the stored numbers:** `getTrackerValue`, Dash widgets, goals.
- **Browser check (`include-check.mjs`):**
  - the editor buttons, the preview and its problems;
  - Make it per egg;
  - the amount sheet (always / per 1 / per 100);
  - quick amounts and the last amount;
  - light and dark, with insets.
- **Speed:** tap → Saved and start-up compared with Preview 19, in alternating order; it must not get slower. Energy hidden: 0 wake-ups.

## 10. Not included

- Food database, barcodes, photos, a food section.
- Separate calorie targets: Nomie's goals do that.
- Expanding hand-typed tags.
- Changing old notes.
- References beyond `.last`/`.today`.

## 11. Decisions

- References: `.last` and `.today` only.
- One round, Preview 20.
- No food form; the amount sheet instead.

## 12. As built (Preview 20)

- **Engine:** `src/modules/tracker/include-expand.ts` (pure). `TrackerClass.getIncluded` calls it, so every path uses the same rules. The app's data comes from `src/domains/tracker/include-context.ts`, installed in `bootCoreComponents`. Without it (unit tests, other code), includes behave exactly as before, plus the maths.
- **Order:** a tracker's own parts come first, then what its included trackers add. That gives "foods, then nutrients": `#breakfast #egg(2) #toast(1) #protein(15) #calories(236)`.
- **Loops:** a tracker already in the chain (including the tapped one) is left out of the note and reported. The editor's Save refuses a loop with a message; the draft said Save would be disabled.
- **Merging:** only when a chain is involved (an old include with `#a(1) #a(2)` stays as it is). Sum trackers are merged at the first one's place; average trackers are not merged.
- **Missing values:** `{#tag.last}` with no value, or `{value}` on a value tracker without one, leaves that tag out. `{#tag.today}` with nothing tracked counts as 0, from `TodayStore` (the day shown in Track). It's possible that `.today` misses an entry saved in the same instant, before Track's totals refresh.
- **Old placeholders:** `*` is still replaced by the value, but only in includes without any `{…}`, as before.
- **Amount sheet:** for a tick, "Per 1 egg" (writes the plain amount, `#protein(6)`, counted per item in meals) and "No value". For other trackers "Per 1", "Per 100", "Always the same" and "No value"; it starts on "Per 100" for trackers in grams or millilitres.
- **Fixed amounts (round 22):** a tick's count multiplies them (see §4.3); "Make it per …" was removed. For a value tracker included with an amount, the meal's editor lists a "fixed" problem and the food's editor a note, both saying how to scale them.
- **Positivity (round 22, an older upstream bug found here):** the Positivity select was bound straight to `tracker.score`, so opening and saving a tracker without a positivity stored `-2` (Awful). It now shows unset as Neutral and writes only a choice made in it. (`src/domains/tracker/positivity-editor.svelte` has the same binding but is not used anywhere.)
- **Last amount:** the value input starts at the last amount only when the tracker has **no default**; a default still wins, as before. The first key then replaces the amount, and a quick amount does the same.
- **Sync:** batch format 2 (`SYNC_FORMAT`). Devices on Preview 19 or earlier stop with "update Nomie", because they would save formulas unworked and drop `portions` when editing a tracker. Format-1 batches are still applied.
- **Tests:**
  - `include-expand.spec.ts` (37 since round 22), `include-context.spec.ts` (2), and a round-20 block in `tracker-tap.spec.ts` (5, stored notes).
  - In `sync-core.spec.ts`, the future-format test now uses `SYNC_FORMAT + 1`, and there is a new guard: format-1 batches are still applied.
  - Browser: `scripts/include-check.mjs` (27 checks).
  - 12 of the new unit tests fail on Preview 19; the rest are guards.
