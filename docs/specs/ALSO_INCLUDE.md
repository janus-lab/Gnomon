# Also Include 2: formulas, chaining, quick amounts and food

Status: **DRAFT, awaiting the owner's approval.** No code until approved.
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

So the upgrade goes into Also Include, where it helps every tracker. Food is a small form on top that writes an ordinary include. There is no new section and no parallel system: a food is a normal tracker, and its logs are normal notes.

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

- **References:** `.last` and `.today` are the starting set. More (`.week`, a person's or a context's count) only if a real use comes up.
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

**Fixed includes don't scale.** Egg with `#protein(6)` (no `{value}`) included as `#egg(2)` would add one egg's protein. The editor spots this and offers **"Make it per egg"**, which rewrites it to `#protein({value}*6)`. That doesn't change old notes or what tapping Egg alone saves.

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
  - **+ Tracker:** pick a tracker, inserts `#tag()` with the cursor inside.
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

## 7. Food option (tracker editor)

A **Food** section on tick and value trackers, off by default:

- **Basis:** **Per item** (a tick, or a count value) or **Per 100 g** (a value tracker in grams; the editor sets the unit).
- **Nutrients:** one row per nutrient tracker with an amount.
  - The first food asks which trackers are nutrients (for you: protein, calories, fat, carbs).
  - Later foods offer the same set. It is remembered as the trackers used in other foods; nothing new is stored.
- **What it writes:** the form only *writes the Also Include*:
  - per item: `#protein({value}*6)`;
  - per 100 g: `#protein({value}/100*2.7)`.
  Opening the editor again reads that back into the form. If the include was edited by hand into something the form can't show, the section says "Edited by hand, see Also Include" instead of guessing.
- **Quick amounts:** the Food section links to §6 (for example "My bowl = 180 g").
- **Meals:** "Breakfast" is just a tracker whose include lists foods. The Food section of a meal shows the total per serving, read from the preview.
- **"Turn into food"** on an existing food tracker reads its fixed include (`#protein(6) #calories(78)`) into the form as per item. That is your eggs, with nothing retyped.
- **Unknown foods:** "eat…" stays a Combo tracker, unchanged.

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
  - the Food form both ways (write and read back);
  - quick amounts and the last amount;
  - light and dark, with insets.
- **Speed:** tap → Saved and start-up compared with Preview 19, in alternating order; it must not get slower. Energy hidden: 0 wake-ups.

## 10. Not included

- Food database, barcodes, photos, a food section.
- Separate calorie targets: Nomie's goals do that.
- Expanding hand-typed tags.
- Changing old notes.
- References beyond `.last`/`.today`.

## 11. Open points for the owner

1. Are `.last` and `.today` the right starting references?
2. One round (Preview 20, everything above) or two (Preview 20: engine, editor and quick amounts; Preview 21: Food form)?
