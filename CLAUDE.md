# Workout Planner

Single-file PWA: all app code is in `index.html` (one `<script>` block). No npm, no build.
GitHub Pages: **pushing `main` deploys to the site Sam uses daily, including mid-workout.**

Why anything is shaped this way, with measurements: `analysis/CLAUDE-history.md` (not auto-loaded).
Before changing a feature, search that file for its name. Add new design notes there; add a line
here only for a rule that would break something if missed.

## Deploy gates (in order, stop at the first failure)

1. Syntax:
   ```
   node -e "const html=require('fs').readFileSync('index.html','utf8'); [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m,i)=>{try{new Function(m[1]);console.log(i,'OK')}catch(e){console.log(i,'ERR',e.message);process.exitCode=1}})"
   ```
2. `node analysis/render-smoke.js` (a ReferenceError inside a template literal passes the syntax
   check; only this catches it). Extend it for any new render path. `renderReviewWorkout` throwing
   in its sandbox is expected. `SMOKE_FILE=<path>` runs it against a baseline copy.
3. `node analysis/case-study.js` (`--smoke` for a load check). A full run rewrites
   `case-study-data.json` and `case-study-report.md`: `git checkout --` both unless the new numbers
   are meant to be committed. The committed JSON can be stale; compare against a fresh run of
   `git show HEAD:index.html`.
4. Remote `bradfordsam/workout-planner`; `gh auth status` must show **bradfordsam**, not
   sam-bradford-eng. `git status` shows only intended files.
5. Push. If rejected: `git pull --no-rebase` (conflicts are usually both sides appending to a pool
   array; keep both) and re-run gate 1.

JSON config fails to parse: check for a UTF-8 BOM first.
`.claude/hooks/skill-suites.js` injects skill reminders on app-source edits. It must never block.

## Testing scheduler changes (`dayTemplate`, MRV pricing, lunch/evening ledgers, `pickEx`)

- Re-plan every simulated day (as the app does after `finishWorkout`), not once a week.
- Measure lunch-only, lunch+3-evening and 3-evening; bugs often show on only one.
- Measure what lands per week, not pick counts (discarded replans inflate them).
- Case study trains at the YMCA only, so it cannot see gym-equipment changes.
- A finisher check must sweep every weekday; `getFinisher` rotates by date.

## Traps

- **Every `EX` id needs an entry in `analysis/demo-map.json`** (mapped clip, or a reason it has none), or gate 2
  fails. Watch the clip before mapping; never map on the name. Then run `node analysis/demo-vendor.js <clone>`.
- `demos/` stays out of `sw.js` `urlsToCache`: it is 50 MB, loaded per tap.
- **EX order is load-bearing.** `pickEx` breaks ties by array order, so in a low-frequency slot only
  the first matching movement ever lands. A movement added lower is dead code. Simulate after adding.
- `pyramid`, Cindy, EMOM, Combat Test and Henry are never scheduled by the generator. Century and
  the Pyramid are not `EX` entries. Any new synthetic log id needs an `EX_ID_ALIASES` entry, or it
  silently earns no secondary credit.
- `hips` is not in `dayTemplate`'s `MUSCLES`; hip work comes from the prep pools.
- A day-of-month or modulo rotation can alias with how often a muscle trains. Check the range.
- Predicates are shared on purpose; never re-derive them: `getLockedMuscles`/`legsRecovered`,
  `perLiftMinsFor`, `loadClass`, `lunchBudget`, `centuryChargeFor`, and the recovery advisory banner.
- `creditVolume` is the only function that books volume, refunds included. Logs carry `muscle`, not
  `type`: re-hydrate with `exFull`/`exById`, never raw `EX.find`.
- Every input to the time budget must be in `tmpl.tk`, or the old day is preserved.
- Weekend sessions are stored flat (`{on,mins,equipment}`), not under `.eve`.
- Prep is a zero-sum budget: read render-smoke's `dealt/14d` line before and after a prep change.
  An untagged prep entry defaults into desk days. Held stretches go in the cool-down, not prep pools.
- `prepItemSecs` prices items from their description text ("/side", reps/circles/swings units).
- CSS: change `.sets-hdr` and `.set-row` together. The workout screen never gets `.rag`.

## Cloud sync

- `unionById` keeps the cloud copy, so **any in-place log edit must call `stampLogEdit`**.
- Deletes are tombstones. A merge must express deletion and edits.
- Both merge paths need the change: `loadFromCloud` and `saveToCloud`'s read-merge.
- A blank device (`isBlankDevice`) never writes to the cloud and adopts all cloud singletons.
- Firestore rejects `undefined`; `saveToCloud` strips it through JSON. Keep that.
- Session drafts use `mergeStampedDraft` (newest touch wins). Never longest-draft-wins: breaks undo.
- Simple habit maps merge shallow (local wins): use flat `id|date` keys.

## Program rules

- MRV `max` is a recovery ceiling; training blocks move the floor and sort order only.
- Leg lockout: 72h after heavy 1-5, 48h after accent work; only weighted legs count, calf never does.
- Every muscle keeps some weekly work; no skew or block may starve one to zero.
- Heavy `strength` slot is never overridden by Foundation, pairing or Arnold.
- `applyDailyMax` is a mandatory default: heavy trap bar or DB floor press, 4 on 1 off; the press is
  gated on chest's 48h lockout. Do not relax that lockout.
- RDJ 35-minute box is on by default; it caps lengths where read, never rewrites saved availability.
- Century: budget uses measured `timedMins` (first set to last set); partials never shrink it;
  needs a pull-up bar; one session per day pays for it.
- `ARNOLD_CORE` converts same-muscle lifts only (Sam accepted the lower total).
- Custom Session and screenshot import **warn, never block**; import lands as an editable draft.
- A muscle's strength is its best established lift, never a mean; skew never moves legs/back anchors.
- A warning that fires on correct plans is worse than none.

## Training constraints (safety; do not weaken)

- **Left hip (FAI):** no hard-landing plyos, no loaded end-range hip rotation. New `plyometric`
  entries are banned unless flagged `lowImpact:true`. Pinch cue stays on hip PT movements.
- **Left shoulder:** no upright rows, no bench, no new pressing that fixes hands to one bar, no deep
  bottom stretch cues. `floor_press` leads chest and is **dumbbell only**. New ballistic anterior
  loading gets `shoulderRisk`.
- **Lower back:** no standing overhead pressing; seated is fine. `ohp`, `push_press`,
  `db_push_press`, `thrusters` stay on `avoidExercises`.
- By Sam's choice, pickable by hand but never generated: `db_hang_clean_jerk`
  (`standingPressRisk`), `seated_bb_military_press` (`fixedBarPressRisk`).
- Also avoided: Cossack squat and KB weight shift (left groin).
- Published standards that collide with these are **flagged with an accommodation**, never silently
  rewritten.
- A new risk flag must be checked in both `pickEx`'s `baseFor` and `canPlaceFoundation`.
- **Lunch:** 40 min hard box, low sweat (`highSweat`, `lunchOK`), 90s rest cap, no sprints or
  intervals. Sprints always primed first. Hard conditioning beyond sprints goes off-feet.
- Legs: multi-directional, eccentric and heavy 1-5 work; no hypertrophy focus.

## Sam's product decisions

- Anything the scheduler enforces gets no dashboard space reporting on itself.
- No biohack features (supplements, fasting, cold plunge, readiness scores).
- Prescriptions self-scale so they never need rewriting.
- Cues stay single strings; `cueBullets` splits them at render. Re-run the lossless sweep after bulk edits.
- Removed for good: McGill Big 3, Body Score card, Fundamentals box. `cfg.bodyScore` is still live data.

## Open (flagged to Sam, unchanged)

- `handstand_pushup` cue says lower head to floor and `pushups_w` says chest to floor; both contradict
  the shoulder stop.
- `getRecoveryAdvisories` ignores planned evening sessions, on purpose for now.
