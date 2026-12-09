# Components

Guidelines for the 28 components. CSS lives in `components.css` (prefix `cn-`); tokens in `tokens.css`.

## ValueCard

Shows one core value (grind, dose, yield, time) with −/+ buttons that each show their step and unit.

- Label in `label` style, value in `value-xl`, unit in ink-muted.
- Buttons: `touch-min` tall, `control` background, step text in `ink-soft` ("0.1 g", "1 s"). The step comes from the gear: grind 0.1, dose 0.1 g, yield 0.1 g, time 1 s.
- Changed since last shot: value turns `sage` and a delta pill appears top-right ("+2.5"). No "was X" text.
- Tap the value to type an exact number.
- Consumer provides: label, value, unit, step, changed delta.

## RowStepper

A full-width row for standing setup inside a sheet: label, optional switch, −/+ and a value.

- A phase that is on shows its duration as the main value and its pressure as a small tappable amber value underneath ("at 2.0 bar").
- A phase that is off collapses to one quiet line: switch off, label in ink-muted, "Off".
- Used in More › Setup, machine detail, grinder detail.

## ScoreRow

Whole-number score 1–10. Tap to choose, slide to refine.

- Starts empty: never prefilled or copied.
- Selected: amber. Previous score for the same recipe: a dashed cherry outline that sets nothing. New recipe: no marker.
- 48px tall buttons; 10 across a 372px row is the tightest target in the app, which is why sliding is supported.

## Chip

Pill-shaped choice. Off = surface; on = amber (your input). A dashed outline chip adds something new.

- Height 40px with 44px spacing; filter chips may be 44px.
- Counts sit after the name in ink-muted ("Berry 12").

## Segmented

Choose one of 2–4 options (roast level, machine type, dial). Selected value = amber.

- Used as **tabs** (More sheet: Setup / Tasting) the selected item is cream, not amber: switching a view is not an input.

## Switch

44 × 26 switch. On = amber with a dark knob; off = control-strong with a muted knob. Always paired with a visible label in the row.

## PrimaryButton

- **Primary** (amber, 56px, full width): the one action of a task screen — Save shot, Add bean, Save setup. Sits at the bottom with 28px under it.
- **Secondary** (surface): quiet actions like Mark as finished.
- **Danger** (`cn-btn-danger`, muted red, 56px, full width, ink text): only the delete, remove or archive choice in a confirmation. Nothing else is red.
- **Add** pill (amber): sits in the header of Library pages (Add bean, Add gear, New routine). The center + in the tab bar is reserved for new shots.
- **Quiet** (`cn-btn-quiet`, no background, ink-muted, 44px): a destructive or rare action at the end of a form, below its primary button — Delete shot, Delete bean. It always opens a confirmation dialog (ConfirmDialog) first.
- **Pressed**: buttons flash amber while pressed and fade back (`cn-tap`); amber buttons press in slightly and brighten instead (`cn-tap-strong`). Choices that change state (score, chips, segments, switches) show their new state instead. The browser's own tap flash is off.

## RecipeTag

- **Recipe tag** (cherry): "Recipe reused Nx" with a filled dot, or "New recipe · <what> changed" with a hollow dot. Matches against all past shots for the same bean and machine. In a list of shots, RecipeThread says the same thing without words.
- **Delta pill** (sage): the change since the last shot ("+2.5", "−0.1"). Sage means changed, nothing else.

## BottomSheet

Bottom sheet for secondary detail (More, Add your own feature, New step).

- Background surface-sheet, top corners radius-sheet, a 1px line outline on its top and sides, a handle, then content.
- Behind it the screen is dimmed with scrim; tapping the scrim closes the sheet.
- On the shot form the sheet stops above the Save button, which stays usable.
- The handle sits in the middle of a 44px strip at the top (`cn-sheet__grip`), so it has room above and below; dragging the strip down closes the sheet.

## ConfirmDialog

- **Confirmation dialog** (`cn-dialog`): a card in the middle of the screen, over all of it (the form's Save included), on a scrim; surface-sheet, radius-sheet on every corner, a 1px line outline, 20px padding. A question as its title ("Delete this shot?"), one line saying what happens, then the action as a danger button ("Delete shot") and "Keep it" as a primary button below it. Tapping the scrim or Escape closes it; it has no handle.

## TasteSlider

A 0–10 or −10…+10 scale for balance, body, sweetness and aftertaste. It starts empty: a hollow dashed handle in the middle (`cn-slider-handle--empty`, ink-muted) shows where to tap or drag; once set, the handle is solid and the value is named in words next to the title.

## PreviewFrame

Shows the exact element a setting will produce, framed with a dashed line so it reads as a preview, not a control. Label it with where it appears ("Shot form › Grind"). Used in Add your own feature, New step and grinder detail.

## TabBar

Five slots: Home, Journal, the amber + (new shot, the only way to add one), Library, Insights. Icons are 22px stroke icons above 12px labels. It is `tabbar-h` (100px) tall: 84px of bar and 16px of bottom safe area. On tablet it becomes a left rail.

## InsightCard

One finding per card.

1. **Title** states the finding; **sentence** says it in plain words.
2. **Chart**: box plot, mean ± σ, line with ± σ band, bell curve or σ bars. Score data in amber, other measures in cream, secondary marks in chart-secondary, grid in chart-grid. Groups are named on the axis, never by color alone. Bars start at zero.
3. **Basis** in caption style: what it is and how many shots ("Average score · 86 rated shots"). Small samples are called out.
- Every chart gets a tap tooltip with exact numbers in the app.
- A card only appears with enough data; otherwise it says what's missing.


## Page

`cn-page` is a screen's background: `bg` with warm light (`glow`) at the top. Depth only; it never marks anything.

## HeroCard

The one raised card on a screen (`cn-hero`): a surface lit a little from the top, `radius-sheet`, `space-5` padding and a soft `shadow-raised`. It holds what the screen is about and draws the eye to it: Home's last shot, the shot detail's values, the shot form's four values, My setup's default values, a bean's best recipe.

- At most one per screen, and only where the screen is about one thing. A screen without one is fine: a list, a sheet, a form to correct something (Edit shot) or settings have none. Every other card is flat.
- It may hold inputs. On the shot form and My setup the ValueCards sit inside it on `bg`, so the four values read as one thing with the ratio under them.
- Nothing else casts a shadow, except the amber + in the tab bar.

## Metric

A value to read, not to change (`cn-metric`): label above in `label` size, value large, unit in ink-muted beside it. ValueCard's read-only sibling, so a number looks the same where it is set and where it is read.

- `cn-metrics` lays them out two across; `cn-metrics--4` four across (grind, dose, yield, time on one line).
- `cn-metric--s` is the small size for list rows; there the label sits below the value ("18.0 / in g").
- Changed since the last shot: the value turns sage (`cn-metric--changed`), as on ValueCard.
- A ratio is not a value of its own and never sits in a label. Where values are set (the shot form, Edit shot, My setup) it has its own line under them, in an Inset when they are in a HeroCard: "Ratio" in ink-muted, "1 : 2.0" in ink. Where they are only read it may follow the output's label ("Out · ratio 1 : 2.0").

## ScoreRing

A shot's score with an amber arc that fills its share of 10 (`cn-score-ring`, `score-ring` across, 7px stroke on a `control` track). "of 10" under the number. Used where one shot is the subject: Home's last shot, the shot detail. Not rated: the ring is empty and the middle says "Rate" in amber.

## ScoreTile

A score in a list (`cn-score-tile`, `score-tile` square, the number on `bg`). Not rated: a dashed amber outline with "Rate" (`cn-score-tile--rate`) that opens the score sheet.

## BestScore

How a best recipe is presented everywhere (docs/SPEC.md §4.3): the average with one decimal, then its spread in ink-muted: "7.6 ± 0.5". One rated shot: the score and "1 rated". A recipe with one or two rated shots above the best reads "Looks promising, brew it again to be sure". The standing that ranks recipes is never shown.

## Inset

A quiet strip one step darker inside a card (`cn-inset`, `bg`, `radius-block`): a footnote that belongs to the card, such as the recipe tag and the best score under Home's last shot.

## WeekBars

This week's shots, one bar per day from Monday to Sunday (`cn-week`); the bar's height is the shots that day, scaled to the busiest day. Today is ink with its day name in bold; days with shots ink-muted; days without a flat stub in `control`; days still to come a dashed outline. The count sits above ("4 shots"). Every mark means something: no bar is decoration.

## RangeBand

One value against an average ± σ on a line (`cn-band`): the σ range as a `chart-secondary` bar, the average as an ink-muted tick, this value as a dot: cream for a measure, amber for a score (`cn-band__value--score`). The numbers stand beside it ("25.5 s · μ 26.8"). Used on the shot detail's "Compared with this recipe" and on recipe rows.

## RecipeThread

A cherry line (`thread`) down the left of a list of shots joins the shots of one recipe; a filled dot is a shot of a recipe brewed before, a hollow dot the first shot of a new recipe (`cn-thread`). Recipe history is cherry's job, so this replaces "Recipe reused Nx" on every row. The tag stays where one shot is shown alone.

## GroupCard

Rows that belong together share one card (`cn-group`) under a head with a summary (`cn-group-head`): a day in the Journal ("Today · 5 shots · avg 7.0"). What all rows share is said once at the top of the card (`cn-group__sub`, the bean), not on every row. Rows keep 44px touch targets.

## Fields

Labelled facts in a two-column grid (`cn-fields`, `cn-field`): gear, basket, water, pressure, puck prep. Each fact has its label and never breaks across another. `cn-field--wide` takes the whole row. Replaces dot-separated lines that wrap.

## Rail

A row that scrolls sideways (`cn-rail`): it snaps to items, shows no scrollbar and lets the next item peek in at the edge, so it reads as more to swipe. Fit three items and a peek at 412px.

## BeanTile

An open bag in a rail (`cn-bean-tile`): its roast age in a cream block on top (the days large, "days since roast"), then the bean's name, the roaster and what is left ("18 g left"). The chosen bean has an amber outline and says "On Home". Used in Home's bean sheet, the shot form's bean choice and Library; cream is allowed once per tile there, as in Library › Beans.

- A finished bag is greyed out (`cn-bean-tile--finished`): its age block turns `control` with ink-muted text, its name and details ink-muted, and it says "Finished". In a rail the open bags come first, then the finished ones; Home's bean sheet shows only open bags.
