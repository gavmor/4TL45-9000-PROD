# Actual-Play Acceptance Suites — Mothership 1e Corpus

Each mechanical moment from [actual-play-gaps.md](actual-play-gaps.md) is translated into an executable scenario in [src/atlas/core/scenarios.jank](../src/atlas/core/scenarios.jank) (single-sourced `kit.scenarios` catalog run identically by both `atlas.core-test` and `atlas-cli scenarios`).

- **Suite size:** **40 `ap/*` scenarios** across **8 episodes from 3 distinct Mothership 1e actual-play podcasts**, appended to the **18 core rules scenarios** (**58 total scenarios**).
- **Naming provenance:** `ap/rrc-ep<N>-<moment>` (Retro Role Cast — *Another Bug Hunt*), `ap/dtl-ep<NN>-<moment>` (3d6 Down The Line — *Gradient Descent*), `ap/tws-ep<N>-<moment>` (The Weekly Scroll — *Til Death Do Us Part*).
- **Dice & fixture honesty:** Every scenario uses deterministic scripted dice via `dice/make-rng`. Literal rolls stated in transcripts are used verbatim; where a transcript omits die digits, dice are **reconstructed** to reproduce the narrated outcome and explicitly labelled `(reconstructed)` in both this mapping table and scenario comments. Character stats/saves are plausible Mothership 1e fixtures matching the narrated targets, not full cast sheets.
- **Gap assertions:** Where 4TL45-9000 cannot yet represent a moment, the scenario asserts *current* behavior (including `:expect-invalid? true` with `:expect-code :engine/unknown-command` for missing commands, or state-seam assertions) tagged `;; GAP #N:` so closing a gap flips its scenario deliberately.

---

## Series 1: Retro Role Cast — *Mothership!!! Bug Hunting with RRC* (*Another Bug Hunt*)

### Episode 2 (`17806138`, 01:27:19, Sep 25 2025)

| Moment (episode time) | Scenario | Representable? |
|---|---|---|
| Shot at target: GM grants `[+]` on base Combat instead of Military Training `+10` (25:06–26:46; reconstructed `[48, 21]`) | `ap/rrc-ep2-combat-advantage-vs-skill` | Yes |
| Surprise Fear Saves: Android Frank rolls `17` vs `80` (pass), McDuff rolls `82` vs `30` (fail → `+1 Stress`) (31:02–31:54) | `ap/rrc-ep2-surprise-fear-saves-and-android-resistance` | Yes |
| Hazard Suit (`AP 5`) hit for `9` dmg → suit destroyed, `4` HP carried through (33:00–33:45) | `ap/rrc-ep2-hazard-suit-ap5-shredded-takes-4` | Yes |
| Humphrey at `7/15` HP takes `19` dmg → `1` Wound (`Bleeding #2`), refills to `15`, remaining `12` drops HP to `3/15` (49:08–50:18, 01:15:35) | `ap/rrc-ep2-wound-carryover-19dmg-on-7-of-15-hp` | Yes |
| Stillwater rolls `00` (`:crit-success`); GM rules armor ignored & denies Stress relief (51:35–52:49) | `ap/rrc-ep2-double-zero-crit-ignores-armor-gap` | **Partial / Gap #10**: `00` judged `:crit-success`, Stress unchanged; no automatic ignore-armor / crit-effect prompt |
| Stimpack injected (`-1 Stress`, `[+]` `1d10` rounds, `1d5` HP, `1d10` overdose check `5`) (23:19–24:26, 01:00:16–01:03:26) | `ap/rrc-ep2-stimpack-overdose-and-adv-gap` | **Gap #4**: `:item/use` rejected (`:engine/unknown-command`); only manual recover/stress commands exist |
| APC Strength `35` check at `[-]` crit fails (reconstructed `[24, 77]`), driver at Stress `3` rolls `15` on d20 Panic Check → holds (01:20:49–01:23:14) | `ap/rrc-ep2-apc-strength-crit-fail-panic-hold` | **Partial / Gap #16**: Panic hold works, but vehicle stat check must be proxied on driver sheet (no vehicle actor) |

### Episode 3 (`17949615`, 58:19, Oct 3 2025)

| Moment (episode time) | Scenario | Representable? |
|---|---|---|
| Retroactive Stress audit (`3 → 4`) via `/stress` & voluntary self-imposed Stress offer (02:09–02:55, 03:56–04:18) | `ap/rrc-ep3-retroactive-stress-audit-and-voluntary` | **Partial / Gap #15**: `/stress` adjusts value cleanly; no provenance `:reason` or player-initiated Stress action |
| GM corrects First Aid Kit ruling to stop Bleeding only (not `1d5` HP heal) (08:50–09:43) | `ap/rrc-ep3-first-aid-stops-bleeding-only` | Yes |
| McDuff generator start: Intellect + Industrial Equipment (target `49`) with `[+]`, literal dice `[17, 98]` → keeps `17` (`98` is regular failure, not crit) (19:17–20:17) | `ap/rrc-ep3-generator-intellect-skill-adv-98-not-crit` | Yes |
| McTavish Body Save fail (reconstructed `61` vs `30`) → `+1 Stress` + `3` HP laceration (no wound) (24:18–24:54) | `ap/rrc-ep3-body-save-fail-laceration-and-stress` | Yes |
| Android Trauma Response debate + Android Frank rolls literal `99` on Fear Save vs `85` → engine catches `:crit-failure` + Panic prompt (30:47–31:55, 33:58–34:06) | `ap/rrc-ep3-android-trauma-response-and-99-crit-fail-gap` | **Partial / Gap #1**: `99` crit-fail enforced automatically; `:demand/issue` lacks Android proximity `dis-seat-ids` |
| Frank retro-rolls missing Patch `55` mid-session #3 (43:20–44:11) | `ap/rrc-ep3-retroactive-patch-55-gap` | **Gap #12**: `:crew/set-patch` rejected (`:engine/unknown-command`) |
| No-roll ruling: Frank offers Intellect + Computers for APC hatch; GM says *"no need to roll"* (33:30–33:48) | — | **Gap #18**: no no-roll ruling record on timeline |

### Episode 7 (`18093878`, 01:26:28, Oct 31 2025)

| Moment (episode time) | Scenario | Representable? |
|---|---|---|
| Humphrey fires 5-burst MG, rolls literal `11` vs `46` (`:crit-success`), tracks burst ammo (11:33, 19:52–21:33) | `ap/rrc-ep7-machine-gun-crit-11-and-burst-ammo` | **Partial / Gap #9 & #10**: ammo & `11` crit-success tracked; no hostile NPC wound sheet or auto-bonus wound |
| Shorted Hazard Suit (`AP 5`) takes `7` dmg (destroyed, `2` HP) + Body Save literal `44` (crit fail) → Panic Check `5` → Cowardice (26:33–29:25) | `ap/rrc-ep7-shorted-suit-body-44-crit-fail-panic-coward` | **Partial / Gap #11**: armor destruction, `44` crit-fail, and Panic prompt work; no Cowardice duration or combat Fear-Save gate |
| Teamster once-per-session Panic Check `[+]` trauma response (30:03–30:56; reconstructed `[5, 16]`) | `ap/rrc-ep7-teamster-once-per-session-panic-adv-gap` | **Partial / Gap #1**: `:roll/panic {:advantage :adv}` works, but no `:trauma-used?` session guard blocks reuse |
| Fear Save at `[-]` rolls literal `[55, 43]` vs `35` → keeps `55` (`:crit-failure`), Stress → `13`, Panic Check literal `8 <= 13` → panics (53:44–54:50) | `ap/rrc-ep7-stacked-fear-dis-55-43-and-panic-8` | Yes (core rank-keep & stacked panic); **Gap #11** for condition effect enforcement |
| PvP Vibechete (`23` vs `40`, `17` dmg AA) shreds `5 AP` suit, deals `12` HP → `1` Wound rolling BOTH Bleeding `7` and Gore `5` (01:09:31–01:12:24) | `ap/rrc-ep7-vibechete-dual-column-wound-gap` | **Gap #5**: `:damage/apply` supports single `:wound-type` only, not dual `[:bleeding :gore]` columns |

---

## Series 2: 3d6 Down The Line — *Mothership: Gradient Descent*

### Episode 00 — Session Zero (`Campaign Intro & Character Generation`, 01:32:13, Aug 12 2025)

| Moment (episode time) | Scenario | Representable? |
|---|---|---|
| Full 4-class creation (Marine, Android `-10` Combat, Scientist `+5` Speed, Teamster), `2/2` Stress, `3/3/2/2` Max Wounds (09:13–34:26) | `ap/dtl-ep00-session-zero-four-class-wizard` | Yes |
| Scientist works backwards through Skill Tree (`Robotics` Master ← `Mechanical Repair` Expert ← `Jury-Rigging` Trained); prereqs enforced (41:13–42:48) | `ap/dtl-ep00-scientist-master-skill-prereq-chain` | Yes |
| Ted picks custom `"Third Man Records"` patch and GM allows two patches (56:08–57:09) | `ap/dtl-ep00-custom-patch-and-double-patch-gap` | **Gap #12**: `:crew/set-patch` rejected; single pack-rolled patch string only |
| Starting credits `2d10 × 10` with double-zeros (`10 + 10 = 20 → 200 cr`) (57:14–58:03) | `ap/dtl-ep00-starting-credits-double-zero-200` | Yes |

### Episode 12 — *Autopsy Turvy* (`02:17:49`, Nov 18 2025)

| Moment (episode time) | Scenario | Representable? |
|---|---|---|
| Thulsa at `19/20` Stress rolls Intellect `37` + Master `Robotics` (`+20` = `57`), literal `52 < 57` → succeeds, avoiding Stress `20` overflow (04:55–05:45, 15:13–15:52) | `ap/dtl-ep12-high-stress-19-red-zone-robotics-52` | Yes |
| Class C Shore Leave pass: Hubble (Sanity `24`, Stress `6`, min `3`) rolls literal `14` → converts `3` Stress to Sanity (`24 → 27`), resets to `3` (49:28–50:38) | `ap/dtl-ep12-shore-leave-sanity-pass-convert-gap` | **Gap #2**: `:crew/shore-leave` rejected (`:engine/unknown-command`); no Stress→Save conversion |
| Class C Shore Leave fail: Thulsa (Sanity `45`, Stress `19`, min `3`) rolls literal `57` → converts `0`, resets to `minStress + 1 (4)` (51:37–52:05) | `ap/dtl-ep12-shore-leave-sanity-fail-reset-plus-one-gap` | **Gap #2**: no `:crew/shore-leave` reset-plus-1 transition |
| Port 10× markup shopping & shared credit split (`2,100 cr` across 4 crew) (27:26–28:14, 01:13:02–01:26:09) | `ap/dtl-ep12-port-markup-and-shared-pool-gap` | **Gap #13**: `:crew/adjust-credits` rejected; no shared crew pool or markup multiplier |
| Android proximity Fear Save `44` at `[-]` rolls literal `[44, 53]` → `44` equals target (fails!) AND is doubles → `:crit-failure` beats `53`; Panic Check literal `20 > 4` holds (02:09:04–02:11:05) | `ap/dtl-ep12-android-dis-equal-target-44-crit-fail` | Yes (rank-keep & strict `< target` exact); **Gap #1** Android `[-]` passed manually |

### Episode 18 — *Saving Private Hubble* (`02:12:31`, Jan 20 2026)

| Moment (episode time) | Scenario | Representable? |
|---|---|---|
| Combat round ticks `bleeding 1` (bypassing armor) while punctured vaccsuit counts down decompression (`4 → 3` rounds) (06:33–08:08, 39:13–40:34, 47:49–47:54) | `ap/dtl-ep18-bleeding-1-and-decompress-countdown-gap` | **Partial / Gap #7**: bleeding bypass works per round; no `:decompress-in` countdown on character |
| Sharp Combat `51` + Military Training `+10` (`61`) with `[+]` rolls literal `[33, 45]` → keeps `33` (`:crit-success`); AA Smart Rifle bypasses `light` cover (`AP 10`) (23:35–25:32, 36:51–37:20) | `ap/dtl-ep18-smart-rifle-crit-33-vs-45-and-aa-light-cover` | Yes |
| Sharp behind `insignificant` cover (`AP 5`) + Vaccsuit (`AP 3`) hit for `11` dmg → both soak & break (`5 + 3 = 8`), `3` dmg to HP (`5 → 2 HP`, `0` wounds) (38:24–39:38) | `ap/dtl-ep18-insignificant-cover-5-plus-vaccsuit-3-vs-11` | Yes |
| First Aid Kit stops bleeding (no roll); Vaccsuit Patch Kit repairs destroyed suit `AP 3 → AP 1` (01:02:04–01:02:46, 01:06:09) | `ap/dtl-ep18-first-aid-clears-bleeding-patch-kit-gap` | **Partial / Gap #4**: `:crew/recover {:kind :bleeding}` works; `:armor/patch` rejected (`:engine/unknown-command`) |
| Short-Term Recovery: David (Body `21`) fails 3 daily Body Saves (`63, 33, 87` → Stress `4 → 7`), then rolls literal `00` (`:crit-success`) to reset HP to max (02:01:39–02:04:26) | `ap/dtl-ep18-short-term-recovery-body-saves-and-00-gap` | **Partial / Gap #3**: Body Saves & `00` crit work, but `:roll/short-term-recovery` rejected (`:engine/unknown-command`) |

### Episode 24 — *Or Not To Be* (Campaign Finale, `01:29:06`, Mar 3 2026)

| Moment (episode time) | Scenario | Representable? |
|---|---|---|
| Sharp at `20/20` Stress takes `+1 Stress` in total darkness → Warden reduces **Fear Save** `-1` (05:24–05:37, 50:59–51:20) | `ap/dtl-ep24-stress-20-overflow-fear-save-gap` | **Gap #8**: `:crew/adjust-stress` hardcodes overflow `:key :sanity`, so confirm reduces Sanity instead of Fear |
| Sharp rolls Panic `19 <= 20` (*Heart Attack* in printed PSG → `-1 Max Wounds`); Book Tables mode preserves entry `19` (54:46–56:02) | `ap/dtl-ep24-heart-attack-panic-19-book-tables-gap` | **Partial / Gap #11**: Book Tables mode suppresses generic text & keeps entry `19`; generic pack lacks Heart Attack `-1 Max Wounds` |
| Multi-hit lethal gunfire (`13, 11, 7, 5` dmg) drives Hubble to `3/3` Max Wounds → `:dying` + hidden Death Save concealed from player view (01:03:19–01:07:37) | `ap/dtl-ep24-multi-hit-max-wounds-hidden-death-save` | Yes |
| Finale hail-mary check (target `58`, must crit-succeed) rolls literal `13` → fails narrative escape despite `13 < 58` (01:12:02–01:13:44) | `ap/dtl-ep24-finale-crit-only-check-13-fails-gap` | **Gap #10**: `:roll/check` has no `:crit-only?` flag, so `13 < 58` reports `:success` |

---

## Series 3: The Weekly Scroll — *TWS Plays 15: MOTHERSHIP 1E — Til Death Do Us Part*

### Episode 15 (`03:06:55`, Nov 11 2024)

| Moment (episode time) | Scenario | Representable? |
|---|---|---|
| Jeb inhales spores, rolls literal `66` on Body Save (crit fail → `+1 Stress` + Panic prompt) + `+2` extra hazard Stress (`2 → 5`) (01:35:35–01:36:16) | `ap/tws-ep15-body-save-66-crit-fail-extra-spore-stress` | Yes |
| Marie fails regular Fear Save (literal `[47, 86]` at `[-]` vs `17` → Stress `2 → 3`), voluntarily triggers Panic Check (reconstructed `12 > 3` → holds) (02:00:29–02:01:25) | `ap/tws-ep15-voluntary-panic-check-after-regular-fail` | Yes |
| Heavy gate `[-]` + ally Help `[+]` cancels to flat Strength check, literal `12 < 53` → success (02:28:51–02:30:00) | `ap/tws-ep15-help-cancels-disadvantage-flat-roll` | **Partial / Gap #15**: flat roll works when caller resolves `:none`; no `[+]`/`[-]` source-cancellation composer |
| Crowbar Strength melee check + `1d5` damage (`4`), plus retroactive Armor AP `2` discovery mid-combat requiring undo (02:45:04–02:46:52, 02:51:58–02:52:31) | `ap/tws-ep15-crowbar-strength-melee-and-retro-armor-gap` | **Partial / Gap #6**: Strength attack & `1d5` free roll work; `:damage/undo` rejected (`:engine/unknown-command`), Save Point fallback required |
| 33-minute opening exploration/RP stretch with zero rolls (14:00–47:19) | — | Supported via notes/map/comms; **Gap #18** no-roll beat log |
