# Workout Planner

Single-file PWA: all app code lives in `index.html` (one `<script>` block).
`sw.js` / `manifest.json` are PWA boilerplate. No npm, no build step, no
framework. Deployed via GitHub Pages — **pushing to `main` IS deploying to
production** (Sam uses the live site daily, including mid-workout).

## Deploy workflow (every change)

Run these gates in order; stop and report at the first failure.

1. **Verify** — no build/tsc/lint here; the gate is a syntax check of the
   script block:
   ```
   node -e "const html=require('fs').readFileSync('index.html','utf8'); [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m,i)=>{try{new Function(m[1]);console.log(i,'OK')}catch(e){console.log(i,'ERR',e.message);process.exitCode=1}})"
   ```
   **Node IS installed as of 2026-08-05** (v24; it was not before, and this file
   used to describe a headless-Chrome workaround — that's obsolete, use Node).
   `python` is still only the Store stub, so don't reach for it; use `node` for
   scripted file edits.
   A syntax check is NOT sufficient on its own. Also run:
   - `node analysis/case-study.js` — the committed harness. `--smoke` for a fast
     load check. **`git checkout -- analysis/case-study-data.json
     analysis/case-study-report.md` afterwards** unless the new numbers are
     meant to be committed; a full run rewrites both.
   - `node analysis/render-smoke.js` — the committed render harness (237
     assertions). `SMOKE_FILE=<path> node analysis/render-smoke.js` runs it
     against a baseline copy for an A/B. Extend it when you add a render path;
     what it does, and why the syntax check cannot replace it:
   - A **render smoke test**: load the script block into a `vm` sandbox (slice at
     the `// INIT` sentinel, mock `document`/`localStorage`, shim `Date` with a
     `SimDate`), fabricate an `S.active`, and call `renderWorkout()`,
     `centuryHTML()`, `lunchBudgetHTML()`, `renderDash()`, `renderPlan()`.
     Assert the output contains the strings the change was supposed to add and
     contains no `undefined` / `[object Object]` / `NaN`. **A ReferenceError
     inside a template literal is invisible to the syntax check** and this is
     the only thing that catches it. (`renderReviewWorkout` writes to
     `innerHTML` and always throws in the sandbox — that's expected, not a
     regression.)
   - A **balance sim** whenever `dayTemplate`, MRV pricing, or the lunch ledger
     is touched: re-plan every simulated day the way the live app does after
     `finishWorkout`, log centuries on `centuryDows`, and read volume back out
     of `getWeeklySetVolumes()` so secondary credit and century pricing are
     included exactly as the dashboard sees them. Take a BASELINE from
     `git show HEAD:index.html` through the same harness — several apparent
     regressions turn out to be pre-existing. Measure over BOTH a lunch-only and
     a lunch+evening profile, plus the 3-evening efficiency profile: every
     foundation/mandate bug so far showed up in only one of the three.
2. **Git preflight** — this repo belongs to the PERSONAL account:
   - Remote: `https://github.com/bradfordsam/workout-planner`
   - `gh auth status` must show **bradfordsam** active (NOT the work account
     sam-bradford-eng). If not: `gh auth switch --user bradfordsam`.
   - `git status` — confirm only intended files are staged.
3. **Sync** — the user edits from multiple machines/sessions; if push is
   rejected, `git pull --no-rebase`, resolve (conflicts are usually both
   sides appending to the same pool array — keep both), re-run gate 1 on the
   merged result.
4. **Push to `main`** — that's the deploy. GitHub Pages serves it within a
   couple of minutes.

Config-file hygiene: if a JSON config (settings.json etc.) fails to parse,
check for a UTF-8 BOM first (PowerShell's default encoding adds one) and
strip it before other debugging.

## Skill suites fire automatically on code edits (2026-09-28)

Sam: *"i want /superpowers to trigger every time we edit the code base of this
app"*, then *"also with G stack"* and *"also use the impeccable skill to edit the
UI of the app"*. Wired as a hook, not a memory or a CLAUDE.md line, because only
the harness can act on an EVENT — see `.claude/settings.json` +
`.claude/hooks/skill-suites.js`.

- **`/superpowers` is not a slash command.** The plugin ships no `commands/`
  directory; what it has is a SessionStart hook that injects its
  `using-superpowers` skill, plus 15 skills invoked through the Skill tool. So
  the hook names the individual skills rather than pretending a command exists.
- **PreToolUse on `Edit|Write|MultiEdit|NotebookEdit`**, filtered to the app's
  own source: `index.html`, `sw.js`, `manifest.json`, `analysis/*.js`. Markdown,
  `.claude/` config and scratchpad copies are deliberately excluded — a reminder
  that fires on a doc edit is the "monitor that fires on correct plans" failure
  this file already has a section about.
- **FULL block once per session, one-liner on every edit after.** It does fire on
  every edit, as asked, but a 1,800-character block in front of all ~25 edits of
  a working session buries the work it exists to guide. The marker is
  `os.tmpdir()/wp-skill-suites-<session_id>`, written with flag `wx` so the
  check-and-set is atomic.
- **It also closes a real gap in the superpowers plugin**: that plugin's
  SessionStart matcher is `startup|clear|compact`, so a **resumed** session gets
  none of the suites — which is exactly what happened in the session that asked
  for this. Hence the second entry here, `SessionStart` matcher `resume`.
- **Written in Node, not a shell one-liner, because `jq` IS NOT INSTALLED on this
  machine.** Every hook example in the docs pipes through jq, and a hook whose
  command is not found fails silently — the same invisible-dead-code trap the
  EX-ordering note warns about. Node is already this repo's verify dependency.
- **Never blocks.** Every path exits 0 and the whole body is in a try/catch that
  prints nothing on error. Pushing to main deploys the site Sam uses mid-workout;
  a broken reminder must not be able to stop him editing it.
- **`additionalContext` on `PreToolUse` is honored** — the schema documents it
  under `hookSpecificOutput` but lists only `permissionDecision` /
  `permissionDecisionReason` / `updatedInput` as PreToolUse-specific, so this was
  not safe to assume. Proved live with a sentinel: the hook ran, the shell
  command appended to the sentinel file, and the FULL block came back on the
  first edit with the one-liner on the second.
- Verified: 12-case pipe test (fires on all four app-source shapes and on Windows
  backslash paths; silent on `.md`, `.claude/`, scratchpad, missing `file_path`,
  empty stdin, garbage stdin, null `tool_input`), settings-schema check, the live
  sentinel proof above, then `render-smoke` back to 245/245 and the syntax gate
  clean after reverting the proof edit.
- **If the hook stops firing**, the usual cause is the settings watcher rather
  than the hook: open `/hooks` once to reload config, or restart. `/hooks` is
  also where to review or disable it.

## Architecture notes

- Century needs a bar (2026-12-21): Sam in Houston set Tuesday After Work +
  Bodyweight Only and got no session at all. `centuryEligibleDow` only asked
  "is a session available", so the bodyweight evening was picked as a century
  day, the RDJ 35-min host priced to zero lifts, and the day rendered as rest
  — with no bar for the hundred anyway. Eligibility now requires a session
  whose preset has `pullup_bar` (`centurySessionHasBar`), and `centuryHostFor`
  rides the other session when the preferred host has no bar but it does.
  Lunch equipment also gained the travel presets (Bodyweight Only, Hotel Gym)
  — it previously offered only YMCA / Mom and Dad's. Verified: syntax gate,
  render-smoke 473 → 483 (bodyweight Tuesday generates lifts, mixed
  lunch-bar/bodyweight-evening hosts at lunch, lunch travel buttons render),
  case-study full run PASS.

- Cue presentation (2026-08-05): the "Feel it" line and the collapsible
  "Technique tip" were merged into ONE always-visible bulleted block
  (`cueBlockHTML` / `cueBullets`), per Sam — "bullet points for feel cues rather
  than hard to read paragraphs… compressed into one space". The split is done at
  RENDER time by sentence-splitting `ex.cue`, deliberately **not** by rewriting
  ~175 cue strings into arrays: several encode injury constraints referenced
  from this file, and a formatting change is a bad reason to retype them all.
  The regex requires whitespace after the sentence end (which makes decimals
  safe) and a capital/digit next (which stops abbreviations splitting); stubs
  under 18 chars fold back into the previous bullet. **A missed split gives a
  longer bullet; a wrong split cuts an instruction in half** — swept over every
  cue in `EX` and verified lossless before shipping. Re-run that sweep after
  bulk cue edits.
- Exercise pool: `EX` array (~line 250+), objects with
  `id/name/muscle/type/eq/rMin/rMax/rest/cue/tags`.
  **EX ORDER IS LOAD-BEARING for thinly-populated slots.** `pickEx`'s
  `leastUsed()` breaks frequency ties by array order, and the rolling 7-day
  frequency window decays to zero between slots that only fire once or twice a
  week — so such a slot is winner-take-all and the FIRST matching movement is
  the only one that ever gets programmed. Adding a movement lower in that
  block is adding dead code (proven 2026-08-03: `inverted_row` listed fourth
  among 'horizontal' took 0 picks across 6 simulated weeks on BOTH availability
  profiles; leading the block it lands every week that hosts the slot, with
  `bb_row` demoted to the second slot rather than displaced). When adding to a
  low-frequency slot family, decide the intended default and order accordingly
  — then SIMULATE, because a never-picked entry looks identical to a working
  one in a syntax check.
- Scheduling: per-day recovery-debt engine (`dayTemplate`), 6 muscle groups +
  a forced core slot. Mandates: first evening leg slot = 'strength' (heavy
  1–5 pool, falls back to 'hinge' when no barbell/DB), lunch leg slot =
  'hinge', second leg slot = 'hamstring'; back gets horizontal/rear-delt.
  Leg accent slot rotates power/eccentric/decel by day-of-month; the core
  slot cycles anti-rotation/rotation/flexion/anti-extension/lateral.
  **Day-of-month rotations can ALIAS with a muscle's training cadence.** The
  back accent used `domDay%2`, but recovery brings back around every ~2 days,
  so every back day in a week shared one parity: the flip stopped alternating
  within a week and alternated between weeks instead, all-or-nothing. Measured
  2026-08-03 over 6 simulated weeks — 3 of 5 steady weeks logged ZERO horizontal
  rows and the others logged no direct rear-delt work. Fixed by rotating on
  `Math.floor(domDay/2)%2` so the counter advances at the rate back actually
  recurs (2/5 → 5/5 weeks with a row). Before adding or editing a `domDay%N`
  rotation, check N against how often that muscle is actually trained — and
  measure the LANDED outcome per week, not the pick counts, which are inflated
  by discarded replans.
- Conditioning: `CONDITIONING_FINISHERS` (sprint-centric; `sprint:true`
  renders `SPRINT_PRIMER`, `lunchOK` marks the low-sweat subset lunch draws
  from) and `VO2_PROTOCOLS` (4-protocol engine rotation incl. Zone 2 and
  off-feet anaerobic repeats).
- Personal exclusions: `S.cfg.avoidExercises` id blacklist (movements that
  flare a specific issue). Seed new ones in BOTH the default cfg and a `load()`
  migration. Current list includes `plank_outside_climbers` (2026-08-03) — the
  outside foot-step is deep flexion + abduction, i.e. the FAI impingement
  position, and it carries neither a `plyometric` tag nor `hipRisk`, so nothing
  else would have caught it. `mountain_climbers` stays (knees drive inside the
  hands, never end-range). Also `ezbar_upright_row` + `bench` (2026-08-03, left
  shoulder — see the training-constraints section).
- `shoulderRisk` flag + `S.cfg.shoulderCaution` (2026-08-03) is the shoulder
  twin of `hipRisk`/`hipCaution`, gated in the SAME two places (pickEx's
  `baseFor` and `dayTemplate`'s `canPlaceFoundation` — they must stay in sync or
  the template offers what pickEx will refuse). Reserved for BALLISTIC anterior
  loading that no cue can make safe: `med_ball_chest_pass`, `plyo_pushup`,
  `ezbar_upright_row`. Strength lifts are handled with a ROM cue instead, and
  `tricep_dips` deliberately carries NO flag (it is the triceps pool's only
  compound; the 90° depth cap is what keeps it safe). `shoulderCaution` is
  seeded on via a one-time `S.cfg.shoulderSeeded` marker — a plain
  `===undefined` check can't fire (the toggle has shipped as `false` for
  months) and an unguarded assignment would make the plan-screen checkbox
  impossible to turn off.
- `'own_gear'` (2026-08-03) is a PSEUDO-equipment token on `EQUIPMENT_PRESETS`
  meaning "Sam's own kit is on hand" — currently the weighted vest. Carried by
  apartment_gym / westminster_gym / bodyweight / moms_and_dads, withheld from
  ymca and hotel_gym, because the vest doesn't travel to a public gym. So
  `pushups_w` is `eq:['own_gear']` and the ORDINARY equipment gate filters it
  everywhere at once (normal pickEx tiers, the Foundation short-circuit, the
  backfill, the swap list) with no special case. Note `pickEx` does
  `new Set([...equip,'bodyweight'])`, so 'bodyweight' is granted unconditionally
  and could never express this — hence a distinct token. Consequence: an
  all-YMCA week cannot cover the push-up Foundation movement. This used to be
  explained in words on the dashboard; that card was removed 2026-08-03, so the
  gap is now SILENT (see the Fundamentals-card note below).
- **`JUMP_DURABILITY` (2026-08-17)** — Sam: *"the workouts i wanted to start doing
  to increase my durability playing volleyball (repeated vertical jumping as a
  blocker on sand)"*, and *"i get gassed and cant jump that high right now"*.
  **He does NOT play on a schedule.** A first pass modelled volleyball as a league
  NIGHT that consumed an evening, booked MRV and reset the leg clock; that was
  exactly backwards and is fully reverted (a `load()` migration deletes
  `cfg.volleyball` so it can't ride back in from a device that saw it). This is
  TRAINING FOR a demand, so it is programmed work and costs the week what any
  other programmed work costs. It touches no recovery window and no availability.
  - **Both target movements were DEAD CODE**, which is the real finding here:
    `repeat_block_jumps` and `soleus_raises` (added upstream 2026-08-14) took
    **zero picks in 6 simulated weeks on all three schedules** — as did every
    other jump and calf movement. Structural: legs get ~2 slots/week and both are
    mandated (evening `strength`, lunch `hinge`/`hamstring`), and the athletic
    accent branch that would ask for jump work only fires on a THIRD leg slot
    those schedules never produce. The exact silent-dead-code trap the EX-ordering
    note warns about — a never-picked entry looks identical to a working one.
  - **Two paths, because the two pieces are different shapes of work:**
    1. **Repeat-jump capacity is CONDITIONING, not a lifting slot.** Six sets of
       continuous submaximal jumps is a finisher-shaped dose. Carving it a leg
       slot was tried and measured at **20% of weeks** — and it cost
       `pistol_squat` 100% → 0%, a straight swap of one leg guarantee for
       another. So the existing `Block Jump Capacity` finisher is guaranteed on
       the week's **first evening SESSION**, and the coverage test is
       `eveningTrainedThisWeek()` — log-based, exactly like
       `foundationCoveredThisWeek`. It was already in the pool and reachable, but
       only by dow arithmetic: `pool[dow%pool.length]` surfaced it on Saturdays
       at the YMCA and **never at Westminster**, where the sprint entries make
       the pool longer. A block he is actively trying to start cannot depend on
       which index a location's pool lands on.
       **Keyed to the evening actually TRAINED, not to a fixed dow** (Sam: *"the
       jumps can be done on the evenings not just saturdays, right?"*). The first
       version pinned it to the first evening on the SCHEDULE, i.e. Tuesday — so
       a skipped Tuesday cost the whole week's jump work at any gym whose
       rotation doesn't happen to surface it again. Same failure the Foundation
       Five's log-only seeding exists to prevent: a guarantee keyed to a calendar
       day evaporates when that day is skipped. It converges instead — before the
       week's first evening EVERY remaining evening offers it, and the moment one
       is logged the rotation takes back over.
    2. **Soleus work IS a normal set** — not sweaty, lunch-compatible — so it
       rides the weekly Foundation stamp, TRAILING the Foundation Five so it
       yields while any of them are outstanding.
  - **`repeat_block_jumps` was missing `highSweat`** and that was a live bug, not
    a nicety: 15–30 continuous jumps is unambiguously sweaty, comparable entries
    (`jump_squats`, `lateral_bounds`, `burpees`) all carry it, and without it the
    weekly stamp put it on no-shower YMCA lunches. Symptom in the sim was a week
    with **zero leg sets** on the lunch-only profile — the slot was stamped with
    a movement `pickEx` then refused, and dropped. Consequence, accepted: a
    lunch-only week gets no jump work at all, the same structural gap
    `bear_crawl` has.
  - Measured vs `origin/main` (6 wks): lunch+3-evening and 3-evening are
    **identical** on every muscle, mandate and leg-set count; lunch-only loses
    hinge 80% → 60%. The jump capacity arrives on top, in the finisher budget,
    costing the lifting nothing. (The soleus-gains-20%-of-weeks figure this
    line originally reported is now moot — see `CALF_WEEKLY_TARGET_SETS`
    below: measured again on 2026-08-19, the soleus stamp actually landed 0 of
    10 simulated weeks, and that mechanism is retired in favor of the one
    described there.)
  - `S.cfg.jumpDurability` toggles it (Plan screen). Defaults ON via
    `!==false`, so it is live without a migration.
- **`CALF_WEEKLY_TARGET_SETS` (2026-08-19)** — Sam: *"make sure I get at least 2
  sets of calves a week in programming."* Measured first, same method as every
  other feature in this file: **0 of 10 simulated weeks on all three schedules**
  had ANY calf-tagged set land, including lunch+3-evening. The JUMP_DURABILITY
  stamp above (`soleus_raises`, riding the Foundation Five's weekly-guarantee
  queue) was the only existing mechanism, and it was dead code for a structural
  reason: legs produces only ONE slot a week that queue can even contest — the
  accent slot, once heavy strength is already banked; every other leg slot
  carries a hard mandate — and `pistol_squat` sits ahead of it in that SAME
  single-stamp-per-session queue, so it won that one slot every time (measured
  10/10 weeks on the full schedule, 0/10 for soleus). **That queue is the wrong
  mechanism for this** — `JUMP_DURABILITY` is now `[]` rather than left to lose
  forever (the note above it explains why; the stale "soleus 0%→20%" line in
  the note above that no longer applies now that this replaces it).
  - **Doesn't compete for a leg slot at all.** `needsCalfTopUp()` (log-seeded,
    same convergence rule as Foundation Five — a PLANNED top-up doesn't retire
    it, only a LOGGED one does) gates a small, independently-priced append in
    `buildSession`: 2 quick sets from `CALF_TOPUP_POOL`, tacked onto whichever
    session finishes building first this week, outside the muscle-slot system
    entirely. `pickCalfTopUp` applies the same safety gates
    `canPlaceFoundation` does (equipment, hip/shoulder caution, plyo, avoid
    list, knee caution) via the same helper functions.
  - **Priced like a small spine block, not a full lift**
    (`CALF_TOPUP_MINS=2`), charged into `eveningLifts`/`lunchBudget`'s fixed
    cost BEFORE the lift count is sized — same reasoning as the century/
    finisher, and the reason it must NOT be counted in `sessionPlan`'s "N
    lifts" line (that would double-charge it at the full ~11–12 min per-lift
    rate). The render call site excludes `calfTopUp`-flagged exercises from
    the count it hands to `sessionPlan`; `sessionPlan` re-derives
    `needsCalfTopUp()` independently and prices it as its own line, exactly
    the pattern century/finisher already use for "does THIS session pay."
    Skipped entirely on a lunch hosting the century — that box has no room for
    anything past the hundred, same as the spine holds.
  - **Two real regressions found and fixed before this could ship**, both
    from the SAME root cause and both caught by the mandatory 3-schedule
    balance sim, not by inspection:
    1. Appending the top-up credited 2 sets to `budget.vol.legs` at
       GENERATION TIME, on whatever session happened to build first — which
       could be a chest day, a back day, anything. `budget.vol` also drives
       THIS WEEK's remaining anchor-priority ranking (which muscle is "under"
       and gets picked next), so a phantom 2 sets of legs credit early in the
       week made legs look caught up and the recovery-debt engine kept
       skipping it as an anchor. Measured: hinge and hamstring mandate slots
       collapsed to **0/week on the full schedule** (were 5 and 4). Fixed by
       NOT crediting `budget.vol` for the top-up — `getWeeklySetVolumes()`
       (the dashboard's real number) re-derives everything from LOGS once it's
       actually performed, which is a completely separate computation, so the
       true volume is never lost; only this run's remaining slot decisions
       don't see it early.
    2. Once landing on non-leg days (any session, by design — see above), the
       top-up made `weightedLegEx`/`weightedLegLog` (the **weighted-only legs
       rule**, `countsForRecoveryEx`/`Log`) see a `legs`-muscle exercise and
       mark that date as legs-trained, because `calf_raise`'s `eq` includes
       `'machine'` (non-bodyweight) — the SAME rule that already exists to
       keep bodyweight pistol-squat-style work from resetting the 72h heavy
       clock never anticipated a genuinely LOADED-by-`eq` movement that still
       shouldn't count. This is the ROOT-CAUSE fix, not a special case for
       this feature: `weightedLegEx`/`weightedLegLog` now exclude any
       `tags.includes('calf')` movement outright, regardless of load — a calf
       raise never touches the squat/hinge pattern the 72h window exists for,
       however heavy it's loaded. `weightedLegLog`'s calf check has to run
       BEFORE the logged-weight check, not just live in the DB-entry fallback,
       because a genuinely loaded calf raise still logs `weight>0` and would
       otherwise sail through the first branch. This is general — it also
       correctly covers Sam manually swapping a calf exercise into any slot,
       not just this top-up.
  - Both bugs were invisible to a single-day snapshot and only showed up
    across a **daily-replan** simulation, exactly the trap this file's Deploy
    Workflow section warns about — the first fix (removing the volume credit)
    looked complete in isolation and only the second sim run surfaced that
    `mandates`/`goal.legAllowlistBreaches` were still wrong.
  - **`analysis/case-study.js` needed two of its own updates**, both
    documented inline there: `legAllow` (the harness's own replica of
    `LEG_EMPHASIS_TAGS`) now includes `'calf'` as a narrow, deliberate
    exception — plain calf raises are excluded from AUTO-GENERATED leg
    programming everywhere else by design (`LEG_EMPHASIS_TAGS`'s own comment:
    "pure hypertrophy/strength... excluded from auto-generation everywhere");
    this is the one guaranteed carve-out, the same shape Foundation Five
    already has for `pistol_squat`. And the harness's own lockout-gap replica
    of the weighted-only legs rule needed the same `'calf'` exclusion the real
    `weightedLegEx` got, or it flagged false lockout violations the real app's
    scheduler was never actually making.
  - Measured after both fixes, `git show 62d462a:index.html` baseline (10 sim
    weeks, daily replan, all three schedules): **calf sets/week 0/10 → 10/10
    on every schedule**; `mandates`, `goal`, and `lockout.legs.violations`
    (0 everywhere) are **byte-identical** to baseline; legs weekly volume +2
    (still under band on the two schedules already documented as
    structurally under-band — a welcome, not a regression); `pistol_squat`
    coverage untouched at 10/10 on the full schedule.
- **Custom Session** (2026-08-29, `renderCustomSession` / `startCustomWorkout` /
  `customRowPlan`) — Sam: *"add a custom workout plan to do rather than what the app
  prescribes sometimes… I input the exercises I want to do, and the app prescribes
  the appropriate warm ups and starting weight recommendations."* Pick the
  movements; everything else is the ordinary session machinery.
  - **Do not confuse it with the pre-existing custom-workout LOG**
    (`renderCustomWorkoutLog`, `plan-custom-workout` / `log-custom-workout`). That
    screen is a FORM filled in AFTER training — you type sets, reps and weight and
    it writes a log. This is a SESSION you RUN. Three verbs now sit on the today
    card and they are genuinely different: **Plan** schedules one for a later day,
    **Log** records one that already happened, **Build My Own Workout** runs one now.
  - **The picked list is handed to `renderWorkout`, so nothing is re-implemented.**
    `prepPlan`'s warm-up block, the 50/75/90% acclimation ramp, `smartRest`, the
    per-set logger, `sessionPlan`'s itemised clock and `estimateStartingWeight`'s
    opener (with its confidence and its basis in words) all arrive by construction.
    The only new work is turning names into the `S.active.exercises` shape. It calls
    the SAME `flagFirstWorkingSet`, two-per-day cap, `applyDailyAutoReg` and lunch
    set clamp `startWorkout` does — deliberately not `startWorkout` itself, which
    reads a PROGRAM day (make-ups, `eveningSession`, the preserved-session path).
  - **RIDES ALONGSIDE, does not replace** (Sam's call). `adaptWeekForCustomWorkout`
    is deliberately NOT called: the log lands, `finishWorkout` calls
    `replanCurrentWeek`, and recovery + MRV absorb it like any session. Consequence
    worth knowing: `getCompletedDows` keys off ANY non-cardio log on the date, so
    today's card flips to "✓ Completed" regardless of which session ran. That is
    honest, and the evening block keeps its own Start button.
  - **The safety gates WARN, they do not block** — the one place this path diverges
    from `pickEx`, and it is deliberate. Those gates stop the GENERATOR prescribing
    something Sam never asked for; here he is naming it. Silently refusing a
    movement he typed is the "monitor that fires on correct plans" failure in the
    other direction — he'd stop using the feature. `customExWarnings` therefore
    calls the engine's OWN predicates (`userAvoids`, `plyoHidden`, `KNEE_SAFE_IDS`,
    `dragonFlagUnlocked`, the same `hipRisk`/`shoulderRisk`/`highSweat`/equipment
    tests `baseFor` uses) rather than re-deriving them, so a change to those follows
    automatically. The over-budget clock warns the same way and names what will give.
  - **`eq:['other']` on a synthesized (unmatched-name) movement is load-bearing.**
    It must be a token no preset carries — so the equipment warning is honest — while
    still passing `renderWorkout`'s `pctScalable` test, which only asks that SOME
    token isn't bodyweight/medball. `eq:[]` or `eq:['bodyweight']` silently
    suppresses the warm-up ramp, i.e. the exact thing the feature was asked for, and
    it fails invisibly: a missing ramp looks identical to a movement that has none.
    A per-row `bodyweight` checkbox is the deliberate way to get `noWeight` instead.
  - **Typed names get a SLUG id (`slugId`), never `Date.now()`.** The log-edit
    screen's `'custom_'+Date.now()` would mint a fresh id per session, so a
    hand-typed movement could never accumulate history and `estimateStartingWeight`
    would never get past step 4. Same movement next week → same id → real progression.
  - **`estimateStartingWeight` and `exFull` now resolve through `exById`**, which
    covers `S.customExercises`. It used to be `EX.find`, so every one of Sam's own
    exercises fell straight through to the cold-start default even with its own
    history or an in-group anchor available — silent, and indistinguishable from a
    working estimate. Fixed here because the custom picker makes it reachable daily.
  - **Templates store NAMES + set counts, not resolved exercise objects.** A template
    loaded six weeks later must re-resolve against the current database and current
    history so the starting weight reflects the intervening training; freezing the
    objects hands back a stale prescription. `deleteCustomTemplate` **TOMBSTONES**
    (`deleted:true` + `editedAt`) rather than splicing — `unionById` keeps the cloud
    copy for any id it already holds, so a spliced template resurrects on the next
    sync. Same rule as `mergeStampedDraft` and `pickNewerEdit`: a merge that cannot
    express DELETION cannot merge a list with a delete button. Synced via
    `unionById(..., pickNewerEdit)` in BOTH merge paths (`loadFromCloud` AND
    `saveToCloud`'s read-merge — fixing only one looks fine until the 60s read
    throttle lapses).
  - **`csEncodeName` exists for one reason**: the suggestion's `onmousedown`
    interpolates a name into a JS call inside a SINGLE-quoted HTML attribute, and
    `encodeURIComponent` deliberately leaves `'` unescaped. No built-in name carries
    one, but a custom exercise easily does ("Farmer's Carry") — and the failure is
    silent, the row just stops being pickable. Caught by the render smoke test, not
    by the syntax check.
  - Verified with a render smoke test (108 assertions: every new render path, both
    session types, every exercise index, the template round-trip, the quoted-name
    case) and the full case-study harness — **all 7 scenarios byte-identical to
    `git show HEAD:index.html` through the same harness**, since `dayTemplate`, MRV
    pricing and the lunch ledger are untouched.
  - **Second entry point, the Weekly Program tab (2026-08-31)** — Sam reported not
    seeing the dashboard button and, after an Android PWA cache-clear didn't fix
    it, asked to put it somewhere he'd find more easily rather than keep
    troubleshooting a device he couldn't hand me. `renderProgram()` now carries the
    same `build-custom-session` button, unconditionally at the top of the page —
    the trigger (`customSessionInit()`) was already view-independent, so this is
    the same action wired to a second place, not a second implementation. The
    dashboard button stays; this is additive. **The root cause of the original
    report was never confirmed** — service-worker version bumps (v80→v82 across
    this and the prior two turns) were the standing hypothesis, tried in case the
    real cause was something more specific to his device that a session with no
    access to his phone or the live URL (network egress to the deployed domain is
    blocked from this environment) couldn't diagnose further.
- **Estimator step 3b: comparability, not "the heaviest thing in the muscle group"**
  (2026-08-30, `loadComparability` / `loadBridge` / `loadClass`). Sam: *"it needs to
  scale to the most comparable movement for muscular load, not just barbell row."*
  - **The old rule was `best e1RM anywhere in def.muscle × 0.6`**, and the fatal part
    wasn't the 0.6 — it was that `muscle` is far too coarse to mean "loads the same
    tissue the same way". 'legs' is quads, hamstrings, glutes AND calves; 'back' is
    vertical pulling, horizontal pulling, rear delts and traps. Because the anchor
    was always the same in-group maximum, **every movement in a muscle group opened
    at the identical number.** Measured over all 106 loadable movements with a
    realistic history (`analysis`-style vm sweep, seeded squat 225×5 / leg press
    360×10 / bb row 155×8 / machine press 170×8): **55 of 106 resolved through this
    step** — Calf Raises, Leg Extension and Bulgarian Split Squats all at **290 lb**
    off the leg press; Reverse Flyes and Dumbbell Pullover at **120 lb EACH**;
    DB Flyes at **130 lb each**.
  - **Three GATES, each added because the sweep produced a number nobody would
    attempt.** They are hard filters; the score only ranks what already passed.
    - **REGION** — sub-muscle tissue, read off tags EX already carries
      (`quad`/`hamstring`/`glute`/`calf`/`soleus`/`adductor`/`vertical`/`horizontal`/
      `rear_delt`/`trap`/…). Two movements that each name a region and share none
      don't load the same tissue and no coefficient bridges that. A leg press cannot
      tell you what you calf raise.
    - **TYPE** — compound vs isolation is the single biggest load gap and has no
      defensible generic ratio. Without it a 360 lb leg press prescribed a **360 lb
      leg extension** and a 170 lb machine press a **170 lb cable fly**.
    - **LOADING** — a bodyweight movement's weight box means ADDED load; a stack's
      means total load. Different quantities, never cross. Without it a 170 lb
      machine press prescribed a **170 lb weighted vest** for push-ups.
  - **`loadClass` is now shared with `coldStartWeight`** rather than duplicated —
    two functions answering "what does this number physically mean" separately is
    exactly how `getLockedMuscles`/`legsRecovered` drifted. **It tests bodyweight
    implements FIRST**, which the old inline version did not: `eq` lists what can
    HOST a movement, not how it's loaded, so Inverted Row
    (`eq=[barbell,cables,machine,pullup_bar]`) was classed as a barbell lift and
    inherited a barbell row's 155 lb. A bar you hang from supplies no resistance, so
    `pullup_bar` sits with `bodyweight`/`own_gear`. **But bodyweight-class means NO
    external-resistance implement, not merely `bodyweight` present** — testing for
    presence was measured and was wrong: most leg lifts list it to mean "can be done
    unloaded", and that test threw away every good anchor they had and dumped the
    whole leg pool on the cold-start default.
  - **`bwBase:true` on `inverted_row` is the one explicit override**, in the spirit
    of `startW`. Swept the pool: exactly ONE movement lists a non-resistance host
    alongside a resistance implement and is really bodyweight. Everything else
    pairing `bodyweight` with an implement (Bulgarians, hip thrusts, calf raises) is
    genuinely loaded by it.
  - **PATTERN tags are scored separately from region, and that is load-bearing.**
    `squat`/`hinge`/`lateral`/`carry`/`isometric`/`power`/`eccentric` are NOT in
    `LOAD_REGION_TAGS`, and leaving them out of the score was a measured misfire: a
    Bulgarian scored the back squat (shared region `quad` AND pattern `squat`)
    *below* the leg press (shared region only), purely because the leg press's rep
    range sat closer — and took a 360 lb machine as its reference. Pattern outranks
    rep proximity, which is the weakest signal here.
  - **A `loadFamily` tie-break (free / supported / bodyweight)** catches what the
    implement match misses: a machine stabilises you and a free weight doesn't.
    Without it, standing unilateral work (step-ups, reverse and lateral lunges)
    anchored to the leg press and opened at 100 lb per hand.
  - **Epley is applied ALWAYS, not only when rep ranges miss.** Identical rep targets
    cancel exactly (in and out), so the branch that skipped it bought nothing and got
    the edge case wrong — ranges touching at a single rep counted as "overlapping",
    handing a deep 8–12 ATG squat the full 4–8 back-squat working weight. Same trick
    the heavy 1–5 tier's `pct` anchors use, and it self-scales with no per-movement
    constant.
  - **Leverage across implements is deliberately NOT bridged.** The ratio swings from
    ~1.8 (leg press vs back squat) to ~0.95 (machine press vs bench), so no single
    constant is honest. It is handled by PREFERRING a same-implement anchor in the
    score — pick a better reference rather than invent a conversion. The only
    coefficients applied are ones with a stated basis, both reused from
    MOVEMENT_CLASS rather than invented: per-hand↔total 0.5/1.9 (`db_row` from
    `bb_row` is coef 0.5), and bilateral→unilateral 0.55 (that table's own note
    records RFESS *total* reading ~55% of a back squat).
  - **When nothing is comparable it now refuses to answer** and falls to step 4,
    whose bodyweight × muscle × type × equipment table already knows a rear delt fly
    is not a row. `source` is `'comparable'` (was `'group'`); the basis line names
    the movement AND why it was chosen, since an unexplained anchor was the
    complaint. Distribution went 55 group → 25 comparable + 30 more on the honest
    default.
  - **Result, same sweep**: Calf Raises 290 → 90, Leg Extension 290 → 90, Reverse
    Flyes 120 → 20 ea, DB Fly 130 → 20 ea, Face Pulls 120 → 40, weighted push-ups
    130 → 40, Bulgarian 290 → 55 ea **via the squat** (≈ MOVEMENT_CLASS's own
    documented 55% figure), step-ups 290 → 55 ea via the squat rather than 100 ea via
    a machine. A plausibility sweep (isolation < 1.2× bodyweight total, compounds
    < 2.5×, legs < 3×) flags **nothing**; before the change it flagged the leg pool.
    All 7 case-study scenarios byte-identical to `origin/main` — this touches
    prescription, not scheduling. **Re-run the sweep after editing EX tags**, since
    region and pattern matching read them and an untagged movement silently loses
    its best anchor.
- **Paired sets, clusters, EMOM and the front-rack/decline movements** (2026-08-30)
  — Sam brought in four workout cards using A1/A2 pairs with "Rest 10 seconds"
  between and "Rest 90 seconds" after, a cluster-set note on the pull-ups, and an
  EMOM 20 Full Body. All four pieces landed; the structural ones are below.
  - **New movements (4, plus one rename).** `front_rack_db_squat`,
    `heels_elev_front_squat`, `feet_elev_pushup`, `parallel_pullup`. Each is placed
    AFTER the movement leading its block, so none displaces an established pick —
    which per the EX-ORDER rule also means the generator will rarely choose them.
    Stated rather than discovered later: **they are here to be picked by hand** in
    the custom builder and the swap list, which is where the workouts they came
    from live. Two are deliberate shoulder/hip accommodations: the front rack forces
    an upright torso (keeps the femur out of the flexion+adduction corner the left
    hip objects to) and `parallel_pullup`'s neutral grip is the least pinchy
    vertical pull there is — **if the pronated bar ever nags the left shoulder,
    moving that entry above `pullups` is the one-line change that makes it the
    default.** `feet_elev_pushup` carries the same SHOULDER STOP cue as the rest of
    the pressing, more so because the decline drives the humerus further behind the
    torso. **"Side to Side Push-ups" is `archer_pushup`**, renamed to
    "Archer / Side-to-Side Push-ups" rather than duplicated — a near-identical
    second entry would dilute the chest block's EX order for no new training
    effect, and the NAME is what the autocomplete searches.
  - **`CLUSTER SETS`** — the protocol's *"if you can't do 3 sets of 5"* is a
    condition the app can EVALUATE, so it does. `clusterPlan` reads the best
    unbroken set actually logged for that exact movement and prescribes 1 rep /
    15–30s / repeat when it's under 5. Three decisions worth keeping:
    - **Keyed on the `vertical` tag, not an id list** — a movement added to that
      family later is covered without editing this.
    - **Per-movement history, with the Century as the one alias.** Grip and added
      load change the number completely, so weighted, chin-up and neutral-grip
      histories stay separate; `pullup_century` maps to `pullups` through the
      `EX_ID_ALIASES` entry that already exists for secondary credit.
    - **ALL history, not a rolling window.** This decides whether a rep target has
      been PROVEN, and proof doesn't expire the way current form does — that is
      what `CENTURY_BEST_WINDOW` is for. Windowing it would put him back on
      clusters after a quiet fortnight.
    - No history at all is **not** a trigger: an unknown is not a weakness.
      Consequence, and it's the right one: because Sam does Centuries, bodyweight
      pull-ups will essentially never cluster. Where it fires is `weighted_pullups`
      (rMin 3 by design) and any bar variation he hasn't built yet.
  - **`PAIRED SETS`** — `S.cfg.pairedSets`, **off by default**, Plan-screen toggle
    beside the separate/circuits control. `pairSession` assigns `pairId`/`pairPos`
    and reorders so partners sit adjacent.
    - **Runs AFTER `flagFirstWorkingSet`, never before** — it reorders, and the
      lift carrying the warm-up ramp has to stay at index 0 and simply become A1.
    - **What is never paired matters more than what is**: `strength` (the heavy
      1–5 @ 85–95% tier — ten seconds of rest is the opposite of what it needs, and
      the weekly heavy-leg mandate is the last guarantee worth degrading),
      `power`/`ballistic`/`plyometric` (trained by speed; a fatigued explosive rep
      is a worse rep, the same reasoning that already excludes them from back-off),
      and **two movements of the same muscle**. The source cards do pair leg with
      leg, but that's a giant set someone chose deliberately; as an automatic rule
      it just compounds fatigue on the day's anchor. Anything without a partner
      stays a straight set — an odd lift out is normal, not a bug.
    - **`PAIR_TIME_FACTOR` is derived, not picked.** `EVENING_EX_MINS` budgets 12
      min for a 3-set lift = 240s/set; the rest inside that is smartRest's middle
      compound tier (150s), so work is ~90s. A paired round is 90+10+90+150 = 340s
      for two lifts, i.e. 170s per lift per set against 240s — **~0.71**. One rest
      interval saved per round is the whole mechanism. It's an approximation on
      purpose (an odd lift pays full rate, and the ledgers size the count before
      the exercises exist) and errs toward charging too much.
    - **`perLiftMinsFor` is the single place the rate is decided**, used by
      `eveningLifts`, `lunchBudget` and `sessionPlan`, so the three can never
      disagree about whether pairing is on — the `getLockedMuscles`/`legsRecovered`
      failure.
    - **The workout screen renders a pair as ONE station.** `pairPartnerHTML` emits
      the partner's set rows using the SAME `sr-`/`w-`/`r-`/`db-` id convention
      keyed on its real index — which is the entire reason `completeSet` needed no
      change; the rows log to the right exercise because their ids say which one
      they are. `allDone` spans both halves (in the renderer AND in `completeSet`,
      which reveals the button without a re-render), Next skips the partner, Prev
      never lands on it, and the progress line counts STATIONS or it skips numbers.
    - **Paired work is straight sets, no back-off** — that's the protocol
      (3 × 6–15 across both), so `useBackoff` excludes anything with a `pairId`.
    - Measured: with pairing OFF all 7 case-study scenarios are byte-identical to
      `origin/main`. ON, a 60-min evening goes 3 → 4 lifts (45 → 3, 75 → 5, 90
      unchanged at the `exLimitFor` ceiling); **lunch stays at 2** — 22 available
      minutes against 7.8/lift is 2.8, genuinely short of a third — and gains 6
      spare minutes. Weekly volume: **no muscle exceeds MRV max on any profile**,
      and on the 3-evening profile shoulders go 0 → 3 sets, into band.
  - **`EMOM 20 · Full Body`** — built on the **CINDY** pattern, not the Pyramid's,
    because it is the same shape: fixed named session, round counter, spacing rule
    (`EMOM_EVERY_DAYS`), and a card that only prescribes itself when it can be run
    honestly. Logged as a **REAL session** (no `isCardio`) like Cindy — 20 minutes
    of squats, push-ups, pull-ups and hinges IS the day's training, so it marks the
    day complete, feeds recovery and books MRV. **Never scheduled by the
    generator**, same rule as the Pyramid and Cindy. Not prescribed on a Century
    day (the pull-up minutes and 100 submaximal reps are the same tissue) or
    alongside the Pyramid or Cindy. One set entry per movement holding TOTAL reps,
    because a per-round breakdown reads as N working sets to anything that doesn't
    know about the `emom` flag. Loaded moves now show an `estimateStartingWeight`
    opener on the card (DBs in `lb ea`, snapped down to the gym's rack) — the card
    used to show reps only, so the DB squat read as bodyweight. Bodyweight moves
    show no weight, and the finish log still records weight 0 so the total-reps
    entry doesn't pollute `loggedBaseline` / progression.
  - **EMOM is also a custom-session structure** (`CUSTOM_STRUCTURES`:
    straight / paired / emom). It is **timing, not volume** — same sets, same reps
    — so MRV, recovery and the ledgers price an EMOM exactly as they price the same
    list run straight, which is honest because it IS the same work. Its length is
    DERIVED as the total set count rather than asked for, so the two can't
    disagree. **The rest timer is suppressed entirely during an EMOM**: starting a
    150s rest inside a 60s minute would actively mislead, and the clock is the
    instrument. Hand-built pairing ignores the Plan-screen toggle on purpose —
    picking these movements and asking for them paired is a more specific
    instruction than a mode.
  - Verified: 122-assertion render smoke test, 22-assertion pairing test (rules,
    ledger, rest routing, navigation, station rendering) and 43-assertion EMOM /
    builder test, plus the MRV sweep above. **Re-run the pairing test after
    touching `flagFirstWorkingSet`, `completeSet` or the set-row ids** — the
    station model depends on all three.
- **Import a workout from a screenshot** (2026-08-30, `parseWorkoutText` /
  `resolveImportName` / `runWorkoutImport`) — Sam: *"make it so I can enter a
  screenshot of the workout and it generates it in this same feature and uses my log
  history and logic to fill in any holes."* Three stages, and only the middle one is
  new code: OCR the image, PARSE the text into rows, then hand the rows to the
  custom-session builder, which already fills every hole (`resolveEx` → the
  database, `customRowPlan` → sets/reps/rest, `estimateStartingWeight` → the opener
  from his own history).
  - **The result is a DRAFT in the builder, never a started session.** OCR gets
    things wrong; landing in the editor with every row visible and editable is what
    makes imperfect recognition acceptable rather than dangerous. Same reasoning as
    the builder's warn-don't-block safety gates.
  - **Tesseract.js is lazily fetched from a CDN** (`loadScriptOnce`, the same
    pattern the Firebase sync already uses) — a few MB of wasm and language data
    that most sessions never touch. `sw.js` is network-first and caches what it
    sees, so it works offline AFTER the first successful run; the first run needs a
    connection and `ocrWorkoutImage` says so rather than spinning forever.
  - **Every pattern is looked for BOTH inline and on the following line.** OCR
    flattens the cards' two columns unpredictably — "3 x 6-15 reps" sits to the
    right of the name and lands sometimes on the name's line, sometimes on its own.
    Assuming one layout silently halves the recognition rate.
  - **`RX_GUTTER` / `stripGutter` runs before any pattern match, never after**, and
    this was a measured bug, not a nicety: `RX_PAIR` is anchored, so one stray
    character OCR'd from the card's left rule (`| A1. Goblet Squat`) stopped the
    label being seen — and the knock-on was worse than a messy name. That row lost
    its pairing, which orphaned its partner, which then had its own label stripped
    as a dangling half-pair. **One misread pixel column cost a whole station.**
  - **An unstructured line is only an exercise if it NAMES one.** With no A1 label
    and no sets×reps there is no structural evidence at all, so the only evidence
    left is a database match. The earlier test — "two or more words" — passed
    `Some Gym` straight through as an exercise.
  - **`resolveImportName` relaxes the TIE rule, not the "is it close" rule.**
    `fuzzyMatchEx` refuses to answer on a near-tie, which is right for the
    autocomplete (a wrong confident guess is worse than "new exercise" while
    someone is watching) and wrong here: "Lateral Raise" on a card ties across five
    variants, so the strict matcher declined and the row landed as a NEW movement
    with a cold-start opener — throwing away the exact history this feature exists
    to use, with nobody typing to notice. Ties now break on EVIDENCE: the variant
    he has actually logged, most recent first; failing that EX order, which is
    already the generator's statement of the default. Verified both ways — with no
    history "Lateral Raise" resolves to DB Lateral Raise, and after logging the
    machine variant it resolves to that instead. Still returns null when nothing is
    close, and the review panel NAMES what it guessed.
  - **A stated rep range overrides the database's** (`applyRowReps`). The EX entry's
    rMin/rMax is what to do with a movement in general; a range written on the card
    is what to do with it today.
  - **EXPLICIT pairing beats inferred pairing.** A card that pairs two leg movements
    (Sam's do) is a deliberate instruction, and `pairSession` would refuse it — it
    declines same-muscle pairs because as an AUTOMATIC choice that stacks fatigue on
    the day's anchor. The safety rule governs what the app picks on its own, not
    what it was handed. So imported labels are carried onto the exercise objects
    **inside the map, before `flagFirstWorkingSet` reorders** (index alignment with
    `rows` cannot survive that), and `pairSortAdjacent` then restores partner
    adjacency without re-deciding who pairs with whom.
  - **`A1–A4` under an EMOM heading is a ROTATION, not four pair-stations** — the
    labels there mean order within the minute. Only a genuine two-per-letter layout
    is treated as pairing, and a dangling half-pair has its label dropped.
  - Anything the parser can't place goes to `skipped` or `notes` and is **shown**.
    A missing exercise you can't see is the failure mode that would make the whole
    feature untrustworthy.
  - Verified by a 34-assertion test driving text shaped like real Tesseract output
    from all four of Sam's cards, in both column layouts, plus OCR noise and garbage
    input. All four new movements and the archer/side-to-side rename resolve
    correctly. The other three suites and all 7 case-study scenarios are unchanged.
- **RDJ 35-MINUTE RULE (2026-12-02, `S.cfg.rdj35`, ON by default, Plan-screen toggle)** —
  Robert Downey Jr., The LIVING Room podcast: sessions capped at 35 minutes, "really
  efficient", so they are too short to justify skipping — consistency over duration.
  Men's Health UK, 2026-12-02: "At 61, Robert Downey Jr. swears by this 35-minute
  workout rule: 'I've never had a trainer say that'". His old pattern is the warning:
  endless, unnecessarily grueling sessions he then compensated for by eating freely.
  - **A time box, not a program.** Evening/weekend lengths cap at 35 in `rdj35Cap`,
    applied where lengths are READ (genProgram slots, eveningLifts, weeklySetCapacity,
    getEveningMins, pyramidEveMins) — never by rewriting the saved availability, so
    turning it off restores the saved lengths. 35 is also a first-class pick in the
    evening/weekend length buttons and in `CUSTOM_SESSION_MINS_CHOICES`.
  - **The pricing keys off the BOX, not the toggle.** Any 35-minute evening — picked by
    hand or capped — gets the abbreviated 4-min prep (`RDJ35_PREP_MINS`, the existing
    centuryLunch prep, reused), no finisher stacked on top, and no daily-max extra
    sets, because at 12 min the daily-max extra alone costs a whole second lift.
    `eveningLifts`, `sessionPlan` and the workout screen's `prepPlan` cap all read
    the same box, so the lift count and the rendered clock cannot disagree. A 35-min
    evening holds 2 lifts: 4 prep + 24 lifting + 2 calf top-up + 2 transitions = 32,
    spare 3, spine and cool-down deferred to home (they are floor work, and
    `sessionPlan` already sheds them first). `pickEveningExercises` now reads
    `exLimitFor` instead of the direct `EX_LIMIT` map, which fell through to FIVE
    for any non-tier length — 35 was the live case.
  - **Century host moves to lunch wherever a lunch exists** (`centuryHostFor`).
    A 100-pull-up evening leaves no room for lifts in 35 minutes, while a lunch
    century is the established pattern (0 lifts, abbreviated prep) — and the evening
    keeps its lifting, including the heavy leg mandate that only lives there. The
    override is COMPUTED, never stored: `cfg.centuryWhen` is untouched, the
    centuryWhen toggle hides while RDJ is on, and turning RDJ off restores his
    pick. An evening with no lunch is century-only that day (`eveningLifts`
    returns 0, same rule lunch already applies). Without the host move the first
    version ate every evening in the full schedule and legs fell 9.0 → 2.0/wk.
  - **Measured, 10-week case-study vs `git show HEAD` baseline** (all PASS checks
    still pass; `analysis/case-study-data.json` is the new record): lunch-only S1
    byte-identical (18.3 sets/wk — lunch untouched); full schedule S2 43.2 → 32.8
    sets/wk, legs 9.0 → 7.3, lifting sessions 8 → 5/wk with the other 3 days
    century-only; missed-sessions S6 32.6 → 25.8, legs unchanged at 5.7.
    `weeklyLiftSlots` full 8 → 7, thin 3-evening 4 → 2 — so the block thin warning
    now fires for a 1-muscle emphasis on the thin schedule too (the threshold
    itself is unchanged; the fitted-points table in `blockPlanHTML` records the
    new points). Render smoke 328 → 345 assertions, all passing, including the
    RDJ block (cap, pricing, host move, off-restores). `sw.js` v113 → v114.
  - **Known limit — thin evening-only weeks (S3).** A 3-evening week drops to 1
    lifting day (Friday, legs) with Mon/Wed century-only, and chest lands 0
    sets/wk over the 10 simulated weeks: one lifting day can only train one
    muscle group. The century protocol wins over the lifting there by design —
    the century still happens 2×/wk — but if Sam ever drops lunch and runs
    evenings only, this needs a second look (reduce century frequency so a
    second evening lifts, or RDJ off that week). EMOM 20 and the Combat Test do
    not prescribe on 35-minute evenings (their `needed` uses full evening prep)
    and the Pyramid never prescribes (needs 75) — left as is, both are long
    sessions by construction.
- **Strength balance — skewing the program toward the weaker groups (2026-09-06,
  `strengthBalance` / `strengthSkewMap` / `skewOrder` / `strengthBalanceHTML`)** —
  Sam: *"based on the weight I am doing for exercises, determine which muscle
  groups are weaker than others, and then to make sure to skew the programming in
  favor of those weaker groups so I have a more balanced body."*
  - **Raw logged weight is not comparable across muscles**, and the comparability
    engine above refuses to bridge gaps that wide on purpose (`loadBridge`: "a
    coefficient invented to paper over a mismatch is how 290 lb calf raises
    happen"). So this never compares weights to each other. It scores each lift
    against **what this app already expects that lift to be** — `coldStartWeight`'s
    per-muscle × per-type × per-implement fraction of bodyweight — which turns five
    incompatible scales into one dimensionless number. Bodyweight and the
    experience multiplier are global factors in every denominator and **cancel out
    of the ranking completely**; the per-muscle fractions do not, and they ARE the
    standard being leaned on, which is the whole reason to reuse the app's own
    numbers rather than invent a strength table. The skew is then driven by
    distance from **Sam's own median**, not from 1.0, so a table that is uniformly
    optimistic still ranks correctly.
  - **Aggregate by BEST ESTABLISHED lift, never by mean or median across a
    muscle's movements.** The first cut used a median and it inverted the answer:
    a 315 lb trap bar indexes 1.98 while a 60 lb leg curl indexes 0.62 — both
    legs, both legitimate — so the median calls a 315 lb deadlifter's legs
    mediocre, and simply ADDING accessory variety drags a muscle's score down
    while doing nothing but more work. In the case-study harness (every set logged
    at a flat 50 lb) it flipped the ranking outright and pushed volume at exactly
    the wrong groups. A muscle's strength is its best expression, which is also how
    every strength standard is written. `STRENGTH_MIN_SESSIONS`(=2 distinct days)
    is what stops one mistyped set defining a group.
  - **`strengthIndexOf` returns null for anything without meaningful external
    load** — `noWeight`, unloaded timed holds, and anything `loadClass` calls
    bodyweight. Those log a weight of 0, which would read as catastrophic weakness
    rather than as "this question doesn't apply". Single most important gate here.
  - **THE SKEW HAD TO GO AT ANCHOR SELECTION, and measurement is the only thing
    that showed it.** First version put it beside `PAIR_BONUS` in `rest2`, on the
    reasoning that it should compete for the slots filled AFTER the anchor is
    chosen and never for the anchor itself. That is inert code: `muscleSlots` is
    `max(1,limit-1)`, and a 40-min lunch and a 60-min evening **both** resolve to
    limit 2 — so **muscleSlots is ONE on every session, every day, on all three
    schedule profiles**. The day trains the anchor plus the reserved core slot,
    full stop; `rest2`, the pairing bonus, `breadthCap` and depth-over-breadth only
    start doing work at limit≥3 (a 75-minute evening). Verified by forcing a
    full-size skew and A/B-ing 8 simulated weeks: **zero sets moved on all three
    profiles.** Worth remembering generally — a good deal of `dayTemplate`'s
    downstream machinery is dormant at the session lengths Sam actually trains.
  - **But a bare skew inside `byDebt` costs the mandates**, which is why the naive
    version is wrong too: the pattern guarantees hang off the ANCHOR's slots — a
    back day is what creates the slot the horizontal/rear-delt accents get tagged
    onto, a leg day is what creates the heavy 1–5 strength slot — so any reordering
    that takes an anchor day from back or legs takes the mandate with it. Measured
    on the full schedule: **horizontal fulfilled 3 → 1, rear_delt slots 9 → 6.**
    The balance audit above already records those accents as the scarcest thing in
    the program.
  - **`SKEW_EXEMPT_MUSCLES=['legs','back']` resolves it.** `skewOrder` permutes
    ONLY the non-exempt muscles, among the positions they already occupy in the
    `byDebt` ordering; legs and back keep their exact positions, so a lagging
    accessory can take a day from another accessory and can never take one from a
    mandate. Consequence, stated rather than discovered later: **if legs or back is
    the lagging group the skew does nothing for it** — the right trade, since those
    two are the only muscles already holding unconditional weekly slots and so the
    two that cannot be starved. The readout says so in words rather than showing a
    promise the scheduler won't keep.
  - **`underSkew`, and why the permutation spans BOTH volume tiers.** Confining it
    within a tier (so a green muscle could never jump a yellow one) left the skew
    almost inert for a specific and predictable reason: the muscle most likely to
    lag is TRICEPS, and triceps is exactly the muscle that reaches its weekly
    minimum **without ever being programmed**, because `SECONDARY_CREDIT_RULES`
    books it half a set for every chest and shoulder compound. It sits green while
    everything else is yellow, so the tier gate excluded it before the ordering was
    ever consulted. `STRENGTH_SKEW_MIN_BOOST`(=0.35) raises a lagging muscle's
    weekly MINIMUM for skew purposes only, so it stays "under" longer — a bigger
    weekly target, which is the currency this scheduler already speaks, not a raw
    queue-jump. It is a SECOND field and deliberately not a change to `under`,
    because `under` drives `byDebt` and `byDebt` is what pins legs and back.
  - **With every skew at 0, `skewOrder` is provably the identity** — `underSkew`
    collapses to `under` and the sort key collapses to byDebt's own (under, hrs
    desc, MUSCLES order). That is what makes it safe to run unconditionally, and
    it is why six of the seven case-study scenarios come back untouched.
  - **Magnitude saturates.** `STRENGTH_SKEW_MAX_HOURS` is 36 (PAIR_BONUS's scale);
    forcing 60 or 84 produced identical results, so the number is not load-bearing
    past ~48h.
  - **Measured, forced full-size skew on triceps, 8 simulated weeks vs the same
    source with the skew zeroed:** on **lunch+3-evening (the main schedule)
    triceps 22 → 32 sets**, drawn from chest (−6) and back (−3), legs +2.
    **lunch-only and 3-evening-only move by zero, and that is correct rather than
    a gap**: on both, every muscle is under its band all week (the structural
    under-fill this file already documents), the ordering is a pure starvation
    rotation with 120–336h gaps, and there is no surplus anywhere to reallocate.
    The skew only has purchase on a schedule that produces enough sessions for some
    muscles to actually be in band.
  - **Case-study regression, fresh HEAD baseline through the same harness:**
    `mandates`, `goal`, `foundation`, `century`, `calf` and all lockout violation
    counts are **identical on all 7 scenarios**; six of seven are byte-identical
    outright. S6 (missed sessions) shifts one chest session in one week.
  - **The readout is on the Weekly Volume Breakdown screen (`v-mrv`), not the
    dashboard.** Sam has cut three cards off the home screen for clutter, and the
    standing rule from that is: anything the scheduler already enforces gets no
    dashboard space to report on itself. The skew IS enforced, in `dayTemplate`.
    The card shows its WORKING — the best lift read for each muscle, and the index
    as a percentage of his own median — rather than a verdict, because the whole
    answer rests on `coldStartWeight`'s fractions and he should be able to see when
    one of them is flattering or punishing a group.
  - **Re-run the strength sweep after editing `coldStartWeight`'s table or an EX
    entry's `muscle`/`type`/`eq`** — those are the denominator, so a change there
    silently re-ranks the muscles.
  - Verified: syntax gate, a **33-assertion** strength-balance render test (empty
    state, realistic history, the exempt-muscle wording, the full `v-mrv` screen,
    and three degenerate cases — one muscle, all-stale logs, bodyweight-only), a
    44-assertion route sweep matching baseline exactly, `--smoke`, and the full
    case-study harness. One real bug caught by the render test and not by
    inspection: `strengthBalance`'s `ranked` rows never carried `best`, so the
    card's "best: …" line rendered `undefined`.
- **Week-at-a-glance strip on the availability grid (2026-09-08,
  `renderAvailGrid`)** — Sam: *"why is my Tuesday workout currently not
  triggering?"* Root cause, confirmed by replaying his exact sequence in the
  headless harness: the Lunch/Eve controls in `renderAvailGrid` are BLIND
  TOGGLES (`toggle-avail-lunch` etc. just flip whatever the value already is),
  and every weekday starts pre-checked — `defaultAvailability()` sets
  `lunch:true` for Mon–Fri, and `reset-program`'s mid-week path leaves
  already-correct days untouched rather than blanking them. Sam hit
  "Reset & reconfigure" on a **Monday** (the full-reset branch, fresh
  `defaultAvailability()`), correctly tapped Monday's box off, and ALSO tapped
  Tuesday's box "to confirm it" — since it was already `true`, that tap flipped
  it to `false`. Nothing in the UI showed the mistake; it only surfaced days
  later as an unexplained "Rest Day 😴" on Tuesday. Reproduced exactly in the
  harness: same two taps, same resulting week (Mon+Tue rest, Wed–Fri lifting).
  - **Deliberately did NOT change the toggle semantics or the defaults.** A
    blind toggle is still the right control for editing one day on the Program
    tab, and defaulting every weekday to on is the right ergonomics for the
    common case (most weeks train most days) — the bug is that a stray
    confirming tap on an already-correct day is invisible, not that toggles
    exist. Changing `reset-program` to blank every remaining day (forcing an
    explicit tap for every single day, every time) would trade a rare
    single-tap mistake for guaranteed extra taps on the common path, and
    still wouldn't stop the same mistake happening on an ordinary Program-tab
    edit outside of any reset.
  - **The fix is visibility, not a semantics change**: `renderAvailGrid` now
    renders a live 7-chip strip (S M T W T F S, matching the day-letter
    convention the dashboard's own week row already uses) derived straight
    from `av` — green means a session is on for that day RIGHT NOW. It sits
    above the checkboxes in BOTH call sites (`renderSetup` step 1 and
    `renderPlan`), so a stray tap is visible immediately, at the moment it
    happens, instead of only being discoverable days later as an unexplained
    rest day. `dowOnAtAGlance` is the one place that decides "on" (lunch OR
    eve for weekdays, `d.on` for the weekend pair), so it can't drift from what
    `genProgram`'s own slot-building actually reads.
  - Verified: syntax gate, a 17-assertion render test — the setup wizard's
    fresh-defaults state, then flipping Monday and Tuesday off and asserting
    the exact two chips (and only those two) go from on to off, reproducing
    the reported bug becoming visible in the strip — plus confirming the strip
    also renders on the editable Plan screen. The case-study harness is
    untouched: this is pure additive markup in a setup screen, no scheduling
    logic changed, and all 7 scenarios come back byte-identical.
- **Century days were invisible on every week view except the today card
  (2026-09-08, `renderProgram` / `renderDash`'s `wkGrid`)** — Sam, twice:
  *"why is my Tuesday workout currently not triggering?"* then *"it is still
  not generating a workout for Tuesday."* It WAS generating one: 100 pull-ups.
  - **The scheduling was correct and is unchanged.** Four lunch days (Mon off)
    → `cap=min(maxDays,trainingDayCount−1)`=3, then `CENTURY_KEEP_LIFTING_DAYS`
    allows exactly ONE century, and the Tue/Thu/Sat preference lands it on
    **Tuesday**. `centuryChargeFor` bills 32 of the 40 minutes, `lunchBudget`
    returns **0 lifts** (`minLifts` waived on a century lunch, by design), and
    `buildSession` returns null on `limit<=0` — so the day reaches the week
    array as `rest:true`. All of that is the documented 2026-08-19 behaviour.
  - **The defect was purely reporting, and it was a HALF-APPLIED fix.**
    `centuryOnlyDow` exists exactly so such a day doesn't read as forgotten —
    that note's own words: "a day that silently drops out of the schedule looks
    like the app forgot, not like it heard him." But it was only ever wired
    into `renderDash`'s TODAY card. The **Program tab printed the literal word
    "Rest"**, and the dashboard's **7-day dot strip drew the same grey dot as a
    genuine rest day**. Sam was looking at the week from a Monday, so every
    surface he could see said "nothing here." **A guarantee that only announces
    itself on the day it fires is invisible to anyone planning ahead.**
  - Fixed in both: the Program tab renders a purple 🎯 Pull-up Century row
    (prescription, minutes, and why there's no lifting) in place of the Rest
    row, and the dot strip draws century-only days in the century's own
    `#c084fc`. The century check runs BEFORE the `d.rest` branch in both, for
    the same reason `isCompleted` already does — the day is `rest:true` but is
    not a rest day. A day that KEEPS its lifting while hosting a century now
    says so too (the Program tab never mentioned centuries at all).
  - **`centuryMins()` is flagged as an ESTIMATE when nothing is timed yet**, and
    this is the part worth remembering: with no timed century logged it returns
    `centuryDefaultMins()`=**32**, derived from a cold `best`=0 prescription —
    and it is that GUESS which deletes the day's lifting. Measured sensitivity:
    ≤22 min keeps a lift, ≥24 min takes the session. The whole century-timing
    design is built on "measure, don't guess" (`timedMins` separate from
    `duration`, unmeasured sessions excluded from the median), so the one place
    an unmeasured default makes the most destructive call in the system should
    at least say that it is unmeasured. The card now does, and names the ~22 min
    threshold.
  - Deliberately did NOT change `CENTURY_KEEP_LIFTING_DAYS`, the Tue/Thu/Sat
    preference, or the `minLifts` waiver — the trade (3 lifting days + 1 century
    out of 4) is the documented intent, and it was never the thing that was
    wrong. Verified: 28-assertion render test driving Sam's exact week (century
    row present, Tue dot purple while Mon stays grey and Wed stays amber, the
    estimate flag appearing and then disappearing once a fast century is timed),
    plus the two earlier render suites and the full case-study harness — all 7
    scenarios identical, since no scheduling logic was touched.
- **`PT_PRESCRIBED` — a real weekly quota with catch-up, not a rotation
  (2026-09-09, `ptDoneThisWeek` / `ptSessionsNeededToday` / `ptPrescribedHTML`)**
  — Sam typed out his physio's sheet in full: five movements, each with an
  explicit sets/reps (or hold time) AND a weekly frequency, and *"if I miss any
  days make sure to add the work to the next day to make sure I get my weekly
  sets and reps in."* All five movements were ALREADY in the app — three in
  `PT_HIP_POOL` (Fire Hydrant / Side Plank with Clam / Single Leg Bridge,
  already dosed 3×10 as of the 2026-09-03 update) and two in `HIP_POOL`
  (Figure 4 Stretch / Butterfly Stretch) — but only as ROTATE-FOR-VARIETY pool
  entries with no fixed quota and, critically, **no completion logging at
  all**. This is a fundamentally different ask than "make sure the movement is
  in the directory": a weekly frequency target needs its own tracked count
  against its own target, which a round-robin pool cannot provide.
  - **Graduated out of both pools, not left duplicated.** Same lesson
    `CALF_WEEKLY_TARGET_SETS` already learned — a specific weekly guarantee
    sharing a queue with general-purpose rotation loses to whatever else is
    ahead of it — but the sharper reason here is that PT_HIP_POOL/HIP_POOL have
    NO done-tracking UI at all. Leaving a copy in the casual pool would let
    "did it during warm-up" not count toward the weekly target the new card is
    the only thing tracking, which is worse than redundancy — it's a silent
    double standard. COOLDOWN_POOL's own copies of Figure 4 Stretch / Butterfly
    Stretch are untouched: that's ordinary post-workout flexibility, a
    genuinely separate concern, not a duplicate of PT compliance.
  - **Descriptions and safety cautions carried over VERBATIM**, not retyped
    from the physio's plainer paper text. The FAI-specific cue on Fire
    Hydrant/Side Plank/Single Leg Bridge ("stop the moment you feel a pinch at
    the front of the left hip") is this app's own addition from the original
    PT visit, not the physio's own wording — dropping it to match the new
    sheet's plainer phrasing would have quietly deleted a safety instruction.
  - **The catch-up formula is computed from what was owed BEFORE today, not
    from today's own running count** — this was a real bug caught by the
    render test, not by inspection. The first version recomputed
    `ceil(owed/daysLeft)` fresh on every render, which meant logging a session
    could make the "needed today" number go UP relative to what you'd already
    done, or asked you to do a phantom extra one after you'd already met the
    day's share, because `owed` itself was shrinking as you logged and the
    ceiling doesn't fall smoothly. Fixed to freeze `todaysQuota` from
    `weeklyFreq − (doneThisWeek − doneToday)` — i.e. the state as of yesterday
    — spread over `ptDaysLeftInWeek()`, then subtract `doneToday` from THAT
    fixed number. The result is a stable "do N today" that counts down as you
    log, rather than a moving target.
  - **A missed day raises every remaining day's ask by the same amount, and a
    week left entirely undone asks for everything on the last day** — the
    literal meaning of "add the work to the next day," expressed as
    `ceil(owed/daysRemaining)` rather than a fixed daily reminder that quietly
    drops what a missed day cost. Verified: Wednesday with nothing done and 5
    days left asks for 1/day (on pace); the same zero-progress state discovered
    on Saturday (2 days left, weeklyFreq 3) asks for 2 that day.
  - **A COUNT, not a toggle** (`S.ptLog[id|date] = n`), unlike `toggle-pushups`
    — the catch-up math can genuinely ask for more than one session in a day,
    so the log button has to stay usable after the first tap rather than
    flipping to a "done" state that hides it. Undo decrements rather than
    clearing outright, so correcting a double-tap doesn't erase a session
    logged five minutes earlier by mistake.
  - **Flat `id|date` string key, not a nested `{id:{date:n}}` map** — this
    file's standing "local wins on conflict" rule for simple habit logs
    (`pushupLog`, `noBarLog`) is a SHALLOW `{...cloud,...local}` spread, which
    only merges at the top level. Nesting would let one device's cloud copy
    silently overwrite another device's same-day count for a completely
    different exercise. Wired through both localStorage save/load and both
    cloud merge points, same four call sites `pushupLog`/`noBarLog` already
    touch.
  - **Rendered inside `dailySpineHTML()`**, not a separate call site — same
    reasoning as the removed `mcgillHTML()` append: it needs to be visible and
    loggable every day regardless of whether a workout happens, and that
    function is already the single place both the dashboard/rest-card and the
    in-workout cool-down pull from.
  - **Two stale "Big 3" strings survived the 2026-09-06 McGill removal and
    were fixed here on the way** — `lunchBudgetHTML`'s and `centuryPrepHTML`'s
    user-visible text still said "the spine holds and Big 3 move to this
    morning or tonight" months after the feature was deleted, plus one
    reference in the workout screen's over-budget warning and two stale
    code comments. Caught by a route sweep that greps rendered output for the
    literal string, not by re-reading the removal diff.
  - Verified: syntax gate, a 54-assertion test (list contents and pool
    removals, dose-text formatting, the catch-up formula across a normal week,
    a from-scratch Saturday catch-up scenario, week rollover resetting the
    count, full render output at multiple weekly-progress states, and the
    click-handler dispatch for both log and undo), a 63-assertion route sweep
    across every screen plus a real `startWorkout` run to the cool-down block,
    and the full case-study harness — all 7 scenarios byte-identical, since
    this touches no scheduling logic (`dayTemplate` doesn't know these
    movements exist, same as `PT_HIP_POOL`/`DAILY_SPINE_MINIMUMS` before it).
- **`COMBAT_TEST_EVENTS` — the seven-event combat fitness test (2026-09-10,
  `combatTestPrescription` / `combatTestHTML` / `combatTestMrvSets`)** — Sam, from
  a news summary of the Army's combat-arms test: *"I want to add training like
  this to the workout prescriptions. I'll let you decide the best way to
  implement it based on current rules."* Seven events on one clock, 30-minute
  cap, boots on.
  - **Filed as a BENCHMARK on the Cindy pattern**, not as a lifting session,
    because it is the same shape: a fixed named session with a progress counter,
    a spacing rule, and a card that only prescribes itself when it can be run
    honestly. NEVER SCHEDULED BY THE GENERATOR — `dayTemplate` knows nothing
    about it, same rule as the Pyramid, Cindy and EMOM. Logged as a REAL session
    (no `isCardio`): thirty minutes of running, carrying and pressing IS the
    day's training, so it marks the day complete, feeds recovery and books MRV.
  - **Self-scaling in the Century's sense**, which is what makes it worth
    keeping: the standard NEVER moves (30 push-ups, 16 sandbag lifts, 40 lb
    cans, two miles) and the TIME is the score, so it never needs rewriting as
    he gets fitter.
  - **"Training like this" is delivered TWICE, because the ask was for
    programming and a fortnightly card is not programming.** The test is the
    benchmark; `Combat Events Medley` in `CONDITIONING_FINISHERS` is the same
    events minus the miles, so the style shows up in ordinary weeks. Same split
    JUMP_DURABILITY already documents — loaded carries and odd-object work are
    finisher-shaped, and legs only get ~2 slots a week with both mandated.
  - **TWO EVENTS COLLIDE WITH DOCUMENTED CONSTRAINTS, and both are FLAGGED
    rather than silently rewritten** — the call the Pyramid's 400-sit-up rung
    already records. Silently softening a published standard makes the score
    meaningless; silently prescribing it ignores his own file. So the card
    prints the standard AND the accommodation and he picks:
    - Dead-stop push-ups finish CHEST ON THE DECK with hands lifted — the exact
      bottom position this app's own push-up cue exists to prevent ("chest to
      about fist height rather than flat to the deck"). The accommodation
      ELEVATES THE HANDS rather than cutting the range, because the hand-release
      IS the event and a higher deck is the only way to keep the release while
      raising the bottom position — the same mechanical-stop logic that makes
      `floor_press` lead the chest block.
    - A 40 lb sandbag onto a 65" platform finishes ABOVE SHOULDER HEIGHT, i.e.
      the standing-overhead position four press variants are on `avoidExercises`
      for. The bag is trivially light for him; the FINISH is the issue, so the
      accommodation lowers the platform, not the bag.
    - The movement drill is deliberately NOT flagged: the source doesn't specify
      one, so the drill written here is chosen hip-safely from the start (cuts,
      shuffles, sprints — no repeated get-ups, which is deep flexion at speed
      and the FAI provocation position) rather than prescribed and then warned
      about.
  - **The runs and the sprint book NO muscle sets** — they are conditioning
    inside the session, and the aerobic protocols already set that precedent.
    Only the four resistance events book, and a PARTIAL test books only the
    events actually completed, the same rule the century's partial pricing
    exists for. Rep-priced off the same Century anchor as every other benchmark
    (`combatTestMrvSets` → `pyramidMrvSets`), except the two DISTANCE events,
    which state an explicit `mrvSets` because a 50 m carry has no rep count to
    price. Measured: a full test books chest 1 / shoulders 1 / core 1 / legs 1.
  - **BEST counts only COMPLETE tests; DAYS SINCE counts every attempt.** A time
    for three of seven events is not a comparable result, but thirty minutes of
    maximal work in boots costs the same recovery either way, and the spacing
    rule exists for the recovery.
  - **It takes FIRST CLAIM on the night and the other three benchmarks defer to
    it — on SCARCITY, not seniority.** This is the argument
    `PYRAMID_EXCLUDED_GYMS` is already built on ("the YMCA is the only place the
    heavy 1–5 barbell mandate can happen, so spending that evening on bodyweight
    reps trades the scarce resource for the abundant one"), applied one level up:
    this test needs two measured miles, a 100 m sprint and two 50 m lanes, so
    `SPRINT_LOCATIONS` is the only place it can run at all, while the Pyramid
    runs anywhere but the YMCA/hotel and Cindy and EMOM run anywhere with a bar.
    Ordered the other way it was **measured never to get the night**: the
    Pyramid's gate (not YMCA/hotel + ≥75 min) is a strict superset of this one's
    ideal evening. The deference is ONE-DIRECTIONAL (the other three call
    `combatTestPrescription`, it calls none of them) or the four would recurse.
  - **OFFERED everywhere, PRESCRIBED only with a runway.** Unlike the other
    three this is realistically done at a park or a track rather than any gym in
    `EQUIPMENT_PRESETS`, so a hard gate would make it unrunnable rather than
    merely unstarred — the kit substitutes (any 40 lb object, any high surface,
    a KB per hand), the ground does not. Same "offered but never prescribed"
    split the Pyramid uses for a ladder missing a rung.
  - **The medley's sandbag stops at the SHOULDER, and that is the one deliberate
    difference from the test.** `getFinisher` AUTO-PRESCRIBES from that pool —
    Sam never opts in — so the overhead finish the test card flags and lets him
    decide about must not appear in something the app chooses on his behalf.
    Same line `db_hang_clean_jerk` draws: reachable when he picks it, never
    generated for him.
- **`HENRY_SESSIONS` — Thierry Henry bodyweight family (2026-12-18, muse-inbox #33,
  `henryGate` / `henryHTML` / `henryExercises`)** — Sam: *"Apply this to workout
  planner logic."* Source checked against the primary pages: Men's Health UK,
  "Thierry Henry's Bodyweight Workouts" (no fixed Henry routine exists; the
  three-day plan is the ARTICLE's construction "using Henry's mindset"), the MH
  print piece for the 50/10 core, and Henry's own Instagram for the 12-to-1
  finisher and the 10 kg vest. URLs are in the code comment above `HENRY_PART_A_MINS`.
  - **Three sessions, one rotation, filed as a BENCHMARK** on the Cindy / EMOM /
    Combat pattern: Upper (20-min pressing AMRAP drop set: pike → push-ups →
    hands-elevated, then Death by Burpees), Lower (20-min 100 reverse / 100 forward
    lunges / 100 squats AMRAP, then Death by Split Squat Jumps), Full Body (20-min
    alternating EMOM squats/push-ups, optional 12-to-1 ladder, optional 50/10 core).
    NEVER SCHEDULED BY THE GENERATOR. Logged as a REAL session. Its value is the
    no-gym / travel / bodyweight evening and a repeatable score, not novelty.
  - **Spacing `HENRY_EVERY_DAYS`=7, rotating** (`henryNextSession`: last logged →
    next in upper/lower/full; none → upper), so each score is retested every three
    weeks — between EMOM's 14 and Cindy's 28 — and the three sessions load
    different tissue. He can run any of the three from the card's picker; the
    rotation only decides which one is STARRED.
  - **Deference is one-directional and lowest-priority**: `henryGate` calls the
    Combat / Pyramid / Cindy / EMOM prescriptions and none of them call it, so it
    can never take a night from them (scarcity: bodyweight runs anywhere).
    Also refused on a Century day, at lunch (high sweat), at the YMCA
    (`HENRY_EXCLUDED_GYMS` — the heavy barbell mandate's only home; the hotel is
    NOT excluded, a travel day is the point), and when another benchmark is
    already logged today. `henryGate` returns the reason in words and the open
    card prints it, so "not prescribed" is never silent.
  - **Time honesty / RDJ.** Priced whole: evening prep + 20-min Part A + Part B at
    its cap + spine. Part A is never shortened. Death-by ladders stop at
    `HENRY_DEATHBY_CAP_MIN`=15 (logged as "15 complete") so the session is bounded;
    the ladder is priced at `HENRY_LADDER_MINS`=6, transition 2. Upper/Lower need
    37 + 15 prep + 6 spine = 58 min, Full 49. **Consequence: with the RDJ 35-minute box
    on (the default) it is never PRESCRIBED, only offered** — the same documented
    outcome as EMOM 20 and the Combat Test. The card says "the RDJ 35-minute box".
  - **Injury flags, printed, not silently rewritten:** pike push-up is the default
    top rung and `handstand_pushup` is opt-in only, with a flag (inverted overhead
    pressing: lower back + left-shoulder end range). Under `hipCaution`,
    `plyoHidden` bans `burpees` and `lunge_hops` (= split squat jumps, reused
    rather than duplicated), so `henryVariants` swaps in `step_back_burpee` and a
    death-by reverse-lunge ladder and the card prints STANDARD vs YOUR VERSION —
    the session still runs instead of vanishing. `forward_lunge` keeps the
    published 100 with a left-hip pinch stop (the `burpee_deadlift` precedent).
    Every push-up line shares `HENRY_PUSHUP_STOP` (chest to fist height).
  - **Volume** (`log.henry` joins `log.combatTest` in both `getWeeklySetVolumes`
    and `getMRVBreakdown`, priced by `combatTestMrvSets`): rep movements off the
    Century anchor via `pyramidMrvSets`; death-by ladders cost a stated
    `HENRY_DEATHBY_MRV_SETS`=1 (conditioning, whichever variant ran); the ladder
    plank and 50/10 state their own cost (≤1 set pro rata; one set per 150 s held).
    One set entry per movement holding TOTAL reps, weight 0, lunges counted per
    leg. Measured: Upper 8 rounds + burpees to minute 10 books shoulders 1.6 / chest 3.3
    / core 1; a 300-rep Lower to death-by minute 8 books legs 4.9.
  - **Recovery: `henryLoad` on Henry leg entries makes `weightedLegLog` count them
    — for the 48h LIGHT leg window only** (none of the ids carry `strength`, so
    never the 72h heavy one). Without it a 300-lunge day moved no leg clock at all
    under the weighted-only legs rule. Only stamped logs take the path, so
    ordinary bodyweight leg work is treated exactly as before (asserted).
  - **50/10 core** at MH's scaled dose (5–10 rounds) on the Full Body card only,
    optional, and the card says it covers that day's spine plank — skip the 60 s
    plank rather than doing both. **Vest** (`henryVestReady`) appears only where
    `own_gear` is on hand, only on the Full Body EMOM/ladder, and only after the
    last Full Body was clean (20/20 sets + full ladder). Never on a death-by.
  - New EX entries, each placed after its block's established entries:
    `pike_pushup` and `hands_elevated_pushup` (after `handstand_pushup`),
    `forward_lunge` (after `walking_lunge`, no `LEG_EMPHASIS_TAGS` tag),
    `step_back_burpee` (after `burpees`, `conditioning` + `highSweat`, not
    plyometric). 10-week daily-replan pick sweep, 3 profiles × RDJ on/off: all
    four and `handstand_pushup` take **0** generator picks, same as baseline.
  - **Found, not changed (flagged to Sam):** `handstand_pushup`'s cue says "Lower
    head to floor" — full-depth inverted pressing, against the shoulder-stop rule;
    it is never auto-generated (0 picks) but is reachable from the swap list.
    `pushups_w`'s cue says "Chest to floor", contradicting the push-up shoulder
    stop, and it IS generated (2 picks in 10 weeks, lunch+3-evening, RDJ off).
  - Verified: syntax gate; render smoke 355 → 473 (Henry section fails on the
    `git show HEAD` baseline): each session prescribed by rotation, RDJ
    offered-not-prescribed, Century / YMCA / lunch / another-benchmark blocked,
    hotel prescribed, hip-caution variants and flags, the click → typed score →
    Log it path for all three sessions, rep splits, MRV deltas, the 48h leg window
    and the unchanged ordinary rule, vest gating, merge, dashboard. Case study:
    all 7 scenarios byte-identical to baseline. With a Henry log present: a
    Sunday Lower or Full Body moves Monday's lunch leg slot to back on lunch-only
    (the 48h window, intended); an Upper log moves one Thursday shoulder slot on
    the full schedule, exactly as baseline does.
- **`getFinisher`'s rotation could only ever reach the first SEVEN entries
  (2026-09-10)** — found while checking whether the new medley would ever be
  picked, and much worse than the JUMP_DURABILITY note that half-diagnosed it.
  `pool[dow%pool.length]` takes `dow`, which is 0–6, so at any location whose
  filtered pool is longer than seven **every entry from index 7 on was
  unreachable, permanently.** Measured over 16 simulated weeks with the jump
  guarantee disabled (it short-circuits every evening and hides this):
  **Westminster prescribed 7 of its 12 finishers and never the other five** —
  Med Ball Complex, Carry & Crawl Medley, Brace Circuit, **Block Jump Capacity**
  and Bounce Foundation; the apartment gym and the YMCA never reached Bounce
  Foundation. That JUMP_DURABILITY note reads the symptom as the index landing
  elsewhere at Westminster; it wasn't landing elsewhere, it was unreachable, and
  the `eveningTrainedThisWeek()` short-circuit has been carrying Block Jump
  Capacity single-handed ever since.
  - Same failure family as the `domDay%2` back-accent aliasing: **a modulo whose
    INPUT RANGE is narrower than the thing it indexes.** Fixed by keying the
    index to the DATE rather than the day-of-week, so it advances daily and the
    pool cycles — a week is a 7-step stride, and 7 is coprime with 5, 8, 9, 12
    and 13, so every entry comes up within `pool.length` weeks. After: **every
    finisher at every location is reached, dead entries 0.**
  - **This moves real scheduling, because a finisher's `mins` feeds the
    ledgers** — the exact reason that section warns "any check on the finisher
    must sweep every dow on every profile". Measured against a fresh HEAD
    baseline: **six of seven case-study scenarios byte-identical**, and S3
    (efficiency 3-day) improves — **core 0 → 2.7 sets/week, 0% → 89% in band**
    (a shorter finisher frees the minutes that were dropping the reserved core
    slot, the same `slice(0,limit)` mechanism the lunch-only note documents) and
    chest 33% → 44%. Mandate FULFILMENT is unchanged (horizontal and rear_delt
    were both 0-fulfilled on that profile before and after — documented as
    structural); the two accents merely traded one slot, 3+2 → 2+3.
- **EMOM had TWO silent bugs, both fixed here (2026-09-10)** — found by reading
  the precedent before copying it, which is the only reason they surfaced:
  - **No cloud merge at all.** `emom` was written into the cloud doc and read
    back by nobody — no `mergeEmom`, and it isn't in `SINGLETON_FIELDS` either,
    so whichever device saved last silently overwrote the other's in-progress
    draft with no stamp comparison. Strictly worse than the case the century's
    note documents, and on a card that has an undo button — exactly the shape
    that note says a merge has to be able to express. Now merged by the shared
    `mergeStampedDraft`, like the other three.
  - **Never rep-priced for MRV.** `getWeeklySetVolumes` and `getMRVBreakdown`
    branch on `log.cindy||log.pyramid`; EMOM stores one set entry per movement
    holding TOTAL reps *exactly like Cindy* but was never added to that branch,
    so it fell through and billed **1 set per movement for a 20-minute
    full-body session**. Its own finish handler's comment predicted the failure
    in the other direction ("would be counted as N working sets by anything that
    doesn't know about the emom flag") — nothing knew about the flag here
    either, so it under-counted instead. Measured after the fix: 5 rounds now
    books legs 3 / chest 1 / back 1 / biceps 1 / triceps 1 instead of 1 each.
  - Verified: syntax gate, a **72-assertion** combat-test suite (event shape,
    all three card states, both safety flags rendering, walking and undoing the
    event counter, a PARTIAL test booking only completed events, the full test's
    time and best, MRV pricing against the shared anchor in both directions, the
    prescription gate with and without a runway, the Pyramid yielding the night,
    and both EMOM fixes), the finisher coverage sweep above, the 54- and
    63-assertion suites from the PT and McGill passes, `--smoke`, and the full
    case-study harness.
  - **Composes with the training block below, in three places** (2026-09-10).
    `SKEW_EXEMPT_MUSCLES` is `[legs,back]`, so an emphasis on SHOULDERS — the
    block default — sits squarely inside the permuted set, and a lagging triceps
    could have taken its day straight back. Emphasis is therefore a key in
    `skewOrder`'s own `picks` sort as well as in `byDebt` and `rest2`, ranking
    after `underSkew` and after the starvation floor. The rule deciding which
    wins is not arbitrary: **the skew is an automatic nudge, the block is an
    explicit multi-month decision**, so the block outranks it — and a muscle with
    nothing banked this week outranks both, because neither feature is allowed to
    delete a muscle from the week.

- **Training principles pass (2026-09-10)** — Sam handed over a list of training
  ideologies (block periodization, staple movements, lead with heavy compounds,
  sequence across muscle lengths, mechanical tension over the pump, strength as
  the objective fatigue signal, X-frame proportion, minimum-effective-dose
  cardio) and asked for them in the app's logic and knowledge. What landed, and
  the two things that had to be measured before they were right:
  - **`TRAINING_BLOCK` (`blockRoles` / `applyBlockRoles`)** — 3/4/6-month blocks
    with EMPHASIS and MAINTENANCE muscles, on the Plan screen. **The mechanism is
    the FLOOR and the SORT, never the ceiling.** `max` is the MRV, a recovery
    limit; raising it for a pushed muscle would be the junk-volume mistake the
    whole feature exists to avoid. So emphasis raises the band MINIMUM to the
    band midpoint, and maintenance pulls a muscle's CEILING down to what used to
    be its floor (`MAINTENANCE_FRACTION`=0.5, the top of the ~1/3–1/2
    maintenance range — erring high keeps work rather than deleting it). What
    emphasis is paid for out of is maintenance, not recovery.
  - **The raised floor ALONE was measured inert, and that is the important
    finding.** `under` is a BOOLEAN, and on a lunch-only or 3-evening week
    essentially every muscle is already under its band — so every muscle is
    already in the top priority tier and a higher floor buys nothing. Even on the
    full schedule shoulders sat at ~5 sets against a base minimum of 8, already
    yellow. Measured with floor-only: **zero change on two profiles and −0.2 sets
    on the third.** Emphasis is therefore a SORT KEY in `dayTemplate`'s
    `byDebt` (and in `rest2`'s sort, which must agree with it), ranking
    immediately after `under` and ahead of recency. Deliberately NOT above
    `under`: "every muscle reaches its weekly minimum first" is the rule the
    whole ledger is built on.
  - **That alone then STARVED CHEST TO ZERO** on two profiles — not maintenance,
    deletion, and the junk-volume principle running backwards. Legs survived only
    because they carry hard mandates; chest has none. Fixed with a **starvation
    floor**: a muscle with nothing banked this week outranks the emphasis, and
    once it has any work at all emphasis takes over again. **Gated on a block
    actually running** (`blockEmph.size`), because without emphasis there is no
    starvation to guard against — chest measured 2.2 sets/wk, not 0 — and an
    unconditional key would change generation for a problem that doesn't exist.
    That gate is what keeps all 7 case-study scenarios byte-identical.
  - **A thin schedule still can't host two pushed muscles**, and the app says so
    rather than silently starving one. `weeklyLiftSlots` reads the REAL ledgers
    (`lunchBudget`/`eveningLifts`), not the `EX_LIMIT` tiers —
    `weeklySetCapacity` prices an evening at `3 × exLimitFor(mins)`, which on
    the 3-evening profile reads **12 lifts a week where the ledger affords 4**,
    and a block sized against 12 starves whatever it didn't name. Threshold
    `2 + 2×emphasis` is fitted to four measured points (a pushed muscle claims
    ~2 slots: it anchors a day, and depth-over-breadth gives an under-range
    anchor a second), listed inline at the check.
  - Measured, 10 wks × daily replan × 3 profiles, block ON vs no block:
    **lunch+3-evening** shoulders 5.3 → 10.7, back 4 → 5.8, chest 5.7 → 5.9,
    biceps 4.9 → 2.6, legs 8 → 5; horizontal mandate 3 → 5 weeks of 10, rear_delt
    4 → 5, strength 10/10 unchanged. **lunch-only** shoulders 2.1 → 4, back
    1.3 → 3, chest 2.2 → 3. With NO block started, the case study is
    **byte-identical to `git show HEAD:index.html`** on all 7 scenarios.
  - Defaults (draft only — `start` is unset, so nothing moves until he taps
    Start; a block that silently began on the day of an app update is not a
    block): push **shoulders + back**, maintain **biceps + triceps**. Not
    arbitrary: the delts and lats are what widen the frame, and both are
    documented here as the hardest slots to fill, while
    `SECONDARY_CREDIT_RULES` already shows biceps/triceps collect the largest
    indirect load in the program.
  - **`blockStapleIds` / `stapleLock`** — movement consistency, implemented as
    a TIE-BREAK inside `pickEx`'s `leastUsed`, and where it sits is why it is
    safe: `leastUsed` picks on ROLLING 7-DAY frequency and only falls through to
    this on a tie, so it never suppresses variety inside a week — a movement used
    this week already has a higher count and loses. It decides the week-to-week
    churn only. **Mandate-tagged slots are exempt**: `strength` rotates squat /
    trap bar / heavy RDL / heavy split squat and `horizontal`/`rear_delt`
    alternate by design — those pools rotate across different PATTERNS, which is
    coverage, not churn. Verified live: with three logged `machine_press`
    sessions in the window, the chest slot returns `machine_press` with the lock
    on and `floor_press` (EX order) with it off. **In pure auto-generation it is
    a no-op** — the movement that gets logged repeatedly IS the array-order
    default, so preferring it confirms the existing choice. What it actually buys
    is that a HAND SWAP sticks instead of reverting next week.
  - **Session sequencing, folded into `flagFirstWorkingSet`** (never a second
    pass — pairing already depends on running after it): heavy `strength`-tagged
    compound first, then accessories grouped by muscle and ordered
    shortened → mid → lengthened (`lengthRank`), then postural prehab last
    (`PREHAB_FINISH_IDS` — face pulls, rear-delt flyes, Y-raises). **The
    lengthened list is READ OFF `LENGTHENED_PARTIAL_IDS` plus the `stretch`
    tag rather than being a third opinion**, so a movement added to either place
    is sequenced correctly with no second edit; `SHORTENED_BIAS_IDS` is the only
    new judgement and nothing may appear in both (the smoke test asserts it —
    `straight_pull` was caught that way).
    **Measured: it reorders 0 of 112 generated sessions.** That is not dead code
    and it matters to know why — generated sessions are 1–3 exercises, so
    "compounds first" was already nearly the whole story, and the generator's own
    slot order happens to satisfy the rest. It is a GUARANTEE, and the smoke test
    asserts the invariant over the generated week so "never fires" and "broken"
    can't look identical. Where it genuinely fires is the **custom builder and
    the screenshot import**, which is where 5–8 movement sessions live.
  - **`tensionNote` / `TENSION_ROW`** — one derived execution line per movement
    (full ROM, 3–4 count eccentric, pause in the stretch, stop at TECHNICAL
    failure, tension not pump) rather than 175 rewritten cue strings, the same
    reasoning `cueBullets` uses. **Tempo is not universal**: `SPEED_TAGS`
    (power/ballistic/plyometric/overcoming/decel) get a speed line instead — a
    slow negative on a speed box squat makes the rep worse, the same reason those
    tags already sit out of back-off and paired sets — the heavy 1–5 tier gets a
    bar-speed-and-reserve line, and a timed hold gets nothing.
  - **`strengthTrendDrops`** — strength as the objective over-fatigue signal,
    surfaced through the existing read-only advisory banner. **The hard part is
    not firing on noise**, and this file already records what a monitor that
    fires on correct plans costs. A single top set's e1RM swings several percent
    on sleep and food alone, so the per-movement threshold stays moderate (7%)
    and the precision comes from **corroboration** — at least two movements down
    in the same window. Systemic fatigue shows up everywhere at once. Guards:
    session BEST e1RM (never an average — back-off sets would read as decline),
    a 21-day window, and `STRENGTH_TREND_MAX_GAP_DAYS` so a drop after a layoff
    reads as detraining, which `progression()` already handles, not fatigue.
  - **New movements**, each placed so it displaces nothing established:
    `incline_machine_press` (between the incline DB press and BOTH flat
    variants — that position is the change: EX order decided ties, so the week's
    second chest compound used to be flat every time; measured 3 of 112 sessions
    flip from `flat_db_press`), `reverse_curl` + `forearm_curl` (brachialis,
    wrist and GRIP — a soft grip leaks force out of every back pull; filed under
    'biceps' because `dayTemplate`'s MUSCLES list is fixed at six and a
    'forearms' bucket could never be slot-scheduled), and
    `seated_cable_deadlift` (no `LEG_EMPHASIS_TAGS` tag, so excluded from
    auto-generation by design — it is there for the custom builder and the swap
    list, like the front-rack movements).
  - **13 cues rewritten** with the specific mechanics from the list: the ~70°
    torso lean and 45° scapular-plane path on all four lateral raises, hands-as-
    hooks plus a firm grip on all four back pulls, a pad under the knees and
    glutes squeezed on the lying leg curl with the distal/proximal split spelled
    out against the RDL family, barefoot and knees-out on the squat family. The
    render smoke test re-runs the **lossless `cueBullets` sweep over every EX
    entry** afterwards, per the cue-presentation note above.
  - **`CUSTOM_STRUCTURES` gains `density`** (10×10 on 60s). Structure, not a
    new session type — the same call EMOM made: ten sets is ten sets, so MRV and
    the ledgers price it exactly as ten hand-entered sets. Sets and rest are
    FORCED so the label and the prescription can't disagree, and the banner
    carries the part that actually matters — pick a weight you get ~12 with on
    set 1 and ~8 on set 10 and **do not change it**; the decline is the stimulus.
  - **`cardioOptions` is reordered, and the ORDER is the advice** — incline
    treadmill first (lowest impact per calorie), running last and saying that it
    is the only option there competing with leg recovery. Nothing removed.
  - **Not done, deliberately**: the block does not auto-renew when it lapses. The
    point of ending one is to look at what actually lagged and choose the next
    emphasis from that, which is a decision, not a rollover — the Plan screen
    says so.

- **`boat_pose` — Navasana promoted to lead the flexion core block (2026-09-14)**
  — Sam sent EMG/biomechanics research arguing Navasana beats crunches for
  rectus abdominis and transverse abdominis activation and asked for it to be
  "incorporated into the workout programming logic."
  - **The research IS the placement decision, not just the movement's cue.**
    EX ORDER IS LOAD-BEARING, and the flexion-tagged isolation core slot recurs
    roughly ONCE A WEEK — `CORE_CYCLE` is a 5-way tag rotation keyed on
    `domDay`, and core is a forced near-daily slot, which lands it squarely in
    the "once or twice a week" zone the EX-ordering note warns turns a slot
    winner-take-all. **Measured before this change, 14 simulated weeks,
    lunch+3-evening: of 15 flexion-isolation movements, only the first two in
    the array — `crunches` and `situps` — were EVER picked (8 and 6 times);
    the other 13 (`hanging_leg_raise`, `body_v`, `incline_leg_raise`,
    `dip_bar_leg_lifts`, both Dragon Flag tiers, and seven more) took ZERO in
    14 weeks.** Appending Navasana below all of them, the "safe-looking" edit,
    would have made it the 16th movement nobody ever gets — the exact
    silent-dead-code trap this file has hit before (`inverted_row`,
    `repeat_block_jumps`/`soleus_raises`, the calf pool). Leading the block
    instead is the literal implementation of "isometric holds... elicit some
    of the highest activation levels... compared to traditional crunches":
    measured after, `boat_pose` takes the 8 picks `crunches` used to get,
    `crunches` drops to the 6 `situps` used to get, and `situps` goes to zero
    — same DEMOTED-not-deleted treatment `bb_row` got when `inverted_row` was
    promoted for the identical reason. Total flexion-slot volume is conserved
    (14 picks either way); this is a substitution of WHICH movement wins, not
    a change to how much core work lands.
  - **Tagged `['flexion','isometric']`, not `isometric` alone, and that second
    tag is what makes the promotion possible at all.** `l_sits` and
    `reverse_plank` are the cautionary counter-example already in the pool:
    both are pure isometric V/plank holds tagged `isometric` only, no
    `CORE_CYCLE` category ever targets `isometric` alone, so neither has ever
    been reachable through the generator — they've been swap-list/Custom-
    Session-only since they were added, which may well be deliberate but is
    exactly the kind of gap a research-driven request like this one would
    otherwise walk straight into.
  - **No `hipRisk` flag.** The constraint is loaded end-range ROTATION through
    the hip, not sagittal flexion — `body_v`, `hanging_leg_raise` and
    `incline_leg_raise` already clear hip caution unflagged at similar or
    deeper flexion angles, and the research's own text names `body_v` as
    "structurally identical" to Navasana. Bodyweight only, self-selected range,
    no rotation: same category, same clearance.
  - **The cue folds in the research's own regression rather than restating the
    theory** — the "low back rounds ⇒ abs have quit, hip flexors take over"
    mechanism becomes the literal in-set correction ("the moment it happens,
    either lift the chest back up or bend the knees further... to regress"),
    matching how every other injury-adjacent entry in this file carries its
    constraint IN the cue rather than in a comment beside it.
  - Verified: syntax gate, an 18-assertion test (entry shape, the flexion+
    isometric tags, no `hipRisk`, both cue mechanisms present, the estimator
    not choking on a bodyweight/timed/noWeight combination, and a full
    `genProgram` run showing `boat_pose` actually landing in a generated week),
    the pick-frequency sweep above (before/after, 14 simulated weeks), and the
    full case-study harness against a fresh HEAD baseline — **all 7 scenarios
    byte-identical**, since a same-muscle/same-type substitution inside an
    existing slot changes which movement is chosen, not how much volume any
    muscle receives.
- **`seated_bb_military_press` — `fixedBarPressRisk`, a new unconditional flag
  (2026-09-22)** — Sam asked to add Seated BB Military Press. Shown the
  conflict before it was added, same as `db_hang_clean_jerk`: he chose
  log-only, never auto-generated.
  - **Seated clears the lower-back constraint fine** — `seated_db_press` and
    `arnold_press` are the existing precedent for seated overhead pressing
    being safe where standing OHP isn't. The real conflict is the SHOULDER:
    a barbell locks both hands to one rigid path at a fixed grip width, the
    exact mechanism `bench` is banned outright for ("fixed hands, so the arms
    can't pick their own path") and the reason every other press in this pool
    — seated or standing, DB or otherwise — is dumbbell-only. *"Don't add new
    pressing that fixes the hands to one bar"* is a standing instruction in
    this file; this is that case.
  - **Neither existing flag fit, so this needed its own.** `standingPressRisk`
    carries a hardcoded warning naming the LOWER BACK — reusing it here would
    have shown Sam the wrong reason for the flag. `shoulderRisk` is
    toggle-gated behind `S.cfg.shoulderCaution` and reserved for BALLISTIC
    anterior loading "no cue can make safe" — a strict seated press is neither
    ballistic nor something a caution toggle should be able to switch back
    into auto-generation. `fixedBarPressRisk` is UNCONDITIONAL like
    `standingPressRisk` — checked in `pickEx`'s `baseFor` and `dayTemplate`'s
    `canPlaceFoundation` with no toggle escape hatch — and carries its own
    warning line in `customExWarnings` naming the actual mechanism.
  - **Reachable from the swap list and Custom Session's search with no extra
    work** — `renderSwapSearchResults` has never checked any risk flag (only
    `hipRisk`/`plyoHidden`/`kneeCautionBlocks`/`userAvoids`), so a flag that
    only gates `pickEx`/`canPlaceFoundation` is invisible to it by
    construction, same as `db_hang_clean_jerk`.
  - Verified: syntax gate, a 12-assertion test (entry shape, the estimator not
    throwing, the swap-list search surfacing it, `customExWarnings` showing
    the fixed-bar-press message and NOT the lower-back or ballistic ones, and
    a 10-week sweep on all three schedule profiles confirming zero
    auto-generated appearances), `--smoke`, `render-smoke.js`, and the full
    case-study harness — all 7 scenarios byte-identical, since a flag that
    only the generator's own gates read can't move anything it never reaches.
- **`'dip_bars'` + the Pyramid's triceps rung (2026-09-27)** — Sam: *"I would
  love to be able to do my pyramid in my apartment gym but there are no dip bars
  there."* Only the YMCA has them. The ×2 rung was dips with `eq:['bodyweight']`,
  and `pyramidExOK` grants 'bodyweight' unconditionally (copied from pickEx), so
  it resolved at EVERY gym — every prescribed Pyramid night was asking for dips
  somewhere without bars, and `PYRAMID_EXCLUDED_GYMS` already keeps it off the
  YMCA, the one place that has them. Same shape as `'own_gear'`: a distinct
  token, carried only by the `ymca` preset.
  - Rung is now `pattern:'triceps'` with options dips [`dip_bars`] →
    **Rope Pushdown** [`cables`] → **DB Skull Crushers** [`dumbbells`]. Apartment
    resolves to the pushdown (shoulder-neutral, elbow-tolerant at 200 reps);
    Westminster and Mom and Dad's (no stack) to skull crushers. NOT bench dips
    (banned) and NOT diamond push-ups (the ×3 rung is already push-ups, and the
    close-hand bottom is the shoulder position this file avoids). Real EX ids, so
    logged volume reconciles with history.
  - Verified: apartment/Westminster/Mom and Dad's now resolve five rungs and ARE
    prescribed on a ≥75-min evening; YMCA still dips (still not prescribed there).
    Render smoke 245/245; all 7 case-study scenarios byte-identical to HEAD.
  - **Generator follow-up, same day (Sam: "yes")**: EX `tricep_dips` AND
    `dip_bar_leg_lifts` are now `eq:['dip_bars']` too — both were
    `['bodyweight']`, so the generator could program them at any gym. Two
    knock-ons handled: `dip_bars` is a HOST, not resistance, so it is added to
    the bodyweight/medball exclusion in BOTH warm-up tests (`flagFirstWorkingSet`'s
    `scalable` and `renderWorkout`'s `pctScalable`) — otherwise dips would
    suddenly get a 50/75/90% ramp. `loadClass` needed nothing (not in
    `RESISTANCE`, so still 'bw'). The triceps slot's loss of its only compound
    is absorbed by pickEx's existing tier 2.5 (`isoRelax`).
    **The case-study harness CANNOT see this** — every scenario trains at the
    YMCA, which has bars, so its byte-identical result proves nothing here.
    Measured with a separate daily-replan sim, lunches at the YMCA, evenings at
    the named gym, 10 weeks vs HEAD: lunch+3-evening is identical (all 10 dips
    land on YMCA lunches); 3-evening swaps 4 dips → 4 Rope Pushdowns (apartment)
    / 4 DB Overhead Extensions (Westminster), with **every muscle's set total
    identical**. Custom Session now warns "Needs dip bars" at the apartment
    (`customExWarnings` now prints tokens with spaces instead of underscores).
- **`DAILY MAX` — mandatory hybrid daily-max rule (2026-10-14, `applyDailyMax` /
  `dailyMaxMode` / `dailyMaxHTML`)** — Sam brought in a study (7 lifters maxed
  bench daily for 34 days, then 5 × 85–90%; avg +41 lb, peak by day 28–34, 3 of 7
  got shoulder/triceps pain) and asked for it as a **mandatory default baked into
  the workout object, not an opt-in card**. Bench is banned, so it is a hybrid:
  - **Legs when recovered**: the heavy 1–5 `strength` slot (which dayTemplate only
    creates when the 72h window allows) becomes a `heavy_trap_bar` max, falling
    back to `heavy_box_squat`, then the slot's own pick. One lift every time, on
    purpose: repetition of ONE lift is the study's mechanism.
  - **DB floor press otherwise**, replacing the chest compound, else the last lift
    that is not core/back/legs. **Gated on chest's own 48h lockout.** The first cut
    pressed every non-leg session and measured **40 chest-lockout violations and
    25.6 chest sets/wk** (band max 20) on the full schedule, with back 4 → 1. With
    the gate and the no-back/legs rule: chest 4 → 13.6 (in band), back 3.7, 0
    violations, strength mandate 10/10. So "every session leads with a max" means
    every session where legs OR chest is recovered.
  - **4 on / 1 off**, anchored to `DAILY_MAX_ANCHOR` (a fixed Monday, so no synced
    state). **Lunch max+3, evening max+5.** Ledgers charge `DAILY_MAX_EXTRA_MINS`
    (lunch 2 / evening 12, derived inline); a 60-min evening is now prep + the max +
    finisher and usually ONE other lift. The training-block thin-schedule test
    zeroes that charge so it still tests the warning logic itself.
  - **"Shoulder hurt"** on the floor-press card writes `S.dmShoulderLog[date]` and
    pulls the press side for `DAILY_MAX_PAIN_DAYS`; legs continue. Synced at all six
    `noBarLog` sites (state init, save, load, both cloud merges, cloud write).
  - The mode is appended to `tmpl.tk` so a deload or a pain tap rebuilds the day
    instead of taking the preserve path. Tagged `strength` (no pairing, no back-off);
    `flagFirstWorkingSet` ranks `dailyMax` first and gives it the warm-up ramp.
  - Accepted costs on thin schedules (lunch-only, 3-evening): back ~1.3 → 0.3
    sets/wk (one session in ten weeks), lunch core 6.2 → 4.6 from the 2-min charge.
    Those profiles were already under-band everywhere.
- **Left groin + dynamic warm-ups (2026-10-16)** — Sam: *"Low Cossack squats pull hard on my left groin. Warmups should be more dynamic than static."* `cossack_squat` and `kb_weight_shift` (the same deep lateral shift) are on `avoidExercises` (default cfg + `load()` migration); `Low Cossack Squat` and `Kettlebell Weight Shift` are out of the prep pools. The ROTATING prep pools (HIP/SHOULDER/LOWER/UPPER) are now movement only: held stretches went (Knee-to-Chest x2, Kneeling Diamond Sit, Z-Sit, Behind-the-Back, Overhead Reach, Glute Bridge Hold, Horse Stance — all but the last two still live in `COOLDOWN_POOL`, which is where static work belongs) and three were converted (90/90 Switches, Half-Kneeling Hip Flexor Rocks, Wall Slides). Deliberately left as holds: the PT blocks (IT band, decompression — physio's prescription), Dead Hang (decompression before pulling), Copenhagen short side plank (isometric adductor LOADING, not a stretch). Don't add new held stretches to the prep pools — put them in the cool-down. Case study byte-identical; render smoke passes.
- **Exact dumbbell racks reach the warm-up and back-off too (2026-10-16)** — Sam: *"if I'm working out at mom and dads house remember the weight that are available."* `moms_and_dads.dumbbellWeights` (5/10/15/25/35) already snapped the WORKING weight, but the 50/75/90% warm-up ramp, the back-off set and `updateWarmup`'s live recalculation used plain `r5`, so a 35 lb lift asked for a 30 lb warm-up that isn't there. All now go through `roundToAvailable` (rounding DOWN) for dumbbell lifts at a preset with a rack. Verified: 35 lb floor press at Mom and Dad's shows only 15/25/35.
- **`ARNOLD_CORE` — always on, same-muscle only (2026-11-19, `applyArnold`)** — Sam asked for
  Arnold's compound base with a 15-12-10-8-6 pyramid. Mapped to what the shoulder rules allow:
  `bb_row`, `flat_db_press`, `tricep_dips` (bench/ohp are on avoidExercises; floor_press is the
  Daily Max press; squat already rotates through the strength slot; no barbell curl in EX).
  Runs after `applyDailyMax`, ranks right after it in `flagFirstWorkingSet`, keeps its 5 sets at lunch.
  It only CONVERTS a same-muscle lift already in the session; never displaces another muscle,
  a Foundation lift, or a strength/hinge/hamstring/rear_delt lift (`ARNOLD_PROTECT_TAGS`).
  **Measured, 10 wks:** the every-session version (`ARNOLD_SAME_MUSCLE_ONLY=false`) landed 44/80
  pyramids but took weighted pull-ups 10→1 wk, pistols 6→0, shoulders and biceps to 0 sets, via
  recovery/MRV crowd-out even with the protections. Sam chose same-muscle: 13/80 pyramids
  (full schedule), Foundation/mandates unchanged, 0 lockout violations. Lunch-only gets ~2 in 10 wks.
  Stamping it through the Foundation queue was tried first: row/press 2 of 10 weeks.
  **Revised same day (Sam: "make the DB press land more often than dips", "that cable row i
  added yesterday"):** order is now `flat_db_press` (weight 2, may also take a triceps slot) →
  `cs_cable_row` → `bb_row` (`fallbackFor` the cable row, i.e. only at gyms with no stack) →
  `tricep_dips`. The press is still blocked most days by chest's 48h lockout after the Daily Max
  floor press, and that lockout is NOT relaxed, so the only lever was holding dips back: a dip
  pyramid only once the press has out-landed dips that week. Measured, full schedule 10 wks:
  pyramids 13 → 5 (press 3, dips 1, row 1); lunch-only press 2 / dips 1; 0 lockout violations.
  Sam accepted the lower total ("dips and press is fine for now").
- `SETUP` map + `setupFor`/`SETUP_ROW` (near `HANDLES`): "what do I do this ON"
  notes (bar height, rig). Separate from `HANDLES` because the Attachment row is
  gated on the gym having `cables` — a rack note in `HANDLES` would be hidden at
  Westminster and Mom and Dad's, neither of which has a stack.
- **Pre-lift prep** (`prepPlan` + the pools, 2026-08-05): everything between
  opening a workout and the first working set. Moved OUT of the workout render
  fn to module scope so `lunchBudget` can charge for it. `COOLDOWN_POOL` is
  still inline in the renderer (post-session, nothing budgets against it).
  - **Prep is a BUDGET, not a list.** Blocks are filled round-robin — every block
    gets its first item before any gets a second, so none can be starved — until
    `PREP_BUDGET_MINS` (lunch 6 / evening 15 since 2026-11-02) runs out. `prepPlan` guarantees it
    never exceeds the cap, which is what makes the figure safe for `lunchBudget`
    to reserve without knowing which rotation lands today.
  - **Item durations are PARSED from the description** (`prepItemSecs`): every
    entry already states its own dose ("30 sec/side", "8 reps/side", "15
    swings"), so a new pool entry prices itself. `/side` doubles; "total" (as in
    cobra's "2 min total") suppresses that. `LUNCH_LEDGER.spineMins` is derived
    the same way instead of being a restated constant — both fixed doses are
    **getters** on LUNCH_LEDGER because the pools are declared later in the file
    and a plain property would hit the TDZ at module-eval time.
  - **Leg days differ from desk days.** Every pool entry carries a focus tag
    `f:['hamstring'|'achilles'|'adductor'|'hip'|'spine'|'glute'|'shoulder']`,
    and that tag is the whole mechanism: a leg day gets a `Leg Prep` block
    filtered to the first three, a non-leg day gets hip/spine only (Sam's rule —
    he arrives straight from a desk). **An untagged entry would be invisible to
    both filters** — the same silent-dead-code trap EX ordering has — so
    `prepFocus()` defaults it into the desk pool rather than dropping it.
    `isLegDay` is read off the built session (`exercises.some(muscle==='legs')`),
    never asked of the generator, so swaps and preserved sessions are covered.
  - **`PT_HIP_POOL`** — thirteen movements Sam's physio named. Its own block, not
    scattered through `HIP_POOL`: a 26-entry pool showing 4 a session surfaces
    any one movement about once a fortnight, which is not a rehab dose, and the
    provenance is worth labelling. NOT in `EX`, following the
    `DAILY_SPINE_MINIMUMS`/plank precedent — `hips` isn't in `dayTemplate`'s
    `MUSCLES` so an EX entry there can never be slot-scheduled anyway.
    `band:true` marks the four needing a mini band. **`Kinky Leg Spreads` is a
    guessed interpretation** (seated spread with the torso hinged forward) —
    flagged to Sam, correct it if the physio meant something else.
  - **`ISO_DYNAMIC_POOL`** (2026-10-20) — five iso-hold → reps combos Sam named
    (heel-elevated wall sit → tib raises, Copenhagen hold → dips, bent-knee calf
    iso → pulses, SL glute bridge iso → bridges, heel-elevated split squat iso →
    split squats). Own leg-day-only block (`isodyn`, 2 evening / 1 lunch), split
    out for the same dilution reason as `PT_HIP_POOL`. `iso:true` makes
    `prepItemSecs` charge the hold AND the reps (otherwise a stated time wins).
    Case study byte-identical to HEAD.
  - **`BOUNCE_ISO_POOL`** (2026-11-02) — Sam: *"add these iso to workout planner
    to help me get bouncy"*. Seven PURE holds (tib raise, RFE split squat, hamstring,
    SL glute bridge, knee drive, Copenhagen, heel-elevated split squat), no reps
    after; own leg-day block `bounceiso`, ONE hold a session. Two traps found by
    the render-smoke sweep: (1) `stretchRot` keeps pool order, so with n=2 the LAST
    entry is only ever the second pick, and the evening budget is full enough that
    second picks never land (Tib Raise Hold: 0 of 14 days). n:1 makes every hold a
    first pick. (2) 45 sec/side split squat holds (100s) never fit at lunch; 30
    sec/side does. render-smoke now prints hold coverage over 14 leg days and names
    any hold that never lands. Case study identical to HEAD.
  - **`MOBILITY_PICKS_POOL`** (2026-11-02) — four moves Sam named (DB thoracic
    rotation + adductor stretch, loaded wall hip airplanes, seated hip pry, froggy
    thread the needle). Block `mobpicks`, every session (leg AND desk day), n:1.
    Placed AFTER bounceiso: moved ahead of it, lunch bounce isos fell to 5/14 leg
    days. Lunch LEG days are already full after round 0, so there the two 46s picks
    never land (render-smoke allows that one case); all four land on lunch desk
    days and every evening. Trimming lunch legprep to 1 does NOT help (only round
    1 shrinks). "8 rocks" was priced at 0 reps by `prepItemSecs`; units must say
    reps/circles/swings/cycles/steps/walks. Cues carry the left-groin, loaded-
    rotation and FAI constraints; "seated hip pry" is a guessed interpretation.
    2026-11-04: +8 Sam picks at 30 sec each (lymphatic hops, body waves, full
    twists, straddle, yogi squat, trunk twists, deep squat reaches, down/up dogs).
    Pool now 12, still n:1: evening deals all 12 in 14 days; lunch rarely reaches it.
  - **`SPRINT_HIP_POOL` + evening prep cap 12 → 15 (2026-11-02)** — Sam: "more hip
    moves to help my sprint speed", six named moves, leg-day block `sprinthips`,
    n:1. Before adding it, render-smoke's new `dealt/14d` line showed the day's
    earlier blocks (bounceiso, mobpicks) had cut PT Hip items on evening leg days
    14 → 5 and Achy Shoulder 12 → 2 per fortnight. Asked Sam; he chose a longer
    evening over ranking PT first. At 15: PT 15, shoulder 13, all six sprint moves
    every leg evening. Lunch (still 6) puts `pthip` AHEAD of `mobpicks` (lunch desk
    PT had fallen 15 → 5; now 14, mobility 5/14 lunch desk days). Case study:
    volume unchanged in 6 of 7 scenarios, S3 core 0.7 → 0.3 sets/wk. **Read the
    `dealt/14d` line before and after any prep block change; it is zero-sum.**
- **Core adds (2026-11-02)** — `sit_press_up` (flexion, dumbbells, seated overhead
  per the `seated_db_press` precedent) right under `boat_pose`; `crossover_situp`
  and `ground_and_pound` lead the `rotation` block. ground_and_pound took 0 picks
  in the flexion block (only the first two ever land), so it moved to rotation
  with cross punches. 10-wk counts: crossover 3–5, ground_and_pound 2–3,
  sit_press_up 1–2 (dumbbell scenarios). Displaced to swap-only: russian_twist,
  bicycle_crunch, crunches.
  - `DESK_REVERSAL` (chin tucks + pelvic tilts) and `HIP_DECOMPRESSION` are
    FIXED blocks — never rotated, never budget-trimmed. Desk reversal now shows
    at lunch too; it used to be evening-only, which had it backwards.
- **`MCGILL_BIG3` — REMOVED 2026-09-06** (Sam: "remove the mcgill big 3
  entirely"). Was McGill's modified curl-up / side bridge / bird dog, the
  STABILITY half alongside `DAILY_SPINE_MINIMUMS`'s mobility/decompression side.
  Fully deleted rather than hidden behind a flag — the array, `mcgillHTML()`,
  the `S.mcgill` timer draft and its cloud-sync fields, `mcgillMins()` /
  `mcgillDefaultMins()` / `mcgillLogs()` / `mcgillDraft()` / `mcgillDoneToday()`,
  the `sessionPlan`/`eveningLifts`/`lunchBudget` line items and its slot in
  `SHED_ORDER`, the in-workout timer buttons and the `mcgill-start`/`mcgill-done`
  action handlers. Historical log entries (`mcgill:true`) are left alone, same as
  every other retired-feature precedent in this file (`cfg.bodyScore`, etc.) —
  they're just old records now, nothing reads the flag going forward.
  **Never scheduled by the generator**, so removing it touched no scheduling
  logic at all — the full case-study harness against a fresh HEAD baseline came
  back with all 7 scenarios identical. The Pyramid's 400-sit-up cue, which used
  to note it "sits oddly next to the Big 3 you now do daily," had that clause
  removed since it's no longer true; the cue's core warning (McGill argues
  against loaded flexion for a symptomatic back) stands on its own regardless of
  whether the Big 3 is actually being done.
  Verified: syntax gate, `--smoke`, the case-study harness, and a 36-assertion
  render sweep (dashboard, rest-card, full `v-mrv`/`v-program`/`v-plan` routes,
  `sessionPlan`, `lunchBudgetHTML`, and a real `startWorkout` run through to the
  cool-down block) confirming no route mentions McGill and the cool-down /
  spine-minimums blocks still render correctly with it gone.
- `hip_airplane` (2026-08-03, asked for by name): in `EX` as a `hips`/`mobility`
  entry beside `hip_cars`, and in the rotating pre-lift `HIP_POOL` which is what
  actually delivers hip work (`hips` is NOT one of `dayTemplate`'s `MUSCLES`, so
  hips entries are never slot-scheduled — which is also why adding one carries no
  EX-ordering risk). **Why this doesn't violate the hip rule:** the constraint is
  no *loaded* end-range rotation (why `woodchop` is on `avoidExercises`). This is
  bodyweight and the range is SELF-SELECTED — you only rotate as far as you can
  control and return from, which stops short of the passive end range where a cam
  impinges. `hip_cars` is already in the pool on exactly that reasoning and
  `hip_90_90` deliberately trains internal rotation because impingement restricts
  it. Cued external-rotation-first and further, because IR *in flexion* is the FAI
  provocation position and the hinge already supplies the flexion. Deliberately
  NOT flagged `hipRisk` — that flag would hide it entirely under `hipCaution`,
  which is on; the pinch cue and the self-limited range are the safety mechanism,
  the same way `tricep_dips` relies on its depth cap.
- `DAILY_SPINE_MINIMUMS` (global, near `recoveryHTML`): four FIXED daily poses
  (child's pose knees-wide 60s / cobra 2min / plank 60s / down dog 60s) shown
  every day — rest card, today card, and evening cool-down (with hold timers).
  Dashboard version omits hold buttons (`startRest` needs `S.active`).
- `FOUNDATION_FIVE` (2026-07-28): weighted pull-ups / push-ups / single-leg
  squat / bear crawl / plank get a WEEKLY COVERAGE GUARANTEE instead of
  competing for slots on merit. `dayTemplate` stamps at most ONE uncovered
  movement per session as `slot.foundationId`; pickEx's first tier returns that
  exact movement, bypassing type/tag/legAutoOK and the MRV/frequency caps but
  NOT the safety gates (equipment, avoid list, hip/knee caution, lunch sweat).
  The plank is `daily:true` — already covered by `DAILY_SPINE_MINIMUMS`, never
  slot-scheduled. Three non-obvious invariants, all found by simulation:
  1. Coverage is seeded from LOGS ONLY (`foundationCoveredThisWeek`), never
     extended by planned sessions. Every day re-plans the week, so a stamp on a
     future session usually evaporates before that day arrives — marking
     planned sessions as covered spent the stamp on templates that were then
     discarded, and push-ups landed 0 weeks of 6.
  2. The stamp is part of `tk`. Without it a stamped day matches the previous
     plan and takes the preserve-don't-rebuild path, so coverage can never land.
  3. `slot.tag==='strength'` is NEVER overridden (heavy-leg guarantee wins).
     `hinge`/`hamstring` are protected Mon–Tue only; from Wed on the late-week
     escape valve lets an uncovered movement take them, else a leg slot ALWAYS
     carries a mandate tag and pistol squats land 0 weeks of 6.
  Coverage measured over 6 simulated weeks: 4/4 movements every week on a
  lunch+evening schedule; 3/4 lunch-only (bear crawl is `highSweat`, so it is
  structurally unplaceable in a no-shower lunch; the card that used to say so
  was removed 2026-08-03).
- `PULLUP_CENTURY` (2026-07-28): 100 pull-ups/session, any number of sets, on
  `centuryDows()` (up to 3 available training days, ≥48h apart, derived from
  AVAILABILITY not the program — `dayTemplate` reads it, so program-derived
  would be circular). **A YMCA lunch IS eligible** (2026-08-03) — it just costs
  time, so the cost is charged rather than ignored: `S.century.startedAt` is
  stamped on the FIRST set (not at render — the card sits on the dashboard all
  day), the finish handler writes MEASURED `timedMins` to the log, and
  `centuryMins()` returns the median of the last 5 timed sessions (default 20).
  `buildSession` then cuts a century lunch's exercise limit to
  `floor((40 − centuryMins)/10)`, ~2 lifts at the default. The rate is 10
  min/exercise, not the 40÷3 ≈ 13 the whole box implies, because the century
  absorbs the warm-up. `timedMins` is stored SEPARATELY from `duration` so the
  old set-count estimate can never feed back into scheduling as if it were a
  measurement. Target is fixed; the SET COUNT is the progress metric.
  **Timing (2026-08-05, "I forgot to stop my century today")**: `timedMins` is
  measured first set → **LAST SET** (`draft.touchedAt`), never to the Log tap.
  The card sits on the dashboard all day, so the gap before you remember to tap
  is unbounded and was being recorded as though he'd been on the bar for it —
  and that number is the median that reserves lunch minutes, so one bad reading
  visibly costs a day's lifting. This also makes the interactive path agree with
  `flushStaleCentury`, which already measured to `touchedAt`. The log is stamped
  at the last set for the same reason. On top: a `CENTURY_MAX_BUDGET_MINS`
  plausibility prompt (the guard `finishWorkout` has always had and the century
  never did) for a gap BETWEEN sets, which `touchedAt` can't catch; and the time
  is EDITABLE afterwards from the Done card (`centuryTimeEditHTML`) and from Edit
  Workout, where `syncLogEditInputs` keeps `timedMins` in step with the edited
  duration — otherwise a fix would look right in History and change nothing about
  the schedule. **`save-log-edit` also calls `replanCurrentWeek()` now**, which it
  never did (it only recalculated `lastWeights`): editing history changes the same
  inputs finishing a session does — recovery debt, weekly MRV, and via
  `centuryMins` the lunch time-box — so the program was left running on the old
  numbers until some unrelated event triggered a replan. That is general, not
  century-specific; any log edit was affected. **Blank/0 means "untimed", which is a real answer**: `centuryMins`
  filters on `timedMins>0`, so an unknown session is skipped rather than
  poisoning the median with a guess. That is the whole reason `timedMins` is
  separate from `duration`. `centuryDefaultMins()` is now capped at
  `CENTURY_MAX_BUDGET_MINS` too — at a low `best` the derived plan reached 47 min
  and drove the lunch ledger negative.
  **Which session pays for it (2026-08-17, `centuryHostSession` /
  `centuryChargeFor`)** — Sam: *"century should only effect exercises in one
  session because i am not doing it for both just one that day you know."* The
  **two ledgers each billed it independently** — `lunchBudget` charged every
  century dow AND `eveningLifts` charged every century dow — so on a
  lunch+evening day the same hundred pull-ups was paid for twice: the lunch
  dropped to one lift *and* the evening lost an exercise, for one session's work.
  Now `centuryChargeFor` is the single place that answers "does THIS session pay",
  and `centuryHostSession` picks the one host: the evening by default on a
  both-sessions day (`S.cfg.centuryWhen` flips it; Plan-screen toggle, rendered
  only when such a day exists), otherwise whichever session exists. The evening
  is chosen by default because it's the side with slack — it loses one slot off a
  4–5 template, where the lunch's hard 40 minutes lose half the session.
  Measured (6 wks vs `origin/main`): on lunch+3-evening the **horizontal mandate
  goes 20% → 60% of weeks**, shoulders 0% → 40% in band, biceps +2 and core +1,
  with legs/back/hinge/strength/hamstring unchanged. Lunch-only and 3-evening are
  byte-identical (no evening to move it to / no lunch to charge).
  **`exLimitFor(mins)`** replaces both the inline tier loop in `eveningLifts` and
  `EX_LIMIT[mins]||5`. Note the floor: it starts at **0**, not at the lowest
  tier's value — below the smallest tier no tier has been afforded, so the answer
  is one lift, not two. Seeding it with `EX_LIMIT[30]` handed 2 lifts to an
  evening with 14 minutes left after a century and a finisher, which showed up in
  the sim as +3 core sets a week on the efficiency profile.
  **Saying it's already done (2026-08-17, `century-already-done`)** — Sam: *"how
  can I say I have already done the century, don't include it in the schedule."*
  There was no way to; the only path to a logged century was tapping it out set by
  set. One button now logs a full hundred with three flags, each stopping a
  specific lie entering the numbers:
  - **`offSession:true`** — those minutes did not come out of a session this app
    budgets (done before work, at another gym), so `centuryBudgetToday()` reserves
    **0** and today's lunch keeps its full lift count. This flag is the ONLY thing
    that can zero the reservation, and it has to be an explicit statement from him
    because the app genuinely cannot tell 100 reps at 8am (minutes really free)
    from 100 reps at 12:05 (minutes that came out of the lunch it would then hand
    two extra lifts to). Any other logged century is still charged what it
    measured.
  - **`estimated:true`** — the rep TOTAL is known, the set breakdown isn't, so it
    stores an even split at the prescribed set size. `centuryStats()` excludes
    estimated logs from `best`, which matters more than it looks: an even split of
    100 would otherwise register as a monstrous unbroken set, and `best` sizes
    `centurySetPlan`'s set size AND `pyramidPeak` — one fake would prescribe sets
    of 50 and a peak-10 ladder off a number he never hit.
  - **`timedMins:0`** — "don't know how long", which `centuryMins()` already skips
    rather than averaging.
  MRV is unaffected and correct: 100 reps is 100 reps wherever they happened. The
  handler calls `replanCurrentWeek()`, since both the week's back budget and
  today's time box just moved.
  **Scaling an incomplete century (2026-08-17, `centuryMins` rewrite)** — Sam:
  *"scaling timing for incomplete centuries for scheduling purposes."* Every timed
  session now feeds the median with partials scaled pro-rata to a full-century
  equivalent FIRST, instead of partials being discarded the moment one completed
  session exists — and a partial is the common case on exactly the days the budget
  matters. Two guards, both conservative: `CENTURY_PARTIAL_MIN_REPS`(=30) below
  which an extrapolation is noise, and a scaled partial can never come in under
  `centuryDefaultMins()` (pro-rata systematically UNDERSTATES — the reps he got
  through are the fast early ones). The median is now a TRUE median (`median()`);
  `arr[floor(n/2)]` took the upper of two middle values, which was a small bias on
  a completed-only pool and a real one once bad-day extrapolations join it.
  `centuryBudgetToday()` additionally scales the reservation by reps ALREADY
  BANKED today — but a century already LOGGED today is charged its measured
  `timedMins`, **deliberately not zero**: the app can't tell 100 reps at 8am
  (whose minutes really are free) from 100 reps at 12:05 (whose minutes came out
  of the lunch it's about to hand two extra lifts to).
  **MRV pricing (revised 2026-08-05, `CENTURY_MRV_SETS` 3 → 5, priced by REPS
  via `centuryMrvSets`)** — see the Fourth pass section below for the measured
  effect and the two scheduler changes that had to land with it. A PARTIAL
  century now bills its share rather than the full flat rate; the card
  explicitly offers "log N reps & stop here", so billing 26 reps as 100 would
  suppress the rest of the week's back work on the strength of work that never
  happened. `pyramidMrvSets` derives its rate from `CENTURY_MRV_SETS`, so
  changing it re-prices the ladder by the same factor — that identity (the same
  100 pull-ups cost the same either way) is deliberate, not a side effect.
  **Progression (2026-08-05, Sam asked whether set 1 should be to failure)**:
  no. Reps stay CONSTANT within a session — a set count that falls away means
  set 1 was too close to failure — and progression comes from a SCHEDULED test:
  every `CENTURY_TEST_EVERY`(=4)th century opens with one true max set, and that
  is the only near-failure set in the protocol. Without it nothing ever moved
  `best`, which the whole prescription is sized from — self-scaling with no
  input isn't self-scaling. `centuryStats().best` is a ROLLING window
  (`CENTURY_BEST_WINDOW`=8) so the prescription tracks form in both directions;
  `bestEver` is kept for the trend line only.
  Tally lives in `S.century`, cloud-synced via its OWN merge (`mergeCentury` on
  the shared `mergeStampedDraft`, 2026-08-03) rather than `SINGLETON_FIELDS`: the draft carries a `touchedAt`
  stamp bumped by the add-set/undo-set handlers only, and the newer-touched
  draft wins whole. `SINGLETON_FIELDS`' per-field stamps move on any `save()`
  (every completed set of squats saves), which is far too coarse, and
  `unionById` can't help because the sets are anonymous rep counts. **Do not
  "simplify" this to longest-draft-wins** — tried, and it breaks undo on a
  SINGLE device: tap a set, undo the typo 90s later, and `saveToCloud`'s
  read-merge (60s throttle, so it re-reads) restores the set from the cloud
  before the undo is ever written. A rule that can't express deletion cannot
  merge a list with an undo button. Two guards on top of the stamp: `startedAt`
  takes the EARLIEST of the two copies (the first set may have been tapped on
  the other phone, and `centuryMins()` measures the whole session), and a
  century already logged today kills the draft on both sides — otherwise
  finishing on phone A (which nulls `S.century`) leaves phone B's draft as the
  only stamped copy and RESURRECTS the session just logged. Both call sites run
  AFTER the log union, since that guard reads `S.logs`. Logged as `isCardio:true` + `century:true` — the same
  "invisible to session bookkeeping" flag the VO2 log uses, so it never marks a
  day completed, never locks that day's lifting template to itself, and never
  eats a lifting slot — but its `exercises` array IS populated, so it counts
  toward weekly MRV **at half weight** in `getWeeklySetVolumes` AND
  `getMRVBreakdown` (submaximal sets don't cost what hard sets cost; at face
  value 100 reps ate the whole week's back MRV and crowded out the mandated
  row/rear-delt work). Weighted pull-ups avoid Century days before Wed.
  **Undo (2026-08-31)** — Sam: *"I need an undo button for logging century."*
  The Done card had `centuryTimeEditHTML` to fix the minutes but no way to undo
  the log itself. Deliberately does NOT reconstruct the draft from the log and
  reopen the tap-in-sets card — that would need to fabricate a `startedAt` (the
  log stores `timedMins`, not the clock times that produced it) and treats an
  `estimated:true` "already did it" log identically to a real one when it has
  no real per-set breakdown to restore. Routes into the EXISTING soft-delete
  pipeline instead (`delete-log` → confirm modal → tombstone → 8s undo banner
  → `restore-log`), the same one History already uses for every other log
  type — cross-device-sync-safe by construction (`deletedSessions` tombstoning
  is exactly what stops a delete on one phone from being silently resurrected
  by a not-yet-synced second phone), and already has its own working undo.
  **Found and fixed on the way**: `renderDeleteModal`'s set-breakdown preview
  resolved exercise definitions with a raw `EX.find`, which misses everything
  `exFull`/`exById` exist to cover — `pullup_century` has no `EX` entry of its
  own (`EX_ID_ALIASES` maps it to `pullups`), so every century set previewed as
  "0 lb × N" instead of "N reps," and a custom exercise's own logged workout
  would have shown the identical wrong "0 lb" line. Never reachable before —
  no century-card button routed into this modal — so latent until now, same
  "silent until the path becomes reachable" trap as the custom-picker bugs.
  **Pacing card showing ~56 min (2026-08-31, `centuryPacingFor` /
  `CENTURY_SET_SAFETY_MARGIN`)** — Sam: *"right now it says approx 56 min for
  a century that is not right."* `CENTURY_SET_OVERHEAD_SECS=85` (per-set cost
  of getting back to the bar, chalking, waiting your turn) was calibrated
  against Sam's real ~10-set pace and correctly modelled his measured ~30 min
  there — but the SET-SIZING rule (half of `best`) was never checked against
  what happens when `best` is smaller. At `best`≈9–10, halving gives sets of
  5, which needs 20 sets to reach 100 — and 20 sets × 85s of overhead ALONE is
  28 minutes before a single rep or rest second is counted. `centuryDefaultMins`
  already capped the BUDGET this feeds at `CENTURY_MAX_BUDGET_MINS`(40), but
  nothing capped the Pacing block's own advice text, so the card said "sets of
  5, rest 75s" right next to a number those sets/rest don't actually add up to
  once something else (this budget cap) has silently clipped it. Simply
  capping the DISPLAYED number the way `centuryDefaultMins` does would have
  left that same self-contradiction, just at a different number — 20 sets of 5
  genuinely takes ~57 minutes if you follow the prescription printed next to
  the number.
  - **The fix grows the SET SIZE, not just clips the total** — fewer, bigger
    sets cost less cumulative overhead, and `centuryPacingFor(setSize,test,best)`
    lets `centurySetPlan` re-price a candidate size before committing to it.
    Bounded by `CENTURY_SET_SAFETY_MARGIN`(=2) — the numeric form of "every set
    2+ reps clear of failure" the whole protocol runs on, same figure
    `PYRAMID_PEAK_HEADROOM` uses for the identical rule on the Pyramid's top
    rung — so growth can never edge toward the near-failure territory the
    *scheduled test set* is reserved for.
  - **When even the safety ceiling can't fit the budget, the plan says so
    honestly rather than lying smaller.** At `best`=4–6 the ceiling and the
    starting size are the same number — there is no room to grow at all — and
    the card still shows ~70–94 min. That is correct, not a residual bug: a
    genuinely low best means a full century genuinely takes that long, and the
    honest answer is what tells him to work the number up, not a comforting
    one that contradicts its own sets/rest instructions.
  - Measured, `best`=9 (matching what he reported almost exactly): setSize 5→7,
    sets 20→15, **57 min → 44 min**. `best`=10: setSize 5→8, sets 20→13,
    **57 min → 38 min**. `best`=20 (already fits): unchanged at 30 min.
  - **Byte-identical to baseline on all 7 case-study scenarios**, and correctly
    so: `centuryDefaultMins()` — the number that actually feeds `dayTemplate`'s
    lunch/evening budgeting — was ALREADY capped at 40 before this fix, so for
    any `best` where the new pacing still lands ≥40 the budget-relevant number
    is unchanged; the harness's fabricated centuries all carry a measured
    `timedMins`, so after the first one `centuryMins()` reads the measured
    median and never touches `centurySetPlan()` at all. This fix is scoped
    entirely to the advisory Pacing text, which the generator has never read.
- **"No bar today" (2026-08-19, `noBarLog` / `weekDateForDow`)** — Sam: *"let's
  make it so I can say I don't have a pull up bar available today to do the
  century."* Closes a real gap: century ELIGIBILITY had only ever asked "is a
  session available that day", never "does that session have a bar to hang
  from" — none of the equipment presets without `pullup_bar` (`hotel_gym`,
  `bodyweight`) were ever excluded either, so a travel day could already have
  been scheduling 100 pull-ups with nothing to do them on.
  - **Keyed by DATE, not day-of-week or a recurring cfg toggle.** This is a
    one-off statement about today, not a preference — a flag that silently
    reapplied itself the same day next week would be its own bug. Same
    distinction the Century's own `offSession` flag makes for one-off vs.
    recurring. `weekDateForDow(dow)` is the Monday-anchored arithmetic
    `genProgram`'s own local `dateForDow` uses, hoisted to module scope because
    `centuryEligibleDow` needs it outside that closure.
  - **One check, in `centuryEligibleDow`, so every downstream consumer inherits
    it for free** — `centuryDows`, `centuryHostSession`, `centuryChargeFor`,
    `lunchBudget`/`eveningLifts`'s century charge, `sessionPlan`'s century line,
    `centuryOnlyDow`'s dashboard label. No second place had to learn about this.
  - **The greedy fill in `centuryDows` naturally substitutes a different day**
    when today drops out — verified: flagging an actual Tuesday century day (on
    a schedule with Tue/Thu/Sat availability) moved the week's centuries to
    Mon/Thu/Sat rather than just losing one. On a schedule with no substitute
    day available, the week simply runs one century short — no different from
    any other day that fails `centuryEligibleDow`.
  - **A day that silently drops out of the schedule looks like the app forgot,
    not like it heard him** — the same lesson the Fundamentals-card removal note
    already states. So when today would have hosted a century and the flag is
    the ONLY reason it isn't, `centuryHTML` shows a small "🚫 No bar today —
    Century skipped" card with an Undo button, rather than just returning `''`
    the way a day that was never eligible does.
  - The toggle itself (`🚫 No pull-up bar today — skip it`) sits next to the
    existing `century-already-done` link, same visibility rule: only offered
    before he's logged a single set today, since flagging it once sets are
    already banked doesn't mean anything.
  - Both the toggle and the undo call `replanCurrentWeek()` — the same call
    `century-when`'s toggle makes — because excluding or restoring a day changes
    which session hosts the century, the week's back/biceps MRV budget via
    `getCommittedVolumes`, and today's own lift count via `centuryChargeFor`.
  - **The freed time is real, and it has to go somewhere he can actually use.**
    Sam, immediately after: *"but if I skip it it also allows for more time to do
    other exercises."* Correct, and two things had to be true for that to hold:
    1. **The lift count has to rebuild, not be preserved.** `centuryChargeFor`
       drops to 0 the moment the day is ineligible, so `lunchBudget` /
       `eveningLifts` hand back a bigger limit — but `buildSession` PRESERVES any
       day whose `tk` matches the previous plan, and `tk` carried the muscle set,
       the foundation stamp and the hinge rescue and **not the slot count**. It
       happened to rebuild anyway because the muscle set usually shifts with the
       limit, which is luck, not a guarantee. `tk` now carries `+n:<slots>`, for
       exactly the reason the foundation stamp is in there. Measured: 0 of 7
       case-study scenarios changed (it is a no-op on a stable week), and 10 of
       10 flagged century days convert the freed minutes into an extra lift.
       This is GENERAL, not century-specific — every input to the time budget
       (a finisher toggled off, the calf top-up banked, century reps logged
       mid-day shrinking `centuryBudgetToday`) had the same latent gap.
    2. **The freed slot must not be spent on another bar movement.** It was:
       measured over a sweep of flagged days, **3 of 11 programmed
       `weighted_pullups`** on a day he had just said had no bar — the feature
       correctly freeing 30 minutes and then spending them on the one thing he
       cannot do. `equipForDow(equipmentKey,dow)` now drops `pullup_bar` from a
       flagged day's equipment at every site that resolves it: `buildSession`
       (which covers `canPlaceFoundation`, `pickEx` and `pickBackfillEx` in one
       place, since all three take that array), `pickEveningExercises`,
       `pyramidEquip`, the Cindy prescription's bar check, and the in-session
       swap list. 3 → 0 after. The PRESET is deliberately untouched — the
       apartment gym still has a bar tomorrow; this is a property of the day.
    Knock-ons that fall out for free and are correct: the Pyramid's ×1 rung is
    pull-ups, so a flagged day resolves the ladder to four rungs, which the
    existing rule already refuses to PRESCRIBE (only offer); Cindy (5 pull-ups a
    round) stops being prescribed; and the day stops counting as
    conditioning-covered, so a finisher is offered again — which is right, since
    the reason it was suppressed was that 100 pull-ups already WAS the day's
    conditioning.
  - Storage mirrors `pushupLog` exactly (a plain `{date:true}` map, unbounded,
    no pruning — same accepted precedent): wired through both localStorage
    save/load and both cloud-sync merge points, local wins on conflict.
- `PYRAMID_LADDER` (2026-08-03): Tom Holland's Spider-Man ladder, taken as LOGIC
  not as a fixed prescription (Sam: "I don't have to do this exact workout every
  Monday, it just clearly works"). Climb rungs 1→peak then back down, each
  movement carrying a multiplier. The arithmetic is the whole reason it's a
  feature: up-and-back sums to **peak² reps per unit of multiplier**, so the
  session is (Σ mult) × peak² — at peak 10 with 1/2/3/4/5 that's exactly the
  original 100/200/300/400/500 = 1,500 reps. **ONE number sets the entire dose**,
  which is what makes it obey the self-scaling rule: `pyramidPeak()` is the
  MINIMUM of a strength ceiling and a capacity ceiling (see the 2026-08-19 entry
  below), so the top rung stays 2 reps clear of failure (the same rule the
  Century runs on) AND stays a ladder he can actually finish. The ladder never
  needs rewriting as he improves. No history at all → peak 6 (540 reps).
  **NEVER SCHEDULED BY THE GENERATOR** — `dayTemplate` knows nothing about it. A
  generated session that could be silently swapped would make the recovery-debt
  bookkeeping a lie, and "every Monday" is what Sam explicitly didn't want.
  It IS prescribed on suitable nights, at PRESENTATION level only —
  `pyramidPrescription()` (2026-08-03, Sam's rule: "if I am not working out at
  YMCA or hotel one day and I have a lot of time the ladder is prescribed"):
  - `PYRAMID_EXCLUDED_GYMS=['ymca','hotel_gym']`, a named list rather than a
    "has a barbell" test because the two exclusions have DIFFERENT reasons. The
    YMCA is the only place the heavy 1–5 barbell mandate can happen, so spending
    that evening on bodyweight reps trades the scarce resource for the abundant
    one. `hotel_gym` has no `pullup_bar`, so the ×1 rung — the movement that SETS
    the peak — can't be done at all.
  - `PYRAMID_PRESCRIBE_MINS` is DERIVED as the first rung above the standard
    60-min evening on the `EX_LIMIT` scale (→75), not an invented constant, so it
    still means "more than a normal evening" if that scale ever changes.
  - The evening must also cover `plan.mins + LUNCH_LEDGER.spineMins`. This does
    real work: once a few MEASURED sessions push `pyramidPlan().mins` past ~70,
    a 75-min evening stops qualifying. Prescribing a session that doesn't fit is
    the exact failure the lunch ledger exists to prevent.
  - A ladder missing any rung is offered but never PRESCRIBED — which is why the
    bar-less `bodyweight` (field) preset doesn't get the star even though it
    isn't on the excluded list.
  - Presentation level means: the card renders expanded with a "Tonight's
    session" banner and its reasoning, the evening block gets a note at the
    button he'd otherwise tap, and the planned lifting session stays fully
    available as the alternative. The engine books whichever one gets logged, so
    nothing is projected that might not happen.
  Non-obvious decisions:
  - **Movements live in `PYRAMID_LADDER`, deliberately NOT in `EX`.** EX ORDER IS
    LOAD-BEARING — adding a plain push-up to the chest compound block would
    displace `floor_press`, which must LEAD there for the left shoulder. Keeping
    them out also means the generator can never program them. They carry `type`
    so `exFull` passes them through and `SECONDARY_CREDIT_RULES` still fires
    (100 pull-ups' worth of biceps credit is exactly that table's motivating
    case). `options` is a preference list resolved per-day against equipment +
    `userAvoids` + hip/shoulder caution, so a bar-less day drops the pull rung
    instead of prescribing something undoable, and blacklisting `situps` swaps
    that rung out with no code change.
  - **MRV is priced by REPS, not sets** (`pyramidMrvSets`). A set count would
    bill 19 rungs × 5 movements = 95 sets — the century bug an order of magnitude
    worse. The rate is derived from the ONE anchor already in the file: a Century
    is 100 pull-up reps for `CENTURY_MRV_SETS`, i.e. ~33 reps per recoverable set
    for a movement whose range centres on 6, scaled by the target movement's own
    range. Falls out of it as a check: the ×1 rung at peak 10 prices at exactly
    `CENTURY_MRV_SETS` — **the same 100 pull-ups cost the same whether they
    arrive as a Century or as a ladder**. Measured at peak 10: back 3 / triceps
    3.1 / chest 2.9 / core 4.5 / legs 3, plus secondary credit.
  - **Logged as a REAL session (no `isCardio`)** — the opposite of the Century.
    1,500 reps across five movements IS the day's training, so it marks the day
    completed, feeds recovery, and locks the template. The Century is invisible
    to session bookkeeping precisely because it rides ALONGSIDE a session.
  - A peak-10 ladder is 100 pull-ups, so `centuryHTML` defers to it
    (`pyramidCoversCentury`) rather than asking for a second hundred. A shorter
    ladder does not, and the Century card still appears.
  - Never a lunch: high-sweat and (at any peak worth doing) far past 40 min, so
    it fails both lunch constraints. The card says so in words on a lunch-only
    day rather than vanishing.
  - **The 400-sit-up rung is the one part flagged to Sam as questionable** —
    high-rep loaded lumbar flexion against a stated lower-back history. Left in
    (it's the prescription, it's not on his avoid list, and the core cycle
    already includes `flexion`), with the concern written into the movement's cue
    and a documented swap path via the avoid list.
  - Draft state `S.pyramid` = `{date,rung,startedAt,touchedAt}` — `rung` counts
    COMPLETED rungs, matching how the session is actually run. Cloud-synced by
    the shared `mergeStampedDraft` (see the Century's note on why
    `SINGLETON_FIELDS` and `unionById` both fail for session drafts).
- **Pyramid timing + a peak that scales to what he can FINISH (2026-08-19)** —
  Sam: *"I only made my way up the pyramid on Saturday and it took me longer than
  it said it would take to go up and down. Fix the timing estimate of that and
  scale the rung based on my current fitness level."* Both halves were real, and
  a third bug fell out on the way.
  - **The estimate was out by at least 1.8×, and the cause was structural, not a
    fudge factor.** `PYRAMID_SECS_PER_REP=1.5` plus `PYRAMID_REST_SECS` charged
    once per rung boundary. But **a rung is not one movement, it is FIVE** — bar,
    dip station, floor, floor, floor — so an 11-rung ladder has **44 changeovers
    INSIDE rungs that were charged nothing**, against the 10 boundaries that were
    charged. At peak 10 it is 76 uncounted against 18. On the small rungs (rung 1
    is one pull-up and five squats) the changeover IS the rung. Second error:
    one flat rate for five movements — a dead-hang pull-up is not an air squat.
    Now `pyramidModelSecs(blocks,rungs)` = Σ(reps × per-movement `secsPerRep`) +
    `rungs × (moves−1) × PYRAMID_CHANGEOVER_SECS`(=20) + `(rungs−1) × 45`.
    Deliberately NOT `TRANSITION_BUFFER_SECS`(45): that prices whole session
    BLOCKS moving between rooms and kit, not a step from the floor to the bar
    you are standing under.
    Measured: peak 6 goes **21 → 41 min**, and the climb alone — what he actually
    did — prices at **23 min**, which is what he reported beating. peak 10 (the
    original 1,500-rep prescription) is **51 → 91 min**, so the old
    `PYRAMID_MAX_PEAK` comment claiming it "stops fitting an hour" was arithmetic
    that never held.
  - **Partials now calibrate the estimate, and this is done BETTER than the
    Century manages.** The old `pyramidPlan` medianed COMPLETED sessions only,
    arguing a stopped session "says nothing about how long the whole thing
    takes" — the exact reasoning `centuryMins` carried until 2026-08-17, wrong
    the same way. Sam's only pyramid to date is a partial, so the app would have
    quoted him the unmeasured default forever. The Century has to extrapolate a
    partial pro-rata and then floor it (pro-rata understates); this doesn't
    extrapolate **at all** — `pyramidPaceFactor()` prices the portion he ACTUALLY
    did through the same model, compares it to the clock, and keeps the RATIO.
    No guessing about the part that never happened, and because it is a ratio it
    **transfers across peaks**, so a session logged at peak 6 still calibrates a
    peak-4 ladder. Guards mirror the Century's: `PYRAMID_MIN_CALIBRATION_MINS`
    (too small to learn from) and `PYRAMID_PACE_CLAMP` (one bad reading must not
    run away — the Century clamps the ANSWER, this clamps the CORRECTION).
  - **`pyramidPeak()` is now `min(strength, capacity)`.** The Century's best
    unbroken set is the right CEILING — the top rung is one unbroken set of that
    many pull-ups — but it is *only* a ceiling, and says nothing about whether
    15×peak² reps across five movements is completable. Pull-up strength and work
    capacity are different qualities and the ladder demands both.
    `pyramidCapacityPeak()` reads the last logged ladder: **stopped short** → he
    did `units` of peak², so the ladder he'd have finished has peak `√units`;
    **finished** → banked, next one is one rung taller (completing it IS the
    test, exactly as a Century's test set is). The most recent session governs
    rather than a rolling window — pyramids are occasional and responsiveness is
    the whole ask; it oscillates onto his real capacity within a couple of
    sessions. `PYRAMID_MIN_PEAK` **5 → 4** because a floor of 5 would have
    blocked the conclusion his own data points at (21 units → peak 4), and a
    self-scaling rule that cannot reach the answer is not self-scaling.
    His Saturday (peak 6, 6 of 11 rungs) resolves to **peak 4, ~29 min** — a
    ladder he finishes, which then steps back up 4 → 5 → 6 → 7 as he does.
  - **A THIRD bug, found while testing and pre-existing: the Pyramid was never
    prescribed on a weekend.** `pyramidEveSlot()` read `.eve` unconditionally,
    but **Saturday and Sunday store the session FLAT** (`{on,mins,loc,equipment}`
    directly on the day) — the shape `genProgram`'s own slot builder, plus
    `centuryHostSession` and `trainingDayCount`, already key on. So it returned
    `{}` every weekend and `pyramidPrescription` bailed at `if(!eve.on)` — on
    precisely the days "no barbell and plenty of time" describes best, and the
    day he actually ran it. Worse, `pyramidGymKey()` fell through to its
    apartment_gym default regardless of where he was, so the ladder resolved its
    `options` against the WRONG equipment: a bodyweight-only Saturday still got
    the pull-up rung it had no bar for — the exact "prescribing something that
    can't be done" failure that `options` list exists to prevent. Fixed, and
    `pyramidEveMins()` now prefers the slot's own `mins` (what `genProgram`
    builds from) over `getEveningMins()`'s fall-through to the generic
    `S.cfg.mins`, which on a weekend is the only place the length is recorded.
  - Consequence worth knowing, and it is honest rather than a regression: at
    **peak 10 the ladder needs 97 min including spine work, so it is never
    PRESCRIBED** even on a 90-minute evening. It is still offered as a card. The
    full Spider-Man ladder genuinely does not fit an evening; the old estimate
    only said it did because it wasn't counting 76 changeovers.
  - Verified: all 7 case-study scenarios **byte-identical** to baseline — the
    generator has never known about this session (`dayTemplate` knows nothing
    about it), which is exactly what that identity proves.
- **Editing a log had to survive the cloud merge** (2026-08-05, `pickNewerEdit` /
  `stampLogEdit`). `unionById` keeps the CLOUD copy for any id present on both
  sides, which is right for collections that are only appended to and wrong for
  logs, which have an edit screen. Symptom: "the adjust pull up time is not
  saving when i refresh the page" — the localStorage write was fine, and the
  merge put the stale row back over it. Same shape as the `mergeStampedDraft`
  note (a rule that can't express DELETION can't merge a list with an undo
  button; a rule that can't express MODIFICATION can't merge a list with an edit
  button) and the same fix: an `editedAt` stamp, newer wins whole.
  **This was never century-specific** — every field of Edit Workout was affected
  (weights, reps, added/removed exercises, retimed sessions); the century's time
  is just the first edited value that feeds a visible downstream number.
  Two things to know before touching this:
  - **Both unions need the resolver.** `loadFromCloud`'s is the obvious one;
    `saveToCloud`'s read-merge is the one that does the damage, because `save()`
    calls it immediately and the edit is clobbered before it ever leaves the
    device. Fixing only one looks like it works until the 60s read throttle
    lapses.
  - **Any new path that mutates a log in place must call `stampLogEdit`**, or
    the change silently reverts on the next sync. Appending a new log doesn't
    need it (no id collision). Deletion is already covered separately, by
    `filterTombstoned` against `deletedSessions`.
- `SECONDARY_CREDIT_RULES` / `creditVolume` / `exFull` (2026-08-03): a set
  counts toward the muscles it trains INDIRECTLY, at an evidence-derived
  fraction — pulls → biceps 0.5, chest compounds → triceps 0.5 + shoulders
  0.33, seated overhead press → triceps 0.5, dips → chest 0.5. Rules key on
  `muscle`+`type`, never on id lists, which is what correctly excludes
  straight-arm pulldowns, pullovers, flyes, shrugs and face pulls (all
  `isolation`, no elbow/secondary loading). **Read the derivation comment before
  changing a number**: raw EMG %MVIC is deliberately NOT used (it doesn't
  predict hypertrophy — Vigotsky et al. 2018); the fraction is a RATIO of the
  secondary muscle's activation in the compound to its activation in the
  isolation lift for that muscle, then rounded to a coarse bucket because the
  data doesn't support more precision. `creditVolume` is the ONE booking
  function — every `budget.vol` / `volumes` write goes through it, INCLUDING
  the lunch time-box's set refund, which must hand back the secondary credit
  too or phantom biceps volume accumulates. Log entries carry `muscle` but not
  `type`, so callers holding a log must re-hydrate through `exFull` first.
  Measured effect (6 sim weeks, daily replan, lunch+3-evening): biceps 11 → 16,
  triceps 8 → 12–14, legs 15/11/12/12/14 → 18 every week (40% → 100% in band),
  because the generator stops spending slots on curls it no longer thinks are
  needed. It also closed the documented `pistol_squat` gap on efficiency weeks
  (0% → 100%).
- **A century lunch is a DIFFERENT session, not a shorter one** (2026-08-19). Sam,
  looking at the plan: *"on pull up century lunch days, looks like we just have to
  get rid of all exercises and do abbreviated stretching to fit it in 40 min."*
  Correct, and the app was doing something worse than that. `LUNCH_LEDGER.minLifts`
  forced one lift onto every lunch — its comment read "a century day never becomes
  a no-lifting day", written when a century was budgeted at 16–20 min. At the
  MEASURED ~30 that sentence is arithmetically false: the ledger came back with one
  lift, `sessionPlan` then couldn't fit it, and SHED_ORDER dropped **the century** —
  the only thing the day exists for — leaving 21 of 40 minutes unused.
  - **`minLifts` is waived when the lunch hosts the century** (`hostsCentury`), so
    the answer can be ZERO. Prep drops to `PREP_BUDGET_MINS.centuryLunch`(=4) and
    the spine holds come off the box entirely, listed `deferred` with
    `byDesign:true` the way the Big 3 already was. Result: 4 prep + ~30 century +
    2 transitions = 36 of 40, and the century is never shed.
  - **`buildSession` returns null on `limit<=0`.** An empty session object would
    reach the dashboard and `startWorkout` with no exercise 0. `centuryOnlyDow()`
    then labels that day **🎯 Century Day** instead of "Rest Day 😴", so a day the
    app deliberately left unprogrammed doesn't read as one it forgot.
  - **The abbreviated warm-up lives on the century card** (`centuryPrepHTML`),
    because on that kind of day there is no workout screen to put it on. Same pools
    and same budgeting as the pre-lift prep, at the reduced cap and with
    `upperFirst` — blocks are dealt round-robin, so at 4 minutes ORDER decides what
    he actually gets, and 100 pull-ups means the shoulder and upper-back blocks go
    first. Never zero: a cold shoulder under 100 overhead pulls is the one thing
    worth spending scarce minutes on.
  - **`genProgram`'s Pass 2 now keys on whether a lunch session was BUILT**, not on
    lunch availability. A lunch that came back empty leaves the evening as the day's
    PRIMARY session; Pass 3 would have refused it as a "bonus" and the day would
    have lost its lifting entirely. This is what makes `centuryWhen:'lunch'` on a
    lunch+evening day work: lunch = the hundred, evening = the session.
  - **`CENTURY_KEEP_LIFTING_DAYS`(=3) is the second cap on `centuryDows`.** The
    existing rule only guaranteed ONE century-free day, which was enough while a
    century left room for a lift. Once it doesn't, the flat cap of 3 turned a
    five-day lunch week into 300 pull-ups plus **two** lifting sessions (measured:
    50 sessions → 20 over 10 weeks). The protocol's own range is "2–3× a week", so
    the low end is free: spend it and keep three days that lift. Measured after:
    lunch-only goes to 2 centuries (Tue/Thu, his preferred days) + 3 lifting days.
    Days whose host is an EVENING never count against it — those keep their
    lifting, one exercise lighter — so **S2, the full schedule, is byte-identical.**
  - **Asking that question without recursion took two seams.**
    `centuryDows → centuryCrowdsOutLifting → lunchBudget → centuryChargeFor →
    centuryHostSession → centuryDows` is a cycle, so (a) `centuryHostFor` is the
    host lookup WITHOUT the centuryDows guard, and (b) `lunchBudget` takes a
    `centuryOverride` — "what would this lunch afford IF it hosted the hundred" —
    which also short-circuits the finisher gate, the other centuryDows call inside
    that function. The point of the override is that the answer still comes from
    the ONE ledger instead of a second copy of its arithmetic.
  - Accepted cost, measured not assumed: on lunch-only the horizontal and rear-delt
    mandates go from 1-of-7 and 1-of-1 landed to 0-of-2 and 0-of-3 over ten weeks.
    Lunch-only weeks are already documented as structurally under-band and the back
    accents already capped there; three fewer lunch slots is the direct cause.
- `sessionPlan` / `TRANSITION_BUFFER_SECS` (2026-08-18, `mcgillMins` since
  removed with the Big 3 — see that entry): Sam asked for the WHOLE routine —
  century, stretching, spine holds, finisher — scheduled inside the one session
  that starts when he opens it, with the century timed from its own median and a
  fixed buffer between movements. So the session is now itemised by ONE function
  that both the ledgers and the workout screen read: `sessionPlan` returns
  `{items,deferred,total,over,spare}` and renders as the "This session · N min of
  M" card above exercise 1.
  - **The ledgers size the lifting FROM it, so `lifts` is an input, not an
    output** — computing it inside would be circular. `eveningLifts` and
    `lunchBudget` decide the count, then hand it back in for display.
  - **SHED_ORDER is the priority contract, and `eveningLifts` must agree with
    it.** Order is cool-down → spine holds → century (the Big 3 held a middle
    slot here before its removal), i.e. LIFTING OUTRANKS all the floor work,
    because that work needs no gym and a lift does. So `eveningLifts` charges
    only the pieces that can never be shed — prep, the century when this evening
    hosts it, the finisher, and the transition buffer. Charging the sheddable
    ones as well was the two halves disagreeing with each other, and it showed:
    a 60-minute evening was billed 16 minutes for blocks the plan then deferred
    anyway and came out at ONE lift with six minutes spare.
  - **The century is the exception in SHED_ORDER**: it is last, and when it does
    reach the front the card says the day is TOO SHORT for it rather than
    pretending it was skipped — a ~30 min century cannot fit a 45-min evening
    alongside prep and a lift, and that is a scheduling answer, not a trim.
  - **The transition buffer is charged at two different counts on purpose.**
    `sessionPlan` bills `transitionMins(kept.length)` — what the session actually
    costs. `eveningLifts` bills `transitionMins(4)`, the pieces guaranteed to be
    there; reserving for all six cost a lift at 75 and 90 minutes, for buffer
    between blocks that get shed anyway.
  - Measured against `git show d42d3e2:index.html` on lunch+3-evening
    availability: **a 45-min evening goes 2 lifts → 1 and a 60-min evening 3 →
    2**; 75 and 90 are unchanged, century evenings gain one at 75/90, and lunch
    is unchanged at 2. That drop is the point, not a regression — prep (12) plus
    a finisher (~10) plus 12 min/lift genuinely does not leave room for a third
    lift in an hour, and the old tier lookup was promising one.
  - The in-session Century card and the plan's century line are both gated on
    `centuryHostSession`, not on `centuryDows` — one session a day pays for the
    hundred and one session a day shows it.
- `LUNCH_LEDGER` / `lunchBudget` / `lunchExMins` (2026-08-03, extended
  2026-08-05): the 40-min lunch is a real ledger — box − spine − **prep** −
  century − lifts, and a finisher only if what remains covers it.
  **`prep` was the third invisible spender**, found 2026-08-05 from Sam's report:
  *"the timing for duration for the first exercise is going to be way longer
  every time bc the mobility movements and stretches are grouped into it.
  Probably the main reason I wasnt able to finish my century today."* The whole
  warm-up block renders in front of exercise 1 and none of it was charged, so
  the ledger promised three lifts and a century inside a box already ~6 minutes
  spent. Consequence, accepted: **an ordinary lunch is now 2 lifts, not 3.**
  `lunchExMins()` also had to subtract prep before dividing — it must be a
  MARGINAL rate ("what does one more lift cost"), and smearing a once-per-session
  overhead across every exercise inflates it worst on the 1-lift century day,
  which is the one the clock actually broke on. It replaced a flat "3 exercises, minus some on a century
  day" that charged for the lifting and the century and nothing else, so the
  ~5 min of `DAILY_SPINE_MINIMUMS` and the finisher's own declared `mins` were
  both invisible. Reported symptom: a lunch that ran 43 minutes for the workout,
  the spine work and 26 pull-ups, with no finisher at all. Consequences worth
  knowing: **a 40-min lunch never has room for a finisher** (lifting fills
  first; `finisherHTML` returns '' rather than showing one it can't afford), and
  **a century lunch drops from 2 lifts to 1**.
  Two rules guard the finisher, both from a bug found by driving the DEPLOYED
  build rather than the sim: **never on a century day** (100 pull-ups already is
  the conditioning) and **only with a ≥2 min margin left over**. `left` is a
  FLOORING REMAINDER, not free time — a 1-lift century day banked the 8 unspent
  minutes of the lift that didn't fit and bought a finisher with them, so the
  tightest day of the week was the one getting extra work while an ordinary
  3-lift lunch (2 min spare) got none. It was also day-dependent, since
  `getFinisher` rotates by dow: an 8-min circuit slipped through where a 10-min
  one didn't. **Any check on the finisher must sweep every dow on every
  profile** — testing one day proves nothing. `lunchExMins()` calibrates
  minutes-per-exercise from Sam's own logs — only `measured` ones (finishWorkout
  now records whether `duration` was a clock reading or a recovered estimate)
  and only century-free lunches, since a century day has two unknowns in one
  number. `weeklySetCapacity` reads lift counts from the same `lunchBudget`
  rather than re-deriving them; they were maintained separately before and drifted.
- **Century pacing replaced 2026-12-25 (muse-inbox #52).** The method is now
  Damon's as published (Walsh): 100 reps, as few sets as possible, set count is
  the score. `centuryEstimate` only reserves time. The every-4th-session max
  test and the half-of-best rule are gone. The note below is history.
- Century pacing (`centurySetPlan`, 2026-08-03): the card used to say "rest as
  long as you need", which is right for a standalone century and wrong for one
  inside a lunch. It now prescribes **sets of ~half your best unbroken set,
  75s rest** — at half max every set is many reps clear of failure, so the
  2–3 min rest figure doesn't apply (that literature is about sets taken NEAR
  failure, which this protocol exists to avoid). Self-scaling like the fixed
  100-rep target: as `best` climbs the sets grow and the session shortens.
  `centuryDefaultMins()` now derives the reserved lunch minutes from that plan
  (16 at the opening prescription) instead of a round 20. **`centuryMins()`
  must never let a PARTIAL century shrink the budget** — the card deliberately
  offers "log N reps & stop here", and 26 reps in 18 min is evidence a century
  is SLOWER than assumed; taken at face value it would have read as "centuries
  take 18 min" and handed the lunch more lifting on the day it already overran.
  Completed sessions calibrate directly; partials are extrapolated pro-rata,
  floored at the default and capped at `CENTURY_MAX_BUDGET_MINS`.
- `fundamentalHabits()` / `dailyHabitsHTML()`: the daily habits list — protein at
  target bodyweight, sleep, walking, caffeine+alcohol timing (fibre/satiety and
  the 80%-week rule were dropped 2026-07-28 as too obvious to earn dashboard
  space; the consistency argument still lives in the closing "subtraction"
  callout). Explicitly NO biohacks — no supplement stack, fasting window, cold
  plunge, or readiness score. Keep it that way; the point is habits that survive
  a workday. The card's "N habits" line is DERIVED from the array length — a
  hardcoded count went stale the first time the list was edited.
  **Was `fundamentalsHTML()` until 2026-08-03**, when Sam cut it back: "I do not
  need the fundamentals box as long as they are incorporated into the algorithm —
  you can leave in the daily habits part since those aren't a part of the program
  planning." That's the dividing line for this card now: **anything the scheduler
  already enforces gets no dashboard space to report on itself.** The Foundation
  Five coverage rows and the Pull-up Century schedule block both went. Neither
  was load-bearing — `FOUNDATION_FIVE` is enforced by `dayTemplate` stamping
  `slot.foundationId` and `pickEx` honouring it (still seeded from
  `foundationCoveredThisWeek`), and `centuryDows` still schedules centuries with
  nothing printing the day list. What was lost is REPORTING, on purpose. **The
  one real cost:** those rows were the only place the two documented coverage
  gaps were explained in words (`pushups_w` on an all-YMCA week, `bear_crawl` on
  a lunch-only week). Both gaps still exist by design and are now silent. The
  `placementNote()` helper that worded them is in git if it's ever wanted back.
- **Body Score card: removed from the dashboard 2026-08-03** ("not needed").
  `renderBodyScoreCard` is gone, but `S.cfg.bodyScore` is NOT dead data — it is
  the source of the protein target in `fundamentalHabits()` and of
  `cfg.bodyLbs`. The deleted card held the only button that opened
  `renderScanModal`, so the `edit-body-score` trigger moved to the **Plan
  screen** rather than disappearing; without that, a measured input would have
  been frozen forever. The modal itself always rendered independently (off
  `S.editScan`, in the modal-root writer) and was unaffected.

## Balance audit (2026-08-03, 8 sim weeks × 4 schedules)

Harness measures every muscle against its MRV band plus every mandate as "% of
steady weeks satisfied". Re-run it before touching `dayTemplate` — several of
these interact.

Fixed in that pass:
- **Wasted Foundation stamps.** Only ONE movement is stamped per session, so
  stamping something `pickEx` will then reject burns the whole session's
  coverage budget. `dayTemplate` now runs `canPlaceFoundation` (equipment,
  avoid list, hip/knee, plyo, lunch-sweat) — deliberately the same conditions
  as pickEx's foundation gate. Coverage 0% → 100% of weeks on two schedules.
- **The `domDay%2` aliasing again, in the LUNCH LEG mandate** — same bug as the
  back accent, same fix (`floor(domDay/2)%2`). Hamstring 57% → 86%.
- **Back slot 1 takes the COMPLEMENTARY accent**, not always `rear_delt`; when
  slot 0 was already rear_delt the week could never reach a row.
- **Century MRV cost is now FLAT (`CENTURY_MRV_SETS`)**, not `sets × 0.5`. Set
  count is the PROGRESS metric and falls as he improves, so the old costing
  made the identical 100 reps progressively cheaper — 12 sets billed 6, later 4
  sets billed 2.
- **`centuryDows` leaves ≥1 training day century-free.** On a 3-evening week all
  three days were century days, back hit 15 against an efficiency band of 3–10,
  and the MRV gate then blocked ALL rowing/rear-delt work.
- **`centuryDows` prefers Tue/Thu/Sat** — pull-ups are easier for Sam on those
  days (2026-08-03) and the trio satisfies the ≥48h spacing equally. It falls
  back to the calendar walk whenever the preference would yield FEWER days (a
  weekday-only week can't fit a third around Tue/Thu, so it still gets
  Mon/Wed/Fri). Side benefit worth knowing: moving centuries off Mon/Wed/Fri
  freed back slots there — horizontal 57%→86%, rear_delt 43%→71%.

Second pass (same day) — legs were UNDER band on every schedule, and it was
arithmetic, not the scheduler misjudging recovery. Core never competed for those
slots at all (it isn't in `dayTemplate`'s `MUSCLES` list; it holds a reserved
slot via `muscleSlots = limit-1`). Two real causes, both fixed:
- **Legs now carry TWO recovery windows** (`legsRecovered`, `LEG_LIGHT_LOCKOUT`):
  72h after heavy 1–5 @85–95%, but 48h after an accent day, which doesn't need
  three days. `getLockedMuscles` calls the SAME predicate — if the two disagree
  the template makes a leg slot that pickEx then refuses to fill.
- **Depth over breadth**: a 60-min evening is `EX_LIMIT[60]`=4 → `muscleSlots`=3,
  which exactly matched the 3-muscle breadth, so no muscle could EVER take a
  second exercise. Any muscle needing >3 sets/day was unreachable by
  construction. When the anchor is under its weekly minimum it now takes 2 slots
  instead of reaching onto a third muscle. Applies to whichever muscle anchors.
  Legs 8–9 → 14–15 sets (0% → 100% in band); hinge and hamstring → 100%.
  Cost, accepted: chest 12→9 and biceps 9→5 (slightly under band) since total
  slots are conserved — biceps in particular still get 300 pull-ups/week.
- Do NOT defer the second leg slot's 'hamstring' tag the way the back accent is
  deferred. Tried: an untagged leg slot gets captured by the hybrid-athlete
  power-accent conversion, hip caution bans most of that pool, pickEx finds
  nothing and the slot is DROPPED — legs fell straight back to 9. An explicit
  'hamstring' tag also bypasses `legAutoOK`, so the slot always fills.

Known-structural, deliberately NOT "fixed":
- Lunch-only weeks under-fill nearly every band. That gap is surfaced by the
  `weeklySetCapacity` plan-screen warning by design — bands are physiological
  targets and a yellow dashboard on a light week is honest. Don't shrink bands.
- Back accents cap around horizontal 57% / rear_delt 43% on full schedules:
  three claimants (weighted-pull-up guarantee, horizontal, rear_delt) for the
  ~2 back slots/week recovery debt allocates. Exactly one lands each week.
- `pushups_w` uncovered on all-YMCA weeks and `bear_crawl` on lunch-only weeks —
  both are direct consequences of stated constraints (vest doesn't travel; no
  sweating at lunch). These used to be explained in words on the dashboard; that
  card was removed 2026-08-03, so both gaps are now silent by choice.
- Core sits at the top of its band because its slot is reserved, not won. See the
  TRIED AND REVERTED block on the core slot before attempting the obvious fix.
- ~~On a 3-evening (efficiency-mode) week, `pistol_squat` is uncovered~~ —
  FIXED as a side effect of secondary-credit (2026-08-03), 0% → 100% of weeks.

## Third pass (2026-08-03) — secondary credit + the lunch ledger

Method changed: the harness now **re-plans every simulated day**, the way the
live app does after each `finishWorkout`. The old once-per-week harness planned
Monday and logged the whole week against zero history, which books three
centuries the generator never budgeted for — it reports back and biceps over
MRV max that the app never actually produces. Measure with the daily-replan
harness and take a BASELINE from `git show HEAD:index.html` through the same
harness; several "regressions" on first run were pre-existing.

Measured, 6 weeks × 3 schedules, baseline → now:
- **lunch+3 evenings** (the main schedule): legs 40% → **100% in band**,
  biceps 11 → 16, triceps 8 → 12–14, chest 10–12 → 10–13. Every mandate and
  every Foundation movement stayed at 100%.
- **3 evenings only**: `pistol_squat` 0% → 100%, chest 6 → 8, shoulders 3 → 5–8,
  biceps 6 → 8–9, legs 6 → 9. `weighted_pullups` still 0% and back still 9
  (both pre-existing).
- **lunch-only**: biceps 2 → 8–10 (0% → 100% in band), triceps 2–3 → 5–7,
  chest 3 → 4–7. Mandate rates unchanged.

Accepted cost, measured not assumed:
- **Core on lunch-only weeks: 10–11 → 4 sets.** A century lunch is now 1 lift,
  and `tmpl.slots.slice(0,limit)` at limit=1 takes the muscle slot and drops the
  reserved core slot. Accepted because (a) the plank in `DAILY_SPINE_MINIMUMS`
  is done all 7 days and is never booked as core sets anyway, and (b) the
  alternative is spending a century lunch's only lift on core. Do NOT "fix" this
  by reordering the core slot ahead of the muscle slot — read the TRIED AND
  REVERTED block on the core slot first.
- lunch-only still under-fills nearly every band. Unchanged, still by design.

## Fourth pass (2026-08-05) — the century vs the MRV ledger

Sam: *"How does the century work into the MRV. I dont need to kill my back and
biceps as much bc im doing century now."* He was right, and the cause was not
the price — it was that **the budget never saw a century until it was logged**.
Generation runs Monday morning with zero centuries in the log, so the whole
week's back and biceps work was planned as though 300 pull-ups weren't coming,
and then they landed on top. Measured, 6 weeks, lunch+3-evening: back finished
at 24 sets against a 12–22 band, **every week**.

Three changes, and all three are load-bearing together — shipping any one alone
measurably makes things worse:

1. **`getCommittedVolumes` projects the week's remaining centuries**
   (`centuryWeekVolumes`). Not circular: `centuryDows()` reads AVAILABILITY, not
   the program — the same property that lets `dayTemplate` consult it
   mid-generation. Missed past centuries are NOT projected, matching
   `getMRVBreakdown`'s rule for scheduled sessions.
2. **`CENTURY_MRV_SETS` 3 → 5.** A pull-up working set is 4–8 reps, so 100 reps
   is ~16.7 nominal sets; at 3 the discount was 0.18, i.e. a century set counted
   as under a fifth of a hard set. 5 makes it ~0.30 — about a third, the
   conventional weighting for sets left well short of failure.
3. **Pattern coverage** (`patternUnder` in `dayTemplate`'s rows + the mandate
   exemption in `pickEx`'s `fitsMRV`). **This is the non-obvious one.** With 1+2
   alone the century fills back's weekly MINIMUM single-handed, back stops
   ranking as "under range", the day stops choosing it — and the horizontal and
   rear-delt mandates vanish silently: measured **60% of weeks → 0%**, and on
   the 3-evening profile programmed back work went to **literally zero**. A
   century is 100 VERTICAL pulls and cannot cover a row no matter how many of
   them there are. So back's `under` test measures volume the centuries did NOT
   supply, and `patternUnder` additionally overrides the `headroom>=2`
   eligibility filter, because on an efficiency week two centuries fill the 3–10
   band outright. Deliberately **back-only**: for BICEPS the secondary credit
   from 300 pull-ups IS real elbow-flexor work and curls genuinely are redundant
   against it — that's what `SECONDARY_CREDIT_RULES` is for.

A FOURTH bug fell out of this, pre-existing and silent: **a century had never
credited biceps at all.** The century-finish handler logs its exercise as
`id:'pullup_century'`, which is not in `EX`, so `exFull()` couldn't recover a
`type` and `secondaryCredit()` returned null — the one case
`SECONDARY_CREDIT_RULES`' own comment names as its motivating example. Primary
credit still worked, which is why nothing looked broken. Fixed with
`EX_ID_ALIASES` in `exFull` rather than by changing the writers, because an
alias repairs historical logs too. **Any future synthetic log id needs an entry
there** — the failure mode is silent by construction.

Measured (6 weeks × 3 schedules, daily replan, centuries logged under their REAL
log id, baseline = `git show 443a02a:index.html` through the same harness).
**Programmed** = sets the generator prescribes, excluding century reps — the
number Sam's request is actually about:

- **lunch+3 evenings** (the main schedule): programmed biceps 5–6 → **0–3**;
  programmed back 6–9 → 6, i.e. **2 back exercises/week instead of 3**. Back MRV
  total 15–18 → 21 of 12–22 — in band and honest, where before it was in band
  and wrong. Legs, core, chest, shoulders, triceps all still in band.
- **3 evenings only**: programmed biceps 6 → 3, programmed legs 6 → **9**
  (a bonus — freeing back slots let legs take the depth), everything else and
  every mandate unchanged.
- **lunch-only**: programmed biceps 2 → 0, triceps 2 → 3, back MRV 12 → 18.

Accepted costs, measured not assumed:
- **The two back accents now trade off instead of both landing.** On the full
  schedule `horizontal` went 100% → 60% of weeks while `rear_delt` went 50% →
  100%; total accent coverage is a shade better (150 → 160 accent-weeks) on a
  third less programmed back volume. This is the structural limit already
  documented below — three claimants for the back slots recovery debt allocates
  — and cutting back from 3 exercises/week to 2 is the direct, requested cause.
  Do NOT "fix" it by giving back a third slot; that undoes the whole change.
- **Back can overshoot its ceiling on a heavy century week** — one week of five
  hit 27 of 22 on the full schedule, and the efficiency profile sits at 13 of
  10. That is `patternUnder` buying a row at the cost of a nominal overshoot.
  The band counts recoverable HARD sets and most of what filled it was
  deliberately submaximal pull-up reps, so overshooting on paper is much the
  smaller error against deleting horizontal pulling from the program.
- **An ordinary lunch drops from 3 lifts to 2** (century lunch stays at 1), from
  charging prep to the ledger. Knock-on: lunch-only weeks lose ~3 programmed leg
  sets. Lunch-only weeks were already documented as structurally under-band.

## The recovery monitor must use the engine's own predicates (2026-08-17)

`getRecoveryAdvisories` is the read-only banner on the dashboard, and it was
firing on plans the generator had deliberately and correctly made: *"Legs is set
for Fri & Sat — under the 72h it needs to recover"*, standing there **24 days out
of 42** on the main schedule and **every one a false alarm**. Two disagreements
with the scheduler, both in that one function:

1. It ignored the **weighted-only legs rule**. Friday's leg work was
   `pistol_squat` — bodyweight, `noWeight` — which by design does not reset the
   leg clock (`countsForRecoveryLog`). It counted it anyway.
2. It quoted the flat 72h from `MUSCLE_LOCKOUT_HOURS` while the scheduler has run
   **split leg windows** since 2026-08-03 (72h heavy / 48h accent, `legsRecovered`
   + `LEG_LIGHT_LOCKOUT`). The number in the warning wasn't the rule the plan was
   built on.

Both predicates are shared with the engine now, so a future change to the leg
windows follows automatically. Leg advisories 24 → 0 on lunch+3-evening and 7 → 0
on lunch-only; only the (pre-existing) 6-days-in-a-row streak notice remains.
**A monitor that fires on correct plans is worse than no monitor** — it trains you
to scroll past the banner, and the banner is the only thing that will ever report
a real collision.

**KNOWN GAP, left in deliberately:** this function has never looked at planned
EVENING sessions (`day.eveningSession`), so on a lunch+evening schedule it sees
half the week. Adding them was tried and measured — ~20 more advisory-days over 6
weeks, and every one checked was a TRUE positive (`arnold_press` Tue evening then
`seated_db_press` Wed lunch, ~18h; `weighted_pullups` Thu evening then again
Friday lunch). They are collisions the generator makes ON PURPOSE:
`getLockedMuscles` pins a locked muscle's MRV ceiling rather than banning it, and
the Foundation Five guarantee bypasses the caps outright. Warning daily about
something "space them out" can't fix is the same failure this pass just removed
for legs, so it stays off until the underlying scheduling question is settled.

## OFF-RAIL — the visual base direction (2026-09-03)

Sam asked for asymmetry, unusual negative space and grid breaks, then for the
result to become one consolidated "base direction" applied to every route, with
"the exact same typography, card styles and aesthetic language" so the app reads
as one thing. It is a **single CSS layer** at the end of the `<style>` block plus
a handful of markup edits — the scheduler, the ledgers and the estimator are
untouched, and the case-study harness proves it: all 7 scenarios are
**byte-identical to `git show HEAD:index.html` through the same harness** (the
committed `analysis/case-study-data.json` is STALE and differs from both — the
meaningful comparison is a fresh baseline run, not that file).

Ten named components, `OR-1`…`OR-13`, each documented in place and each
independently removable — the header block in `index.html` lists them. What
matters here is the reasoning that isn't obvious from the CSS:

- **The route class is `.rag`, not a per-view class.** Every browsing route
  (`v-dash`/`v-program`/`v-history`/`v-plan`/`v-build`/`v-mrv`/`v-page`) carries
  `view rag <route>`; the shared language keys off `.rag` and only the few
  genuinely view-specific pieces key off the route class. Writing the ragged
  rules as a seven-way selector list was the alternative, and it guarantees the
  seven drift apart the first time one is edited.
- **The in-session workout screen deliberately has NO `.rag`.** It keeps OR-4
  (corners) and OR-10 (reveals) so it is visibly the same application, and opts
  out of the rail, the bleeds and the uneven rhythm. Mid-set, a card edge running
  off-screen and an irregular gap are cost, not character. The render smoke test
  asserts this both ways — `renderWorkout()` must contain `class='view'` and must
  NOT contain `class='view rag`.
- **Buttons and labels are excluded from the bleed** (`:not(.btn,.sec-lbl,…)`).
  A tap target that runs off the right edge is a worse button, and a label that
  drifts from what it labels reads as a bug rather than a decision. The exclusion
  list is the reason the raggedness looks intentional.
- **OR-3's `nth-child` pattern is deterministic but content-blind**, and that is
  the point: which blocks indent and which bleed depends on how many cards the
  day produced, so the page rags differently on a century day than on a lifting
  day without anything computing that.
- **OR-9 replaced two DEAD rules, and this is the CSS twin of the EX-ordering
  trap.** The first pass styled `.plan-days` and `.opts`: `.plan-days` has no
  markup anywhere in the app, and `.opts` renders only in the setup flow and the
  fatigue-rating card — neither of which has a `.v-plan`/`.v-build` ancestor. **A
  grid break aimed at a selector that never matches looks identical to one that
  works.** Caught by asserting on rendered output, not by reading the CSS. The
  rules that replaced them (`.plan-slot-checks`, and the set list's weight/reps
  split going 1fr/1fr → 1.18fr/.82fr) both demonstrably render.
- **`.sets-hdr` and `.set-row` must be changed in ONE declaration.** They share
  the same `${rowGrid}` inline override, so a CSS change to only one of them puts
  the header out of alignment with its own numbers on every weighted lift.
- **The `--w` custom property is what makes the reveal possible.** The volume
  bars used to carry `width:${pct}%` inline, which beats any class rule — the
  reveal could hold it at 0 and the bar would simply never animate. The length
  now rides `--w` and the `.reveal`/`.reveal.in` pair owns `width`.
- **`armReveals` is armed by a MutationObserver on `#root`'s child list**, not
  from inside `render()`. The app replaces `#root` wholesale on every state
  change, so anything observed before a render is a detached node; the observer
  catches every path (`render()`, the cloud-sync re-render, an undo) without
  `render()` needing to know the reveal exists. It fires **once per element** —
  a chart that re-animates every time you scroll past stops reading as data —
  and falls back to showing everything at full length where
  `IntersectionObserver` is missing, because the reveal is polish and the data
  is not.
- **A real bug this pass introduced and fixed**: `.wkt-prog` set as a
  wide-tracked caps label is WIDER than the sentence case it replaced, and
  `.wkt-hdr` is a space-between flex row with a long day name beside two
  buttons — **Quit was pushed off the right edge**, on the one screen you cannot
  leave any other way. Fixed with an explicit shrink/no-shrink split rather than
  by shrinking the type back.
- **The rag scales with the screen** (`@media (max-width:380px)`). At 360px a
  28px indent plus an 18px bleed spends 13% of the width and the hero card wraps
  mid-phrase. Everything scales together; nothing is switched off.
- `:not()` with a **selector list** is Level 4 (Chrome 88+, Safari 16.4+). On
  anything older the whole rule is dropped and the cards fall back to their own
  margins — a graceful loss of the rag, not a broken screen.

Verified: the syntax gate, an **18-assertion render smoke test** over every route
(both bento states, the `.rag` opt-out, no `undefined`/`NaN`/`[object Object]`
in any output), the case-study harness against a fresh HEAD baseline, and live
screenshots of every route at 440px and 360px. **Re-run the render smoke test
after touching `renderDash`, `renderMRVWidget` or `renderMRVBreakdown`** — the
bento and the `--w` bars are interpolated identifiers, and a ReferenceError
inside a template literal is invisible to the syntax check.

## Training constraints (why the code is shaped this way)

- Left hip has FAI history (`hipCaution`): no HARD-landing/impact plyos, no
  loaded end-range rotation through the hips; `hipRisk` flag + avoid list
  enforce it. Exception (2026-07-22): the low-impact reactive subset is allowed
  under hip caution — exercises flagged `lowImpact:true` (chair & JAPAP jumps,
  pogo/plate/line hops: quiet ankle work or single max efforts, no repeated hard
  landings) pass the plyo ban via the `plyoHidden()` helper. True impact plyos
  (depth jumps, single-leg drops, bounds) stay banned. Any new `plyometric`
  exercise is banned by default unless explicitly given `lowImpact:true`.
  Heavy strength variants are deliberately hip-friendly (box squat depth cap,
  elevated trap bar, staggered stance) so they stay outside the ban.
- Left shoulder (2026-08-03): **upright rows hurt, and the front of the
  shoulder hurts while benching.** Origin: something popped on a maximal
  baseball swing a few years ago. Both provocative lifts share one mechanism —
  the humeral head loaded at an end range it can't control — so the exclusion
  generalised past the two named lifts rather than stopping at them:
  `ezbar_upright_row` (abduction + internal rotation, the textbook impingement
  position) and `bench` (fixed hands, so the arms can't pick their own path and
  the bottom position isn't negotiable) both go on `avoidExercises`. Pressing
  is NOT banned as a class — `floor_press` now LEADS the chest compound block
  (the floor is a mechanical stop that enforces the ROM limit when a cue would
  be ignored under fatigue), the DB/machine variants carry a "SHOULDER STOP:
  stop at the torso line" cue, and the fly family lost its "full stretch at the
  bottom" cueing for the same reason. Don't add new pressing that fixes the
  hands to one bar or cues a deep bottom stretch.
  **`floor_press` is DUMBBELL-ONLY as of 2026-08-17** (Sam: "barbell plates will
  hit ground before my arms"). That mechanical stop is the entire reason it leads
  the block, and with a barbell the plates land first — the bar halts several
  inches high, the triceps never touch down, and the one guarantee the movement
  exists to provide silently stops being enforced. Dropping `'barbell'` from `eq`
  costs nothing in availability (every preset carrying a barbell also carries
  dumbbells) and fixes the weight unit for free: the estimator and the weight
  inputs read `eq.includes('dumbbells')&&!eq.includes('barbell')` to choose
  between "lb" and "lb ea", and it had been showing a total. Renamed to
  **DB Floor Press** so the prescription can't be misread on the bar. **This has never been
  assessed** — the pattern (a pop under a violent swing, still symptomatic
  years later on two specific loaded positions) is worth a physio's opinion,
  and the app changes are load management, not treatment.
  **Rehab added 2026-11-02** — Sam: "stretches and exercises for a labrum
  strain/pull i dont have the money to go to actual physical therapy". Left
  shoulder, pain only in certain positions (no catching/locking/giving way/night
  pain), "feels more muscular than joint". So `SHOULDER_REHAB_POOL` is a cuff +
  scapular LOADING program (Holmgren 2012 BMJ shape: eccentric cuff, scapular
  stabilisers, posterior stretch; Littlewood SELF pain rule), not a labral
  protocol. Shown as a DAILY HOME CARD (`shoulderRehabHTML`, inside
  `dailySpineHTML` next to Shin Care) gated on `shoulderCaution`. It was first
  built as a ranked-first warm-up block, which ate the 6-min lunch cap
  (lunch-desk PT Hip 14 → 8) and never fit Side-Lying ER at lunch, so it was moved
  out of the budget entirely. The card lists the red flags that mean it needs
  imaging, not more exercise.
  **Warm-up swap (same day)** — Sam: "it can be a part of the gym warm up if the
  PT hip program is already completed for the week". `ptWeekComplete()` (every
  3x/week PT_PRESCRIBED moves at target since Monday; daily stretches excluded per Sam, same day) swaps the `pthip` block for
  `shoulderrehab` in the SAME slot with the same n, so nothing else in the prep
  moves. Butterfly and Figure-4 (weeklyFreq 7) were excluded because counting
  them pushed the swap to Sunday. Warm-up copies (`shoulderRehabPrepItems`)
  are 1 × 15 and `iso:true`. Two traps: "lower over 3 seconds" / "hold 1 sec"
  made `prepItemSecs` price Scaption and Prone T at ~12s (a stated time beats
  reps unless iso); and stretchRot's sort meant the last entry was never dealt,
  hence the new `leadRot:true` block option (rotate without re-sorting).
  Evening: all six in 14 days. Lunch: Side-Lying ER and Doorway never fit.
- Lower back: **any standing overhead press hurts** (2026-07-27, expanded from
  the push-press-only report). `ohp`, `push_press`, `db_push_press`, and
  `thrusters` are all on `avoidExercises`. Seated overhead pressing
  (`seated_db_press`, `arnold_press`) is fine and keeps the shoulders pool
  supplied with a compound. Don't add new standing overhead press variants
  (jerks, standing landmine/Z-press, overhead carries under load) **the way
  the first four were handled** — `avoidExercises` hides a movement from the
  swap list too, not just the generator.
  - **`db_hang_clean_jerk` (2026-08-31)** is the one deliberate exception, and
    it's handled differently on purpose. Sam asked for it by name, was shown
    this exact constraint, and chose: add it for real, keep it out of anything
    the generator reaches for on its own, but leave it pickable from the swap
    list and Build My Own Workout rather than hidden the way `avoidExercises`
    would hide it. New flag `standingPressRisk:true` does that — checked
    alongside `hipRisk`/`shoulderRisk` in `pickEx`'s `baseFor` and in
    `canPlaceFoundation`, but **unconditionally**, no caution toggle, matching
    how this constraint has always worked (the other four have never been
    toggle-gated either). Deliberately NOT reusing `shoulderRisk` even though
    Sam described it that way informally — `customExWarnings`' shoulder message
    is hardcoded to say "left shoulder," which would be actively wrong here;
    `standingPressRisk` gets its own warning line naming the real reason.
    Verified not auto-generated on any of the three schedule profiles, and
    reachable from both the swap list and Custom Session's name search. All 7
    case-study scenarios byte-identical to baseline — it can never be selected
    by anything the generator touches, so there's nothing for the sim to see
    move.
  - **Clarified same day: this is for LOGGING a movement he actually did, not
    for the generator.** No further gating needed beyond what's above — the
    ask was scope, not a new mechanism.
  - **"Gauge scaling weight progressions for other similar movements"** turned
    out to need no new code at all — the step-3b comparability estimator
    (`loadComparability`/`loadBridge`, above `MOVEMENT_CLASS`) already does this
    automatically from `muscle`+`type`+`eq`+tags, and correct tagging is what
    makes it work in BOTH directions. Verified: before he's ever logged it,
    `estimateStartingWeight('db_hang_clean_jerk',...)` resolves from
    `db_push_press` (same muscle/type/loadClass, shared `power` pattern tag,
    bilateral→unilateral bridge applied) rather than the cold-start default —
    and once logged, it becomes the top-scoring anchor for a hypothetical
    future similar movement (a single-arm DB power lift) ahead of every other
    candidate in the pool. No hand-authored `MOVEMENT_CLASS` row needed;
    tagging it `type:'compound'`, `eq:['dumbbells']`, `tags:['power','unilateral']`
    was sufficient.
  - **A screenshot of an actual CrossFit workout (2026-09-05)** surfaced six
    more movements missing from the directory in the same request — Sam: "make
    sure all of the movements are in the exercise directory." Added as ordinary
    pool entries, since none of them carry a documented injury conflict the way
    the hang clean's overhead finish does:
    `box_jump_over` (legs, `tags:['plyometric','conditioning']` — no
    `lowImpact:true`, so hip caution already excludes it from auto-generation
    the same way every other true impact plyo is, no new mechanism needed),
    `burpee_pullup` (back — the pull-up is the limiting half, matching how
    plain `pullups` is classed), `sandbag_carry` (core, next to
    `suitcase_carry` but bilateral rather than offset — drops the
    anti-rotation/lateral/unilateral tags that describe the SUITCASE's specific
    demand, and uses `eq:['other']` since no equipment preset owns a sandbag,
    the same honest token Custom Session's synthesized movements use),
    `medball_situp_over_box` (core, next to plain `situps`/`crunches`, weight
    logged off the ball same as `med_ball_chest_pass`), and `cal_row`/`cal_bike`
    (both legs, `tags:['conditioning']` only — no `LEG_EMPHASIS_TAGS` entry, so
    `legAutoOK` excludes them from auto-generation the same way plain leg
    hypertrophy work already is, and "reps" is repurposed to hold the piece's
    calorie count, the same convention timed carries already use for seconds).
    All 7 case-study scenarios byte-identical to baseline.
  - **`sandbag_carry` shipped without `isTimed`**, and Sam caught it same-day:
    a carry is measured in time or distance, never weight × reps, and the app
    has no distance unit at all — only reps or `isTimed` seconds. Fixed to
    `isTimed:true`, matching `suitcase_carry`'s sibling entry exactly (bilateral
    load, so no "per side" — one continuous carry). The cue tells him to log
    the elapsed TIME even when a card states a distance ("100m"), since seconds
    is the only unit this pool actually has for ground covered.
- Leg training goal (updated 2026-07-14): multi-directional force handling,
  high eccentric loading, and movement resilience — heavy 1–5 @ 85–95% squat/
  hinge/single-leg strength plus eccentric/decel/lateral work; still no
  hypertrophy focus. Sprinting is IN (short/loaded + long/unloaded + decel/COD
  finishers) but always primed first and never at lunch.
- Aerobic engine: VO2 intervals + Zone 2 base + anaerobic repeats; hard
  conditioning beyond sprints goes off-feet (bike/row/ski) to cap impact.
- Consistency-over-optimization (2026-07-28): the program is explicitly built
  around a short list of high-return movements repeated for months (see
  `FOUNDATION_FIVE`, `PULLUP_CENTURY`) rather than novelty or perfection. Two
  design rules follow from it: prescriptions should be self-scaling so they
  never need rewriting as fitness changes (the Century's target never moves —
  the set count does), and the biggest wins come from SUBTRACTION (the avoid
  list, the plyo ban, dropping sessions when a muscle isn't recovered) because
  that's what keeps twelve unbroken weeks possible. Don't add biohack-flavoured
  features (supplement stacks, fasting windows, cold exposure, readiness
  scores) — `fundamentalHabits()` is deliberately limited to interventions with
  real effect sizes that survive a workday.
- Henry bodyweight family (2026-12-18): handstand push-ups are opt-in only (pike is
  the default), both death-by impact ladders drop to no-jump versions under
  `hipCaution`, forward lunges carry the left-hip pinch stop, and every push-up
  line uses the fist-height shoulder stop. See `HENRY_SESSIONS` above.
- Lunch sessions stay low-sweat: `highSweat` exercise filter, `lunchOK`
  finisher filter, 90s rest cap — don't route sprint or interval work there.
- Lunch time-box calibration (2026-07-14, ran ~7 min long): lead lift 3
  working sets, every later exercise 2 sets (enforced at generation AND at
  startWorkout for preserved sessions), warm-up ramp cut to 2 sets at lunch.

- **Barbell Burpee Deadlift (2026-11-16)** — `burpee_deadlift` added as a pool
  entry (legs, `eq:['barbell']`, `tags:['conditioning']`, `highSweat`, no
  `noWeight` so bar weight logs). Kept out of leg slots on purpose (no
  `LEG_EMPHASIS_TAGS` tag, so `legAutoOK` excludes it); it reaches
  auto-generation as the `Burpee Deadlift EMOM` conditioning finisher
  (`needsEquip:'barbell'`, not `lunchOK`, no `plyo` since there is no jump,
  dropped in shin-care week by the `burpee` name match). Cue tells Sam to
  raise the bar on plates if the left hip pinches, rather than `hipRisk`.
- **Dumbbell Core Circuit (2026-11-16)** — Sam's 3-round routine: Dumbbell
  Press-ups, Kick-through Switches, Elevated Plank Hold, Bicycle Crunch, Hollow
  Hold Pulses (V Sit-ups dropped same day to shorten it). New pool entries `db_press_up`, `kick_through`,
  `elevated_plank_hold`, `hollow_hold_pulses`, `v_sit_up` (`bicycle_crunch`
  already existed). Reaches auto-generation as one `lunchOK` finisher
  (`needsEquip:'dumbbells'`, 12 min) next to Brace Circuit.
- **Movement demo popup (2026-12-23, muse-inbox #35)** — `demoBtn(ex)` shows only for ids in `DEMO_CLIPS`; the tap
  imports `demos/popup.js`, which imports the TalktoFit player (three.js bundled) and the clip. Male body only,
  MIT, pinned commit in `analysis/demo-map.json`. 124 of 243 mapped after watching every candidate clip; entries
  starting `near:` show the right movement with a setup or tempo that contradicts the cue, so they stay off.
  The popup is its own `<dialog>` on `body`, not in `#modal-root`, because `render()` rewrites that and would kill
  the canvas. Everything in `demos/` is cache-first in `DEMO_CACHE`, which survives app version bumps so viewed
  demos work offline at the gym; code changes reach the phone through `DEMO_V` in the URL. Clips show full range, deeper than Sam's shoulder stops in places: hence the
  follow-the-cues line. MoveKit media is off limits (licence).

- **Weekly variety (2026-12-31)**: PT hip pool, daily spine minimums and the five PT_PRESCRIBED movements rotate across three sets every Monday (`VARIETY_WEEK`). Sam was bored of them. Same ids, doses and budgets; Balance Lunges stays in all three (Bosu). To test a set, force `VARIETY_WEEK` in a copy and run render-smoke with `SMOKE_FILE`.

## Email-link sign-in (muse-inbox #75, Jan 1 2027)
Signed out, the sign-in card sits at the top of the dashboard. `lastSignInEmail` survives sign-out. The one-time code is
stripped from the address as soon as it is read. A link opened elsewhere can be pasted into the card.
Continue URL is origin+path only. Only a dead code drops a pending link.

## Cloud upload failed after every re-plan (2027-01-02)
`buildSession` returns its unused `tk` parameter, so freshly built days hold `tk: undefined`; Firestore rejects the
whole `set()`. Measured on the emulator: after `finishWorkout` the log reached the cloud only after an app restart.
`saveToCloud` now round-trips through JSON. The `tk` itself is NOT fixed: setting `tmpl.tk` would turn on the
preserve path and change scheduling, which needs the balance sim first.
A blank device (no program, no logs) never uploads and adopts every cloud singleton; setup offers sign-in.
