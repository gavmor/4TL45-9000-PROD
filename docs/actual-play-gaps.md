# Actual-Play Gaps — Mothership 1e Corpus (8 Episodes, 3 Series)

Evidence base: **8 recorded Mothership® 1e actual-play episodes (~14.7 hours)** across **3 distinct podcasts, GM styles, and modules**, analyzed from official public `<podcast:transcript>` feeds (Buzzsprout VTT and Anchor/Spotify SRT) kept strictly local in scratch storage. Following the ethics policy from `podcast-to-acceptance-suite.md`, no raw transcripts are redistributed or committed; this document records timestamped analysis, brief attributed paraphrases, code-verified app state, and reconstructed test fixtures.

## Corpus Overview

| Series | Module / System | Episodes Analyzed | Cast & GM Style |
|---|---|---|---|
| **Retro Role Cast** (*Mothership!!! Bug Hunting with RRC*) | *Another Bug Hunt* (Mothership 1e) | Ep 2 (`01:27:19`), Ep 3 (`58:19`), Ep 7 (`01:26:28`) | GM Shawn + 4–5 OSR veterans learning 1e live; high combat/wound/panic density, frequent rule lookups |
| **3d6 Down The Line** (*Mothership: Gradient Descent*) | *Gradient Descent* (Mothership 1e + Bends) | Ep 00 (`01:32:13`), Ep 12 (`02:17:49`), Ep 18 (`02:12:31`), Ep 24 (`01:29:06`) | Warden Jon + 4 procedural OSR players; full Session Zero, Shore Leave economy, cover/vaccsuit combat, campaign finale |
| **The Weekly Scroll** (*TWS Plays 15*) | *Til Death Do Us Part* (Mothership 1e one-shot) | Ep 15 (`03:06:55`) | GM Josh + 3 players; tight horror pacing, 33-minute mechanic-free opening, online roller overlay (`dddice`) |

## Headline Findings

1. **Class Trauma Responses failed at 3 out of 3 tables.** Every single podcast forgot, misread, or had to pause mid-scene to remember Android close-proximity Fear Save Disadvantage (`[-]`), Scientist failed-Sanity-Save `+1 Stress` splash, Marine Panic Fear-Save cascades, or Teamster's once-per-session Panic `[+]`. As The Weekly Scroll's GM put it at `01:25:50`: *"A trauma response is the thing I forget every time I run Mothership."*
2. **Downtime economy (Shore Leave, Short-Term Recovery, 10× port pricing, Medpods) is a major campaign surface missing from 4TL45-9000.** In 3d6DTL Ep 12 and Ep 18, over an hour of table time went to Class C Shore Leave Sanity Saves (`1d5` Stress-to-Save conversion vs `minStress + 1` reset), multi-day `6h` Body Saves to recover Health, and shared crew credit math.
3. **Consumables & armor lifecycle (Stimpacks, First Aid Kits, Vaccsuit Patch Kits, Decompression Countdowns) cause repeated rule lookups.** Both RRC and 3d6DTL paused repeatedly over Stimpack healing/overdose/Advantage duration, First Aid bleeding stop, Vaccsuit puncture decompression clocks, and patching destroyed suits down to `AP 1`.
4. **Core Mothership 1e dice/damage math in 4TL45-9000 already eliminates the worst table stalls.** Our `atlas.core.rules` engine cleanly prevents RRC's `00 = 100%` panic, `98` vs `99` crit-fail confusion, equal-to-target `44/44` lookup (`3d6DTL Ep 12`), 19-damage HP→Wound carryover math (`RRC Ep 2`), and stacked `Insignificant Cover (AP 5) + Vaccsuit (AP 3)` soak (`3d6DTL Ep 18`).

Each gap below records **evidence** (series, episode, timestamp), **current app state** (verified against `src/atlas/core/*.jank`), **proposed change**, and **priority**.

---

## 1. Class Trauma Responses never surfaced or enforced

**Evidence.**
- **RRC Ep 2 (`48:30–48:44`) & Ep 3 (`30:47–31:55`):** Android Frank's player discovers mid-session *"Oh damn, I've been short-selling everybody on the fear then"*; GM and players misread Android's passive Fear-Save `[-]` aura as triggering only on panic, then manually compare Marine and Scientist triggers.
- **RRC Ep 7 (`30:03–30:56`):** Teamster McDuff forgets his once-per-session Panic Check `[+]` trauma response until reminded after already rolling a `5`.
- **3d6DTL Ep 00 (`34:46–36:34`), Ep 12 (`01:37:17`, `02:09:04`), Ep 18 (`01:09:55`, `01:10:49`):** Table manually tracks Android David's proximity `[-]` on every Fear Save and notes Scientist Thulsa narrowly avoiding splashing `+1 Stress` on failed Sanity Saves.
- **TWS Ep 15 (`01:10:28–01:10:39`, `01:25:33–01:26:17`):** GM admits forgetting Trauma Responses every time he runs Mothership; Android Ezra reminds the table after a Fear Save was already rolled.

**Current app state.** `resources/atlas/pack.edn` stores each class's `:trauma` text, and `engine/handle-demand-issue` ([engine.jank](file:///home/antigravity/4TL45-9000-PROD/src/atlas/core/engine.jank#L790-L803)) accepts a single `:advantage` for all seats. There is no per-seat `dis-seat-ids` override, no proximity cue when an Android is in the same zone, no Scientist failed-Sanity-Save splash prompt, no Marine Panic cascade prompt, and no per-session `:trauma-used?` flag on Teamsters.

**Proposed change.** Add `:dis-seat-ids` to `:demand/issue` (auto-suggesting crew in the same deckplan zone as an Android on Fear Saves), queue Warden confirmation prompts when a Scientist fails a Sanity Save (`+1 Stress` to close allies) or a Marine panics (Fear Save demand to close allies), and add a once-per-session `:trauma-used?` toggle (reset on `:session/start`) for Teamster Panic `[+]`.

**Priority: Critical (3/3 series).**

---

## 2. No Shore Leave workflow (Port Class, Sanity Save Stress-to-Save conversion)

**Evidence.**
- **3d6DTL Ep 12 (`26:27–28:52`, `48:33–53:47`):** Crew pays Class C Shore Leave (`2d10 × 100 cr` per person at The Bell), then each PC makes a Sanity Save: Hubble (`14 < 24`) converts `3` Stress into `+3 Sanity` and resets Stress to `minStress (3)`; Thulsa (`57 > 45`) fails, converts `0`, resets to `minStress + 1 (4)`; David (`17 < 25`) converts `4` Stress into `+4 Body` and resets to `3`.
- **3d6DTL Ep 18 (`01:33:06–01:40:50`):** Second Shore Leave (`3,600 cr` for 4 crew); table stops to re-verify whether Shore Leave resets Stress on failure and whether Advantage applies (GM rules Advantage is for Rest Saves, not Shore Leave).

**Current app state.** `engine.jank` has `:roll/rest` (short-rest ones-digit Stress relief) and manual `:crew/adjust-stress`, but no `:crew/shore-leave` command, no Port Class (`A`/`B`/`C`/`X`) cap on Stress-to-Save conversion, and no permanent Save increment from converted Stress.

**Proposed change.** Add `:crew/shore-leave {:character-id :port-class :target-saves}` rolling a Sanity Save: on success convert `1d5` (or Port Class cap on crit success) Stress above `minStress` into chosen Saves and reset to `minStress`; on failure reset to `minStress + 1`; on crit fail relieve nothing and queue a Panic Check.

**Priority: High (recurring across campaign sessions).**

---

## 3. No Short-Term Recovery (`6+` hour rest Body Save → reset Health)

**Evidence.**
- **3d6DTL Ep 18 (`01:28:49–01:28:59`, `02:01:39–02:04:26`):** After combat, all 4 crew roll repeated daily Body Saves (`6+` hours rest) to reset Health to max while leaving Wounds intact; failed Body Saves accrue `+1 Stress` each (David fails `63`, `33`, `87` gaining `+3 Stress` before rolling `00` to recover full Health).

**Current app state.** `handle-crew-recover` ([engine.jank](file:///home/antigravity/4TL45-9000-PROD/src/atlas/core/engine.jank#L458-L475)) adds flat `:amount` HP with no Body Save roll and no Stress penalty on failure.

**Proposed change.** Add `:roll/short-term-recovery {:character-id :advantage}` rolling a Body Save: on success reset `:health :current` to `:max` (wounds unchanged); on failure add `+1 Stress` (and Panic prompt on crit fail).

**Priority: High.**

---

## 4. No Consumable / Medical / Suit-Patch commands (Stimpacks, First Aid, Patch Kits)

**Evidence.**
- **RRC Ep 2 (`23:19–24:26`, `01:00:16–01:03:26`):** NPC Marine jams a Stimpack into Humphrey (`-1 Stress`, `[+]` on all rolls for `1d10` rounds, `+1d5` HP — not wounds — plus `1d10` overdose check under doses taken in 24h or Death Save!).
- **RRC Ep 2 (`01:18:49–01:19:42`) & Ep 3 (`08:50–09:43`):** GM initially house-rules First Aid Kit to heal `1d5` HP, then corrects in Ep 3 to stop Bleeding only.
- **RRC Ep 7 (`01:20:04–01:20:54`):** Humphrey gets a 2nd Stimpack same day (`1d10` overdose risk explicitly called out), plus First Aid Kit bandages to stop bleeding.
- **3d6DTL Ep 18 (`14:26–15:38`, `01:01:59–01:02:46`, `01:06:09`):** Sharp applies First Aid Kit to Hubble (no roll, clears `bleeding 1`) and helps apply a Vaccsuit Patch Kit (`1 turn`, restores destroyed Vaccsuit from `AP 3` to patched `AP 1`).

**Current app state.** `:crew/recover {:kind :bleeding}` clears bleeding, but there is no `:item/use` consumable spend, no `:stimpacks-24h` dose counter or overdose roll, no timed `[+]` buff tracker, and no `:armor/patch` command to restore destroyed armor at reduced `AP 1`.

**Proposed change.** Add `:item/use` (with built-in handlers for Stimpack, First Aid Kit, and Patch Kit), track `:stimpacks-24h` and timed round buffs on the character, and add `:armor/patch` setting `:destroyed? false :ap 1 :patched? true`.

**Priority: High (2/3 series, repeated rule lookups).**

---

## 5. Multi-column Wound weapons (`Bleeding + Gore`) not representable in one hit

**Evidence.**
- **RRC Ep 2 (`01:09:18`, `01:12:58`, `01:15:59–01:16:18`):** Vibechete and Smart Rifle specify *"when dealing a wound, roll on both the bleeding and gore columns"*; McDuff rolls Bleeding `7` (severed leg, Bleeding +5) AND Gore `1` (vomits, `[-]` next action).
- **RRC Ep 7 (`01:11:55–01:12:24`):** PvP Vibechete wound rolls both Bleeding `7` and Gore `5` simultaneously.

**Current app state.** `apply-damage-to-char` ([engine.jank](file:///home/antigravity/4TL45-9000-PROD/src/atlas/core/engine.jank#L660-L717)) accepts only a single keyword `:wound-type` (`:blunt`/`:bleeding`/`:gunshot`/`:fire`/`:gore`).

**Proposed change.** Accept `:wound-types [:bleeding :gore]` (preserving single `:wound-type` shorthand) so one wound rolls and queues prompts for every listed column.

**Priority: High.**

---

## 6. Retroactive Armor AP discovery & single-hit damage undo

**Evidence.**
- **RRC Ep 2 (`33:07–33:45`) & Ep 3 (`06:43–06:50`):** Hazard Suit destruction missed during Ep 2 fight and applied retroactively in Ep 3 (*"that's new"*).
- **3d6DTL Ep 18 (`31:02–31:41`, `37:06–37:20`, `38:36–39:38`):** Cover downgraded mid-fight (`light` AP 10 → `insignificant` AP 5) stacked with Vaccsuit AP 3 against 11 dmg (works in `rules/apply-damage`!).
- **3d6DTL Ep 24 (`01:06:56–01:07:37`):** Hubble reaches 3/3 wounds, then remembers his Vaccsuit (`AP 3`) — Warden rules the first hit punctured it so later hits got no soak.
- **TWS Ep 15 (`02:51:58–02:52:31`):** *"We've made great mistakes. We have armor."* Table pauses combat to retroactively subtract `AP 2` and refund `5 HP` after forgetting heavy work clothes.

**Current app state.** `rules/apply-damage` ([rules.jank](file:///home/antigravity/4TL45-9000-PROD/src/atlas/core/rules.jank#L171-L260)) accurately handles `DR → Cover AP → Armor AP` and AA bypass using pack `:cover-presets` (`insignificant`/`light`/`heavy`). However, `:damage/apply` has no ad-hoc `:cover-ap` override and no lightweight `:damage/undo` (only full-room `:save/restore` or `:replay/resume`).

**Proposed change.** Surface worn Armor AP prominently on the OPS damage composer and add one-click "Undo last hit" (or auto-checkpoint before `:damage/apply`) so retroactive armor corrections never require manual HP math.

**Priority: High (3/3 series).**

---

## 7. Vaccsuit puncture / decompression round countdown not wired to armor destruction

**Evidence.**
- **3d6DTL Ep 18 (`06:33–06:46`, `39:13–40:34`, `47:49–47:54`):** Both Hubble (`1` round) and Sharp (`4` rounds) suffer punctured vaccsuits when armor AP is breached in vacuum; table manually tracks remaining decompression rounds each combat round alongside bleeding.
- **3d6DTL Ep 24 (`01:07:18–01:07:41`):** Punctured vaccsuit in vacuum immediately triggers freezing/decompression hazard.

**Current app state.** `handle-encounter-next-round` ([engine.jank](file:///home/antigravity/4TL45-9000-PROD/src/atlas/core/engine.jank#L809-L840)) ticks `:bleeding` and `:death-save-in`, while `:timer/start` tracks wall-clock seconds rather than encounter rounds. Armor destruction does not flag suit breach or start a round countdown in vacuum (`:env :atmosphere :vacuum`).

**Proposed change.** When `:armor-destroyed?` fires on a sealed suit while the zone/room atmosphere is `:vacuum` or `:toxic`, prompt the Warden to roll decompression rounds (`:decompress-in`) and tick it down inside `:encounter/next-round`.

**Priority: Medium.**

---

## 8. Stress Overflow (`> 20`) hardcodes `:sanity` instead of circumstance-selected Stat/Save

**Evidence.**
- **3d6DTL Ep 24 (`05:24–05:37`, `50:59–51:20`):** Sharp starts at `20/20` Stress. When the lights cut to total darkness and everyone takes `+1 Stress`, Warden Jon deducts `-1` permanently from Sharp's **Fear Save** (matching the darkness trigger).

**Current app state.** `handle-crew-adjust-stress` ([engine.jank](file:///home/antigravity/4TL45-9000-PROD/src/atlas/core/engine.jank#L446-L452)) hardcodes `:payload {:amount overflow :key :sanity}`, and `handle-prompt-confirm` ([engine.jank](file:///home/antigravity/4TL45-9000-PROD/src/atlas/core/engine.jank#L736-L744)) ignores any `:key` argument on the confirm command.

**Proposed change.** Allow `:key` on both `:crew/adjust-stress` and `:prompt/confirm` for `:stress-overflow` prompts so the Warden picks the circumstance-matching Stat or Save.

**Priority: Medium.**

---

## 9. No NPC / Hostile statblock tracker (Combat, Instinct, Wounds, AP, Enemy Bleeding)

**Evidence.**
- **RRC Ep 2 (`32:16`, `01:10:09–01:11:22`, `01:12:19–01:16:18`) & Ep 7 (`20:24–21:45`, `52:22`):** Carcinid (`AP 30`, multiple Wounds, Bleeding +5) and NPC Marines Knight & Bags (ammo/stimpacks) tracked ad-hoc on paper.
- **3d6DTL Ep 18 (`24:50–25:48`, `47:01–47:45`, `58:13–58:34`):** Security Androids taking `23`, `31`, `29` AP damage, wound rolls, and bleeding tracked outside character sheets.

**Current app state.** `:characters` holds PC sheets (capped at 8 by `:crew/limit`) with no lightweight `:hostiles` / `:npcs` list (`Combat`, `Instinct`, `HP/Wounds`, `AP/DR`, `Bleeding`, `Loyalty`).

**Proposed change.** Add a Warden-only `:hostiles` roster (stripped by `visibility/visible-state-for`) supporting Combat/Instinct checks, AP/Wound tracking, and `:encounter/next-round` bleeding ticks.

**Priority: Medium.**

---

## 10. Critical Success combat rulings & "Critical-Only" hail-mary checks

**Evidence.**
- **RRC Ep 2 (`51:35–52:49`) & Ep 7 (`19:52–21:14`):** `00` and `11` critical successes ruled to ignore armor (and deal a bonus wound on `11`).
- **TWS Ep 15 (`02:50:55–02:51:04`):** `11` critical success doubles weapon damage.
- **3d6DTL Ep 12 (`02:11:22–02:12:06`):** Critical success relieves `1 Stress`, transferred to an ally when the roller is already at `minStress`.
- **3d6DTL Ep 24 (`01:12:02–01:13:44`):** Finale hail-mary check requires a Critical Success (`11`/`22`/`33`/`44`/`55`/`00` under `58`); rolling `13` is a regular success and therefore fails the escape.

**Current app state.** `rules/judge` accurately returns `:crit-success`, and `after-check` leaves Stress unchanged. There is no optional crit-effect cue (ignore armor / double damage / `-1 Stress`), and `:roll/check` has no `:crit-only?` flag.

**Proposed change.** Add optional `:crit-only? true` to `:roll/check` (failing non-crit successes without changing standard d100 rules) and a Warden quick-action strip on `:crit-success` rolls (Ignore Armor / Double Damage / Relieve 1 Stress).

**Priority: Medium.**

---

## 11. Panic & Wound Conditions lack duration tracking, mechanical gates, and printed-PSG parity

**Evidence.**
- **RRC Ep 7 (`00:03–00:25`, `28:46–29:25`, `49:22–49:44`, `01:06:32–01:08:28`):** Table repeatedly checks how long *Cowardice* lasts and enforces a Fear Save gate before McDuff can engage in combat.
- **3d6DTL Ep 18 (`01:34:48`, `01:42:07`) & Ep 24 (`05:53–06:03`, `46:32`, `55:31–56:00`):** *Snapped Vertebrae* imposes global `[-]` on all rolls (which Warden explicitly waives on a calm task), *Suspicious* lasts 1 week, and Panic `#19` (*Heart Attack* in printed PSG) lowers Max Wounds by `1` (whereas 4TL45-9000's generic pack `#19` is *UNMOORED* `-1d10 Sanity`; Book Tables mode correctly suppresses generic text and prints entry `#19`!).

**Current app state.** `:conditions` stores `{:id :name :notes :source}` without `:duration`, `:global-dis?`, or `:gate` metadata, and `:roll/check` does not surface active condition reminders.

**Proposed change.** Add optional `:duration`, `:modifier` (`:dis-all`, `:combat-fear-gate`), and inline condition badges on the roll panel (suppressible per roll when the Warden waives a penalty).

**Priority: Medium.**

---

## 12. Custom / 3rd-party Patches, multiple patches, and post-creation retro-rolling

**Evidence.**
- **3d6DTL Ep 00 (`56:08–57:09`):** Teamster player requests a custom `"Third Man Records"` patch; Warden lets him keep two patches.
- **RRC Ep 3 (`43:20–44:11`):** Android Frank never rolled a patch at creation; retro-rolls `55` (*"Keep Well Lubricated"*) mid-session #3.
- **TWS Ep 15 (`11:26–11:45`):** Player uses a 3rd-party *Rim Bound Transmissions* patch (*"White Rabbit"*).

**Current app state.** `:wizard/commit` populates single string fields `:trinket` and `:patch` from `pack.edn`; there is no `:crew/set-patch` or `:crew/set-trinket` command and no multi-patch support.

**Proposed change.** Add `:crew/update-bio {:character-id :trinket :patches}` accepting custom strings or `:roll? true` retro-rolls.

**Priority: Medium (3/3 series).**

---

## 13. Credits ledger, shared crew pool, and port price multipliers (`10×`)

**Evidence.**
- **3d6DTL Ep 00 (`58:05–58:19`), Ep 12 (`27:26–28:14`, `43:24–44:38`, `01:13:02–01:26:09`), Ep 18 (`01:35:09–01:36:52`, `01:55:11–01:55:42`):** Extensive port shopping with `10×` markup (Medpod `60,000 cr`, Mag Boots `3,500 cr`, Geiger Counter `200 cr`, Flare Gun `250 cr`, Pulse Rifle mag `500 cr`, Patch Kit repair `750 cr`), selling `10,000 cr` artifacts, maintaining a shared crew pool (`6,000 → 2,400 cr`), and splitting `2,100 cr` four ways (`550 cr` each).

**Current app state.** Characters hold a static `:credits` number set at creation; there is no `:crew/adjust-credits`, no shared `:treasury` / crew pool, and no port-markup calculator.

**Proposed change.** Add `:crew/adjust-credits`, a room-level `:crew-credits` pool with split-evenly helper, and an optional `:price-multiplier` setting for frontier ports.

**Priority: Medium.**

---

## 14. Module-specific secondary tracks (*Gradient Descent* Bends `0–100`)

**Evidence.**
- **3d6DTL Ep 12 (`05:29`, `01:07:28–01:08:47`, `01:44:24–01:45:19`), Ep 18 (`01:36–02:36`, `01:11:48–01:12:00`, `01:15:07–01:15:54`, `01:40:56–01:42:12`), Ep 24 (`04:01–04:42`, `08:01–08:16`):** Every session opens with roll-over `1d100 > Bends` checks for all 4 PCs, custom Bends triggers (`+2 Stress` seeing androids die; Fear Save when an ally returns), and `1d5` Bends recovery off-station.

**Current app state.** Characters support free-text `:traits` with `:uses`/`:used`, but no custom numeric tracks (`:tracks`) or roll-over d100 checks.

**Proposed change.** Add optional per-character `:tracks [{:id :name :current :max :roll-mode :over|:under}]` so module clocks like Bends, Radiation, or Infection live natively on sheets.

**Priority: Medium (module-specific).**

---

## 15. Advantage + Disadvantage cancellation (`Help`) & voluntary Stress/Panic provenance

**Evidence.**
- **TWS Ep 15 (`02:00:45–02:01:23`, `02:29:03–02:29:20`):** Ally Help (`[+]`) cancels heavy-gate Disadvantage (`[-]`) into a flat roll; player volunteers a Panic Check on a regular failed Fear Save.
- **3d6DTL Ep 18 (`01:47:32–01:47:46`):** Artifact `[+]` cancels Spinneret `[-]` into a flat roll.
- **RRC Ep 3 (`03:56–04:18`) & Ep 7 (`01:14:42–01:15:12`):** Player-initiated voluntary Stress and voluntary Panic Check.

**Current app state.** `:roll/panic` already works on demand at any time, and `:crew/adjust-stress` adjusts stress, but `:roll/check` takes only a single resolved `:advantage` keyword (no stacked source list / auto-cancellation) and `:crew/adjust-stress` records no `:reason` field.

**Proposed change.** Accept optional `:adv-sources` / `:dis-sources` (auto-canceling to `:none` when both non-empty) and optional `:reason` string on `:crew/adjust-stress`.

**Priority: Low-Medium.**

---

## 16. Vehicle / Ship stat checks & mid-session weapon/gear looting

**Evidence.**
- **RRC Ep 2 (`01:20:49–01:21:53`):** APC Strength `35` check at `[-]` critically fails, triggering a Panic Check on the driver.
- **RRC Ep 3 (`53:50–55:05`) & TWS Ep 15 (`02:15:34–02:15:45`):** Crew loots a Hand Welder, Nail Gun (`1d5`), and a Combat Shotgun with `2/4` rounds loaded from a corpse.

**Current app state.** `:roll/check` requires an existing `:character-id`, and there is no `:crew/add-weapon` or `:crew/add-item` command for looting gear with partial ammo.

**Proposed change.** Add `:crew/add-weapon` (supporting partial `:shots`) and allow `:roll/check` to accept an optional `:override-target` + `:actor-label` for vehicle/ship checks linked to a pilot's Stress.

**Priority: Low.**

---

## 17. Ad-hoc free rolls & Strength-based melee attacks (Representable; UX polish only)

**Evidence.**
- **RRC Ep 3 (`14:06`, `17:23`) & Ep 7 (`16:19`):** `1d20` gallons pumped (`1`), `50/50` system checks.
- **TWS Ep 15 (`02:45:04–02:46:52`):** Teamster swings Crowbar using Strength check (`:roll/check {:kind :stat :key :strength}`) and rolls `1d5` damage (`:roll/free {:formula "1d5"}`).

**Current app state.** Both `:roll/free` and `:roll/check` on `:strength` work cleanly today. Only coupling `:crew/fire-weapon` to a combat/damage roll is absent.

**Priority: Low.**

---

## 18. No-roll rulings & long mechanic-free stretches

**Evidence.**
- **RRC Ep 3 (`33:30–33:48`) & Ep 7 (`06:51`):** GM explicitly waives rolls for Android console checks and slow APC driving.
- **3d6DTL Ep 00 (`08:03–08:40`) & Ep 18 (`01:02:04`):** Warden states OSR no-roll philosophy and waives roll for First Aid Kit.
- **TWS Ep 15 (`14:00–47:19`):** 33-minute atmospheric opening with zero dice rolls (character intros, room exploration, gear chatter).

**Current app state.** `:note/add`, `:comms/send`, `:mail/send`, `:map/reveal-zone`, `:map/move-token`, and `:env/set` already support idle/exploration stretches well; only an explicit "No-Roll Ruling" timeline marker is absent.

**Priority: Low.**

---

## Coverage Ceiling

Across all 8 episodes (~14.7 hours, 3 independent tables), the following Mothership 1e / 4TL45-9000 subsystems were **heavily exercised**:
- Character creation (`2d10+25` stats, `2d10+10` saves, class bonuses/choices, skill tree prerequisites, loadouts, trinkets/patches, starting credits)
- d100 Stat & Save checks (`< target`, `00` crit, `99` crit fail, doubles, `[+]`/`[-]`, single skill bonus)
- Stress accumulation, Stress `20` overflow, Panic Checks (`d20 > Stress`), Panic conditions, and Class Trauma Responses
- Damage pipeline (`DR`, Cover AP, Armor AP, Anti-Armor, HP→Wound carryover, Wound tables, Bleeding per round, hidden Death Save at max wounds)
- Downtime recovery (Shore Leave Sanity Saves, Short-Term Recovery Body Saves, Rest Saves, port shopping)

The following 4TL45-9000 subsystems **hit the coverage ceiling** (never exercised in these 8 podcast episodes; validated only by rules-text scenarios `1–18` in `src/atlas/core/scenarios.jank`):
- Interactive live Puzzles (`KEYPAD`, `WIRES`, `DIALS`, `PASSWORD` — tables resolved locks/hacking via narrative or single skill checks)
- Shipboard private Mail & multi-channel Comms (`:mail/send`, `:comms/create-channel` — tables played verbally at one mic, though 3d6DTL Ep 24 `36:20` briefly switched radio channels in fiction)
- X-Card & Check-In safety signals (`:safety/signal`, `:safety/checkin` — handled off-mic / pre-session)
- Multi-deck map switching (`:map/switch-deck`) and Save Point replay scrubbing (`:save/mark`, `:replay/resume` — VTT/app-native features)

---

## Bookkeeping Counters — Standing Scoreboard

Scoring methodology from `podcast-to-acceptance-suite.md`: one count per distinct timestamped instance per episode.

1. **Audits** — verbal Stress, HP, Wounds, Ammo, or Credit totals recited aloud to re-sync state.
2. **Retro** — retro-reconstructions of forgotten Stress, Armor destruction, Patches, or Trauma Responses.
3. **Prices** — credit costs, port markups, or training/service menus recited aloud before deciding.
4. **Teach** — rulebook lookups, math disputes (`00`, doubles odds, AP vs DR, carryover), or rules re-taught mid-scene.
5. **Owed** — unresolved conditions, missing sheets/patches, owed saves, or deferred debts carried at episode end.

| Episode | Audits | Retro | Prices | Teach | Owed | Note |
|---|---:|---:|---:|---:|---:|---|
| RRC Ep 2 (*Another Bug Hunt*) | 5 | 3 | 1 | 9 | 3 | First combat: Armor AP, AA Vibechete, HP→wound carryover, `00` crit, Stimpack overdose, surprise/initiative all looked up live; Humphrey's destroyed suit & wound roll deferred |
| RRC Ep 3 (*Another Bug Hunt*) | 6 | 5 | 0 | 4 | 2 | Opening Stress audit (`3→4`), retroactive destroyed Hazard Suit, First Aid correction, Android Trauma Response realization, `99` crit-fail missed, retroactive patch `55` roll |
| RRC Ep 7 (*Another Bug Hunt*) | 4 | 3 | 0 | 5 | 3 | Cowardice duration & combat Fear-Save gate, forgotten Teamster Panic `[+]`, dual Bleeding+Gore wounds, ammo/mag audit, PvP paralysis carried out |
| 3d6DTL Ep 00 (*Gradient Descent* Session 0) | 4 | 0 | 2 | 8 | 1 | Full 4-player creation teach: `< target` rule, HP/Wound cycle, hidden Death Save, Trauma Responses, Skill Tree prereqs & training time, starting credits `00=200` |
| 3d6DTL Ep 12 (*Gradient Descent* — Shore Leave) | 6 | 2 | 7 | 5 | 2 | Opening 19/20 Stress audit, Class C Shore Leave rules & `1d5` rounding, 10× port pricing (Medpod, Mag Boots, ammo, flare gun, stretcher), shared credit split, equal-to-target `44/44` crit lookup |
| 3d6DTL Ep 18 (*Gradient Descent* — Combat + Downtime) | 7 | 3 | 5 | 6 | 2 | Opening Bends/Stress audit, Cover AP (`10→5`) + Vaccsuit AP `3` lookup, decompression rounds (`4→3`), Vaccsuit Patch Kit (`AP 3→1`), Medpod `60k` price correction, Shore Leave & 4× Body Save recovery |
| 3d6DTL Ep 24 (*Gradient Descent* Finale) | 4 | 3 | 0 | 3 | 1 | Opening Bends/Stress (`20/20`) audit, forgotten Bends stress on ally death, Stress-20 overflow `-1 Fear`, Heart Attack `#19` (`-1 Max Wounds`), forgotten Vaccsuit AP on lethal hit |
| TWS Ep 15 (*Til Death Do Us Part*) | 3 | 3 | 0 | 4 | 1 | Android Trauma Response forgotten (`01:25:50`), Help canceling `[-]` lookup, voluntary Panic Check rule check, retroactive Armor AP `2` refund mid-combat (`02:51:58`) |
| **Total (8 episodes)** | **39** | **22** | **15** | **44** | **15** | **High bookkeeping load across all 3 tables — highest recurrence: Trauma Responses (3/3), Armor AP/Undo (3/3), Patches (3/3), Downtime/Consumables (2/3)** |
