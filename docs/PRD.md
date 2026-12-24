# 🛰️ 4TL45-9000 — Remake PRD

> [!NOTE]
> **What this is.** Product requirements for **rebuilding 4TL45-9000**, a browser "ship terminal" for running **Mothership® 1e** sessions. Players use it from their phones or laptops. The **Warden** (the game master) runs the ship from a full-page desktop command console. This PRD replaces the 2026-07-05 build spec. It also keeps everything worth keeping from the first build (the "legacy" build of 2026-09-24), so that an AI coding agent can carry out the remake end to end, stopping at the human gates.
>
> This copy lives in the portable project kit and is **the canonical PRD**. A snapshot of the v1.0 draft stays in Andrés' Obsidian vault (`Estudio/Mothership/`), where the project started.

| | |
|---|---|
| Product | **4TL45-9000** (read "ATLAS-9000"): "an unofficial virtual ship terminal compatible with Mothership® RPG" |
| Tagline | *YOUR SHIP SYSTEMS ARE ONLINE. TRY NOT TO DIE.* |
| Codename | Mothership Terminal |
| Owner | Andrés: product owner, Warden and playtest lead |
| Document | PRD v1.1, 2026-09-26. v1.0 was written after a full audit of the legacy build plus the owner's answers on direction; v1.1 adapts it to the portable kit (paths, tooling) |
| Build target | Fresh start on the same stack, in this project folder. The legacy build ships as `reference/legacy-v0.bundle` (tag `legacy-v0`, commit `e444e8a`) as **optional reference**: reuse it, learn from it or ignore it |

---

---

## 1. Background: why a remake

### 1.1 Timeline

| Date | Event |
|---|---|
| 2026-07-05 | `Idea.txt` pitch (in Spanish) → the first build spec with decision log #1–#32 |
| 2026-09-22 | Design boards created: 3 shell studies, then 17 screens (2a–2q) with build briefs. Mothership 1e books converted to Markdown (now in `private/rules-reference/`) |
| 2026-09-24 | Legacy build: phases 0–6 in one push (8 commits; the baseline commit alone was ≈14k lines including the lockfile). All checks green, Docker image verified, **no gate held** |
| 2026-09-26 | The owner reviews the result and decides to remake it on the same stack. This PRD |
| 2026-09-26 | Portable project kit created (this folder): the PRD, the installers, the legacy bundle and the private rules reference |

### 1.2 What the legacy build got right (keep the approaches)

The PRD keeps these *approaches* (§10). The legacy *code* behind them is optional: reuse it, adapt it or rewrite it.

- **Event-sourced core.** One pure reducer (`reduce`) is shared by server, client and replay. Every mutation is a `Fact` in an append-only per-room log.
- **Server-authoritative intents.** Every client message is Zod-validated, role-guarded, turned into facts, and only then broadcast.
- **Fog of war in three pure functions** (`visibleStateFor`, `visibleFactFor`, `visibleHistoryFor`), with tests that serialize player payloads and assert the secrets are absent.
- **Robust reconnection.** A client outbox, resume tokens, rejoin, and "the server's log wins".
- **Real hardening.** Rate limits, upload sniffing by magic bytes, sandboxed CSP on uploads, security headers, telemetry off by default, and zero third-party requests from the browser (fonts are self-hosted).
- **Real ops.** One bundled Docker image with no `node_modules`, Litestream backup with a tested restore, and a load test (p95 propagation 1.8 ms at 10 rooms × 6 clients).
- **EN/ES** with a CI parity check (400 keys), REDUCE FX, and the LOG as the accessibility mirror.

### 1.3 What went wrong (fix it)

| Area | Found in the 2026-09-26 audit | Remake response |
|---|---|---|
| **Look & feel** | The player UI is a phone inside a hardware bezel, floated in the middle of desktop windows. Readability needed a late fix: the vignette erased the edge labels, labels were 9 px, and muted text sat at 2:1 contrast. The Warden console is a narrow, tabbed page with 9 px labels that uses browser `prompt()`/`confirm()`. Every sprite, deckplan and audio slot is still a placeholder | A new **"ship-systems access" dashboard** language (§7). The Warden console is desktop-first and full-viewport. The crew terminal is full-bleed on phones and a full-page dashboard on desktop. A legibility floor. Placeholders that look intentional (glyphs, procedural audio) |
| **Playability** | There is **no UI to enter or edit a character**: every sheet is stuck at default stats of 30, and the `sheet:create` intent is never used. Players cannot pick advantage or add a skill bonus. "Demand a roll" is hard-coded to a Fear save. Crew tokens cannot be assigned to players. Token labels cannot be set | A crew roster, guided creation, a manual editor, a full roll panel, a demand-roll composer, and token ownership and labels (§8) |
| **Rules fidelity** | Panic rolls 2d10 vs Stress; 1e uses the d20 Panic Die. Panic triggers on failed Fear/Sanity saves; 1e triggers on critical failures and on Warden or player calls. Advantage keeps the lowest *number*; 1e keeps the best *result*. The 90–99 auto-fail is missing. Armor is a pool that depletes; 1e uses an AP threshold where armor is destroyed by any hit ≥ AP, plus DR and anti-armor. Also missing: skill bonuses, minimum Stress, Stress overflow, Rest Saves, the wounds table, death saves, bleeding and trauma responses | A faithful 1e engine (§5) with explicit test vectors |
| **Process** | The style-tile sign-off, the asset approvals and Playtest Zero never happened. Hardening and release work was done before anyone played the game | Blocking gates (§12). Play comes before polish |

> [!NOTE]
> **Owner feedback, 2026-09-26**
> "Better design, probably we could use more like a dashboard access style on a tech level. The warden screen should have been a full webpage from start not mobile."

---

## 2. Product vision

### 2.1 Vision statement

4TL45-9000 turns every device at the table into a node of the same failing ship computer. Players **access** their crew terminal; the Warden **commands** the ship from a full console. The app handles the bookkeeping of Mothership 1e (rolls, Stress, Panic, damage, wounds) so the table can focus on dread. Everything is diegetic, legible, and fast enough that the tool disappears into the fiction.

### 2.2 Goals and success measures

| # | Goal | Success measure |
|---|---|---|
| G1 | **Feel right.** An immersive, legible, consistent tech-dashboard terminal | Gate 1 approved; ≥ 4/5 average table rating for "feels like a ship terminal" at Playtest Zero; zero readability complaints |
| G2 | **Play without paper.** A Warden can run a full 1e one-shot without paper sheets | Playtest Zero finishes with no blocking bug; every roll, Stress change, Panic, damage and wound is handled in-app |
| G3 | **Sell the horror pacing** | Reveal a zone, fire an event, confirm a panic or start a countdown in ≤ 2 clicks from OPS |
| G4 | **Prep fast** | A one-shot room is ready (room, deckplan with zones, crew joined and created) in < 10 minutes |
| G5 | **Trust** | Server-authoritative; airtight fog of war; truly anonymous safety tools |
| G6 | **Portfolio and cloud practice** | Clean, documented and deployable (Docker at home → AWS path, part of Andrés' AWS SAA-C03 study plan) |

### 2.3 Non-goals (v1)

Voice or video (tables already use Discord), other RPG systems, native apps (the PWA covers it), AI features, full tactical combat (line of sight, initiative), the ship manifest (v2), a module/content marketplace, public sharing of user content, and a TV "main viewscreen" mode. See §13.

### 2.4 Product principles

1. **The Warden is in charge.** Automation *proposes* consequences as prompts; the Warden confirms, adjusts or holds. Only unambiguous bookkeeping is applied automatically.
2. **Diegetic but legible.** The fiction lives in the chrome; the data stays crystal clear.
3. **Mechanics are numbers, words are content.** Rules math lives in code; official text lives in content packs (§6).
4. **Everything is an event.** Every change is logged, replayable, and mirrored as plain text in the LOG.
5. **Phones are first-class players; desktops are first-class Wardens.**
6. **Play before polish.** Vertical slice → table test → Playtest Zero → breadth → hardening.

---

## 3. Users, surfaces and flows

### 3.1 Personas

| Persona | Context | Needs |
|---|---|---|
| **Warden** (Andrés) | Runs one-shots and campaigns online (Discord voice plus this app) on a 1440–1920 px desktop. Preps rooms before sessions | Fast pacing controls, every character's state at a glance, zero bookkeeping, private notes, hidden rolls |
| **Player** | Joins from a phone in portrait or from a laptop. May be new to Mothership | No account, big tap targets, clear numbers, the rules handled for them, immersion |
| **Self-hoster** (secondary) | Runs their own instance with `docker compose` | One image, a documented backup and restore, telemetry off |

### 3.2 Surfaces

| Surface | Route | Primary device | Layout | Identity |
|---|---|---|---|---|
| Home (#51) | `/`, `/news/:slug`, `/updates`, `/signin`, `/admin/news` | Any | Public front door: news, release notes, JOIN WITH CODE, WARDEN CONSOLE, SIGN IN. The pages are listed in `docs/design/SITEMAP.md` | None (the admin is the instance owner) |
| Access screen | `/join` (`/?code=XXXXXX` redirects here) | Phone | Full-bleed boot, then code and callsign entry | None |
| Crew terminal | `/crew` after joining | Phone first; also tablet and desktop | Phone: one program at a time plus the F-key bar. ≥ 1024 px: a multi-panel dashboard | Resume token (localStorage) |
| Warden console | `/warden`, `/warden/room/:id/:module` | Desktop ≥ 1280 px | A full-viewport command dashboard | Anonymous Warden cookie, or magic-link account |
| Privacy | `/privacy` | Any | Document | None |
| Style tile | `/styletile` (dev builds only) | Any | A reference of every primitive | None |

### 3.3 Session flow

```mermaid
sequenceDiagram
    autonumber
    actor W as Warden (desktop)
    participant S as 4TL45 server
    actor P as Player (phone)
    W->>S: open /warden (anonymous cookie or magic link)
    W->>S: create room (one-shot or campaign)
    S-->>W: room + 6-char code, invite link, QR
    P->>S: /?code=7QX4KD → boot → ACCESS CODE → CALLSIGN
    S-->>P: ACCESS GRANTED (seat + resume token) + full sync
    P->>S: create a character (guided) or claim a pre-rolled one
    W->>S: START SESSION
    loop play
        P->>S: intents (rolls, sheet edits, token moves, comms, safety)
        W->>S: intents (reveals, events, damage, prompts, timers)
        S-->>P: visible facts only (fog of war)
        S-->>W: every fact
    end
    W->>S: END SESSION → survivors +1 High Score (Warden confirms)
```

### 3.4 Room lifecycle

```mermaid
stateDiagram-v2
    [*] --> lobby: create
    lobby --> live: START SESSION (session n+1)
    live --> ended: END SESSION
    ended --> live: START SESSION
    lobby --> expired: one-shot, not kept, 24 h idle
    ended --> expired: one-shot, not kept, 24 h idle
    expired --> [*]
    lobby --> [*]: DELETE (explicit, confirmed)
    ended --> [*]: DELETE (explicit, confirmed)
```

"KEEP" (the legacy "SAVE") marks a one-shot as exempt from expiry. Campaign rooms never expire.

---

## 4. Glossary

| Term | Meaning |
|---|---|
| **Warden** | Mothership's game master. The only authenticated role |
| **Crew / player** | A person at the table. Anonymous; identified by a *seat* |
| **Seat** | A connection identity in a room (display name, resume token). It controls at most one active character |
| **Character** | A crew member's sheet. Exists independently of seats (roster, claim/assign, archive) |
| **Stats** | Strength, Speed, Intellect, Combat. Rolled under on d100 for **Stat Checks** |
| **Saves** | Sanity, Fear, Body. Rolled under on d100 to resist trauma |
| **Skill** | Trained (+10), Expert (+15) or Master (+20), added to the target of a relevant roll |
| **[+] / [-]** | Advantage / disadvantage: roll twice, keep the best / worst result. Both together cancel out |
| **Critical** | Doubles on a d100 check. 00 is always a critical success; 99 is always a critical failure |
| **Stress** | Rises by 1 on every failed check or save. Has a **Minimum Stress** (starts at 2) and a max of 20 |
| **Panic Check** | d20 (the Panic Die) vs current Stress. Rolling above Stress holds; rolling at or under it panics and looks up the rolled entry |
| **Rest Save** | A save against the worst Save that relieves Stress by the ones digit on a success |
| **Health / Wounds** | Health falls to 0 → +1 Wound (roll on the wound table by damage type). Max Wounds → Death Save |
| **AP / DR / AA** | Armor Points (a threshold); Damage Reduction (always subtracts first); Anti-Armor (ignores and destroys armor) |
| **Cover** | Environmental protection with AP (and sometimes DR) that works like armor |
| **Bleeding N** | N damage per round until treated |
| **Death Save** | A hidden d10 the Warden rolls when max Wounds are reached; revealed when someone checks the character's vitals |
| **Condition** | A lasting effect (from panic, wounds or the Warden) until treated |
| **Trauma response** | A class-specific rule that ripples to nearby crew (§5.8) |
| **High Score** | The number of sessions a character has survived |
| **Range bands** | Adjacent (< 1 m), Close (≈ 5–10 m), Long (≈ 20–100 m), Extreme (> 100 m) |
| **Room / session** | A game space with an invite code / one sitting of play inside a room |
| **Intent / Fact** | Client request (untrusted) / validated, appended change (the log alphabet) |
| **Prompt** | A rules consequence waiting for the Warden's decision (panic due, wound effects, overflow…) |
| **Content pack** | Data for rules text and tables: `generic` (in the repo) or `mothership-1e` (private, outside the repo) |
| **Takeover / ticker** | A full-screen diegetic notification / a top-strip notification on crew terminals |
| **Program / module** | A crew terminal view (CREW, NAV, COMMS, LOG) / a Warden console view (OPS, CREW, MAP…) |

---

## 5. Rules engine: Mothership 1e (faithful)

Source: *Player's Survival Guide v1.2* (`private/rules-reference/Player-Survival-Guide-v1.2.md`, pages 17–32; section numbers below follow the book). This section describes **mechanics in our own words** so they can be engineered and tested. It is not UI copy. UI copy comes from the content packs (§6) and the locale files.

### 5.1 Engine principles

- **The server rolls every die** with a crypto RNG. The client never generates a number.
- The engine is **pure functions** in `packages/shared/src/rules/` with an injected RNG (as in legacy `dice.ts`). Each roll logs its dice, target, modifiers, advantage, kept die and outcome.
- **Target numbers are computed on the server** from the sheet (stat or save + skill). Clients choose *what* to roll, never the number to roll under.
- Unambiguous bookkeeping is **automatic**: Stress +1 on failure, ammo −1 on FIRE, the AP threshold math, Health → Wound conversion.
- Anything that depends on the fiction becomes a **Warden prompt**: when to fire a panic check, who counts as "close", which stat absorbs Stress overflow, whether to apply wound or panic effects.

### 5.2 Dice

| Notation | Meaning | Engine |
|---|---|---|
| d100 | Two d10 as tens and ones → 00–99 | `{tens, ones, value}` (legacy `d100`) |
| NdM | Sum of N dice with M sides: each reads 1–M, except a d100, which reads 00–99 as above (a free `d100` is a check's die, 2026-10-11) | M ∈ {5, 10, 20, 100} or any 2–100; N ≤ 10 |
| d20 | **The Panic Die**, used only for panic checks | 1–20 |
| NdM±K, NdM×K | Modifier, multiplier (for example starting credits 2d10×10) | Formula parser (the legacy `rollDamage` is one starting point) |
| [+] / [-] | Roll twice, keep the best / worst **result**; [+] and [-] together cancel | Applies to *any* roll: checks, saves, panic, damage, rest |

### 5.3 Stat checks and saves (PSG §18–19)

- `target = stat or save + bonus of at most one relevant skill (0/10/15/20)`. Stats and saves can exceed 99 after bonuses. Use an integer range of 0–150, **not** the legacy `Percent` 0–99.
- Success requires the roll to be **strictly under** the target. **A roll of 90–99 always fails.**
- Doubles are critical. **00 is always a critical success; 99 is always a critical failure.**
- Any failure → **+1 Stress** (§5.6). A **critical failure** also raises a **mandatory Panic Check** prompt (§5.7).

```ts
type Outcome = "critSuccess" | "success" | "failure" | "critFailure";
const RANK: Record<Outcome, number> = { critSuccess: 3, success: 2, failure: 1, critFailure: 0 };

export function judge(roll: number, target: number): Outcome {
  if (roll === 0) return "critSuccess"; // 00 always a critical success
  if (roll === 99) return "critFailure"; // 99 always a critical failure
  const success = roll < target && roll < 90; // strictly under; 90–99 always fail
  const doubles = Math.floor(roll / 10) === roll % 10;
  if (doubles) return success ? "critSuccess" : "critFailure";
  return success ? "success" : "failure";
}

export function check(target: number, adv: "none" | "adv" | "dis", rng: Rng) {
  const dice = adv === "none" ? [d100(rng).value] : [d100(rng).value, d100(rng).value];
  const judged = dice.map((r) => ({ r, o: judge(r, target) }));
  // Best/worst RESULT, not lowest/highest number (§5.4). Ties keep the first die.
  const kept = judged.reduce((a, b) =>
    adv === "adv" ? (RANK[b.o] > RANK[a.o] ? b : a) : adv === "dis" ? (RANK[b.o] < RANK[a.o] ? b : a) : a
  );
  return { dice, kept: kept.r, outcome: kept.o };
}
```

### 5.4 Advantage and disadvantage: keep the best *result*

Rank outcomes as critical success > success > failure > critical failure. [+] keeps the higher-ranked die; [-] keeps the lower-ranked one. The book's own example settles it: a Rest Save against 14 with advantage rolls 22 (doubles, fail → critical failure) and 56 (failure). Advantage keeps the **56**, so it is a normal failure. The legacy build kept the lower number (22) and would have produced a critical failure: **wrong**. The same ranking applies to panic (a higher d20 is better) and to damage (a higher total is better for the attacker).

### 5.5 Skills (PSG §22–24)

- Tiers: Trained +10, Expert +15, Master +20. **At most one skill applies to a roll**, and the player picks it from their own skills (the Warden can veto it on the prompt or the feed).
- Prerequisites: an Expert skill needs at least one of its Trained prerequisites; a Master skill needs at least one of its Expert prerequisites. The skill catalog and prerequisite tree are **pack data** (§6), and the generic pack carries them (#85). A player's creation follows them, and the class's package (#86); the Warden may give any skill, with nothing asked, on the sheet (W-04's editor). A pack that names no skill: free text plus a tier.
- Skill training in progress (a skill and the time remaining) is a plain text field (P2). Military-training contracts and the like are handled in the fiction.

### 5.6 Stress and the Rest Save (PSG §20)

- New characters start at Stress 2 with **Minimum Stress 2**. Panic results and wounds can raise the minimum. Stress never drops below it.
- **+1 Stress on every failed Stat Check or Save** (automatic). Other sources (entities, effects, the Warden) are manual or come from the pack.
- **Maximum 20.** Stress gained above 20 **lowers the most relevant Stat or Save by the excess**. The engine proposes the stat or save that was just rolled (or asks for one) as a *stress-overflow* prompt, and the Warden confirms.
- **Rest Save:** roll against the character's **worst Save** (the lowest of the three), with [+]/[-] at the Warden's discretion. On success, lower Stress by the **ones digit** of the kept roll (never below the minimum). On failure, +1 Stress. A critical failure also raises a panic prompt.
- Shore Leave (converting Stress into Save points) is campaign downtime and sits in the backlog (§13).

### 5.7 Panic checks (PSG §21)

- Roll **d20 against current Stress**. A roll **greater** than Stress holds. A roll **less than or equal to** Stress means the character **panics**, and the result looks up **panic entry = the kept d20 value** in the pack (text plus structured effects). [+]/[-] apply.
- **Triggers:**
  - (a) **Any critical failure on a Stat Check or Save** raises a *panic due* prompt automatically. The check is mandatory; the Warden decides the timing.
  - (b) **The Warden calls one** for one, several or all crew. Suggested moments: watching a crewmate die, more than one crewmate panicking at once, a first encounter with a horrifying entity, hope being lost, a critical failure by the ship.
  - (c) **A player asks for one** (P2).
- The panic takeover appears on the affected player's terminal only after the server has fired the roll. Everyone gets a LOG line.

```mermaid
flowchart TD
    A["Stat Check / Save rolled"] --> B{"Outcome"}
    B -->|failure| S["Stress +1 (auto)"]
    B -->|critical failure| S2["Stress +1 (auto)"] --> F["Prompt: PANIC DUE"]
    W["Warden calls a Panic Check"] --> F
    P["Player asks for one (P2)"] --> F
    F --> Q{"Warden decides"}
    Q -->|HOLD| H["Prompt dismissed · nothing rolled"]
    Q -->|CONFIRM, optional adv/dis| R["Server rolls d20"]
    R --> T{"d20 > current Stress?"}
    T -->|yes| OK["HELD · logged"]
    T -->|no| X["PANIC · entry = d20 value"]
    X --> Y["Pack entry: text + structured effects"]
    Y --> Z["Prompt: apply effects (confirm / adjust)"]
    X --> TR["Trauma assists (Marine rule)"]
```

### 5.8 Class trauma responses (the engine assists, the Warden confirms)

| Class | Mechanic (our summary, not UI copy) | Engine assist |
|---|---|---|
| Marine | When this character panics, nearby crew must make Fear Saves | On a Marine panic result, prompt: "Fear Save for crew close to ⟨name⟩?" with crew checkboxes, pre-selected by same zone if their tokens are on the map. Confirming issues roll demands |
| Android | Nearby crew make Fear Saves at [-] | When the Warden demands a Fear Save, the composer suggests [-] for crew close to an Android (a toggle) |
| Scientist | When this character fails a Sanity Save, nearby crew gain 1 Stress | On a failed Sanity Save, prompt: "+1 Stress to crew close to ⟨name⟩?" |
| Teamster | Once per session, may take [+] on a Panic Check | The panic prompt and the player's panic dialog offer "USE TEAMSTER [+]". Tracked per session, reset at START SESSION |

### 5.9 Conditions

A condition is `{name, notes, source: panic | wound | warden | other, effects[]}`. Structured effects from the pack (for example "[-] on Speed checks") are shown as reminders in the roll panel and are applied only when unambiguous. Everything else is a reminder chip. Conditions stay until the Warden or the player removes them (treatment happens in the fiction).

### 5.10 Damage, armor, cover, wounds, bleeding and death (PSG §28–29)

**Rules as implemented:**

- **DR** (from armor plus cover) subtracts first and always applies, even against anti-armor and even when the armor is destroyed.
- **Cover** is chosen by the Warden, typically for ranged attacks. Damage below the cover's AP is stopped entirely. Damage ≥ cover AP destroys the cover and the remainder continues. Presets are numbers only: insignificant AP 5, light AP 10, heavy DR 5 + AP 20, or custom.
- **Armor:** damage below AP is ignored entirely. Damage ≥ AP destroys the armor (it is marked DESTROYED) and **the remainder (damage − AP)** continues. **Anti-armor (AA)** destroys the armor and lets the full damage through.
- **Health:** subtract the damage. **Each time Health reaches 0:** +1 Wound → roll **d10 on the wound table column for the damage type** (blunt force, bleeding, gunshot, fire & explosives, gore & massive) → reset Health to max − carryover. Repeat while the carryover is ≥ max.
- **Wounds reach max → Death Save.** The Warden's d10 is rolled **hidden**. The character's terminal shows **VITALS: NO SIGNAL**. When any crew member (or the Warden) uses **CHECK VITALS**, the result is revealed and the pack maps it to an outcome (status and timers). With the generic pack, the Warden sets the outcome by hand.
- Wound entries (from the pack) can add Bleeding +N, conditions, stat or save loss, Minimum Stress changes, or "death save now / in N rounds". The engine proposes them as a *wound-effects* prompt.
- **Bleeding N:** N damage per encounter round until it is set to 0. It goes straight to Health (bypasses DR and AP). Some attacks deal **wounds directly** (bypassing Armor and DR): the damage dialog has an "apply wound directly" option.

```mermaid
flowchart TD
    D["Damage N · type · AA? · cover?"] --> DR["Subtract DR (cover + armor), floor 0"]
    DR --> CV{"In intact cover?"}
    CV -->|no| AR
    CV -->|yes| CT{"AA, or N ≥ cover AP?"}
    CT -->|no| STOP["Stopped by cover · logged"]
    CT -->|yes| CD["Cover destroyed · N -= cover AP (AA: no subtraction)"] --> AR
    AR{"Armor intact?"} -->|no| HP
    AR -->|yes| AT{"AA, or N ≥ AP?"}
    AT -->|no| IGN["Ignored by armor · logged"]
    AT -->|yes| AD["Armor DESTROYED · N -= AP (AA: no subtraction)"] --> HP
    HP["Health -= N"] --> Z{"Health ≤ 0?"}
    Z -->|no| END["Done · logged"]
    Z -->|yes| WD["Wounds +1 · d10 on type column · Health = max − carryover"]
    WD --> MW{"Wounds = max?"}
    MW -->|no| Z
    MW -->|yes| DS["Death Save: hidden d10 · VITALS: NO SIGNAL"]
    DS --> CHK["CHECK VITALS → reveal → pack outcome"]
```

### 5.11 Encounter rounds

Violent encounters run in rounds of roughly 10 seconds. The Warden toggles **ENCOUNTER**, which shows a round counter. **ADVANCE ROUND** applies bleeding to every bleeding character (through the damage pipeline, logged) and ticks down any countdowns measured in rounds (for example "death save in N rounds"). There is no initiative tracker, per decision #1. An optional helper (P2) demands a Speed Check from all crew to split them into "before" and "after" the enemy.

### 5.12 Character creation (PSG steps 1–9)

| Step | Rule | App behavior |
|---|---|---|
| 1 | Each Stat = **2d10+25** | Server rolls, visible to the table |
| 2 | Each Save = **2d10+10** | Server rolls |
| 3 | Class and modifiers (table below) | Class picker; choice prompts where the class asks for one |
| 4 | Max Health = **1d10+10**; start at max, 0 Wounds | Server rolls |
| 5 | Stress 2, Minimum Stress 2 | Automatic |
| 6 | Note the class trauma response | Shown and stored (§5.8) |
| 7 | Class skills plus bonus skills (prerequisites apply, #86) | The pack's skill tree; a pack with no skills = free text + tier |
| 8 | Loadout (d10 on the class table), Trinket (d100), Patch (d100); Credits **2d10×10** (or **2d10×100** if the loadout is forgone) | Pack rolls; generic = manual entry; credits rolled |
| 9 | Name, pronouns, High Score 0 | Form, then a review screen, then COMMIT |

| Class | Stats | Saves | Max Wounds | Choice prompt | Skill package (names come from the pack) |
|---|---|---|---|---|---|
| Marine | Combat +10 | Body +10, Fear +20 | 3 | — | 2 fixed Trained; bonus: 1 Expert **or** 2 Trained |
| Android | Intellect +20; **one** stat −10 (any of the four, Intellect included: the book's "1 Stat", Andrés 2026-11-16) | Fear +60 | 3 | Which stat takes −10 | 3 fixed Trained; bonus: 1 Expert **or** 2 Trained |
| Scientist | Intellect +10; **one** stat +5 | Sanity +30 | 2 | Which stat gets +5 | 1 Master with its Expert and Trained prerequisites; bonus: 1 Trained |
| Teamster | All stats +5 | All saves +10 | 2 | — | 2 fixed Trained; bonus: 1 Trained **and** 1 Expert |

> [!NOTE]
> **Verified 2026-10-03 (OQ-4)**
>
> The base Max Wounds of 2 (+1 for Marines and Androids) and the class skill packages above match the character profile sheet and the PSG, checked while building the private pack.

### 5.13 High Score and sessions

At **END SESSION**, the Warden confirms the survivors (by default: every seated character in play, OQ-27). Each survivor gets **High Score +1**. The High Score is shown on the crew file and in the archive.

### 5.14 Deliberately not automated (the Warden's judgment)

Whether a skill is relevant; who counts as "close"; the cover type; what a failure costs in the fiction; NPC and creature stats (backlog: contractors); medical treatment; Shore Leave; skill training; the economy (salaries, hazard pay).

### 5.15 Engine test vectors (they must pass as unit tests)

| # | Case | Input | Expected |
|---|---|---|---|
| 1 | Plain success | target 45 (Str 35 + Trained 10), roll 43 | success, Stress unchanged |
| 2 | Critical success | target 45, roll 44 | critSuccess |
| 3 | Critical failure | target 45, roll 55 | critFailure, Stress +1, panic prompt raised |
| 4 | Not strictly under | target 45, roll 45 | failure, Stress +1 |
| 5 | 90–99 auto-fail | target 95, roll 92 | failure |
| 6 | High double | target 95, roll 88 | critSuccess |
| 7 | 00 | any target (even 0), roll 00 | critSuccess |
| 8 | 99 | any target, roll 99 | critFailure |
| 9 | Advantage by result (the PSG example) | target 14, [+], dice 22 and 56 | keeps 56 → failure (not critFailure) |
| 10 | Advantage prefers the crit | target 50, [+], dice 44 and 12 | keeps 44 → critSuccess |
| 11 | Disadvantage prefers the crit fail | target 50, [-], dice 55 and 70 | keeps 55 → critFailure |
| 12 | Cancel | [+] and [-] together | one die, as a straight roll |
| 13 | Panic holds | Stress 4, d20 5 | held |
| 14 | Panic | Stress 4, d20 4 | panicked, entry 4 |
| 15 | Teamster [+] panic | Stress 12, dice 9 and 15 | keeps 15 → held |
| 16 | Stress 20 | d20 of 20 | panicked (20 is not > 20) |
| 17 | Rest Save | worst save 30, Stress 12, roll 24 | success, Stress 8 |
| 18 | Rest Save floor | Minimum 3, Stress 4, roll 29 vs 30 | Stress 3 |
| 19 | Rest Save, ones digit 0 | roll 20 vs 30 | success, Stress −0 (by the letter; the Warden may adjust) |
| 20 | Rest Save failure | roll 35 vs 30 | Stress +1 |
| 21 | Rest Save critical failure | roll 22 vs worst save 14 | Stress +1 and a panic prompt |
| 22 | Overflow | Stress 20, fail a Fear Save | Stress 20, overflow prompt: Fear −1 |
| 23 | Armor holds | AP 7, damage 5 | ignored, armor intact |
| 24 | Armor breaks | AP 7, damage 10 | armor destroyed, Health −3 |
| 25 | Anti-armor | AP 7, damage 10, AA | armor destroyed, Health −10 |
| 26 | Heavy cover | DR 5 + AP 20, damage 22 | 22 − 5 = 17 < 20 → stopped |
| 27 | Wound with carryover | Health 5/15, damage 8 | Wounds +1, wound roll, Health 12 |
| 28 | Exactly zero | Health 5/15, damage 5 | Wounds +1, Health 15 |
| 29 | Death save | Wounds 1/2, a hit reaches 0 Health | Wounds 2/2, hidden death save, player sees NO SIGNAL |
| 30 | Teamster creation | base stats 30/40/35/45, saves 20/25/15 | stats 35/45/40/50, saves 30/35/25, Max Wounds 2 |
| 31 | Android creation | picks Speed for −10 | Intellect +20, Speed −10, Fear +60, Max Wounds 3 |
| 32 | Hidden roll | Warden rolls 1d10 hidden | absent from every player payload (serialization test) |

---

## 6. Content packs (rules text and tables)

**Why:** 1e *mechanics* are numbers in code. The official *words and tables* (panic entries, wound tables, loadouts, trinkets, patches, skill descriptions) belong to Tuesday Knight Games. They cannot live in a public repo or on a public instance. Andrés owns the books and wants full immersion at his own table. The owner chose this split on 2026-09-26.

| Pack | Location | Committed? | Used by | Contains |
|---|---|---|---|---|
| `generic` | `content-packs/generic/` | Yes | The public hosted instance, self-hosters, CI | Class names with numeric modifiers and Max Wounds; the skill tree (names in EN and ES, tiers, prerequisites, each class's own skills; no descriptions, #85); skill tier bonuses; range-band defaults; cover presets (numbers); event presets, quick reference and generic result copy **in our own words** (for example "PANIC · RESULT 07 · CONSULT YOUR PANIC TABLE") |
| `mothership-1e` (private) | `private/content-pack/mothership-1e/`, **git-ignored** | Never | Andrés' own instance only (via `CONTENT_PACK_DIR`) | The skills' descriptions (their names and tree are public, #85); trauma text; panic table (1–20) text and effects; wound table (5 types × d10) with effects; death table with outcomes; loadouts per class (d10); trinkets and patches (d100); weapon and armor catalog (damage, shots, AP/DR, wound type, AA; cost, a [+]/[-] wound roll and special rules as notes) |

### 6.1 Pack schema (sketch; lives in `packages/shared/src/pack.ts`)

```ts
const Text = z.object({ en: z.string().max(600), es: z.string().max(600).optional() });
const Effect = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stress"), amount: DiceOrInt }),        // +1, "1d5", -"1d10"
  z.object({ type: z.literal("minStress"), amount: DiceOrInt }),
  z.object({ type: z.literal("maxWounds"), amount: DiceOrInt }),
  z.object({ type: z.literal("maxHealth"), amount: DiceOrInt }),
  z.object({ type: z.literal("stat"), key: StatKey, amount: DiceOrInt }),
  z.object({ type: z.literal("save"), key: SaveKey, amount: DiceOrInt }),
  z.object({ type: z.literal("bleeding"), amount: DiceOrInt }),
  z.object({ type: z.literal("condition"), name: Text, notes: Text.optional() }),
  z.object({ type: z.literal("rolls"), mode: z.enum(["adv", "dis"]), scope: z.string().max(40), duration: z.string().max(40) }),
  z.object({ type: z.literal("deathSave"), in: z.string().max(20).nullable() }),  // null = now; "1d10 rounds"
  z.object({ type: z.literal("status"), value: z.enum(["unconscious", "dying", "dead", "retired"]) }),
  z.object({ type: z.literal("note"), text: Text }),
  // gear, for loadout entries: the numbers land on the sheet as they are
  z.object({ type: z.literal("armor"), name: Text, ap, dr }),
  z.object({ type: z.literal("weapon"), name: Text, damage, woundType, antiArmor, capacity, range, shots, spareMags, notes? }),
  z.object({ type: z.literal("item"), name: Text, qty, notes? })
]);
const TableEntry = z.object({ from: z.number().int(), to: z.number().int(), title: Text, text: Text, effects: z.array(Effect).max(8) });
export const ContentPack = z.object({
  id: z.string(), name: z.string(), version: z.string(), private: z.boolean(),
  classes: z.array(ClassDef),                 // id, name, stat/save modifiers, maxWounds, choices, skill package, trauma {key, text?}
  skills: z.array(SkillDef),                  // id, name: Text, tier, prereqs: string[], description?: Text  (generic: [])
  tables: z.object({
    panic: z.array(TableEntry).optional(),    // d20
    wounds: z.record(WoundType, z.array(TableEntry)).optional(), // d10 per type
    death: z.array(TableEntry).optional(),    // d10
    loadouts: z.record(z.string(), z.array(TableEntry)).optional(),
    trinkets: z.array(TableEntry).optional(), patches: z.array(TableEntry).optional()
  }),
  catalog: z.object({ weapons: z.array(WeaponDef), armor: z.array(ArmorDef) }).optional(),
  reference: z.array(Text), eventPresets: z.array(EventPreset), coverPresets: z.array(CoverPreset),
  rangeBands: z.object({ adjacent: z.number(), close: z.number(), long: z.number() }) // metres
});
```

### 6.2 Loading and display

- The server loads `CONTENT_PACK_DIR` (default `./content-packs/generic`) at boot and validates it with Zod. It **fails fast** on an invalid pack.
- The engine uses the pack's structured effects on the server (as prompts the Warden confirms).
- `GET /api/content` serves the client subset (ETag, immutable per boot). A private pack (`private: true`) goes only to a Warden signed in by email and to the seats of their rooms (a phone sends its resume token as `x-resume-token`); anyone else, an anonymous Warden included, gets the generic pack (#78).
- The UI always shows **numbers** (entry numbers, dice, targets). It shows the pack **text** when the pack has it (`text[locale] ?? text.en`) and the generic copy otherwise.

### 6.3 Building the private pack (an agent task in M3)

1. Read `private/rules-reference/Player-Survival-Guide-v1.2.md` and transcribe into the pack JSON. The converted tables are garbled, so work from the matching PDFs too; they are outside this folder, at `Desktop/Projects/Mothership/Books/` (Andrés allows reading them). **Write only under `private/content-pack/mothership-1e/`.**
2. The agent compares every table to the PDFs (rendered page by page) and lists what it changed or could not settle; Andrés then accepts it. The agent records the verified version, and what was compared, in `private/content-pack/mothership-1e/VERIFIED.md`.
3. On his host, Docker mounts the pack read-only (`-v ./private/content-pack/mothership-1e:/pack:ro`, `CONTENT_PACK_DIR=/pack`). The image never contains it. `GET /api/content` gives the private pack only to a Warden signed in by email and their rooms' seats (§6.2, #78, built 2026-10-30). The server's own rolls follow the same rule (2026-11-14): an anonymous Warden's room plays on the generic pack. Anyone may sign in by email, though, so a pack you may not publish still stays off an instance where others can sign in.

### 6.4 Leak guard

`scripts/pack-guard.mjs` runs in CI and in pre-commit (`.githooks/pre-commit`; the installers set `core.hooksPath`). CI has no private pack, so only the hook checks text:

- It fails if any tracked path is under `private/` or contains `mothership-1e`.
- When the private pack is present locally, it also fails if any tracked text file contains a ≥ 24-character string from the private pack. It compares words, not bytes: case, punctuation, line wrapping, JSON escapes and a string split with `+` don't hide a copy, and a long entry is also caught by any eight words in a row of it. The private pack builds on the generic one, so a string both packs hold is exempt (our own words), unless it is also in the private pack's book parts (tables, skills, catalog, trauma text): a book string copied into the generic pack still fails.

---

## 7. Design direction: the "Ship-Systems Access" dashboard

### 7.1 Direction

The owner's feedback sets the direction: **a technical dashboard you gain access to**, not a toy device. Entering the app feels like authenticating into a ship subsystem: boot self-test → ACCESS CODE → IDENTIFY → **ACCESS GRANTED · CLEARANCE: CREW / WARDEN**. Every view is a **module** of that system, laid out as a dense but orderly **ops dashboard**: panel grids, telemetry readouts, status LEDs, cell gauges, timestamped logs, system IDs. The **Warden console is a full-viewport desktop web application from the first commit**.

- **References:** Nostromo's MU/TH/UR 6000, *Alien: Isolation* terminals, NASA mission-control consoles, industrial HMI/SCADA screens, cassette futurism, Pip-Boy information density.
- **Anti-references:** modern SaaS dashboards (rounded cards, shadows, gradients), cyberpunk neon, glassmorphism, a phone mockup on a desktop.
- **Keep from legacy:** the palette discipline and tokens, the CRT FX layers (static grille and bloom always on, animated layers gated), the boot identity, diegetic copy, REDUCE FX, the LOG mirror, and the stress flicker ramp.
- **Drop from legacy:** the hardware-bezel device frame as the layout (shell "1c"; its LEDs and key caps may survive as small accents), phone-in-a-box on desktop, text under 12 px, and browser `prompt()`/`confirm()`/`alert()`.

### 7.2 Form factors and breakpoints

| Viewport | Crew terminal | Warden console |
|---|---|---|
| 360–480 px (phone, portrait) | **Primary.** Full-bleed. Status strip + vitals strip + one program + the F-key bar | Not supported: an access notice ("WARDEN CONSOLE REQUIRES A DESK DISPLAY ≥ 1280 PX") with CONTINUE ANYWAY |
| 768–1023 (tablet) | Two panels (program + LOG/COMMS) | Notice as above |
| 1024–1279 | Dashboard, 2–3 panels | Compact: collapsed rail, usable |
| 1280–1919 | Dashboard, 3 panels | **Primary: design at 1440 × 900** |
| ≥ 1920 | Dashboard, 3–4 panels | The grid expands: more crew cards per row, a larger map |

**Screenshot set for visual QA (every screen):** 390 × 844, 768 × 1024, 1440 × 900, 1920 × 1080, plus REDUCE FX and HIGH CONTRAST variants of the key screens.

### 7.3 Layouts (to be refined on the Gate 1 boards)

**Warden console, OPS module** (the default live view, everything visible at 1440 × 900 with no page scroll; panels scroll internally):

| Region | Size at 1440 | Contents |
|---|---|---|
| System bar (top, full width) | ≈ 44 px | `4TL45-9000 // WARDEN` · room name · invite code (copy, QR) · SESSION 03 · session clock · LIVE/LOBBY · crew online n/8 · uplink/latency · **safety indicator** · EN/ES · menu |
| Module rail (left) | 64 px collapsed, 200 px expanded | OPS `1` · CREW `2` · MAP `3` · COMMS `4` · EVENTS `5` · NOTES `6` · REPLAY `7` · ROOM `8` (number keys whenever focus is not in an input) |
| OPS grid (center) | fluid, 12 columns | **Crew vitals** (one card per character: HP cells, Wounds pips, Stress + minimum, AP/DESTROYED, bleeding, conditions, connection LED, quick actions DMG · ±STRESS · DEMAND · PANIC · EDIT) · **Prompts** (the only red panel) · **Roll feed** · **Mini-map** (click a zone to reveal it) · **Countdowns + encounter round** · **Quick events** · **Warden dice** |
| Dock (right) | ≈ 360 px | Pinned safety alerts, then tabs COMMS / LOG / NOTES |

**Crew terminal, phone:**

| Region | Contents |
|---|---|
| Status strip (top) | Character / callsign · RM code · session clock · uplink LED · **SAFETY control** (always reachable) |
| Vitals strip | HP 18/25 (cells) · WND ●●○ · STRESS 04 (MIN 02) · AP 07 or DESTROYED · bleeding, if any |
| Program viewport | CREW (F1) · NAV (F2) · COMMS (F3) · LOG (F4) · CONFIG (from the status strip) |
| Function-key bar (bottom) | F1 CREW · F2 NAV · F3 COMMS (unread badge) · F4 LOG; ≥ 56 px including the safe-area inset |
| Overlays | Creation wizard · roll result · roll demand · panic · event takeover or ticker · death state (NO SIGNAL) · disconnected |

**Crew terminal, desktop (≥ 1024 px):**

| Region | Contents |
|---|---|
| System bar | As the phone status strip, plus environment telemetry (O2, pressure, temperature, radiation) |
| Left column (≈ 420 px) | CREW FILE: vitals, stats and saves with the roll panel, skills, loadout, conditions |
| Center (fluid) | NAV map |
| Right column (≈ 380 px) | COMMS (top), LOG (bottom) |
| Keyboard | F1–F4 focus panels; `R` opens the roll panel. Safety has no single-key shortcut, to avoid accidents |

### 7.4 Visual language

> **Superseded by #52 (2026-09-26).** An external design agent designs the visuals freely from `docs/design/SITEMAP.md`; its HTML + CSS is the visual source of truth, and this section stays only as the legacy reference. The semantic rules still bind: four states (nominal, warning or private, danger, offline) plus a distinct safety alert, AA contrast, color never the only signal, HIGH CONTRAST, REDUCE FX, and 3 text sizes.

**Palette:** keep the legacy tokens as the starting point. Gate 1 may retune values but adds no new hues beyond green, amber, red and neutrals unless Andrés approves.

| Token | Hex (legacy) | Role |
|---|---|---|
| `--void` | `#040804` | Screen background |
| `--panel` | `#0a1a0a` | Panel fill |
| `--rule` | `#1f4d1f` | Rules and borders only; **never text** (about 2:1) |
| `--dim` | `#1f9a1f` | Secondary text (5.5:1 on the void) |
| `--ink` | `#33ff33` | Primary phosphor |
| `--hot` | `#d9ffd9` | Emphasis, values, headings |
| `--warn` | `#ffb000` | Warning, private lines, the amber theme |
| `--alert` | `#ff4136` | Panic, danger, destructive and broadcast actions **only** |
| `--case` / `--key` | `#26302a` / `#8d9a92` | Chrome; grey = offline, dead hardware, replay |
| High contrast | `--rule #2f7a2f`, `--dim #5fd35f` | Legacy overrides |

- **Type:** VT323 (display, big numerals, boot), Silkscreen (labels, keys, headers), IBM Plex Mono (data, logs, body). Self-hosted through `@fontsource` (OFL). Gate 1 may revise these. **Minimum rendered sizes:** desktop body 14 px, labels 12 px; phone body 16 px, inputs ≥ 16 px (no iOS zoom). Bitmap fonts only at sizes where they render crisply (check in screenshots). Tabular numerals for readouts.
- **Grid:** a 4 px base and an 8 px rhythm. Sprites and gauges snap to 4 px cells.
- **Panels:** a 1 px inset rule; a header strip with a system ID (for example `SYS.04 // CREW VITALS`), a title and a status LED; a dense body.
- **Readouts:** big numeral, unit (M, CR, %, KPA, °C) and label. Zero-pad where the value is a gauge (`04`).
- **Gauges:** discrete cells, never a smooth fill (one cell per point up to 20, proportional beyond that). Wounds are pips.
- **Controls:** flat with an inset outline. Primary is inverted (ink on void). Danger is red outline to red fill on hover. Pressed state is inverted. Focus ring is 2 px `--hot`. No border-radius, no drop shadows (except the LED glow), no gradients (except the scanline FX), no photos or smooth vector art, no emoji in the UI.
- **Iconography:** the approved 16 × 16 icon library in `docs/assets/icons/` (#50): 153 icons in three sets. **PHOSPHOR** (1-bit line) is for chrome, buttons and readouts; **SPRITE** (filled, 8 colors) for tokens, items and takeovers; **SCHEMATIC** (wireframe) for editors, NAV and reference screens. IDs are `category.name` (`vit.stress`); `ICONS.md` gives each one's use and default state, and `icons.json` is the machine-readable source. SVGs recolor through `--px-1`…`--px-4`, using the four state ramps (nominal, warn, alert, offline), which are the palette tokens above. Scale by whole integers only, nearest-neighbor. An icon always has a text label beside it. Bitmap glyphs remain only as the fallback for a missing ID, never an empty box labeled "SPRITE".
- **Motion:** line-by-line printing (≈ 60–90 ms per line, skippable), cursor blink, a scanline sweep on reveals, a boot sequence on access. All of it is instant under REDUCE FX.
- **CRT FX:** grille and bloom are static and cheap. Sweep, roll bar and flicker are animated and gated by `data-fx="full"`. Static layers must never push text below AA contrast. Stress ramp: `flicker = clamp((stress − 4) / 16, 0, 1) × 0.5` (legacy). An optional WebGL shader tier is backlog.
- **Color semantics:** green = nominal; amber = warning or private; red = panic, danger or broadcast; grey = offline, dead hardware or replay.

### 7.5 Copy and tone

- UPPERCASE for chrome, labels and readouts; sentence case for body and help text.
- Diegetic error codes (`NO SUCH VESSEL`) paired with plain-language `aria-label`s.
- Units are always shown.
- Spanish is natural, not a literal translation.
- Numbers are displayed the Mothership way (`2.5KCR`).
- **Never** licensed text in the locale files.

### 7.6 Accessibility floor

- WCAG 2.2 AA contrast for **all** text in the **default** theme, not only in high contrast.
- Touch targets ≥ 44 px on the crew terminal.
- The Warden console is fully keyboard-operable.
- Overlays take focus, make the content behind them `inert`, and return focus when they close.
- `aria-live` for rolls, events and panics.
- The **LOG mirrors every diegetic notification** as plain text.
- REDUCE FX is on by default when the OS requests reduced motion.
- Three text-size steps with no clipping at 320 px.
- Color is never the only signal (private lines are prefixed `PRIVATE`; states have glyphs).

### 7.7 Sound design

- Lo-fi and mechanical: relay clicks, teletype, CRT hum, klaxons, static. **Never** modern UI bleeps.
- **Procedural baseline with the WebAudio API** (no files, no licences): relay click, teletype tick, two-tone alarm, klaxon, static burst, **motion-tracker ping** (token blips), heartbeat (dying), engine-hum bed, air-handler drone bed.
- One looping bed plus layered one-shot stingers. Volume and mute are per client and never overridden.
- Audio is never required to understand anything.

### 7.8 Asset pipeline

- **Sprites:** 16 × 16 px, 8 colors, nearest-neighbor. AI-generated against the style guide, then curated **batch by batch** by Andrés.
- **Icons:** batch ICONS-01 (153 icons × PHOSPHOR/SPRITE/SCHEMATIC, SVG plus PNG at 1× and 4×) was approved on 2026-09-26 and lives in `docs/assets/icons/`. The viewer is `Icon Library.dc.html`. New icons extend `icons.json` and `ICONS.md` as a new batch.
- **Starter deckplans:** 4–6 original deckplans (freighter, station, derelict, colony…) with zones pre-traced.
- **Optional recorded audio.**
- The approval log lives in `docs/assets/APPROVALS.md` (batch, date, approved or rejected, notes).
- Until a batch is approved, the glyph and procedural baselines are used.

### 7.9 Gate 1 deliverables

- A **style tile** at the dev route `/styletile`: every token, the type scale, panels, readouts, gauges, buttons, inputs, tables, logs, takeover and ticker, and the FX tiers.
- **Static boards** in `docs/design/v2/`: self-contained HTML with no external requests, each carrying a BUILD BRIEF block in the style of the legacy boards:
  - **Warden:** Vessel registry, ROOM/lobby, OPS (1440 and 1920), CREW (roster + editor), MAP (setup and play), COMMS, EVENTS + AUDIO, REPLAY, damage dialog, prompts.
  - **Crew, phone:** access/boot, creation wizard, CREW, roll panel and result, panic, NAV, COMMS, LOG, takeover, NO SIGNAL, disconnected, SAFETY, CONFIG.
  - **Crew, desktop:** the full dashboard.
- A **procedural audio demo page**, and the **icon set** wired into `crt-theme`, shown on the style tile in all four states. The boards use the icon IDs from `docs/assets/icons/ICONS.md`.
- Feedback is collected by board ID. Approval is recorded in `docs/STATUS.md`.

---

## 8. Functional requirements

Priority: **P0** = required for the milestone it belongs to (blocks its gate) · **P1** = required for the v1.0 release · **P2** = could slip to v1.x. Every requirement also inherits the Definition of Done (§12.3).

### 8.1 Access, identity and rooms (ACC)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| ACC-01 | P0 | Crew access screen: boot self-test prints line by line (skippable; instant under REDUCE FX) → ACCESS CODE (6 cells, A–Z0–9, upper-cased as typed) → CALLSIGN → CONNECT. A bad code prints `NO SUCH VESSEL` inline. `/?code=` prefills the code | Joining reaches the terminal in < 3 s on a mid-range phone over 4G; never a modal; failed joins are rate-limited per IP (12/min, only failures count) |
| ACC-02 | P0 | Desktop access screen shows two doors: CREW ACCESS and WARDEN CONSOLE | Both are reachable by keyboard |
| ACC-03 | P0 | Warden identity: an **anonymous Warden cookie** on first visit (the rooms belong to it); optional **magic-link** sign-in to keep rooms across devices. The emailed link opens a **confirm page that POSTs** (so mail-scanner prefetch cannot burn it). Anonymous rooms are adopted **only** if the link is opened in the browser that asked for it | Tokens are single-use with 15-minute expiry; replay fails; adoption and "stranger link" tests pass (the legacy auth tests cover these cases and may be reused) |
| ACC-04 | P0 | **Vessel registry** (room list): create a one-shot or campaign (with a name); list mode, session, crew, status and expiry as remaining time; ENTER; replay picker; DELETE through an in-UI confirm panel | No native browser dialogs anywhere |
| ACC-05 | P0 | **ROOM module / lobby**: invite code, copy link, **QR code**, REGENERATE (the old code dies at once; terminals already aboard adopt the new one), seat list with RENAME/KICK (in-UI), max **8 crew + 1 Warden**, START / END SESSION, KEEP (one-shot), room settings (sheet lock, self-damage allowed, roll visibility defaults) | A 9th join is refused (`FULL`); a regenerated code reaches every connected terminal |
| ACC-06 | P0 | Rejoin: a refresh restores the same seat and screen (resume token). An invite to a different room beats the saved session. Kick: resume token revoked, socket closed, IP banned for 1 h in that room (never the verified Warden) | "Reconnect with identical state" test; kick and ban tests (the legacy ones may be reused) |
| ACC-07 | P1 | Expiry: unkept one-shots expire 24 h after their last activity (hourly sweep, and again on list); their uploads are deleted with them | Expiry tests (the legacy store tests may be reused) |
| ACC-08 | P1 | A Warden owns many rooms; one console is bound to one room at a time | — |

### 8.2 Crew roster and characters (CRW)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| CRW-01 | P0 | **Characters are roster entities independent of seats.** A seat controls at most one active character. The Warden can create characters before the session (pre-rolled crew), assign or unassign them to seats, and mark them **claimable** | A player whose seat was lost or kicked can be re-assigned to their character |
| CRW-02 | P0 | **Guided 1e creation** (§5.12) on the crew terminal and from the console. Each step is rolled on the server and **visible to the table**. Class picker with modifiers and choice prompts; skills picker (#85, #86: the pack's tree, the same on the console and the phones; the class's skills fixed, the bonus picked by the book, a skill that isn't open yet saying why; the same tree on the player's own crew file, EDIT SKILLS, while SHEET LOCK is off; a pack with no skills: free text + tier, suggesting the room's SKILL LIST, #75); loadout, trinket and patch (pack rolls; generic: manual); credits roll; name and pronouns; review, then COMMIT | e2e creates a Teamster and an Android and matches vectors 30–31; the Warden sees the creation live |
| CRW-03 | P0 | **Manual editor.** Every field is editable. Players edit their **own trackables** (Health, Stress, ammo, inventory, credits, conditions, notes). **Core fields** (stats, saves, class, skills, max values) are editable by players only while the Warden's **SHEET LOCK** is off (unlocked during creation, auto-locked at START SESSION). The Warden edits anything at any time | The server rejects locked patches with `LOCKED`; the optimistic edit visibly reverts |
| CRW-04 | P0 | **CREW program** (own file): identity; vitals (Health cells, Wound pips, Stress/minimum, armor AP/DR/DESTROYED, bleeding); stats and saves, each with ROLL; skills with bonuses; weapons (damage, shots, FIRE, RELOAD); inventory with item icons; trinket and patch; credits; conditions; High Score; personal notes | Every tap target ≥ 44 px; screenshots at the phone and desktop sizes |
| CRW-05 | P0 | **Crew roster view** for players (other characters): name, class, vitals, status, conditions. No notes, no hidden values | Serialization test: another player's notes and a pending death-save result are absent |
| CRW-06 | P1 | FIRE decrements shots (disabled at 0; logged). RELOAD uses a spare magazine (the count is tracked; logged). Melee weapons show USE | "Empties a magazine exactly once per FIRE" (a legacy test with that name may be reused) |
| CRW-07 | P1 | Status: active / unconscious / dying / dead / retired. Dead and retired characters leave the active roster and go to the campaign archive; the player can create or claim a new one | — |
| CRW-08 | P1 | High Score shown, and incremented at END SESSION for the survivors the Warden confirms (§5.13) | — |
| CRW-09 | P2 | Skill training in progress (skill, time remaining) as text fields | — |
| CRW-10 | P2 | Biomonitor flavor telemetry (a heart rate derived from Stress, and so on). Purely cosmetic | Hidden under REDUCE FX |
| CRW-11 | P1 | **Warden overrides** (Gate 2 table test, #62). In W-04's sheet editor only (the creation wizard stays by the book), a WARDEN OVERRIDE switch marks what the Warden's edits change: a stat or save typed off the book; any catalog skill at any tier without its prerequisites, or a skill of their own; any weapon, armor or item. A TRAITS section and its ADD TRAIT panel: name, description, a one-line effect, cost or drawback, backstory, and an optional uses-per-session counter that START SESSION resets, beside the design guidance (give it a cost; tie it to the backstory, not power; the effect as one rule). Every override carries a WARDEN OVERRIDE badge in the editor and on the player's crew file, never an error; its badge in the editor takes the mark off. Override skills spend none of the class's skill budget, and lead to none of a player's picks unless the class names the skill (the wizard's tree stays by the book). Only the Warden makes, edits or removes marks and traits: a player's edit keeps a mark only on a row left as the Warden gave it, what play changes aside (ammo, a quantity, a destroyed armor); the owning player sees them, other players never | The server takes the Warden's marked skill without its prerequisites (no `MISSING_PREREQ`) and refuses a player's mark, a player's change to a marked row, or a trait (`FORBIDDEN`); payload test: another player's traits and marks are absent; e2e `e2e/override.spec.ts` |

### 8.3 Rolls (ROL)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| ROL-01 | P0 | **Player roll panel**: pick a Stat or Save → optionally **one of their skills** → [+]/[-] toggles (which cancel out) → ROLL. The target is shown before rolling. The server computes the target from the sheet | A client-supplied target is rejected; vectors 1–12 pass through the socket |
| ROL-02 | P0 | **Roll result overlay**: the sheet dims but stays visible behind it; the overlay prints the dice (both for [+]/[-], with the kept one highlighted), the target, the outcome (CRIT SUCCESS / SUCCESS / FAILURE / CRIT FAILURE), the Stress consequence and a "panic check pending" notice. Auto-dismisses after 6 s or on tap; manages focus | The same roll renders identically on the roller's screen, in the Warden feed and in the LOG |
| ROL-03 | P0 | **Warden dice**: a formula (NdM ± K, ×K, d5/d10/d20/d100), rolled **HIDDEN** or **OPEN**. Hidden rolls are grey in the Warden feed and **never** emitted to players | Vector 32 |
| ROL-04 | P0 | **Demand a roll** composer: targets (one, several or all crew), Stat or Save, skill allowed yes/no, [+]/[-], label. It appears as a takeover on the targeted terminals and is **persisted as a fact**: it survives a reconnect and shows in the LOG. The player rolls with one tap. The Warden sees who has rolled | The legacy transient emit is replaced; test: demand → reload → still pending |
| ROL-05 | P0 | Rest Save action (player- or Warden-initiated), per §5.6 | Vectors 17–21 |
| ROL-06 | P0 | Weapon damage roll (formula, [+]/[-]); the result can be sent straight to *Apply Damage* | — |
| ROL-07 | P1 | Warden roll feed: the last 50 rolls, filterable by crew, type and outcome; hidden rolls in grey; click for the roll's detail | — |
| ROL-08 | P2 | **Warden command line** (the "tech level" power tool): `/roll 2d10 hidden`, `/dmg hale 7 gunshot`, `/reveal cargo 2`, `/panic all`, with autocomplete (#67: in OPS's WARDEN DICE field; also /hide, /stress, /demand) | — |

### 8.4 Stress, panic and Warden prompts (PAN)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| PAN-01 | P0 | **Prompt queue** on OPS, the only red panel. Kinds: panic due, trauma assist, stress overflow, wound effects, death save pending. Each has CONFIRM / ADJUST / HOLD. It **never auto-resolves or times out** and persists across reloads | e2e: a critical failure raises a prompt; HOLD fires nothing; CONFIRM rolls |
| PAN-02 | P0 | Panic checks fire only when the Warden confirms (or calls one): d20 vs current Stress, with [+]/[-] options (Teamster once per session, conditions). The affected terminal gets the panic takeover; everyone gets a LOG line; the Warden sees the pack's effects to apply | Vectors 13–16; the takeover never appears without a confirm |
| PAN-03 | P0 | The Warden can **call a panic check** for one, several or all crew, with a reason | — |
| PAN-04 | P0 | Stress +1 on failures (automatic); minimum and maximum enforced; stress-overflow prompt | Vector 22 |
| PAN-05 | P1 | Trauma response assists (§5.8) | One test per class |
| PAN-06 | P1 | Stress biofeedback on the player's terminal: flicker and glitch grow with Stress; never impairs reading; off under REDUCE FX or STRESS FEEDBACK OFF | — |
| PAN-07 | P2 | A player can request a panic check; the Warden approves it | — |

### 8.5 Damage, wounds and death (DMG)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| DMG-01 | P0 | **Apply Damage** dialog (Warden; players on themselves when the room allows it): targets, an amount or a formula, damage type (5 types), AA toggle, cover preset (none / insignificant / light / heavy / custom AP-DR), "wound directly". A **live breakdown preview** is shown before CONFIRM | Vectors 23–29 |
| DMG-02 | P0 | Armor on the sheet: `{name, AP, DR, destroyed}`. Destroyed armor stays DESTROYED until it is replaced or repaired (manually) | — |
| DMG-03 | P0 | Wound rolls happen automatically when Health reaches 0. The result is shown to the table (entry number plus pack or generic text) and its effects are proposed to the Warden | — |
| DMG-04 | P0 | **Death Save**: a hidden d10 at max Wounds. The dying terminal shows **VITALS: NO SIGNAL** (the grey dead-hardware state). CHECK VITALS (any crew or the Warden) reveals it; the outcome sets the status (pack-driven, or set by the Warden) | Before the reveal, the result is absent from every player payload |
| DMG-05 | P1 | Bleeding per round and encounter rounds (§5.11); ADVANCE ROUND applies bleeding (logged) | — |
| DMG-06 | P1 | Manual recovery actions (restore Health, remove a Wound, clear bleeding), each with a LOG line | — |

### 8.6 Map, zones, tokens and fog of war (MAP)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| MAP-01 | P0 | Deckplan upload (PNG, JPEG, WebP or GIF; ≤ 8 MB; ≤ 8192 px; SVG refused). **The Warden's browser re-encodes it to PNG with a canvas (stripping metadata) and slices it into 256 px tiles.** The server sniffs and size-checks each tile and stores it under a random name | A malicious or oversized upload is rejected (the legacy sniffing tests may be reused) |
| MAP-02 | P0 | SETUP mode zone editor: trace polygons (8 px handles, snap to grid by default), name, edit points, delete. Geometry is locked while a session is live unless the Warden forces it | A traced map round-trips through save and reload with identical geometry |
| MAP-03 | P0 | Grid scale (px per cell, metres per cell) and range-band thresholds (defaults: Adjacent < 1 m, Close ≤ 10 m, Long ≤ 100 m, Extreme beyond) | — |
| MAP-04 | P0 | Reveal or hide zones in one click; **bulk reveal/hide is ONE intent** (the legacy sent one per zone and could trip the flood limit). A reveal animates on players (scanline sweep plus ping; instant under REDUCE FX) | — |
| MAP-05 | P0 | **Fog of war:** players receive only revealed zones, non-hidden tokens and **only the tiles that intersect revealed zones**. Hidden tile URLs never reach a player socket (this closes the legacy "the whole deckplan image reaches players" deviation) | Payload tests plus an e2e network capture |
| MAP-06 | P0 | Tokens: place (kind crew / npc / monster / prop, icon (glyph fallback), **label**, hidden, **owner character**), move (the Warden any; a player their own when unlocked), remove, lock (per token plus LOCK ALL CREW), hide or reveal. Kind drives color. One selection model is shared by the list and the map | A move reaches everyone in < 500 ms; a hidden monster never reaches a player; a locked move reverts |
| MAP-07 | P0 | Player NAV: pan by drag; zoom with buttons **and pinch** (integer steps 1×–4×, nearest-neighbor); recenter; a tap-drag **ruler showing metres and the range band**; own token highlighted; legend | — |
| MAP-08 | P1 | OPS mini-map (Warden): live, click to reveal, drag tokens | — |
| MAP-09 | P1 | Starter map pack (4–6 original deckplans with zones pre-traced), gated by Gate 4 | — |
| MAP-10 | P2 | Several maps (decks) per room, one active; players see only the active one | — |
| MAP-11 | P1 | **REMOVE IMAGE** on W-05: the deckplan's image goes (locked while live, like an upload); its zones, tokens, grid and range bands stay, and an image of the same size comes back onto them (issue #1, #64) | A removed image reaches no player; the same size keeps the zones, another starts empty |
| MAP-12 | P1 | **EXPORT MAP / IMPORT MAP** on W-05: one file holds the image, the zones, the grid and the range bands; importing it replaces the room's map (asked first, locked while live); tokens stay out (issue #1, #64) | An exported map imported into another room comes back with identical geometry **Since #83:** EXPORT MAP opens a dialog (THIS DECK or ALL DECKS as one map pack, and a credit line: title, author, note); IMPORT MAP reads the file first and shows what it holds and who made it, then ADD AS A NEW DECK or REPLACE THIS DECK (a pack adds every map); its refusals name the fault (NOT A MAP FILE, TOO BIG, NEWER FILE, DAMAGED FILE) |
| MAP-13 | P1 | **SHOW GRID** on W-05: a switch, kept in this browser, that draws the grid over the image at a readable strength (issue #1, #64) | — |
| MAP-14 | P1 | **OBJECTS** on W-05: props from a new icon batch (ICONS-03: chair, table, crate, locker, console, window, camera, door, double door, sliding door), placed and moved as tokens; doors and windows (plan symbols) turn in 90° steps, the furniture stands upright (Andrés, 2026-10-22); they travel in MAP-12's file (issue #4, #65, OQ-36) | A turned door round-trips through a reload and through MAP-12's file |
| MAP-15 | P1 | **Doors** (door, double, sliding): OPEN, CLOSED or LOCKED, set by the Warden and shown on every map with a label as well as a color. A door names the zone behind it: OPEN reveals that zone in the same intent, CLOSED and LOCKED never do. Fog stays by zone; no line of sight (#1) (issue #4, #65, OQ-36) | A closed door's zone reaches no player; OPEN reveals it on two phones at once |
| MAP-16 | P1 | **Crew sight:** a crew token the players see reveals the hidden zones it stands in when it is placed, moved, shown again or given its sight back; the zone stays revealed when it leaves. The Warden turns a crew token's flashlight off (**NO VISION**: blind, no light) to keep the fog where it walks (issue #11, #87) | Dragged into a hidden zone the zone opens on the phones; with NO VISION it stays hidden |

### 8.6a Puzzles (PUZ)

Issue #13, decision #89. Built in four phases, each tested by Andrés before the next: (1) the framework and KEYPAD, (2) PASSWORD, WIRES and clue cards, (3) DIALS, the skill tie-ins and the outcomes, (4) sharing and the example puzzles.

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| PUZ-01 | P1 | **Library:** a PUZZLES section on W-05 MAP, in its look (no design board). A puzzle is a template of the room (as maps are): its type, settings, solution, hints, clue card and outcomes; NEW, EDIT, DUPLICATE, DELETE (asked first). Templates never reach a player | A player's sockets carry no template, live or in a resync |
| PUZ-02 | P1 | **The answer never reaches a phone.** A move is an intent the server checks; the phone gets what the puzzle looks like and each move's result. A random code is drawn on the server. The server enforces attempts, lockouts and the clock, and refuses a move after the end | No code, wire, password or dial target on any player's wire (WebSocket and long-polling), live or in a resync |
| PUZ-03 | P1 | **Types:** KEYPAD (a code of 3–8 digits or random per run; attempts or unlimited; a lockout that fails it or locks it N s; feedback none, or how many digits are right and in place), PASSWORD (6–16 words of one length, typed or FILLed from a word list in the Warden's language; the password set, or random for each run; each guess tells how many letters are in place; 4 attempts by default; a HINT strikes out a wrong word), WIRES (3–6 coloured wires, which to cut and, if it matters, in what order; a wrong cut stays cut and, set per puzzle, costs a try, takes N s off the clock or fails it; a HINT names the next wire), DIALS (1–5 dials 0–100, a target and a tolerance each; a move on letting go; the server answers only how close, then locks the device 30 s so a dial can't be swept, Andrés 2026-11-22). One settings schema, check and hint function per type in `packages/shared` | Each type's check and hint are unit-tested |
| PUZ-04 | P1 | **ARM:** from the library, or from a token on the map, the Warden picks the solver (one crew member), watchers (they see it, read-only) and clue holders, and may override for this run the attempts, the clock, a random code and the hints on offer; the template never changes. A run copies its template, so editing or deleting the template leaves it alone. A crew member solves one puzzle at a time; a room runs at most 4 at once. Other players never learn a run exists | A watcher's move is refused; a non-participant's wire has no trace of the run |
| PUZ-05 | P1 | **ACCESS from the map:** any token but a crew member or an NPC (a door, a locker, a console, a monster…) can link a puzzle, from the puzzle's editor or from the token picked in PLAY, which can also ARM it. A player sees a lock mark on it while it is visible to them, never the puzzle's name or type, and ACCESS sends the Warden a request (one per seat at a time); the Warden ARMs it with the requester as solver, or DENIES it, and the player sees which | A hidden token's link reaches no player; a request names its seat to the Warden only |
| PUZ-06 | P1 | **Monitor** on W-05: every move as it happens, with HINT, +TIME / −TIME, PAUSE, FORCE OPEN, FORCE FAIL, CLOSE and SEND CLUE AS MAIL (a #12 mail to the clue holders, which stays in their inbox). The solver's GIVE UP (two taps on the phone) asks the Warden, who ALLOWs it (the run ends ABANDONED and fires no outcome) or REFUSEs it (they may ask again); a waiting GIVE UP counts on the PUZZLES badge | Each control works live and the run survives a reconnect |
| PUZ-07 | P1 | **Crew:** the run takes over the solver's terminal like an event takeover; it can be minimised, and a PUZZLE tab with a badge brings it back until it ends. Watchers see the same screen read-only; a clue holder sees only the clue card, while the run lasts. A clue card is the Warden's text, a picture (uploaded as a mail's) and, if the Warden ticks it, this run's answer (so a random answer can still be clued); only its holders receive it. End screens: SOLVED, FAILED, LOCKED OUT, TIME UP. Keyboard and screen reader: labelled controls, results announced; a phone without horizontal scrolling | — |
| PUZ-08 | P1 | **The clock** is the server's: a run times out on the server even with no move. It pauses while the solver is offline (the monitor shows OFFLINE · PAUSED) and resumes when they are back | A run whose solver drops keeps its time left |
| PUZ-09 | P1 | **Skills** (catalog IDs, no book text): a stat and the skills that help; ROLL FOR A HINT, started by the solver on the puzzle and rolled by the server as any check, once a run (a failure costs nothing, an attempt or N s, as set); skills that help give the solver +1 attempt, +N s or a free hint; ROLL INSTEAD solves it on a success and costs an attempt on a failure | The rules tests pass |
| PUZ-10 | P1 | **When it ends** (solved, failed, out of time): a LOG line for the Warden and the run's people only, a console notice, the end screens; and, set apart for success and failure: an event preset with its sound (ATM-01), Stress or damage to the solver through the engine (`damage:apply`: armor, wounds, death), **at once or queued for the Warden's CONFIRM (on the monitor, with SKIP), chosen per puzzle**, and a door opened (MAP-15, which reveals its zone) or a zone or hidden token revealed | Each outcome works for success and failure |
| PUZ-11 | P1 | **Sharing:** EXPORT one puzzle or a set as `.puzzle.json`, IMPORT into any room (Zod-checked, unknown types and oversized lists refused, a clear message); a map link (the tokens a puzzle opens from, the doors, zones and tokens its outcomes touch) travels by name and joins the same name on the importing room's map, or is dropped with a notice that lists it; a clue picture travels inside the file (2 MB at most). EXPORT ROOM and IMPORT ROOM (REP-06) carry the library. The generic pack ships at least one example per type, in EN and ES (PASSWORD with a word list per language) | Exported, imported elsewhere: the same puzzle |

### 8.7 Comms (COM)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| COM-01 | P0 | Channels: the Warden opens and closes them and sets their members (takes effect immediately; logged). A closed channel stays readable by its members. Players never learn the names of channels they are not in | Scoping tests (the legacy ones may be reused) |
| COM-02 | P0 | Private lines are player ↔ Warden only, amber, and prefixed `PRIVATE` for screen readers. A channel message can never carry a private recipient | — |
| COM-03 | P0 | The Warden sees all traffic and composes to a channel or to one player | — |
| COM-04 | P1 | Unread counters per channel; a badge on F3 | — |
| COM-05 | P1 | Export the comms log as plain text; ALL TRAFFIC and SENT carry the mail (from, to, subject, body, its files by name; issue #12) | — |
| COM-06 | P1 | **Mail** (issue #12, #88): the Warden writes to characters, or ALL CREW (every character in play on a seat when it is sent), from WARDEN or an in-fiction sender, a subject (80), a body (4000) and up to 4 attachments: pictures re-encoded in the Warden's browser as PNG (2048 px a side, no metadata, alt text), PDF or plain text, 2 MB each, in the room's quota. The crew read it in COMMS' INBOX; no reply, forward or compose | A non-recipient's sockets carry no trace of it, live or in a resync (WebSocket and long-polling); the wrong type, an oversized file and a full room are refused with their codes |
| COM-07 | P1 | Mail belongs to the **character**: a new character on the seat starts with an empty inbox, a character handed to another seat takes its mail. Opening a mail marks it read; unread mail counts on F3; the Warden sees READ or UNREAD per recipient, and a recipient sees neither the other recipients nor their reading | The F3 badge clears on opening; a player can't mark another's mail read |
| COM-08 | P1 | **RECALL**: the Warden takes a sent mail back from every inbox, asked first; its files are deleted. A restore (REP-05) leaves the mail as it is; the room file (REP-06) doesn't carry it | A recalled mail's file answers 404 |

### 8.8 Atmosphere: events, timers and environment (ATM)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| ATM-01 | P0 | Event broadcaster: presets as **data** (alarm, hull breach, decompression, power loss, distress, airlock) plus a custom composer (headline ≤ 40, subline ≤ 60, body ≤ 400), TAKEOVER or TICKER, warn or danger, sound, **target** (everyone or chosen crew). The live preview renders the real player component. BROADCAST NOW is never the default focus | A preset and a custom event go through the same payload; they arrive in < 500 ms and are logged |
| ATM-02 | P0 | Takeovers show one at a time (queued); tickers never block takeovers; dismissible; `aria-live`; mirrored in the LOG; hazard stripes are 7 equal blocks, never a gradient | — |
| ATM-03 | P0 | Countdowns: label, duration, **visibility (Warden only / everyone)**, pause/resume, ±1:00, stop. Clients interpolate from server time | A self-destruct timer survives a reconnect |
| ATM-04 | P1 | **Environment readouts** (from the original pitch's *condiciones ambientales*), global and per zone: atmosphere (breathable / thin / toxic / corrosive / vacuum), O2 %, pressure (kPa), temperature (°C), radiation level, gravity (g), power (main / reserve / off), lights (on / emergency / off). Edited by the Warden; event presets can set them. Players see the global readings plus those of revealed zones (their own token's zone is highlighted) as telemetry | Hidden zones' readings are absent from player payloads |
| ATM-05 | P2 | Power-loss and lights-off visual modes on crew screens (dim, flicker, dark NAV) | Off under REDUCE FX |
| ATM-06 | P2 | Haptics: `navigator.vibrate` on takeovers where the device supports it | — |

### 8.9 Audio (AUD)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| AUD-01 | P0 | WebAudio bus: one looping bed plus layered stingers; per-client volume and mute that are never overridden; an "AUDIO · TAP TO ENABLE" chip unlocks autoplay | Mute persists across reloads and is never broadcast |
| AUD-02 | P0 | The procedural baseline set (§7.7) for UI and events | — |
| AUD-03 | P1 | Warden uploads (MP3 or OGG, ≤ 8 MB, sniffed by magic bytes, per room, deleted with the room); soundboard rows (bed or stinger), bus level, STOP ALL | A wrong type or oversized file is rejected |
| AUD-04 | P2 | Curated recorded presets (Gate 4) | — |

### 8.10 Safety tools (SAF)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| SAF-01 | P0 | **X-CARD / PAUSE**, always reachable from every crew screen. One tap sends an **anonymous** signal (X = "skip this content", PAUSE = "I need a break") with a 3 s undo and an optional short note. **No sender identity** in any payload, log or database row (the fact is stored with `actor = null`; the rate limit is kept in memory, keyed by socket) | A serialization test proves no seat ID reaches the Warden's socket or the `events` table |
| SAF-02 | P0 | The Warden gets a pinned, unmistakable alert (distinct from the red panic styling) with a sound and acknowledgement options that broadcast a ticker to the table ("CONTENT SKIPPED", "TAKING A BREAK"). The alert stays until it is acknowledged | — |
| SAF-03 | P0 | **Lines & veils** per room: edited by the Warden in ROOM; players can suggest items anonymously; everyone can read them in a SAFETY panel. Suggestions are a queue the Warden clears (#56): each waits until ACCEPT (its text saved into the lists) or DISMISS, on every console; past 50 waiting a new one is refused | — |
| SAF-04 | P1 | CHECK-IN: the Warden asks; players answer green / amber / red anonymously; the Warden sees only the tally | — |
| SAF-05 | P1 | Safety signals appear in replay only as anonymous markers | — |

### 8.11 Warden notes and reference (NOT)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| NOT-01 | P0 | A notes panel in the dock: autosaved with an 800 ms debounce, flushed on panel switch and unload; it persists across sessions and never reaches players. An echo of an older save must never overwrite newer typing (the legacy `touched` logic solves this and may be reused) | Notes survive a session restart; they are absent from player payloads |
| NOT-02 | P1 | Quick reference: generic mechanics in our own words (the private pack may add a richer reference) | Licence review passes |
| NOT-03 | P2 | Several notes (tabs, or notes per session) | — |

### 8.12 LOG (LOG)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| LOG-01 | P0 | Crew LOG program: a plain-text mirror of every diegetic notification (rolls, panic, events, reveals, comms arrivals, timers, Stress changes, damage and wounds, demands, joins and drops **with names**, audio changes, safety acknowledgements). Newest first; filters ALL / ROLLS / EVENTS / COMMS; **rendered from the event log** (never a parallel array); keyed by `seq`; `aria-live="polite"` | Every notification shown in a session also appears here |
| LOG-02 | P0 | Warden LOG (dock tab): the same, unfiltered by visibility (hidden rolls in grey) | — |
| LOG-03 | P1 | Export the session log as plain text | — |

### 8.13 Replay and campaign (REP)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| REP-01 | P1 | Replay timeline for any ended session: scrub by event; play at 1× or 4×; step; jump to the next panic, roll or event; filter. The state at the cursor is the reducer run over *(the state at session start + the events up to the cursor)*. Grey read-only chrome; **no socket emits**; the live room is untouched | Property test: replayed state equals live state; replaying session N starts from what sessions < N built |
| REP-02 | P1 | Campaign archive: past sessions (date, duration, event count, deaths) and the character archive (dead or retired, with High Score) | — |
| REP-03 | P2 | RESUME FROM HERE: fork a new session from a past cursor via a `state:restored` fact carrying the snapshot (the Warden confirms) | — |
| REP-04 | P2 | Export a replay as a plain-text transcript | — |
| REP-05 | P1 | **Save points:** SAVE STATE names the room's current point (a fact in its own log, so it is the Warden's with the room; no new table); W-02 ROOM lists them with date and session; RESTORE starts the next session from one through REP-03's `state:restored` (asked first; not while live) (issue #2, #65, OQ-37) | A restored room equals its state at the save point; the log before it is kept |
| REP-06 | P1 | **EXPORT ROOM / IMPORT ROOM:** one file holds a room's characters, its map (MAP-12's content, objects included), notes and channels; importing it creates a new room in the lobby, with a new code (issue #2, #65, OQ-37) | A room exported and imported on another instance comes back with identical characters and map |
| REP-07 | P1 | **CREW DOSSIER:** EXPORT on W-04 opens a print page for one character or the whole crew: the sheet, current state, its history from the log, and where its token stands (zone, and the map around it). In the console's colors (`print-color-adjust: exact` on the root, issue #5) and laid out from its approved parts (#75); the browser's Save as PDF makes the file, with no new dependency. The Warden's view only (issue #2, #65) | Legible on A4 and Letter, in EN and ES |

### 8.14 Settings (SET)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| SET-01 | P0 | Crew CONFIG: REDUCE FX (defaults to on under `prefers-reduced-motion`), STRESS FEEDBACK, AUDIO (mute and volume), LANGUAGE EN/ES (switches with no reload), HIGH CONTRAST, TEXT SIZE (3 steps), a CONNECTION readout (uplink, latency, queued edits), RESYNC, LEAVE ROOM (in-UI confirm). All client-local (localStorage, wrapped in try/catch) and never broadcast | Settings persist across reloads; A++ does not clip at 320 px |
| SET-02 | P1 | Warden settings: the same visual toggles plus a keyboard shortcut sheet | — |

### 8.15 Connection resilience (NET)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| NET-01 | P0 | Disconnected overlay (grey): queued-edit count, last sync time, retry countdown with backoff, RETRY NOW (which **redials**). Local state is never destroyed; queued intents replay in order after the rejoin; the server's log wins and conflicts revert visibly | Three edits made offline apply in order after the reconnect |
| NET-02 | P0 | Emits made on a dead link are moved from Socket.IO's `sendBuffer` into the outbox, so they are never replayed ahead of `room:join`. Intents wait for `joined`, not for `connected` | A reconnect test proves it (the legacy `store.ts` solves this and may be reused) |
| NET-03 | P0 | A failed rejoin tears the room view down and says why (no zombie room) | — |
| NET-04 | P1 | A latency readout (ping every 10 s) | — |

### 8.16a Home and news (HOM)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| HOM-01 | P0 | Home `/` for everyone: JOIN WITH CODE (prefilled from `/?code=`), WARDEN CONSOLE, SIGN IN, the latest news and updates, a REJOIN shortcut when a resume token exists | The join path reaches the crew terminal as ACC-01 does |
| HOM-02 | P0 | **Updates** from release-note files in the repo (`content/updates/<version>.{en,es}.md`), shown on Home and at `/updates` | A missing ES file fails `i18n:check` |
| HOM-03 | P1 | **News** posts in the database, EN + ES, written at `/admin/news` by the instance owner (draft, publish, pin, delete). Markdown is rendered sanitized | A non-admin gets 403; the XSS test passes |
| HOM-04 | P1 | `/news/:slug` post page; an unknown path renders the Not-found page with a 404 | — |
| HOM-05 | P1 | **ABOUT MOTHERSHIP** on Home: what the game is and its core loop in our own words (no book text), a link to the official site, and a review video (Quinns Quest, `WbH83E83ZTU`) behind our own PLAY poster that loads `youtube-nocookie.com` only when pressed; /privacy says so (issue #3, #65, OQ-38) | No request reaches a YouTube or Google host before PLAY (an e2e network capture) |

### 8.16 PWA (PWA)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| PWA-01 | P1 | Installable: manifest, maskable icons, iOS touch icon and meta; an offline shell that boots and says NO CARRIER. Keep the legacy service-worker rules (§11.3 #27) | The legacy PWA e2e passes |
| PWA-02 | P1 | Install verified on a real Android phone and a real iPhone | Gate 5 evidence; accepted on Android alone, no iPhone available (#74) |

### 8.17 Privacy, telemetry and ops (OPS)

| ID | P | Requirement | Acceptance criteria |
|---|---|---|---|
| OPS-01 | P1 | `/privacy` states what **this** instance actually does (the server reports its telemetry status) | — |
| OPS-02 | P1 | PostHog (anonymous events) and Sentry (errors, plus browser crashes relayed through `/api/client-error`) are sent from the **server only**, and only when their env vars are set | Zero outbound requests with the vars unset (a legacy test covers this and may be reused) |
| OPS-03 | P1 | `/healthz`; structured logs | — |

---

## 9. Non-functional requirements

| ID | Category | Requirement | Measure / evidence |
|---|---|---|---|
| NFR-01 | Performance | First load < 3 s on a mid-range phone over 4G. The map is plain SVG with no library to load (#63) | Lighthouse mobile performance ≥ 85 in both FX tiers |
| NFR-02 | Performance | 60 fps target with FX on a 2020-era phone; FX degrade gracefully | Manual check on a real device |
| NFR-03 | Realtime | p95 event propagation < 500 ms at 10 rooms × 6 clients | `pnpm load` (legacy baseline: 1.8 ms locally, 4.5 ms through Docker) |
| NFR-04 | Reliability | Reconnect restores identical state; at most the last 10 s is lost on disk failure (Litestream) | `pnpm drill` |
| NFR-05 | Security | Zod at every boundary; role guard; per-seat intent budget (60 per 10 s, per socket before the join and for the anonymous safety intents); failed-join lockout; REST budgets; upload sniffing; `CSP: sandbox` + `nosniff` on uploads; baseline headers (nosniff, `referrer-policy`, `x-frame-options DENY`); HMAC-signed HttpOnly `SameSite=Lax` cookies (Secure over https); `TRUST_PROXY`; no secrets in the client | Security tests (the legacy suites may be reused); `pnpm audit --prod` gates CI |
| NFR-06 | Privacy | No third-party requests from browsers (fonts self-hosted), but for HOM-05's video after its PLAY (#65); telemetry opt-in through env; IP addresses held in memory only (≤ 1 h); anonymous safety signals | The e2e "offsite request" guard |
| NFR-07 | Accessibility | WCAG 2.2 AA (§7.6) | axe checks plus manual screen-reader passes |
| NFR-08 | i18n | EN/ES parity; locale switch without reload; server codes mapped through `tCode` with a `family.UNKNOWN` fallback; locale-aware 24 h times | `pnpm i18n:check` in CI |
| NFR-09 | Licensing | No licensed text in the repo or on the public instance; AGPL-3.0; trademark notice | `pnpm pack:guard`; licence review at Gate 5 |
| NFR-10 | Maintainability | Strict TS; files ≲ 400 lines; contracts first; behavior-first tests; an honest STATUS.md | Code review |
| NFR-11 | Portability | 12-factor config; one Docker image; the AWS move is configuration only | The CI image smoke job |
| NFR-12 | Capacity | One process (SQLite single writer); at most 8 crew + 1 Warden per room | Documented |

---

## 10. Architecture

### 10.1 Stack (owner decision 2026-09-26: the same stack, a fresh start)

| Layer | Choice | Why / note |
|---|---|---|
| Language | TypeScript (strict) everywhere | One language across client, server and contracts |
| Monorepo | pnpm workspaces + Turborepo | Decision #21. `turbo.json` passes `PORT`, `PUBLIC_BASE_URL`, `SESSION_SECRET` and `LOG_LEVEL` through to dev tasks |
| Client | React 19 + Vite 6, a PWA | A tiny pathname router (legacy "no router lib" decision) now covering `/`, `/warden/*`, `/privacy`, `/styletile` |
| Client state | A small store on `useSyncExternalStore` | The legacy store is a good reference (optional). Selectors must return stable identities (the shared `EMPTY` array) |
| Styling | Plain CSS with CSS variables in `packages/crt-theme` | Legacy substitution for Tailwind: the boards are token-driven |
| Map | SVG, as the signed boards (#63; it replaced PixiJS) | Decision #24's rules stand: integer zoom, nearest-neighbor scaling |
| Realtime | Socket.IO 4 | Rooms map 1:1 to Socket.IO rooms; websocket with polling fallback |
| Server | Node 24, Fastify 5 (+ `@fastify/static`, `@fastify/multipart`) | REST for auth, rooms, uploads, content and replay; everything in-session over sockets |
| Contracts | Zod 4 (from 3 on 2026-10-23, #74), single source of truth | Decision #22. TS types are inferred, never hand-written |
| Database | SQLite through the built-in `node:sqlite` (no ORM) | Legacy substitution for Drizzle + better-sqlite3: no native module, so the runtime image needs no `node_modules` |
| Auth | Hand-rolled HMAC sessions + magic links (Resend optional) | Decision #26 |
| Backups | Litestream 0.5.x sidecar → S3 or R2 | Decision #27; pinned version |
| Build | Vite (client), tsup (server bundled into **one file** with every dependency inlined) | See the §11.3 lessons |
| Tests | Vitest 4, Playwright, custom load and drill scripts | Decision #28, behavior-first |
| CI/CD | GitHub Actions: check job + image smoke job; a `v*` tag runs CI; the image goes to GHCR by hand (#90) | Needs a GitHub remote (none exists yet) |
| Hosting | v1: Docker on Andrés' machine behind Cloudflare Tunnel. Later: AWS as an SAA-C03 lab | See §10.13 |

### 10.2 Repository layout (this folder)

| Path | Purpose |
|---|---|
| `apps/client/src/access/` | Boot, the access screen, the two doors |
| `apps/client/src/crew/` | Crew terminal: programs (CREW, NAV, COMMS, LOG, CONFIG), overlays, creation wizard, safety |
| `apps/client/src/warden/` | Console shell (system bar, rail, dock) and modules (OPS, CREW, MAP, COMMS, EVENTS, NOTES, REPLAY, ROOM) |
| `apps/client/src/map/` | `deckplan.tsx` (the map as one SVG, for W-05 and NAV) and `upload.ts` (MAP-01's slicing) |
| `apps/client/src/audio/` | WebAudio bus + procedural sounds |
| `apps/client/src/{store,api,i18n,settings,router}.ts` | Client core |
| `apps/client/src/locales/{en,es}.json` | Flat dotted keys with `{{var}}` interpolation |
| `apps/server/src/` | `index`, `db`, `rooms` (RoomStore), `gateway`, `intents`, `http`, `auth`, `limits`, `uploads`, `content`, `telemetry` |
| `packages/shared/src/` | `entities`, `events` (intents), `state` (facts, reducer, visibility), `rules/` (dice, checks, panic, damage, creation), `pack` (schema), `factories` |
| `packages/crt-theme/src/` | Tokens (`index.ts`), `crt.css` (primitives, FX), icon set (built from `docs/assets/icons/`), glyph fallback |
| `content-packs/generic/` | The committed generic pack (JSON) |
| `docs/` | `STATUS.md`, `SELF-HOSTING.md`, `playtests/`, `assets/APPROVALS.md`, `assets/icons/` (the approved icon library) |
| `e2e/` | Playwright specs |
| `scripts/` | `i18n-check`, `pack-guard`, `load-test`, `restore-drill` |
| `reference/legacy-v0.bundle` | The legacy build as a git bundle. Optional reference (§11) |
| `private/` | Git-ignored: `rules-reference/` (the converted books), `machines/` (per-machine notes) and, from M3 on, `content-pack/mothership-1e/` |

### 10.3 Runtime topology

```mermaid
flowchart LR
    subgraph Clients
        CP["Crew terminal PWA<br/>phone / desktop"]
        WC["Warden console<br/>desktop web app"]
    end
    subgraph Server ["Node 24 · single process"]
        HTTP["Fastify REST<br/>auth · rooms · uploads · content · replay"]
        GW["Socket.IO gateway<br/>budget · validate · authorize · fan out"]
        ENG["runIntent + rules engine<br/>packages/shared"]
        STORE["RoomStore<br/>event log + live cache"]
        VIS["Visibility filters<br/>fog of war"]
    end
    DB[("SQLite · WAL<br/>node:sqlite")]
    FILES[("/data/uploads<br/>tiles · audio")]
    PACK[("Content pack<br/>generic or private")]
    LS["Litestream sidecar"]
    S3[("S3 / R2 replica")]
    CP <-->|intents / facts| GW
    WC <-->|intents / facts| GW
    CP -->|REST| HTTP
    WC -->|REST| HTTP
    GW --> ENG --> STORE --> DB
    STORE --> VIS --> GW
    HTTP --> STORE
    HTTP --> FILES
    PACK --> ENG
    DB --> LS --> S3
```

### 10.4 The event-sourced core (required design; reusing the legacy code for it is optional)

Clients send **intents**. The server validates each one (Zod), authorizes it (role, ownership, locks), runs a **pure** `runIntent(ctx, intent, payload)` that returns **facts** (plus prompts and demands), appends each fact to the room log, folds it through the shared `reduce`, and broadcasts it per socket through `visibleFactFor`. Clients fold the same facts with the same reducer. The replay folds a prefix of the log. **One reducer, three jobs.** The reducer ignores unknown facts, so an older client survives a newer server.

```mermaid
sequenceDiagram
    participant C as Client store
    participant G as Gateway
    participant E as runIntent (pure)
    participant R as RoomStore
    participant V as visibleFactFor
    participant O as Other sockets
    C->>C: optimistic apply (same reducer)
    C->>G: emit(intent, payload, ack)
    G->>G: flood budget · joined? · Zod parse
    G->>E: ctx {state, actor, role, rng, now, pack}
    alt rejected
        E-->>G: IntentError(code)
        G-->>C: ack {ok:false, code} → toast + state:resync (optimistic edit reverts)
    else accepted
        E-->>G: facts[]
        loop each fact
            G->>R: append(seq, ts, actor, session)
            R->>V: filter per socket
            V-->>O: room:event (visible slice, or nothing)
            V-->>C: room:event
        end
        G-->>C: ack {ok:true}
    end
```

### 10.5 Data model (sketch for `packages/shared/src/entities.ts`)

```ts
export const Id = z.string().min(1).max(64);
export const Score = z.number().int().min(0).max(150);          // stats & saves can pass 99 after bonuses
export const Tier = z.enum(["trained", "expert", "master"]);    // +10 / +15 / +20
export const WoundType = z.enum(["blunt", "bleeding", "gunshot", "fire", "gore"]);
export const Adv = z.enum(["none", "adv", "dis"]);
export const Outcome = z.enum(["critSuccess", "success", "failure", "critFailure"]);
export const Coord = z.number().finite();                       // JSON cannot carry Infinity (legacy lesson)

export const Room = z.object({ id: Id, code: RoomCode, name: z.string().min(1).max(60),
  mode: z.enum(["oneshot", "campaign"]), status: z.enum(["lobby", "live", "ended"]), kept: z.boolean(),
  session: z.number().int().min(0), createdAt: Ts, lastActiveAt: Ts,
  settings: z.object({ sheetLock: z.boolean(), selfDamage: z.boolean(), defaultRollVisibility: z.enum(["public", "warden"]) }) });

export const Seat = z.object({ id: Id, displayName: z.string().min(1).max(40), role: z.enum(["warden", "player"]),
  connected: z.boolean(), characterId: Id.nullable() });

// CRW-11: `override` (optional) marks a skill, weapon, armor or item the Warden gave off the book.
export const Skill = z.object({ id: Id, name: z.string().min(1).max(40), tier: Tier, packRef: z.string().max(40).nullable(), override: z.boolean().optional() });
export const Weapon = z.object({ id: Id, name: z.string().min(1).max(40), damage: DiceFormula, woundType: WoundType,
  antiArmor: z.boolean(), shots: z.number().int().min(0).nullable(), capacity: z.number().int().min(0).nullable(),
  spareMags: z.number().int().min(0), range: z.enum(["adjacent", "close", "long", "extreme"]).nullable(), notes: z.string().max(200) });
export const Armor = z.object({ name: z.string().max(40), ap: z.number().int().min(0).max(99), dr: z.number().int().min(0).max(99), destroyed: z.boolean() });
export const Item = z.object({ id: Id, name: z.string().min(1).max(60), qty: z.number().int().min(0), notes: z.string().max(200), glyph: z.string().max(8), icon: z.string().max(40).nullable() });
export const Condition = z.object({ id: Id, name: z.string().min(1).max(40), notes: z.string().max(200),
  source: z.enum(["panic", "wound", "warden", "other"]), effects: z.array(Effect).max(8) });
export const Trait = z.object({ id: Id, name: z.string().min(1).max(40), description: z.string().max(400), effect: z.string().max(120),
  cost: z.string().max(200), backstory: z.string().max(400), uses: z.number().int().min(1).max(9).nullable() /* per session */, used: z.number().int().min(0).max(9) });

export const Character = z.object({
  id: Id, seatId: Id.nullable(), claimable: z.boolean(),
  status: z.enum(["creating", "active", "unconscious", "dying", "dead", "retired"]),
  name: z.string().min(1).max(40), pronouns: z.string().max(20), classId: z.string().max(24),
  stats: z.object({ strength: Score, speed: Score, intellect: Score, combat: Score }),
  saves: z.object({ sanity: Score, fear: Score, body: Score }),
  overrides: z.array(z.union([StatKey, SaveKey])).max(7).optional() /* CRW-11 */, traits: z.array(Trait).max(10).optional() /* CRW-11 */,
  health: Health /* 0–999 */, wounds: Wounds /* max 1–10: bounds the damage loop */, stress: z.object({ current: z.number().int().min(0).max(20), min: z.number().int().min(0).max(20) }),
  armor: Armor.nullable(), bleeding: z.number().int().min(0).max(99),
  skills: z.array(Skill).max(30), weapons: z.array(Weapon).max(12), inventory: z.array(Item).max(60),
  conditions: z.array(Condition).max(20), credits: z.number().int().min(0), trinket: z.string().max(80), patch: z.string().max(80),
  highScore: z.number().int().min(0), traumaUsedInSession: z.number().int().nullable(), notes: z.string().max(4000) });

export const RollLog = z.object({ id: Id, seatId: Id.nullable(), characterId: Id.nullable(), actorName: z.string().max(40),
  kind: z.enum(["stat", "save", "rest", "panic", "damage", "wound", "death", "creation", "fire", "reload", "free"]),
  key: z.string().max(24).nullable(), label: z.string().max(40), skill: z.object({ name: z.string(), bonus: z.number() }).nullable(),
  formula: z.string().max(40), dice: z.array(z.number().int()).max(12), kept: z.number().int().nullable(),
  target: z.number().int().nullable(), advantage: Adv, total: z.number().int(), outcome: Outcome.nullable(),
  tableRef: z.object({ table: z.string().max(24), entry: z.number().int() }).nullable(),
  visibility: z.enum(["public", "warden"]), demandId: Id.nullable(), ts: Ts });

export const Prompt = z.object({ id: Id, kind: z.enum(["panic", "trauma", "stressOverflow", "woundEffects", "deathSave", "panicRequest"]),
  characterId: Id, reason: z.string().max(120), payload: z.record(z.unknown()), sourceRollId: Id.nullable(), ts: Ts });
export const Demand = z.object({ id: Id, seatIds: z.array(Id).max(8), request: z.object({ kind: z.enum(["stat", "save", "rest", "panic"]),
  key: z.string().max(24).nullable(), skillAllowed: z.boolean(), advantage: Adv, label: z.string().max(40) }), doneBy: z.array(Id), ts: Ts });
export const DeathSave = z.object({ characterId: Id, result: z.number().int().min(0).max(9), revealed: z.boolean(), ts: Ts }); // Warden-only until revealed

export const GameMap = z.object({ id: Id, name: z.string().max(60), width: z.number().int().positive(), height: z.number().int().positive(),
  tileSize: z.number().int().positive(), tiles: z.array(z.object({ col: z.number().int(), row: z.number().int(), url: z.string().max(300) })),
  pxPerCell: z.number().positive(), metersPerCell: z.number().positive(),
  bands: z.object({ adjacent: z.number(), close: z.number(), long: z.number() }) });
export const Zone = z.object({ id: Id, mapId: Id, name: z.string().min(1).max(40), polygon: z.array(Point).min(3).max(64),
  revealed: z.boolean(), revealedAt: Ts.nullable(), env: Env.nullable() });
export const Token = z.object({ id: Id, mapId: Id, kind: z.enum(["crew", "npc", "monster", "prop"]), glyph: z.string().max(8),
  icon: z.string().max(40).nullable(), label: z.string().max(24), x: Coord, y: Coord, hidden: z.boolean(), characterId: Id.nullable(), locked: z.boolean() });

export const Env = z.object({ atmosphere: z.enum(["breathable", "thin", "toxic", "corrosive", "vacuum"]).nullable(),
  o2: z.number().min(0).max(100).nullable(), pressureKpa: z.number().min(0).max(1000).nullable(), tempC: z.number().min(-273).max(3000).nullable(),
  radiation: z.number().int().min(0).max(10).nullable(), gravityG: z.number().min(0).max(10).nullable(),
  power: z.enum(["main", "reserve", "off"]).nullable(), lights: z.enum(["on", "emergency", "off"]).nullable() });
export const SafetySignal = z.object({ id: Id, kind: z.enum(["x", "pause"]), note: z.string().max(140), ts: Ts,
  ack: z.enum(["skipped", "break"]).nullable() });                  // no sender field, by construction

export const RoomState = z.object({ room: Room, seats: z.array(Seat), characters: z.array(Character), map: GameMap.nullable(),
  zones: z.array(Zone), tokens: z.array(Token), rolls: z.array(RollLog), prompts: z.array(Prompt), demands: z.array(Demand),
  deathSaves: z.array(DeathSave), channels: z.array(Channel), messages: z.array(CommsMessage), events: z.array(ShipEvent),
  timers: z.array(Timer), env: Env, audio: AudioBus, encounter: z.object({ active: z.boolean(), round: z.number().int().min(0) }),
  safety: z.object({ lines: z.array(z.string().max(80)).max(30), veils: z.array(z.string().max(80)).max(30), signals: z.array(SafetySignal).max(50), suggestions: z.array(SafetySuggestion).max(50), checkin: SafetyCheckin.nullable() /* SAF-04: {id, ts, green, amber, red} */ }),
  notes: z.string().max(20000) });
```

`Channel`, `CommsMessage`, `ShipEvent`, `Timer` and `AudioBus` keep the shapes of the legacy `entities.ts` (readable at the tag), with two changes: `AudioBus` is split into `bed` plus `lastSting`, and `ShipEvent` gains `target`. The reducer keeps its bounded history tails (rolls 500, messages 1000, events 50). Pending work is never trimmed: past their caps the intents refuse with `QUEUE_FULL` (100 prompts of the kinds that can pile up, 50 pending demands), and only answered demands are trimmed.

### 10.6 Fact catalog (the log alphabet)

| Area | Facts |
|---|---|
| Room | `room:created` · `room:renamed` · `room:code` · `room:status` · `room:kept` · `room:settings` · `session:started` · `session:ended` · `state:restored` (P2) |
| Seats | `seat:joined` · `seat:connection` · `seat:left` · `seat:renamed` |
| Characters | `character:created` · `character:patched` · `character:assigned` · `character:status` |
| Rolls and demands | `roll:logged` (every kind, creation included) · `demand:issued` · `demand:resolved` |
| Prompts | `prompt:raised` · `prompt:resolved` |
| Damage | `damage:applied` (with the breakdown; each wound is a `roll:logged` of kind wound) · `deathsave:rolled` · `deathsave:revealed` · `recovery:applied` |
| Encounter | `encounter:started` · `encounter:round` · `encounter:ended` |
| Map | `map:set` · `map:grid` · `map:bands` · `zone:upserted` · `zone:removed` · `zones:revealed` (bulk) · `token:placed` · `token:updated` · `token:moved` · `token:removed` · `token:locked` · `token:hidden` · `deck:shelved` · `deck:switched` · `deck:removed` (MAP-10) |
| Comms | `channel:upserted` · `channel:removed` · `comms:sent` |
| Atmosphere | `event:fired` · `timer:started` · `timer:updated` · `timer:stopped` · `env:set` · `audio:bed` · `audio:sting` · `audio:levels` · `track:added` (an upload, AUD-03) |
| Notes and saves | `notes:set` · `note:named` · `note:removed` (NOT-03) · `save:marked` · `save:removed` (REP-05) |
| Safety | `safety:lists` · `safety:suggested` · `safety:dismissed` · `safety:signal` (actor always null) · `safety:ack` · `safety:checkin` · `safety:tally` |
| Player projections (sent, never stored) | `character:set` (the viewer's projection of one character: the whole sheet for its new owner, a crewmate's card) · `deathsave:hidden` · `map:tiles` (the tiles a player's revealed zones reach) · `zones:shown` (a revealed zone, its tracing only) |

### 10.7 Intent contract (client → server)

W = Warden only (in `WARDEN_ONLY`) · P = player (usually restricted to their own character) · any = either.

| Intent | Actor | Payload (summary) | Facts |
|---|---|---|---|
| `room:join` | any | player: `code` + `displayName`, or `resumeToken` · Warden: `roomId` only, and they must own the room (never a code, #55) | `seat:joined`, `seat:connection` |
| `room:leave` | any | — | `seat:left` (the socket detaches first) |
| `room:kick` / `room:rename-seat` | W | seatId (+ name) | `seat:left` + close + ban / `seat:renamed` |
| `room:settings` | W | a patch: any of sheetLock, selfDamage, defaults, skills (the room's SKILL LIST: up to 100 names of 40 characters, issue #6) (merged onto the room's) | `room:settings` |
| `room:keep` | W | kept (one-shots only) | `room:kept` |
| `session:start` / `session:end` | W | end: keep, survivors[] (default: every seated character in play). A room whose log is full starts no session (`LOG_FULL`, #71) | `session:started` (+ `room:settings`, the sheet lock; it also gives every trait its uses back, CRW-11) / High Score patches + `session:ended` |
| `state:resync` | any (still seated) | — | (full sync to that socket only; acknowledged like any intent) |
| `character:create` | P (own seat, one live character) / W (any seat, or none) | name?, pronouns?, seatId? (W) | `character:created` (+ `character:assigned`) |
| `character:creation-roll` | P (own, while creating) / W | characterId, step: stats → saves, then health; with pack tables, loadout (d10 on the class's table, after the class; only its gear effects land on the sheet), trinket and patch (d100 each); credits (forgoLoadout?): the ×10 credits come before or after the loadout, and the ×100 roll forgoes it (OQ-25). Each once (under SHEET LOCK a creating player can't reset credits, or a trinket or patch the pack's table rolled, to roll again: `LOCKED`); no table → `NO_TABLE`; a loadout after the ×100 credits, or ×100 credits after a loadout → `LOADOUT_DECIDED`; the choice is kept on the character (`loadout`), never in the log a new session clears | public `roll:logged` (kind creation; tableRef on table rolls) + `character:patched` |
| `character:creation-reroll` | P (own, while creating; once per character) / W | characterId, step (as `creation-roll`): a step already thrown, thrown again (PRD #77). Stats and saves keep what came after their dice (the class's numbers, a Warden's edit), by the dice kept on the character (`dice`; a sheet rolled before them: `CANNOT_REROLL`); a loadout replaces the gear whole; credits keep the loadout's choice. Not thrown yet → `ROLL_FIRST`; a player's second → `REROLL_SPENT`; the Warden's never spend the player's one | public `roll:logged` + `character:patched` (a player's also `rerolled: true`) |
| `character:creation-restart` | P (own, while creating) / W | characterId: creation from zero (PRD #77). The Warden's at once: the sheet back to its blank values (name, pronouns, notes, seat and the Warden's fields kept; a spent re-roll stays spent; the rolls stay in the LOG). A player's raises a `creationRestart` prompt (one at a time), which only its player sees; the Warden's CONFIRM restarts, HOLD drops it; a character committed meanwhile → `NOT_CREATING` | W: `character:patched` (+ `prompt:resolved` for a waiting request) · P: `prompt:raised` |
| `character:creation-class` | P (own, while creating, after stats and saves) / W | characterId, classId, picks (the class choices, in order) | `character:patched` (the pack ClassDef applied) |
| `character:commit` | P (own) / W | characterId; needs stats, saves, class and Max Health; under SHEET LOCK a player's character also takes exactly its class's skills (`SKILL_BUDGET`, OQ-26, #86; the Warden may commit any sheet; a Warden's override skill spends none of them, CRW-11) | `character:status` active |
| `character:update` | P (own; locks apply) / W | characterId, patch, base? (the patched fields as the sender last saw them: the server merges the patch over what play did since, #82). With a pack skill catalog, each skill taken (new or changed) is checked: players pick only from it, at its tier and under its name (`NO_SUCH_SKILL`), and each needs one of its prerequisites on the sheet (`MISSING_PREREQ`, #86; a Warden's override counts only when the class names the skill; a player can't drop the prerequisite a kept skill stands on); the Warden may add a skill by name, or a catalog one with no prerequisite asked (#86), at any tier when marked `override` (CRW-11); what is already on the sheet, unchanged, stays. Traits and `overrides` are Warden fields, and a player's patch keeps a mark only on a row left as given, play fields aside, and never makes one (`FORBIDDEN`); a trait's uses never pass its count (`IMPOSSIBLE_SHEET`) | `character:patched` |
| `character:assign` / `character:claim` | W / P | characterId, seatId / characterId (must be claimable) | `character:assigned` |
| `character:status` | W | characterId, status | `character:status` |
| `character:recover` | P (own) / W | characterId, kind (health, wound or bleeding), amount? (Health; full by default) | `recovery:applied` (the public LOG line) + `character:patched` |
| `weapon:fire` / `weapon:reload` | P (own character in play) / W | characterId, weaponId | `roll:logged` (kind fire or reload, public: the weapon named, never the shots left) + `character:patched` (shots, spare magazines) |
| `roll:check` | P (own character in play) / W | characterId, kind (stat or save), key, skillId? (one of the character's own), advantage, visibility (W only; default the room's), demandId? (the demand then sets kind, key and advantage). Never a target | `roll:logged`, `character:patched` (Stress), `prompt:raised` (panic on a critical failure, stressOverflow past 20), `demand:resolved` |
| `roll:rest` | P (own character in play) / W | characterId, advantage (the Warden's call, §5.6: a player's own Rest Save rolls straight, and a demand can grant [+]/[-]), visibility (W only), demandId? | `roll:logged`, `character:patched`, `prompt:raised`, `demand:resolved` |
| `roll:damage` | P (own character) / W (any, or none) | characterId?, weaponId? or formula, advantage, label?, visibility (W only) | `roll:logged` |
| `roll:free` | W (hidden or open) / P (open) | formula, label, visibility (W only) | `roll:logged` |
| `roll:demand` | W | seatIds or all (crew with a character in play), request {kind: stat, save or rest (a panic check goes through `panic:call` and the prompt queue instead), key, skillAllowed, advantage, label}, disSeatIds? (the crew close to an Android: their roll comes at [-] on top, PAN-05) | `demand:issued` (START SESSION clears pending ones) |
| `stress:add` | W | characterId, or characterIds (up to 8: the command line's `/stress all`, one intent: all land or none, deep review R-019), amount (±1…20; OPS's stepper) | `character:patched` (never below the minimum); past 20, `prompt:raised` (stressOverflow, §5.6) |
| `panic:call` | W | characterIds or all (crew in play), reason | `prompt:raised` (a panic due; one pending per character) |
| `panic:request` | P (own character in play) / W | characterId (PAN-07) | `prompt:raised` (panicRequest; none while one is pending or a panic is due). CONFIRM rolls the panic check as a due one; HOLD drops it |
| `prompt:resolve` | W | promptId, confirm or hold (HOLD drops it, nothing rolled), options: advantage and teamster (panic; the Teamster's [+] on a granted [+] isn't spent), key (stress overflow), effects (panic entry, adjusted), seatIds or characterIds (trauma assists: the crew close by), disSeatIds (a Marine's assist: those of seatIds also close to an Android, whose Fear Save is at [-], §5.8; deep review R-007) | `prompt:resolved` + the effect facts: a panic roll (`roll:logged`, public), `character:patched`, `demand:issued` (Marine), new prompts (the panic entry, a Marine trauma, an overflow) |
| `damage:apply` | W / P (self, when the room's selfDamage allows it) | characterIds, amount or formula (rolled once for all), woundType, antiArmor, cover {ap, dr}, mode (normal, wounds directly, bypass for bleeding) | `damage:applied` (the breakdown), `character:patched`, `roll:logged` (each wound: kind wound, the d10 and its table entry, public), `prompt:raised` (wound effects), `deathsave:rolled` (hidden) + status dying |
| `vitals:check` | any crew / W | characterId (with a pending death save) | `deathsave:revealed` + a death-save outcome prompt (the pack's death table, or the Warden's own effects) |
| `encounter:start` / `advance` / `end` | W | — | `encounter:started` / `encounter:round` + each bleeding character in play through the damage pipeline (`damage:applied`, wounds, death save) / `encounter:ended` |
| `map:grid` / `map:bands` | W | pxPerCell (≥ 4) and metersPerCell, force? / adjacent < close < long in metres (`BAD_BANDS`), force?. A deckplan first (`NO_MAP`); during a live session only with force (`GEOMETRY_LOCKED`); unchanged, no fact. A new deckplan starts at 32 px cells of 1 m with the pack's `rangeBands`. A distance's band: Adjacent below its threshold, Close and Long up to theirs, Extreme beyond (`rangeBand`, `metersBetween` in the rules) | `map:grid` / `map:bands` (to every player: the ruler reads them) |
| `zone:save` / `zone:delete` | W | zoneId? (none: a new zone; the ack names it), name ≤ 40, polygon (3–64 points on the deckplan: `OUT_OF_MAP`), force? / zoneId, force?. A deckplan first (`NO_MAP`), at most 100 zones on it (`TOO_MANY_ZONES`); during a live session only with force, FORCE EDIT (`GEOMETRY_LOCKED`, MAP-02); a redrawn zone keeps its reveal and environment; saved unchanged, no fact | `zone:upserted` / `zone:removed` (a hidden zone's reach no player) |
| `zones:import` | W | zones (up to 100: name and polygon, as `zone:save`), objects (props as `token:place`, up to 100; a door names the zone behind it by its place in the file), force?: a `.map.json`'s contents in ONE intent (MAP-12). `NO_MAP`, `GEOMETRY_LOCKED`, `OUT_OF_MAP`, `TOO_MANY_ZONES`, `TOO_MANY_TOKENS`, `NO_SUCH_ZONE` | `zone:upserted` (each, hidden) + `token:placed` (each) |
| `deck:shelve` / `deck:switch` / `deck:delete` | W | — / deckId / deckId: NEW DECK shelves the active deck as it is (`NO_MAP`; 10 shelved: `TOO_MANY_DECKS`), SWITCH TO swaps a shelved one in, DELETE drops a shelved one (`NO_SUCH_DECK`); never locked, every token stays with its deck (MAP-10, #69) | `deck:shelved` / `deck:switched` (to a player, `state:restored`) / `deck:removed` |
| `zones:reveal` | W | zoneIds[] (1–100, one or all zones in ONE intent), revealed. Every id a zone (`NO_SUCH_ZONE`); in play, never locked | `zones:revealed` with only the zones it changes (none: no fact), at the server's time; to players `zones:shown` and the `map:tiles` the reveal adds, or `zone:removed` and fewer tiles |
| `token:place` / `update` / `remove` / `lock` / `hide` | W | place: kind, label ≤ 24, glyph ≤ 2, icon? (a library id), characterId?, x, y on the deckplan, hidden? (the ack names it; 100 a room: `TOO_MANY_TOKENS`) / update: any of those fields (only what changes) / remove: tokenId / lock: tokenIds (one, or LOCK ALL CREW in one intent), locked / hide: tokenId, hidden. `NO_MAP`, `OUT_OF_MAP`, `NO_SUCH_TOKEN`, `NO_SUCH_CHARACTER`; unchanged, no fact | `token:placed` / `token:updated` / `token:removed` / `token:locked` (each) / `token:hidden`; a hidden token's reach no player |
| `token:move` | W / P (own, unlocked, not hidden) | tokenId, x, y on the deckplan. A player: their own character's token (`FORBIDDEN`), unlocked (`LOCKED`); a hidden one is `NO_SUCH_TOKEN` to them. A client sends one move per drop, never while dragging: each is a stored event, within the 60 intents per 10 s a socket may send | `token:moved` (to everyone in under 500 ms, MAP-06) |
| `comms:channel-open` / `comms:channel-close` | W | channelId?, name, memberIds (20 channels a room: `TOO_MANY_CHANNELS`) / channelId (`NO_SUCH_CHANNEL`) | `channel:upserted` |
| `comms:message` | any (a player only on their own channels or a private line to the Warden) | channelId **or** toSeatId, body ≤ 500. A channel the sender isn't in is `NO_SUCH_CHANNEL` to a player; a closed one `CHANNEL_CLOSED` | `comms:sent` |
| `event:broadcast` | W | templateKey (a pack preset's key, or `custom`: a preset only fills the composer, so both are one payload, ATM-01), headline ≤ 40, subline? ≤ 60, body? ≤ 400 (line breaks kept), mode (takeover or ticker), severity (warn or danger), soundId? (one of the seven procedural stingers, `Sting`; AUD-03's uploads will add theirs), target? (all, the default, or crew seats: `NO_SUCH_SEAT`), env? (a preset's readings as `env:set`'s payload, THIS PRESET ALSO SETS: ATM-04; `NO_SUCH_ZONE`); the ack names it | `env:set` first when the readings change, then `event:fired` (to its targets; one to chosen crew names only the viewer among them) |
| `timer:start` / `pause` / `extend` / `stop` | W | start: label ≤ 40, durationMs (1 s to 99:59; the timer keeps it for W-07's "OF" and bar), visibility (warden or all, chosen for good; the ack names it; 20 a room: `TOO_MANY_TIMERS`) / pause: timerId, paused (false resumes) / extend: timerId, byMs (±1:00 on the boards; what is left stays between 0:00 and 99:59) / stop: timerId. `NO_SUCH_TIMER`; unchanged, no fact. A running countdown ends at `endsAt` and a paused one holds `remainingMs`, both on the server's clock: clients count down from `serverTime` (ATM-03). START SESSION clears them | `timer:started` / `timer:updated` (a pause, a resume or a shift: the state and what is left from now) / `timer:stopped` (it names the visibility, so a Warden-only countdown's stop reaches no player, live or in a sync) |
| `env:set` | W | scope (global or a zoneId), readings | `env:set` |
| `audio:bed` / `audio:sting` / `audio:levels` | W | trackId (a procedural bed or stinger by name, or an upload of that kind by id; for the bed, null stops it: STOP ALL) / trackId / beds?, stings? (0–100, the BEDS and STINGERS bus levels, batch B decision B) · `NO_SUCH_TRACK` · the server puts in the url, null for a procedural sound | `audio:bed` / `audio:sting` / `audio:levels` (players get a sound's url only when it plays; the uploads' list, `track:added`, is the Warden's) |
| `notes:set` | W | notes ≤ 20 000, noteId? (the first note when none; `NO_SUCH_NOTE`); unchanged, no fact | `notes:set` |
| `note:add` / `note:rename` / `note:delete` | W | name ≤ 30 (20 notes a room: `TOO_MANY_NOTES`) / noteId, name / noteId (the last one stays: `LAST_NOTE`); `NO_SUCH_NOTE` (NOT-03, OQ-34) | `note:named` (a new id, or the same one renamed) / `note:removed` |
| `save:mark` / `save:delete` / `save:restore` | W | name ≤ 40 (20 a room: `TOO_MANY_SAVES`) / saveId (`NO_SUCH_SAVE`) / saveId, or seq (an event of an ended session, RESUME FROM HERE: `NO_SUCH_MOMENT`); never while live (`ALREADY_LIVE`); reads the whole log, within the room's log budget (REP-03/05) | `save:marked` / `save:removed` / `state:restored` (each player gets their own projection) |
| `safety:signal` | P (stored and sent with no actor; 3 a minute per socket, in memory) | kind (x or pause), note ≤ 140 | `safety:signal` (no actor; the Warden's alone until acknowledged; a waiting signal is never dropped, and past 50 waiting a new one gets `QUEUE_FULL`) |
| `safety:ack` / `safety:lists` / `safety:dismiss` / `safety:checkin` | W | signalId + ack (skipped or break) / lines, veils / suggestionId / open | `safety:ack` (the table's ticker, without the note) / `safety:lists` (the suggestions it took in leave the queue) / `safety:dismissed` (`NO_SUCH_SUGGESTION`) / `safety:checkin` (a new check-in replaces the open one) |
| `safety:suggest` / `safety:reply` | P (no actor) | kind (line or veil), text / checkinId, level (green, amber, red; one answer per seat, remembered in memory only) | `safety:suggested` (the Warden's; it waits until accepted or dismissed, and past 50 waiting a new one gets `QUEUE_FULL`) / `safety:tally` (counted into the tally only the Warden sees) |

**Server → client events:** `room:joined` {seatId, role, roomCode, resumeToken} · `state:full-sync` {state (visible), log (visible history tail of the last 200), serverTime} · `room:event` {seq, ts, actorId?, fact} (a player's `seq` is their own, 1, 2, 3… from their last sync, with no gap for what is hidden from them; the Warden's is the room's, #78) · `room:kicked` {reason: `KICKED` \| `ROOM_DELETED` \| `LEFT` (the seat left from another tab) \| `REPLACED` (a seat holds at most 4 sockets; a fifth replaces the oldest)}. Every kick is final: the client tears the room view down and says why, and never redials on its own (NET-01's retry is for a dropped connection), or a replaced tab would rejoin and bump the next. A socket whose seat is gone gets `NOT_JOINED`. Every intent is acknowledged `{ok: true}` or `{ok: false, code}` (codes: `NOT_JOINED`, `RATE_LIMITED`, `BAD_PAYLOAD`, `FORBIDDEN`, `NO_SUCH_VESSEL`, `KICKED`, `FULL`, `CALLSIGN_REQUIRED`, `ALREADY_JOINED`, `NO_SUCH_SEAT`, `NOT_LIVE`, `ALREADY_LIVE`, `NOT_ONESHOT`, `LOG_FULL` (a full log starts no session, #71); characters: `NO_SUCH_CHARACTER`, `HAS_CHARACTER`, `NOT_CREATING`, `ROLL_FIRST`, `ALREADY_ROLLED`, `ALREADY_CHOSEN`, `NO_SUCH_CLASS`, `BAD_PICKS`, `INCOMPLETE`, `SKILL_BUDGET`, `LOCKED`, `IMPOSSIBLE_SHEET`, `SEAT_TAKEN`, `NOT_CLAIMABLE`, `NO_TABLE`, `LOADOUT_DECIDED`, `MISSING_PREREQ`, `CANNOT_REROLL`, `REROLL_SPENT`; rolls: `NOT_ACTIVE`, `NO_SUCH_SKILL`, `NO_SUCH_WEAPON`, `NO_SUCH_DEMAND`, `NOT_DEMANDED`, `SKILL_NOT_ALLOWED`, `NO_CREW`; prompts: `NO_SUCH_PROMPT`, `NOT_TEAMSTER`, `TRAUMA_USED`, `PICK_A_SCORE`, `QUEUE_FULL` (also for demands, safety signals and suggestions), `TOO_MANY_CONDITIONS`; damage: `NO_DEATH_SAVE`; safety: `NO_SUCH_SIGNAL`, `ALREADY_ACKED`, `NO_SUCH_SUGGESTION`, `NO_CHECKIN`, `ALREADY_ANSWERED`; combat: `ENCOUNTER_ACTIVE`, `NO_ENCOUNTER`, `NOTHING_TO_RECOVER`, `EMPTY`, `ALREADY_FULL`, `NO_MAGAZINES`, `NOT_RELOADABLE`; map: `NO_MAP`, `NO_SUCH_ZONE`, `OUT_OF_MAP`, `TOO_MANY_ZONES`, `GEOMETRY_LOCKED`, `BAD_BANDS`, `NO_SUCH_TOKEN`, `TOO_MANY_TOKENS`, `NO_SUCH_DECK`, `TOO_MANY_DECKS`; comms: `NO_SUCH_CHANNEL`, `CHANNEL_CLOSED`, `TOO_MANY_CHANNELS`; audio: `NO_SUCH_TRACK`; notes: `NO_SUCH_NOTE`, `LAST_NOTE`, `TOO_MANY_NOTES`; saves: `NO_SUCH_SAVE`, `TOO_MANY_SAVES`, `NO_SUCH_MOMENT`; countdowns: `NO_SUCH_TIMER`, `TOO_MANY_TIMERS`; any intent: `SERVER_ERROR`, an unexpected failure, logged). The client adds two of its own: `TIMEOUT`, no answer in 10 s (it may have landed, #57), and `OFFLINE`, an anonymous safety intent tapped while the link is down (never queued, #60).

### 10.8 Visibility matrix (enforced only in `visibleStateFor`, `visibleFactFor` and `visibleHistoryFor`)

| Data | Warden | Owning player | Other players |
|---|---|---|---|
| Room, seats, encounter round, safety lines & veils | ✔ | ✔ | ✔ |
| Character (full) | ✔ | ✔ (own, with the Warden's override marks and traits) | Roster projection only: name, class, vitals, status, conditions (never an override mark or a trait, CRW-11) |
| Death-save result | ✔ | After reveal | After reveal |
| Rolls | All (hidden in grey) | Public | Public |
| Demands | ✔ | Their own | — |
| Prompts, notes | ✔ | — | — |
| Map tiles | All | Tiles intersecting revealed zones | Same |
| Zones, zone env | All | Revealed only | Revealed only |
| Tokens (and their moves, locks) | All | Non-hidden only; positions come from state, never from history | Same |
| Channels | All | Member channels only (never the names of other channels) | Same |
| Messages | All | Their channels plus private lines to or from them | — |
| Events | All | When targeted (all or them; never who else a targeted one reached) | When targeted |
| Timers | All | `visibility = all` only | Same |
| Safety signals | ✔ (no sender) | Acknowledgements only | Acknowledgements only |

History rule (legacy lesson): a *past* fact in a fresh sync is judged against **today's** state. A reveal of a zone that is hidden now, or an old reveal of a token that is hidden now, is dropped; token moves are never replayed from history.

### 10.9 REST API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/healthz` | — | Health: `{name, status: "SYSTEMS ONLINE", ts}` |
| GET | `/api/privacy` | — | The instance's telemetry status, owner and contact (OPS-01) |
| GET | `/api/news`, `/api/news/:slug` | — | Published posts, EN + ES; a post's body as sanitized HTML (HOM-03, HOM-04) |
| GET | `/api/rooms/:code` | — (12 failures per min per IP; only failures count) | JOIN check from Home: `{code, name}` or 404 (ACC-01) |
| POST | `/api/client-error` | — (its own budget) | Browser crash relay (204) |
| GET | `/api/content` | — (a private pack: a Warden signed in by email, or `x-resume-token` of a seat in their room) | Client subset of the active pack (ETag); the generic pack to anyone else (#78) |
| GET | `/api/auth/me` | Warden cookie (minted if missing; budgeted per IP) | Identity `{email, admin, rooms: {total, live}}`. `?peek=1` never mints (public pages) |
| POST | `/api/auth/magic-link` | — (budget: 5 per 15 min per IP, 3 per 15 min per email) | Send a link (logged to the server log when there is no `RESEND_API_KEY`) |
| GET | `/signin/confirm?token=` | — | SPA confirm page (H-05), with **no side effects** |
| GET | `/api/auth/link?token=` | — | What the confirm page shows: `{email, otherBrowser}` or 404. No side effects |
| POST | `/api/auth/callback` | — | Consume the token, set the cookie, adopt rooms only from the same browser |
| POST | `/api/auth/logout` | Cookie | End the session |
| GET / POST | `/api/admin/news` | Admin (`ADMIN_EMAIL`; others 403) | All posts / create one (H-06) |
| PUT / DELETE | `/api/admin/news/:slug` | Admin | Update (a new slug renames) / delete |
| POST | `/api/admin/preview` | Admin | Markdown → sanitized HTML for the editor's PREVIEW |
| GET / POST | `/api/rooms` | Warden | List (with sessions and crew; runs expiry) / create (15 per 30 min per IP, so no address is kept past an hour, NFR-06; #58) |
| DELETE | `/api/rooms/:id` | Owner | Delete the room, its log and its uploads |
| POST | `/api/rooms/:id/code` | Owner | Regenerate the code (published live) |
| GET | `/api/rooms/:id/log` | Owner (10 a minute a room, with IMPORT and `save:restore`: each is work on the whole log) | The room's whole log, the notes saves left out (REP-07, W-09, LOG-03) |
| POST | `/api/rooms/:id/import` | Owner (counted with GET `/log`) | A room file's contents into the room (its shelved decks' setups too, each deck switched in for its turn), never while live (REP-06; LOW_DISK, LOG_FULL) |
| POST | `/api/rooms/:id/maps` | Owner | Create a map record → `{mapId, cols, rows, tileSize}` |
| PUT | `/api/rooms/:id/maps/:mapId/tiles/:col/:row` | Owner | One PNG tile (≤ 512 KB; sniffed and dimension-checked) |
| POST | `/api/rooms/:id/maps/:mapId/commit` | Owner | Publish `map:set`; `shelve` sends it straight to the shelf (`deck:shelved`, IMPORT ROOM's shelved decks; TOO_MANY_DECKS) |
| POST | `/api/rooms/:id/audio?name=&kind=bed\|sting` | Owner | Upload a track: the file is the body (as a tile's; no multipart parser), MP3 or OGG by its bytes (`BAD_TYPE` 415), ≤ 8 MB (413), 40 a room (`TOO_MANY_TRACKS`); stored under a random name with the room's files and served from `/uploads` as audio; `track:added` (the Warden's) |
| GET | `/api/rooms/:id/sessions/:n/events` | Owner | Replay feed `{room, start, events, state}` |
| GET | `/uploads/:room/:file` | Unguessable name | Stored files: `nosniff`, `CSP: default-src 'none'; sandbox`, immutable |

SPA serving (legacy rule): only extension-less GET page routes fall back to `index.html` (`no-cache`); a missing file gets a **404**, never the shell; hashed `/assets/*` files are immutable.

### 10.10 Persistence (SQLite; the legacy `db.ts` may be reused)

```sql
-- PRAGMAs on open: journal_mode=WAL; synchronous=NORMAL; foreign_keys=ON; busy_timeout=5000
CREATE TABLE wardens       (id TEXT PRIMARY KEY, email TEXT UNIQUE, created_at INTEGER NOT NULL);
CREATE TABLE sessions      (sid TEXT PRIMARY KEY, warden_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE magic_tokens  (token TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL,
                            used_at INTEGER, requested_by TEXT);
CREATE TABLE rooms         (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, mode TEXT NOT NULL,
                            status TEXT NOT NULL, kept INTEGER NOT NULL DEFAULT 0, session INTEGER NOT NULL DEFAULT 0,
                            sessions_started INTEGER NOT NULL DEFAULT 0, warden_id TEXT NOT NULL,
                            created_at INTEGER NOT NULL, last_active_at INTEGER NOT NULL);
CREATE TABLE events        (room_id TEXT NOT NULL, seq INTEGER NOT NULL, ts INTEGER NOT NULL, actor_id TEXT,
                            session INTEGER NOT NULL DEFAULT 0, fact TEXT NOT NULL, PRIMARY KEY (room_id, seq));
CREATE INDEX events_room_session ON events (room_id, session, seq);
CREATE TABLE resume_tokens (token TEXT PRIMARY KEY, room_id TEXT NOT NULL, seat_id TEXT NOT NULL);
```

- **Session 0 is pre-session prep** (lobby: character creation, deckplan setup). Played sessions are numbered from 1 at START SESSION, so replaying session N starts from everything logged before it, session 0 included.
- Room status and `kept` are written to the row as well as the log (legacy lesson).
- `last_active_at` is written at most every 30 s per room.
- `migrate()` runs on every boot: `MIGRATIONS` in `db.ts` is an append-only list of schema steps, and `PRAGMA user_version` counts those a database has run; each boot runs the rest in order, one transaction each, and refuses a database a newer build has migrated. Step 1 is v1's schema, idempotent, so a database made before versioning adopts it unchanged.
- No snapshot table until a log passes about 100k events; a room replays its whole log on a cache miss.

### 10.11 Client architecture

- **Store:** state, feed (the last 300 events), overlay queues (`lastRoll`, `lastPanic`, `eventQueue`, demands), connection (`connected`, `joined`, `queued`, `serverOffset`, `lastSyncAt`), `error`, `kicked`.
- `send(intent, payload, optimistic?)` applies the optimistic fact locally. A rejection shows a toast and triggers a resync.
- **Outbox:** intents queue while not `joined`; the buffer is moved over on disconnect; it flushes in order after `room:joined`, then resyncs.
- **Resume:** `atl45.resume.<code>` and `atl45.session` in localStorage (all access wrapped in try/catch). Adopt a regenerated code.
- **Errors:** a root error boundary with a **REBOOT TERMINAL** screen; `window` error and `unhandledrejection` relayed to `/api/client-error`.
- **i18n:** a roughly 30-line `t()`, `tCode()` with `family.UNKNOWN` fallbacks, `useT()`, a stored locale, and `document.lang` kept updated.
- **Settings** live as `data-fx`, `data-contrast` and `--user-scale` on `<html>`; the stress ramp is written to `--stress-flicker`.
- **Lazy loading:** nothing to split for the map: it is SVG (#63). REPLAY may load on demand if its chunk grows.

### 10.12 Uploads and tiles

- **Images:** the Warden's browser decodes the image, caps it at 8192 px, re-encodes to PNG (which drops EXIF) and slices 256 px tiles, then uploads with concurrency 4. The server sniffs every tile (PNG magic bytes), reads its dimensions, and stores it under `/data/uploads/<roomId>/<random>.png`. Players get tile URLs only for tiles whose bounding box intersects a revealed zone polygon (computed on the server). Client-side masking to the zone polygons stays as a second layer. Each tile must be a PNG of exactly its slice (256 px, less at the right and bottom edges): anything else is `BAD_TYPE` or `BAD_SIZE`. One upload is in progress per room (in memory until its commit; a new one drops the last one's tiles). The commit publishes `map:set` only once every tile is in (`MISSING_TILES`), and during a live session only with `force` (`GEOMETRY_LOCKED`, MAP-02), since a new map clears the zones and tokens. A new map starts at 32 px cells of 1 m with the default range bands until the Warden sets them (MAP-03).
- **Audio:** OGG (`OggS`) or MP3 (`ID3` or frame sync), ≤ 8 MB.
- Room IDs are validated as UUIDs before any file-system path is built. A room's files are deleted with it.

### 10.13 Deployment

- **Docker** (the legacy `Dockerfile` is a proven, optional starting point): multi-stage `node:24-alpine`; pnpm build; the runtime stage copies only `server/` (a single bundled file) and `client/` (dist). It runs as `node` (uid 1000), with a `VOLUME /data`, a `HEALTHCHECK` on `/healthz` and a `RELEASE` build arg. Legacy build: 39 s, 258 MB.
- **Compose:** a `terminal` service, a `litestream` sidecar (profile `backup`, uid 1000, `S3_*` passed through) and a one-shot `restore` service (profile `restore`; it runs as root, then chowns `/data` to 1000; `-if-replica-exists`, and `-force` to overwrite). Mount the private pack read-only on Andrés' host only.
- **v1 hosting:** Andrés' machine behind Cloudflare Tunnel, with `TRUST_PROXY=1`, `PUBLIC_BASE_URL=https://…` (which makes cookies Secure) and `SESSION_SECRET` set.
- **AWS path (SAA-C03 lab, after v1):** SQLite means a single writer, so either (a) one ECS Fargate task or a small EC2/Lightsail instance with Litestream restore-on-boot from S3, behind ALB/CloudFront, or (b) move the event store to a managed database (RDS Postgres or DynamoDB). Write an ADR before moving; stay 12-factor so the move is config only.

### 10.14 Testing and CI

- **Unit** (pure logic): dice and rules vectors (§5.15), reducer and replay property tests, visibility serialization tests, pack schema validation.
- **Integration:** an in-process server with `socket.io-client` (the legacy `gateway.test.ts` harness shows one way to do it); HTTP tests through Fastify `inject`.
- **E2E** (Playwright against the built artifact, `locale: "en-US"`): the golden session (Warden + 2 phones: creation → roll → crit fail → panic confirm → damage → wound → death save reveal → event → comms → reload); the fog network capture; locale toggle; REDUCE FX; PWA offline; the no-offsite-requests guard.
- **Visual QA:** a Playwright screenshot script at the §7.2 breakpoints, saved as artifacts for human review (not pixel-diff gating).
- **Load and drill:** `pnpm load` (10 × 6, p95 < 500 ms); `pnpm drill` (Litestream restore; needs `LITESTREAM=<binary>`).
- **CI job `check`:** install → `pnpm audit --prod` → lint → typecheck → `i18n:check` → `pack:guard` → test → build → load → e2e (upload the report on failure).
- **CI job `image`:** build the image, run it, smoke-test `/healthz`, `/warden`, the Socket.IO polling handshake, and `/api/privacy` reporting analytics false.
- **Release:** a `v*` tag runs CI; the maintainer then pushes the image to GHCR (`:version`, `:major.minor`, `:latest`; #90).

---

## 11. Reuse inventory: what you *may* take from the legacy build

> [!NOTE]
> **Optional, not mandatory**
>
> The legacy build is **reference material, not a dependency**. For every file below you may reuse it, adapt it, read it only to learn how a problem was solved, or ignore it and write something better. **Nothing in `legacy-v0` is a must-use.**
>
> What **is** binding: the requirements (§5, §8, §9) and the behaviors in the §11.3 checklist. Those bugs must stay fixed whatever code you write. Where the legacy code and this PRD disagree (the 1e rules, for example), the PRD wins.

### 11.1 The legacy bundle, and how to look at it

`reference/legacy-v0.bundle` is a git bundle of the first build: branch `main` and the annotated tag `legacy-v0`, both at commit `e444e8a` (2026-09-24). The tag's annotation says the same as this section: optional reference, nothing is a must-use. The original repository stays in Andrés' vault at `Estudio/Mothership/app`.

```bash
git bundle verify reference/legacy-v0.bundle                        # sanity check
git clone reference/legacy-v0.bundle ../4TL45-legacy                # clone OUTSIDE this folder so tools and linters ignore it
git -C ../4TL45-legacy show legacy-v0:apps/server/src/gateway.ts    # read one legacy file
```

To reuse a file, copy it from the clone into this project and adapt it. This folder starts with no git history: M0 runs `git init` here, so there is no branch to rename and nothing to orphan.

### 11.2 Module table

Verdicts are **suggestions, not instructions**. They record how useful each file looked in the 2026-09-26 audit: **REUSE** = a good candidate to copy with light changes · **ADAPT** = a useful starting point if copying saves time · **LEARN** = read it for the approach, then write your own · **SKIP** = nothing worth taking. Any file may be rewritten from scratch instead.

| Legacy path | Verdict | Keep / change |
|---|---|---|
| `packages/shared/src/state.ts` | ADAPT | **Highest value.** Keep the `Fact` union and `RoomEvent` pattern, the pure `reduce` (which ignores unknown facts), `replay`, the capped tails, and `visibleStateFor` / `visibleFactFor` / `visibleHistoryFor`. Extend them for characters, prompts, demands, death saves, tiles, env and safety |
| `packages/shared/src/events.ts` | ADAPT | Keep the `clientIntents` map, `WARDEN_ONLY`, `parseIntent`, `Ack` and `SERVER_EVENTS` pattern; add the new intents from §10.7 |
| `packages/shared/src/entities.ts` | ADAPT | Keep the Zod single-source pattern, `RoomCode`, `Coord.finite()` and the caps; replace `Percent` with `Score`; new model per §10.5 |
| `packages/shared/src/dice.ts` | ADAPT | Keep the injected RNG, `d100` tens/ones and the formula parser; **rewrite the semantics** for 1e (§5): outcome-ranked [+]/[-], 90–99 auto-fail, d20 panic, rest, ×K |
| `packages/shared/src/factories.ts` | REUSE (part) | Keep `sanitizeText` (strips control characters) and `roomCode` (36⁶ codes). Move `EVENT_PRESETS` into the generic pack; drop `createDefaultSheet` and `SPRITE_SLOTS` |
| `packages/crt-theme/src/index.ts` | REUSE | `palette`, `pixiPalette`, `fonts`, `CELL`, `tokenColor`, `stressFlicker` |
| `packages/crt-theme/src/crt.css` | ADAPT | Keep the tokens, the `@fontsource` imports, the high-contrast overrides, the `data-fx` gating and REDUCE FX rules, and the primitives (meter, hazard, takeover, ticker, caret, `logrow`, reveal-sweep, `inline-num`, `code-cells`). **Drop** the housing, bezel, glass and hardware function keys. Rebuild the layout for the dashboard |
| `apps/server/src/db.ts` | REUSE | `node:sqlite` through `createRequire` (esbuild would mangle the specifier), the PRAGMAs, `migrate()` |
| `apps/server/src/rooms.ts` | ADAPT | `RoomStore`: live cache, `append` (row status sync), throttled touch, sessions (`startSession`, `eventsBefore`, `tail`, `sessionsOf`), resume tokens, expiry, collision-checked codes |
| `apps/server/src/gateway.ts` | ADAPT | The join flow (`as` flag, owner cookie, max crew, the "WARDEN" name reserved, ban and lockout rules), the ack `replier` guard, the flood window, the `fullSync` history tail, per-socket `broadcast`, the leave detach, the disconnect guard, feature telemetry |
| `apps/server/src/intents.ts` | LEARN | `runIntent(ctx, intent, raw)` as a pure function, `IntentError` / `deny`, the `Ctx` / `Outcome` shapes. Rewrite the handlers for 1e |
| `apps/server/src/http.ts` | ADAPT | Security headers, rate windows, anonymous Warden minting, rooms CRUD, uploads, the replay feed, SPA serving with a 404 for missing files, privacy, the client-error relay. Add tiles, content and the POST magic-link confirm |
| `apps/server/src/auth.ts` | ADAPT | HMAC-signed sid cookie (`timingSafeEqual`), anonymous Wardens, single-use 15-minute tokens, adoption only from the requesting browser, Resend delivery (logged when there is no key) |
| `apps/server/src/limits.ts` | REUSE | `Window` (fixed window, swept) and `clientIp` (trusted hops) |
| `apps/server/src/uploads.ts` | ADAPT | `sniffImage`, `sniffAudio`, `imageSize` (PNG, GIF, JPEG, WebP), `storeAudio`, `dropUploads` (UUID guard). Add tile storage |
| `apps/server/src/telemetry.ts` | REUSE (M7) | PostHog and Sentry over HTTP from the server; `parseDsn`; fire and forget |
| `apps/server/src/index.ts` | REUSE | The late-bound `publish` from REST into the gateway; the hourly expiry sweep; `unhandledRejection` logging; warnings when `SESSION_SECRET` is missing |
| `apps/server/tsup.config.ts` | REUSE | **Critical for Docker:** `noExternal: [/./]`, `external: ["node:sqlite", "bufferutil", "utf-8-validate"]`, and the `createRequire` banner |
| `apps/client/src/store.ts` | ADAPT | The socket, the `joined` flag, the outbox, `sendBuffer` salvage, resume and adopt-code, `restoreSession`, `teardown`, `leave` vs `detach`, `reconnectNow`, the `useList` / `EMPTY` selectors |
| `apps/client/src/i18n.ts` | REUSE | `t`, `tCode`, `useT`, `useLocale`, `setLocale` |
| `apps/client/src/settings.ts` | REUSE | Settings, `apply()`, `applyStress()` |
| `apps/client/src/api.ts` | ADAPT | The JSON helper (error code from the body), the endpoints, `reportError` (keepalive) |
| `apps/client/src/audio.ts` | SKIP | Replaced by the WebAudio bus |
| `apps/client/src/ui.tsx` | REUSE (part) | `Meter`, `Hazard`, `useTicker`, `clock`, `hhmm`, `useTypedLines`. Drop `Corners` |
| `apps/client/src/map/MapStage.ts` + `MapView.tsx` | ADAPT | Layered stage, integer zoom, `roundPixels`, nearest-neighbor, pan, snap-to-grid drag, ruler, fog mask, **Text objects destroyed on redraw**, teardown when unmounted mid-init. Add pinch zoom, tiles, range bands and glyph tokens |
| `apps/client/src/player/Overlays.tsx` | LEARN | `useTakeoverFocus` (now with `inert`), time-to-live values (roll 6 s, ticker 8 s), a ticker that never blocks a takeover, `ConnectionGuard`, the preview mode of `EventTakeover` |
| `apps/client/src/player/LogProgram.tsx` | ADAPT | `logLine()`, the filters, `TimerBanner` interpolation from server time |
| `apps/client/src/warden/CommsNotes.tsx` (Notes) | LEARN | The autosave logic (`touched` ref, 800 ms debounce, flush on unmount) |
| `apps/client/src/warden/Dashboard.tsx` (Num) | LEARN | Inline numeric edit: type freely, commit on blur or Enter, never send half-typed values |
| `apps/client/src/warden/Replay.tsx` | LEARN | State at the cursor = the reducer over `start` + `events.slice(0, cursor)` |
| All other `player/*` and `warden/*` UI | SKIP | Rebuilt from the Gate 1 boards |
| `apps/client/public/sw.js` | REUSE | Shell precache (including the assets parsed from the HTML), cache-first `/assets/`, network-first elsewhere, navigation-only shell fallback, skip range requests and `/api` and `/socket.io`. Bump the cache name |
| `apps/client/public/manifest.webmanifest`, icons | ADAPT | Regenerate the icons after Gate 1 |
| `apps/client/src/locales/*.json` | ADAPT | Reuse keys for screens that survive; **rewrite** the panic and rules copy (it no longer matches 1e); keep the ES parity |
| `apps/client/test/copy.test.ts` | LEARN | "Every key the code can reach exists" tests |
| `e2e/session.spec.ts` | LEARN | Multiple browser contexts (Warden + phones at 390 × 780), the `offsite()` request guard, the locale, REDUCE FX and PWA offline tests |
| `playwright.config.ts` | REUSE | `webServer` running the built artifact; add `locale: "en-US"` |
| `scripts/i18n-check.mjs` | REUSE | Key parity, interpolation parity, unknown keys, key families, `tCode` UNKNOWN keys, key-shaped literals. Update the family regex |
| `scripts/load-test.mjs`, `scripts/restore-drill.mjs` | REUSE (M7) | The capacity and restore evidence |
| `Dockerfile`, `docker-compose.yml`, `litestream.yml`, `.env.example` | REUSE | Image in M0 (smoke), Litestream in M7 |
| `.github/workflows/ci.yml`, `release.yml` | REUSE | Add `pack:guard` |
| `turbo.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.mjs`, `.prettierrc`, `.gitattributes`, `.gitignore`, `.dockerignore` | REUSE | Prettier: print width 110, double quotes, no trailing commas. `.gitattributes`: LF everywhere. Re-check the esbuild advisory override in `pnpm-workspace.yaml` |
| `docs/SELF-HOSTING.md`, `LICENSE` (AGPL-3.0) | REUSE | Update in M7 |

### 11.3 Hard-won lessons: a regression checklist (each must stay fixed)

These behaviors **are** requirements, whatever code implements them. The right-hand column names the legacy test or file that pinned each one: reuse it, or write your own check.

| # | Lesson | Pinned by (legacy test or rule) |
|---|---|---|
| 1 | A packet whose ack is not a function (`emit("room:leave", {}, 1)`) crashed the whole server → check the ack type in `replier` | gateway: "survives a packet whose ack is not a function" |
| 2 | Fog leaked through the LOG history of a fresh sync → `visibleHistoryFor`; positions only from state | state and gateway: "history in a fresh sync" |
| 3 | A KEEP/SAVE that lived only in the log let kept one-shots expire → write the status to the room row | store: "keeps a one-shot saved…" |
| 4 | REST changes (map upload, code regeneration) never reached the room → late-bound `publish` | gateway: "REST changes reach the room live" |
| 5 | Replaying session N started from an empty hull → start from `eventsBefore(N)` | "replays a later session on top of the ship earlier sessions built" |
| 6 | Signing in stranded an anonymous Warden's rooms → adopt only from the requesting browser (no login-CSRF) | auth: adoption and "leaves a stranger" |
| 7 | Behind a proxy, one kick banned the whole table → `TRUST_PROXY` hops; bans never hit the verified Warden | "kicks one crew member without barring the rest…" |
| 8 | A socket that left still acted as "WARDEN"; crew could take the name WARDEN; a Warden join without a session took a seat | "hostile or stale sockets" suite |
| 9 | A channel message could smuggle in a private recipient | "keeps a channel message inside its channel…" |
| 10 | Litestream's checkpoint lock caused SQLITE_BUSY → `busy_timeout = 5000` | `db.ts` |
| 11 | JSON turns `1e309` into Infinity or null → `Coord.finite()` | "refuses coordinates JSON cannot carry" |
| 12 | Unbounded queues or bodies → cap the prompt queue; multipart allows one part and no fields; 413 → `TOO_LARGE` | http tests |
| 13 | **The Docker image could not boot**: the bundle imported dependencies that were absent at runtime → tsup inlines everything | The CI `image` job |
| 14 | A player tab in the Warden's browser joined as the Warden → `room:join` declares `as` | "seats a player tab in the Warden…" |
| 15 | After a phone wakes, Socket.IO replays its buffer **before** our `room:join` → move the buffer to the outbox; wait for `joined` | `store.ts` |
| 16 | A failed rejoin left a live-looking zombie room → tear it down and show why | `store.ts` |
| 17 | An invite must beat a saved session (`?code=` differs → forget the saved one) | `App.tsx` |
| 18 | RETRY NOW must **redial** (`disconnect().connect()`); a resync would just sit in the dead buffer | `store.ts` |
| 19 | A render crash or a retired chunk blanked the app → a root error boundary with REBOOT | `App.tsx` |
| 20 | Focus stayed on a hidden ROLL button, so Enter re-rolled unseen and cost Stress → takeovers take and return focus (add `inert`) | `Overlays.tsx` |
| 21 | Tickers must never queue in front of an unseen takeover | `Overlays.tsx` |
| 22 | Result takeovers speak in the second person, so they belong only on the roller's own screen | `store.ts` `onEvent` |
| 23 | Notes: flush on tab switch; an older save's echo must not overwrite newer typing | `CommsNotes.tsx` |
| 24 | LOG rows are keyed by `seq` so screen readers do not re-announce everything | `LogProgram.tsx` |
| 25 | PixiJS: destroy Text objects on each redraw (canvas leak); tear down the app if it was unmounted mid-init | `MapStage.ts` |
| 26 | i18n: `tCode` falls back to `family.UNKNOWN`; the check also covers key-shaped literals and interpolation parity | `i18n-check.mjs` |
| 27 | Service worker: precache shell assets at install (the first visit loads them before the worker exists); cache HTML only for navigations; the server **404s missing files** (serving the shell with a 200 blanked the app and got cached as the chunk) | http "serving the built client" tests; e2e PWA |
| 28 | The load test found two fsync'd writes per event → `synchronous=NORMAL`; `last_active_at` at most every 30 s | `pnpm load` |
| 29 | The Litestream sidecar never received the S3 variables (`litestream.yml` reads its own env) → pass them through; pin 0.5.17 (0.5 changed the config format) | `docker-compose.yml` |
| 30 | A lost volume comes back root-owned → the `restore` service runs as root, then chowns | Compose drill |
| 31 | Vite's proxy was hard-coded to `:8080` → `PORT` drives both the server and the proxy; `strictPort` 5173 | `vite.config.ts` |
| 32 | A `useSyncExternalStore` selector that returns a fresh `[]` re-renders forever → use the shared `EMPTY` | `store.ts` `useList` |
| 33 | Storage can throw (private mode, blocked site data) → wrap every access in try/catch | store, i18n, settings |
| 34 | Readability: a 90% vignette erased edge text; 40% scanlines split thin glyphs; 2:1 muted text; inputs under 16 px zoomed iOS | §7.4 / §7.6 floor |
| 35 | Only **failed** joins count toward the lockout; a table reconnecting is not an attack | gateway |
| 36 | "Reveal all" sent one intent per zone and could trip the 60-per-10 s flood budget → a bulk intent | MAP-04 |
| 37 | Replay must never emit | REP-01 |
| 38 | A mail scanner prefetching a GET magic link burns the token → a confirm page that POSTs | ACC-03 |

### 11.4 Legacy gaps the remake must close (audit, 2026-09-26)

- No character entry or editing UI; `sheet:create` unused; everyone stuck at the defaults.
- Players cannot pick [+]/[-] or a skill; the target is not derived from skills.
- `demand a roll` is hard-coded to a Fear save; demands are transient (lost on reconnect, never logged).
- Tokens are always placed with `ownerId: null` (players can never move their own) and `label: ""`.
- Browser `prompt()` (rename) and `confirm()` (delete) dialogs.
- The timer UI always uses `visibility: "all"`, in minutes only.
- The LOG says "A TERMINAL DROPPED OFF THE UPLINK" without a name.
- The sprite picker shows raw slot IDs (`crew-a`).
- The four preset audio tracks have no files (disabled); the audio is a single `<audio>` element (no layering).
- The deckplan image reaches players (masked only on screen).
- Replay lacks RESUME FROM HERE, JUMP TO PANIC and EXPORT; comms EXPORT is missing.
- Every 1e rules deviation listed in §1.3.

### 11.5 Legacy tests you may reuse (update them for 1e)

`packages/shared/test/dice.test.ts` (d100, checks, panic, damage), `state.test.ts` (replay property, visibility, bounds, history) · `apps/server/test/auth.test.ts`, `gateway.test.ts` (join, limits, role guard, fog, dice and panic, reconnect, hostile sockets, REST-to-room), `http.test.ts` (uploads over HTTP, REST limits, client IP, privacy, SPA serving), `store.test.ts`, `telemetry.test.ts`, `uploads.test.ts` · `apps/client/test/copy.test.ts` · `e2e/session.spec.ts` (4 tests). Update the dice and panic expectations to §5.15.

---

## 12. Delivery plan

```mermaid
flowchart LR
    M0["M0 Groundwork"] --> M1["M1 Design system + boards"] --> G1{{"🛑 Gate 1: design sign-off"}}
    G1 --> M2["M2 Realtime backbone"] --> M3["M3 Crew, 1e rules, safety"] --> G2{{"🛑 Gate 2: table test"}}
    G2 --> M4["M4 Map, fog, events, timers"] --> G3{{"🛑 Gate 3: Playtest Zero"}}
    G3 --> M5["M5 Comms, audio, environment"] --> M6["M6 Campaign, replay, curated assets"] --> G4{{"🛑 Gate 4: asset approvals"}}
    G4 --> M7["M7 Hardening and release"] --> G5{{"🛑 Gate 5: release"}}
```

### 12.1 Milestones

| Milestone | Scope | Exit criteria |
|---|---|---|
| **M0 Groundwork** | `git init` this folder (the `.gitignore` and `.gitattributes` are already here; §11.1); scaffold the monorepo (the legacy configs may be reused); CI `check` + `image` smoke on a hello page in EN and ES; i18n scaffold and check; `crt-theme` tokens (provisional); content-pack loader + generic pack skeleton + `pack:guard`; `packages/shared` contracts skeleton: facts, reducer and visibility filters (reuse, adapt or rewrite the legacy ones); `docs/STATUS.md` started | `pnpm lint typecheck test build i18n:check pack:guard` green; the image boots and serves the hello page |
| **M1 Design system** | §7.9 deliverables: style tile, boards (Warden OPS/CREW/MAP/COMMS/EVENTS/REPLAY/ROOM/registry; crew phone and desktop), the icon set wired into `crt-theme` (from `docs/assets/icons/`), procedural audio demo | 🛑 **Gate 1:** Andrés approves the boards (feedback by board ID; the approval is recorded). Lighthouse ≥ 85 on the style tile; AA contrast verified |
| **M2 Realtime backbone** | ACC-01…08, NET-01…03, SET-01 (basic), the console shell (system bar, rail, dock, empty OPS panels) and the crew shell (phone and desktop) built to the boards; Warden identity; rooms CRUD; gateway; store; resume, kick and regenerate | Backbone tests green (the legacy suites may be reused); e2e: 2 clients join, one drops and reconnects with identical state |
| **M3 Crew, rules and safety** | CRW-01…08, ROL-01…07, PAN-01…06, DMG-01…06, SAF-01…05, LOG-01…02, NOT-01…02, AUD-01…02; **private pack transcription** (§6.3, verified by Andrés) | §5.15 vectors green; e2e: creation → roll → crit fail → panic confirm → effects; damage → wound → death save → CHECK VITALS reveal; X-card anonymity test. 🛑 **Gate 2 (table test):** Andrés runs a solo session with 2 real devices and approves the feel of CREW and OPS (screenshots at every breakpoint) |
| **M4 Map, fog, events, timers** | MAP-01…08, ATM-01…03 | Fog tests (zones, tokens, tiles); e2e reveal on 2 players; token ownership. 🛑 **Gate 3 (Playtest Zero):** a real one-shot with Andrés' table (his own module map uploaded privately, the private pack on his instance). Feedback in `docs/playtests/<date>-playtest-zero.md`; triage may re-order M5–M6 |
| **M5 Comms, audio, environment** | COM-01…05, AUD-03, ATM-04…06, SET-02, NET-04, PAN-07, NOT-03 | Scoped-delivery e2e; environment fog test |
| **M6 Campaign, replay, assets** | REP-01…04, LOG-03, ROL-08, CRW-09…10, MAP-09…10, the curated sprite batch, the starter deckplans, AUD-04 | Replay property tests. 🛑 **Gate 4:** every asset batch approved in `docs/assets/APPROVALS.md` |
| **M7 Hardening and release** | OPS-01…03, PWA-01…02, the full NFR-05 suite, `pnpm load`, `pnpm drill`, Litestream compose, release workflow, `SELF-HOSTING.md`, a GitHub remote, the licence review (the hosted instance behind Cloudflare Tunnel moves after more testing, #74) | 🛑 **Gate 5:** Andrés signs the TKG licence review of every public string and the generic pack; the PWA is installed on a real Android phone (and an iPhone when one is at hand, #74); a tagged release publishes the image |

**Re-ordered by #53 (2026-09-26):** M0 → M1 becomes the **design handoff**: Andrés gets the pages in `docs/design/SITEMAP.md` from an external design agent, and Gate 1 approves those designs. Then the build goes page group by page group: **Home (HOM + ACC-03)** → **Warden dashboard** (M2 backbone, then the Warden modules of M3–M6) → **crew terminal**. The requirements and gates are otherwise unchanged. While the designs are pending, the work is on M0 and the non-visual backbone.

### 12.2 Gate protocol

At each gate the agent posts:

1. What was built (requirement IDs).
2. Evidence: screenshots at the breakpoints, test output, and a short video or GIF where it helps, saved under `docs/gates/<gate>/` with a summary in `docs/gates/<gate>.md`.
3. Known issues.
4. The decisions needed.

It then **waits**. The gate's outcome (approved, or approved with changes, with a date) is recorded in `docs/STATUS.md`.

### 12.3 Definition of Done (every task)

- [ ] Behavior tests: unit for pure logic, integration for the socket contract, e2e for the flows touched
- [ ] A fog-of-war payload test for any new player-visible data
- [ ] EN and ES keys added; `pnpm i18n:check` green
- [ ] Accessibility: labels, focus handling, `aria-live` where relevant, a keyboard path, 44 px touch targets
- [ ] REDUCE FX and HIGH CONTRAST paths checked
- [ ] Screenshots at the §7.2 breakpoints reviewed against the signed boards (UI tasks)
- [ ] No licensed text in tracked files (`pnpm pack:guard`)
- [ ] `pnpm lint typecheck test build` green
- [ ] `docs/STATUS.md` updated at the end of the milestone

---

## 13. Out of scope and backlog (v2+)

| Item | Note |
|---|---|
| **Ship manifest** (hull, O2, fuel, thrusters, battle and systems checks, megadamage, crew and cargo) | Owner's choice: after v1; first from the backlog (#79), waiting for the Shipbreaker's Toolkit. It fits the "ship computer" identity; the table text goes in the private pack |
| Contractors and NPC/creature trackers (Combat, Instinct, Max Wounds, Loyalty save, Motivation) | Pairs with `private/rules-reference/NPC-Cards.md` |
| Shore Leave, skill-training timers, the economy (salaries, hazard pay) | Campaign downtime tools |
| TV "main viewscreen" mode | A read-only cast client for in-person tables (decision #12) |
| WebGL CRT shader tier | Decision #25; the optional overlay above the CSS baseline |
| Voice or video embed; a module marketplace; other systems; native apps | Non-goals |
| AI features (a Warden copilot, an in-fiction MU/TH/UR LLM) | Decision #7 |
| A deckplan editor; a user theme editor / theme presets | Decisions #14 and #5 |
| Web Push when the phone is locked | Not in v1 |
| Full tactical combat (line of sight, initiative) | Decision #1 |
| AWS migration ADR and execution | After v1 (§10.13) |
| Curated recorded audio presets (AUD-04) | Decision #70: after Gate 4; the procedural set and the Warden's uploads cover v1 |
| **A pack builder**: make, add and share content packs from the app | Decision #91: later, after the three phases of original tables. Today a pack is a `pack.json` mounted by the host (§6) |

---

## 14. Decision log

### 14.1 Carried over from the 2026-07-05 spec

| # | Topic | Original decision | Status on 2026-09-26 |
|---|---|---|---|
| 1 | Map depth | Zones + tokens + a square grid for measuring; no line of sight | **Kept**; the ruler adds range bands |
| 2 | Character creation | Manual entry | **Changed** → #39 |
| 3 | Panic automation | Assisted: the app flags, the Warden confirms | **Kept**; the trigger and dice are corrected to 1e (#37) |
| 4 | Comms | Diegetic channels | Kept |
| 5 | Aesthetic | Green phosphor, strict 8-color palette, pixel sprites + ASCII art, tokens in code | **Kept**; layout language changed (#34) |
| 6 | Accounts | Optional; anonymous join by default | Kept (only the Warden has an account) |
| 7 | AI features | None in v1 | Kept |
| 8 | Model | Open source + a free hosted instance | **Kept**, with the content-pack split (#38) |
| 9 | Audio | Curated presets + Warden uploads | **Kept** + a procedural baseline (#45) |
| 10 | First milestone | Playtest Zero on a vertical slice | **Kept**; now a blocking gate (#43) |
| 11 | Branding | 4TL45-9000; tagline; "compatible with Mothership®" | Kept |
| 12 | In-person mode | Online only; TV mode in v2 | Kept |
| 13 | Stress FX | A subtle ramp | Kept |
| 14 | Map authoring | Upload + a starter pack of 4–6 | **Kept**; tiling for fog (#47) |
| 15 | Sheet depth | Full tracking (armor, ammo, conditions) | **Kept**; the armor model is corrected (#40) |
| 16 | Roll visibility | Public by default; the Warden can hide | Kept |
| 17 | Session record | Replay timeline + save/resume; event-sourced | Kept |
| 18 | Locale | EN + ES from day one | Kept |
| 19 | Hosting | Docker on a personal machine → AWS (SAA-C03 lab) | Kept |
| 20 | Telemetry | PostHog + Sentry, anonymous, env-gated | Kept (server-side only) |
| 21 | Monorepo | pnpm + Turborepo | Kept |
| 22 | Contracts | Zod as the single source | Kept |
| 23 | Client sync | Optimistic with rollback | Kept (rollback = resync) |
| 24 | Map rendering | PixiJS | Replaced by SVG (#63); its integer zoom and nearest-neighbor scaling stand |
| 25 | CRT FX | Progressive hybrid (CSS + optional WebGL) | **Kept**; WebGL moved to the backlog |
| 26 | Auth | Hand-rolled magic link | **Kept**; POST confirm added |
| 27 | Backups | Litestream → R2/S3 | Kept |
| 28 | Testing | A behavior-first pyramid | Kept |
| 29 | Typography | Bitmap display + legible mono | Kept by default; revisable at Gate 1 |
| 30 | Player UI | Ship-OS programs through F-keys | **Kept on phones**; panels on desktop (#36) |
| 31 | Dice UX | Tap-first ROLL, printed as terminal output | Kept |
| 32 | Assets | AI-generated, human-curated | **Kept**; approvals are blocking (#43) |

### 14.2 New decisions (2026-09-26)

| # | Topic | Decision |
|---|---|---|
| 33 | Remake | A fresh start on the same stack. The legacy build is frozen at tag `legacy-v0` as **optional** reference: the remake may reuse or adapt its code, or just learn from it (§11). Nothing in it is a must-use |
| 34 | Design language | The **"ship-systems access" tech dashboard** replaces the hardware-bezel device frame. A new style tile and boards come before any screen is built |
| 35 | Warden console | **A desktop-first, full-viewport web application** from the first commit (min 1280 × 720, designed at 1440 × 900) |
| 36 | Crew terminal | Mobile-first and full-bleed on phones; a full-page multi-panel dashboard from 1024 px up |
| 37 | Rules | A faithful Mothership 1e engine (PSG v1.2). The legacy mechanics (2d10 panic, a depleting armor pool, save-triggered panic) are dropped |
| 38 | Content | A generic pack in the repo; the private `mothership-1e` pack lives outside the repo for Andrés' instance only; the public instance runs the generic pack |
| 39 | Character creation | Guided 1e creation + a manual editor with a Warden sheet lock |
| 40 | Damage | A full damage and wounds flow in v1: DR → cover → AP threshold → Health → wound roll → hidden death save revealed by CHECK VITALS |
| 41 | Safety | An anonymous X-card and PAUSE, lines & veils, and check-ins in v1 |
| 42 | Characters | Decoupled from seats: a roster, claim or assign, archive |
| 43 | Process | Human gates are blocking: design sign-off, table test, Playtest Zero, asset approvals, release |
| 44 | Ship manifest | Deferred to v2 |
| 45 | Baseline assets | Glyph tokens and icons + procedural WebAudio, so no screen ships with bare placeholders |
| 46 | Stack substitutions | The legacy choices are adopted as defaults: `node:sqlite` (no ORM), plain CSS tokens (no Tailwind), a tiny store (no Zustand), a tiny `t()` (no i18next), server-side telemetry, a tiny router. Revisit only with a reason |
| 47 | Image fog | Deckplans are tiled in the Warden's browser; players only get tiles that intersect revealed zones (no native image dependency on the server) |
| 48 | Environment | Environment readouts (from the original pitch) in v1 as P1 telemetry |
| 49 | Portable kit | The project lives in its own folder outside the vault, with its own tool installers, the legacy bundle and a git-ignored `private/` rules reference. The installers target clean machines. The legacy design boards stay in the vault |
| 50 | Icons | The 16 × 16 icon library in `docs/assets/icons/` (153 icons in the PHOSPHOR, SPRITE and SCHEMATIC sets, four state ramps) was approved as batch ICONS-01 on 2026-09-26. It replaces glyphs as the baseline, and glyphs remain the fallback for a missing ID. It supersedes the glyph part of #45. `Item` and `Token` carry a nullable `icon` ID (`Token.sprite` is renamed) |
| 51 | Home page | A public Home at `/` for players and Wardens: news (admin-written, in the DB) and updates (release-note files), JOIN WITH CODE, WARDEN CONSOLE, and SIGN IN (Warden only; players still have no accounts). The crew access screen moves to `/join` and the terminal to `/crew` |
| 52 | Visual design | A free redesign by an external design agent, working from `docs/design/SITEMAP.md`. It returns static HTML + CSS (tokens, components, one file per page, with `data-action`, `data-field` and `data-list` wiring hooks). The agent ports the CSS as-is and implements the behavior only. It supersedes §7.4 visuals; the semantic and accessibility rules stay |
| 53 | Build order | Home → Warden dashboard (a complete laptop/desktop web app, no mobile layout; notice below 1280 px) → crew terminal (still phone-first) |
| 54 | Design icons (2026-09-27) | The external designs use the approved icon library (#50), not their own icon set. The Lucide icons of the public-page delivery ("Night watch", `docs/design/v2/public/`) were mapped to PHOSPHOR IDs, colored through `--px-3: currentColor`; the mapping table is in that folder's README. Where no ID fits (back/forward arrow, pin), the glyph fallback or the word alone is used |
| 55 | Room codes (2026-09-30) | The 6-character code is for **players only** (Home JOIN, `/join`, the crew terminal). A Warden never types a code: their rooms are listed on their dashboard (W-01 vessel registry) and entered from there |
| 56 | Safety suggestions (2026-10-06) | A queue the Warden clears, not a recent feed: a waiting suggestion is never dropped; past 50 waiting a new one is refused (`QUEUE_FULL`); DISMISS (`safety:dismiss`) and ACCEPT (saving its text into the lists) clear it on the server, for every console, with no sender anywhere (external review D-02) |
| 57 | No answer (2026-10-06) | The console waits 10 s for an intent's answer; past that it says NO ANSWER (the intent may have landed: check before trying again), never that the server refused it (external review I-09) |
| 58 | Room creation rate (2026-10-06) | 15 rooms per 30 minutes per IP (the same average as 30 an hour), so the limiter never keeps an address past an hour (NFR-06) (external review Q-04) |
| 59 | Seq gaps (2026-10-11) | Players get the room-wide `seq` on every event, so a gap shows that hidden events happened (notes saves, hidden rolls, check-in answers), never what. Accepted for now; per-socket numbering is an M4 option, when map reveals add more hidden traffic (deep review R-008). Superseded by #78 |
| 60 | Anonymous intents with the link down (2026-10-11) | A safety signal, suggestion or check-in answer tapped while the link is down is refused on the client (`OFFLINE`: NOT SENT, send it again); a signal already past its UNDO waits in the outbox and goes a random 10–40 s after the rejoin, never in the rejoin's flush, where it would follow its seat's "rejoined" (SAF-01, deep review R-001) |
| 61 | Sign-in link from another browser (2026-10-11) | Anonymous rooms are still adopted only by the browser that asked (login CSRF). The confirm page warns whenever this browser isn't that one, a cookieless ask included, and a logout clears the cookie only when the request carries it (a cross-site form can't sign anyone out). Key names on keycaps stay English in both languages (Space, Shift, Esc, Ctrl, Tab), as the boards draw them. /privacy says the instance owner removes an account on request; a DELETE ACCOUNT control comes before the public release (M7) (deep review R-002, R-003, R-018, R-024) |
| 62 | Warden overrides (2026-10-11, Gate 2 table test) | CRW-11, as Andrés chose from a menu: in W-04's editor only (the creation wizard stays by the book); traits are text plus a uses-per-session counter, never mechanics the engine applies; only the owner and the Warden see them; built from the existing components (switch, tag, table, panel) with no new design. The marks are optional fields, so rooms from before load as they were. Later the same day (review): a player's edit keeps a mark only on a row left as given, and a Warden's override counts toward none of a player's prerequisites unless the class names the skill, so the wizard's tree and the server agree |
| 63 | Map rendering (2026-10-12) | SVG, as the signed W-05 and C-03-nav boards draw it (Andrés, from a menu), not PixiJS (#24): the boards' CSS is ported unchanged (#52), tiles are `<image>` with pixelated scaling, zoom is whole steps by a CSS scale. No map library. W-05 is reviewed in three slices: the view and upload, SETUP, PLAY |
| 64 | Map issue #1 (2026-10-19) | Andrés' GitHub issue, his answers from a menu: REMOVE IMAGE keeps the zones (not the whole map); maps travel as one exported file (not a library on the server; MAP-10 stays P2); a SHOW GRID switch with one new grid strength, approved with it. MAP-11…13 |
| 65 | Issues #2, #3 and #4 (2026-10-22) | Andrés' GitHub issues, his answers from a menu. #2: rooms already live in the database under their Warden, so it adds save points (REP-05) and a room file (REP-06), and the PDF is a print page saved by the browser (REP-07), not a server-made PDF (that would need Chromium in the image). #3: a section on Home with a click-to-load video (HOM-05), not its own page, not a plain link. #4: objects, with doors tied to the zone fog (MAP-14, MAP-15); true line of sight stays out (#1). Order: HOM-05, then MAP-14/15 (the ICONS-03 batch approved first), then REP-05…07 with M6 |
| 66 | M6's curated sprite batch (2026-10-22) | Andrés' answer from a menu: the map (W-05, NAV, OPS's mini-map) draws every token and object in the library's SPRITE set (OQ-12's default, now built), and a new batch SPRITES-01 adds twelve 16 × 16 token sprites drawn for the project: four crew busts by class, four NPC busts, four monsters; ICONS-03's objects get their SPRITE and SCHEMATIC sets, derived by the library's rules. Lists and pickers keep PHOSPHOR. PLACE TOKEN offers people for crew and NPCs and creatures for monsters; a character's token takes its class's bust | Gate 4 asset batch |
| 67 | ROL-08, the Warden command line (2026-10-22) | Andrés' answers from a menu (no board; built from approved parts): it lives in OPS's WARDEN DICE field, which / already focuses (a formula still rolls; a line starting with / is a command, its words suggested from the room in a listbox, Tab completes); /dmg, /panic and /demand open their drawer filled in (as D, P and R, the breakdown before CONFIRM), /roll, /reveal, /hide and /stress run at once. Commands: the PRD's /roll, /dmg, /reveal, /panic, plus /hide, /stress and /demand. Who by a word of a name or a seat's callsign, or all; zones by the words of their name. Crew commands wait for a session, as the cards do | ROL-08 |
| 68 | CRW-09 and CRW-10 (2026-10-22) | Andrés' answers from a menu (no boards): a skill in training is two text fields on the character (skill, time left), the Warden's to edit in W-04 (a Warden-only field) and read by the player on their CREW file, never by a crewmate; the biomonitor is a PULSE reading with a moving trace on the phone's vitals strip, from the sheet by OQ-39's rule, gone under REDUCE FX | CRW-09, CRW-10 |
| 69 | MAP-10, several decks per room (2026-10-22) | Andrés' answers from a menu (no board; built from W-05's parts): shelved decks, one active (`decks` on the room, the active one being `map`, `zones`, `tokens`); NEW DECK shelves the active deck as it is and leaves the slot for an upload, an import or a starter; SWITCH TO swaps one in, asked first, allowed during a live session (play, not setup); DELETE drops a shelved one, asked first; every token stays with its deck. Players only ever get the active deck (a switch reaches them as their projection of the rebuilt table). A room file carries the active deck only | MAP-10 |
| 70 | AUD-04 to the backlog (2026-10-22) | Andrés' choice from a menu: release 0.8.0 and go to Gate 4 with M6's approved asset batches (ICONS-01…03, MAPS-01, SPRITES-01); curated recorded audio presets (AUD-04, P2) wait in §13. The procedural sound set (§7.7) and the Warden's uploads (AUD-03) stay the room's audio | AUD-04 |
| 71 | Storage limits before public hosting (2026-10-23) | Andrés' answers from a menu (M7; external review D-01, I-10): a room's uploads (every deck's map, replaced maps kept for replay, an upload in progress, sounds) stop at **256 MB** (ROOM_STORAGE_FULL, with the space used); a room's log has a **100 MB** budget, never trimmed: at 80% the Warden's console warns (export the room file), at 100% START SESSION, uploads and imports are refused while a session already running plays to its end; while the data disk has under **1 GB** free, uploads, imports and new rooms are refused and `/healthz` reports LOW DISK; a Warden holds at most **20 rooms** (TOO_MANY_ROOMS; rooms adopted at sign-in are kept even past it). Idle rooms leave memory after an hour with nobody in them | NFR-05, ACC-04 |
| 74 | Zod 4, PWA-02 on Android, hosting later (2026-10-23) | Andrés' calls. Zod moves to 4.6.6 or later: GHSA-mrhx-c7xc-m3w5 (high: memory exhausted validating oversized constrained collections) affects every version below 4.6.6 and failed `pnpm audit`; the schemas keep their meaning (a class's stat and save modifiers and the wound tables are partial records, `z.partialRecord`). PWA-02 is done on a real Android phone; there is no iPhone to test on. The hosted instance behind Cloudflare Tunnel leaves M7 and Gate 5: the build needs a lot more testing before a pre-production instance | NFR-05, PWA-02, §12.1 |
| 73 | Gate 5's engineering half (2026-10-23) | Andrés' answers from a menu: M7's engineering approved; 0.9.0 cut for him to tag (the image goes to GHCR on the tag); the repository stays private and the AGPL's source is offered to an instance's users another way (OQ-40); next, the licence review as a document to sign and the compose backup path against a local MinIO. v1 still waits on the licence review, PWA-02, the hosted instance and the tag | NFR-09, PWA-02 |
| 72 | DELETE ACCOUNT (2026-10-23) | Andrés' answers from a menu, closing #61's promise: in W-10 SETTINGS (an ACCOUNT section); it takes everything, the Warden, every session (all browsers), the sign-in links that name it, and every room with its log, uploads and resume tokens (live terminals hear ROOM_DELETED); news posts stay, they are the instance's. A signed-in Warden types the account's email back in a danger confirm (`DELETE /api/account {email}`, EMAIL_MISMATCH otherwise); an anonymous Warden gets the same control as DELETE ALL MY ROOMS, with the plain danger confirm. Then Home, signed out. /privacy says so | OPS-01 |
| 75 | Issues #5 and #6 (2026-10-24) | Andrés' answers from a menu. #5: the crew dossier keeps the console's colors, now on the root so a print dialog with "Background graphics" off keeps the dark ground, and is laid out from approved parts (OPS's vitals, the crew file's stat tiles, the LOG's lines), with no new board or color. #6: a typed skill name gets suggestions and is never constrained. A player's state holds only crewmates' roster cards, so the room's other sheets can't feed the phone; instead W-02's settings get a SKILL LIST the Warden types once (up to 100, 40 characters each; the book's skills on their own instance, never in the repo, since the signed licence review keeps them out of the generic pack, OQ-1). Every typed skill field (W-04's wizard and editor, C-02) suggests that list, the pack's catalog in the reader's language and the skills on the sheets the screen holds (the Warden's: every one). The list is public room data; the payload test proves no crewmate's skill rides along | REP-07, CRW-02 |
| 76 | fast-uri for an advisory (2026-10-24) | Andrés' call from a menu: CI's `pnpm audit --prod` failed on eight new advisories, all in fast-uri (fastify's validator pulls in its 3.x and 4.x lines): URI scheme spoofing and WHATWG host confusion (moderate), path equivalence and scheme injection (low). The lockfile moves to 3.1.9 and 4.2.3, the patched releases, inside the ranges fastify already accepts; no manifest changes | NFR-05 |
| 77 | Issue #7, character creation (2026-10-27) | Andrés' answers from a menu. **Skill list:** under every typed skill field (C-02, W-04's wizard and editor), a visible list of the room's SKILL LIST and the pack's skills, filtered as one types, a tap filling the field; any other name can still be written (the browser's datalist showed too little on phones). **RESTART:** a character's creation starts again from zero while it is still in creation: every roll and pick discarded, back to step 1; once committed, only the Warden's editor changes the sheet. **Re-roll:** one creation roll of the character's choice thrown again (a stat block, the saves, Health, the loadout, the trinket or patch); the server rolls it in the open and the new result stands. **Who (Andrés, 2026-10-27, a follow-up):** the Warden restarts or re-rolls directly from W-04's wizard; a player (C-02) only asks, and the request waits in OPS's PROMPTS for the Warden's CONFIRM or HOLD, as a panic request does (PAN-07), so rolls are never thrown again without the Warden. A player's re-roll is one per character, spent when the Warden confirms it. **Avatar:** a character's picture, picked from the approved icon set (busts, sprites) or uploaded. **How (Andrés, 2026-10-27, a follow-up):** an upload is cropped and shrunk in the browser to a small square PNG (metadata stripped, as map tiles are) and kept on the sheet like any field, no upload route; it shows on the roster and crew cards (CREW, OPS, the phone's crew list) and in the crew file's header (the phone's CREW, W-04's editor); the player sets their own and the Warden any, at any time, SHEET LOCK or not (it is cosmetic). Built in that order, one slice at a time | CRW-01, CRW-02, CRW-04 |
| 78 | The deep review's two questions (2026-10-28) | Andrés' answers from a menu. **Q-1, seq gaps (#59):** since M4–M6 the hidden traffic (zone tracing, hidden tokens and their moves, doors, decks, save points, notes autosaves) lets a phone time the Warden's map prep by counting gaps in the room-wide `seq`, so each player's events are numbered on their own, with no gaps, in the gateway (the sync's log renumbered the same way; the facts of one event share its number; the client uses `seq` only to order lines), built the same day. **Q-2, the private pack on a reachable instance:** `GET /api/content` serves the mounted pack whole, without sign-in. Now: never mount the private pack on an instance others can reach (§6.2, `SELF-HOSTING.md`, `.env.example`). Before the hosted instance, if it will ever carry the private pack: the route serves it only to a signed-in Warden or a joined seat. Andrés' call (2026-10-30, a menu): signed in **by email**, and the seats of that Warden's rooms; an anonymous Warden and their seats get the generic pack. Built the same day | §0 rule 2, NFR-06 |
| 79 | The ship manifest first from the backlog (2026-10-30) | Andrés' calls from a menu, after the schema migrations and #78's pack gate: the ship manifest (§13, #44) is the first post-v1 item. Its rules are the Shipbreaker's Toolkit's, which no book here holds, so the engine waits for Andrés to add that PDF to `Books/`; its ship chapter then goes into the private pack (numbers only in tracked files, §0 rule 3) and the engine follows it faithfully (#37). The Warden edits the manifest on a W page, and the crew reads it on a SHIP program, the Warden hiding fields (server-side fog, §0 rule 5). Its screens need a design brief and Gate 1 | §13, #37, #44 |
| 80 | The source's place, and #78's other half (2026-11-14) | Andrés' answer from a menu (OQ-40): the image packs the source it was built from (its build context, so `.dockerignore` is the list) and serves it at `/source.tar.gz`; the footer's SOURCE link shows when `/api/privacy` says `source: true`. The repository goes public once the project is fit to share; the link may then point there. The same day: the server's rolls use a private pack only in a verified Warden's room (`packOf` in `http.ts`), as `/api/content` already did | OQ-40, #73, #78 |
| 81 | The image as a first-class way in (2026-11-14) | Andrés' answers from menus: a self-hosted image must give the same experience as the hosted site. The image goes public with the repository (the GHCR package's visibility flipped the same day); no ARM build yet. No setting is required: with no `SESSION_SECRET` the server keeps one it made in `/data/session-secret`. `docker-compose.release.yml` runs the published image from one file, with an `update` profile (a maintained Watchtower fork). Same-Wi-Fi play is the main case, not remote: the invite's LOCAL NETWORK switch (shown when the console is open on a loopback address) puts the PC's network address in the QR and the link, typed once and kept in the browser, offered by the server when it can know it (`lan` on `/api/auth/me`; never from inside a container). COPY LINK and copy code fall back to the old copy command on plain http; the guide says what http can't do and how to get https. With no email service the sign-in page says the link is in the server's log | #73, #74, #80 |
| 82 | Three closings from the ledger (2026-11-14) | Andrés' answers from a menu. **`PACK_EMAILS`:** on an instance where anyone may sign in by email, a private pack goes only to the Wardens whose addresses the host lists (and their rooms' seats and rolls); unset, every Warden signed in by email, as #78 had it. **W-04's SAVE** is merged by the server: `character:update` takes the edit's `base` and merges the patch over what play did since (`merge3`, now in shared) in the same step as the write. **A room file carries its shelved decks** (`decks` in `RoomFile` and `RoomImport`): IMPORT ROOM uploads each and shelves it at the commit (`shelve`), then one import sets every deck up in turn | #78, MAP-10, REP-06 |
| 83 | Maps to hand to another Warden (2026-11-14) | Andrés: people will share maps, a module's whole set included, so this part must be good for whoever receives a file. His answers from a menu: **a map pack** (`4tl45-maps`, EXPORT MAP's ALL DECKS: every deck of the room, maps only, the deck in view last); **IMPORT asks** ADD AS A NEW DECK (the deck in view goes to the shelf, nothing lost) or REPLACE THIS DECK, and a pack always adds; **what is inside first** (each map's name, size, zones and objects, before anything changes); **a credit line** in the file (title, author, note: `credit` on a map file and on a pack); **clear refusals** (not a map file, too big, a newer version's, damaged). A shared file carries the deckplan's image: what people share is theirs to answer for, and the hosted site lists no such files | MAP-10, MAP-12, REP-06 |
| 84 | Shared files tolerate what they don't know (2026-11-14) | From the day's review (finding 5), the developer's default for Andrés to confirm: a map file, a map pack and a room file are no longer strict at their top level, so a field a later version adds is dropped by an older reader instead of refusing the file. `version` rises only for a change an older reader can't survive, and reads as NEWER FILE. What the server takes (`RoomImport`, the intents) stays strict. Before, an unknown field refused the file, which `credit` and `decks` would have tripped in any earlier build | #82, #83 |
| 85 | The skill tree for everyone, as a guide (2026-11-15) | Andrés, after his test run ("put all the known skills for all uses"; from a menu: creation in every room, the player's own sheet, free with highlights). **The names are public:** the generic pack carries the 1e skills (names in EN and ES, tiers, what leads to what) and each class's own skills; their descriptions stay in the private pack, and §0's rule on licensed text holds for everything else. **The tree is a guide:** the class's skills are marked and picked from the start, and anyone may pick or drop any skill; the class's package only counts, and no prerequisite is asked (`MISSING_PREREQ` and `SKILL_BUDGET` are gone; OQ-25 and OQ-26 revised). **Where:** C-02's and W-04's step 5 in every room, and EDIT SKILLS on the crew file while SHEET LOCK is off (no board: C-02's chips in C-03-edit's sheet). W-04's editor keeps its typed rows. A pack that names no skill still gets typed skills and ROOM's SKILL LIST; e2e's first server runs on such a pack (`e2e/bare-pack.mjs`) | CRW-02, CRW-03, §5.5, §5.12, §6 |
| 86 | Creation by the book, more by the Warden's grace (2026-11-16) | Andrés, GitHub issue #8, from a menu. **#85's free rule is withdrawn:** a player's creation and EDIT SKILLS follow the book again (the class's skills fixed, one bonus option, each Expert or Master skill after one that leads to it; `MISSING_PREREQ` and `SKILL_BUDGET` are back as they were). **More is the Warden's to give:** in W-04's sheet editor a catalog skill needs nothing that leads to it, so a custom character exists "only by the grace of the Warden". **Kept from #85:** the public pack's skill names and tree, and EDIT SKILLS. **One tree on every screen:** the phone draws the console's tree with its lines, scrolled sideways; a skill that isn't open yet is `aria-disabled`, so pointing at it or tapping it still lights the lines to what it needs. **The Android's −10** goes on any of the four stats, Intellect included, as the book words it (generic pack 0.2.1) | CRW-02, §5.5, §5.12, OQ-25, OQ-26 |
| 87 | Crew sight opens the fog (2026-11-17) | Andrés, GitHub issue #11, from a menu: a player's token reveals the room it is in, by default; the switch is per crew token (NO VISION), not per deck. the developer's defaults: a hidden crew token reveals nothing (it would tell the players where it is), and a zone once seen stays revealed, as an opened door's does. MAP-16 |
| 88 | The mailbox (2026-11-18) | Andrés, GitHub issue #12 and a menu: an in-fiction FROM, read receipts and RECALL, mail belongs to the current character, 4 files of 2 MB (PDF and text besides pictures). The screens are built in COMMS' look without a design board, shown to Andrés for his OK; a restore leaves the mail; EXPORT ROOM doesn't carry it; COM-05's export includes it. the developer's defaults: ALL CREW is the characters in play on a seat (a pre-rolled one with no seat gets nothing), a recipient never sees who else got it. COM-06…08 |
| 89 | Puzzles (2026-11-18) | Andrés, GitHub issue #13 and menus: puzzles live in W-05 MAP (a map token is where a puzzle is reached), built in MAP's look without a design board and shown at each phase; Stress or damage on failure at once or after the Warden's CONFIRM, set per puzzle; a puzzle starts from ARM, or from a player's ACCESS on a linked token that the Warden approves; the library is per room; one solver, the others watch; the clock pauses while the solver is offline; the clue card shows on its holders' screens and can also go as mail; a takeover with a PUZZLE tab to come back; a linked token shows a lock. Delivered phase by phase. Phase 2 (2026-11-19, menus): PASSWORD's words typed or filled from a built-in list per language, its password set or random; its HINT strikes a wrong word; WIRES' wrong cut is set per puzzle (a try, seconds or fail); the clue card holds text, a picture and, optionally, the run's answer. 2026-11-19 (Andrés): any token but crew or an NPC can have a puzzle, set from the token picked on the map. Phase 3 (2026-11-20, menus): DIALS are felt for free (letting go of a dial tells its band: COLD, WARM, HOT or SET, never a number) and only TRY uses a try; the solver starts ROLL FOR A HINT and ROLL INSTEAD from the puzzle screen; an outcome's Stress is a number and its damage dice, through the engine. Phase 3 done by Andrés' word (2026-11-21). Phase 4 (menus): EXPORT (one, or ALL) and IMPORT in the PUZZLES library as `.puzzle.json`, the library inside EXPORT ROOM / IMPORT ROOM; map links matched by name; clue pictures inside the file; the examples listed as EXAMPLES under the library, ADD copies one. the developer's defaults: one run per crew member and 4 per room, a run copies its template, ACCESS is one request per seat, the LOG line reaches only the Warden and the run's people. PUZ-01…11 |
| 90 | Images published by hand (2026-12-24) | Andrés: the public repository `4TL45-9000-PROD` carries each release, and its image is built from that release's tag and pushed to GHCR (`ghcr.io/gixar/4tl45-9000`: `:version`, `:major.minor`, `:latest`) by the maintainer, once the tag's CI is green. The package can't take a push from that repository's workflow, so `release.yml` runs CI on the tag and publishes nothing |
| 91 | Original tables and page references (2026-12-24) | Andrés, from menus: the public pack gets the terminal's **own tables** for everything the core manual (Player's Survival Guide v1.2) covers, so a table without the book plays a complete game. Our own ideas, words and effects on the 1e dice (same ranges, low rolls mild, high rolls dire), never the book's text or its per-entry mechanics; terse terminal voice, grim; EN and ES. The PSG is free to download, not to republish, so its text stays out (OQ-1 still holds). Each table names the book's page (a fact), and a room setting **THE BOOK** (`bookTables`) plays the book's tables instead: a roll shows its entry number and page, the terminal fills in no effects, and the Warden applies the result with ADJUST (`tablesOf` is the one way any code reads a table). Written in three phases, each reviewed by Andrés before it ships: A, panic, wounds, death and the trauma texts; B, loadouts, trinkets and patches; C, weapons, armor and skill descriptions. `pack:guard` checks every phase against the private pack. A pack builder comes later (§13) |

---

## 15. Open questions, documented defaults and risks

### 15.1 Open questions and defaults

| # | Question | Default until answered | Owner / when |
|---|---|---|---|
| OQ-1 | What exactly does TKG's Third Party License allow in the **generic** pack (skill names, class names, class modifiers)? | Only numbers + class names + stat and save names; skills are free text | Andrés, before the public release (Gate 5) · **Confirmed** by Andrés' signed licence review, 2026-10-23 (`docs/gates/gate-5-licence-review.md`) |
| OQ-2 | Advantage keeps the best **result** (§5.4) | Outcome ranking (the PSG example supports it) | Confirm at Gate 2 |
| OQ-3 | Damage layering (DR → cover → armor); does AA also destroy cover; does bleeding bypass DR and AP? | As in §5.10 | Confirm at Gate 2 |
| OQ-4 | Base Max Wounds (2) and the class skill packages | Answered 2026-10-03 while transcribing the private pack: the character sheet starts Wounds at 2, and the four class packages match §5.12 and the generic pack | Andrés (closed) |
| OQ-5 | Do players see each other's full sheets? | Roster projection only (no notes, no hidden values) | Confirm at Gate 1 |
| OQ-6 | Does the affected player see "PANIC CHECK PENDING" before the Warden fires it? | Hidden (a Warden toggle is P2) | Gate 2. As built (2026-10-10): shown on the roller's own result card, as ROL-02 and the approved C-03-result board ask; Andrés confirms in the table test (`docs/gates/gate-2-table-test.md` §3) |
| OQ-7 | Can players apply damage to themselves? | A room setting, off by default | Gate 2 |
| OQ-8 | Hosted-instance domain, Cloudflare account, Resend sender domain | — | Andrés, M7 |
| OQ-9 | AWS target design (single-writer SQLite vs a managed database) | An ADR after v1 | Andrés + agent, post-v1 |
| OQ-10 | Playtest group size and devices (at least 1 iPhone and 1 Android needed) | — | Andrés, before Gate 3 |
| OQ-11 | Rest Save with ones digit 0 relieves nothing by the letter of the rule | Follow the letter; the Warden can adjust by hand | Gate 2 |
| OQ-12 | How is an icon chosen for an item or token? | A picker over the icon IDs (the SPRITE set on the map, PHOSPHOR in lists). A null `icon` falls back to the category default (`item.crate`; the token icon for its kind) | Built 2026-10-22 with SPRITES-01 (#66) |
| OQ-13 | Who is the news admin? | The signed-in Warden whose email matches the `ADMIN_EMAIL` env var; no admin roles table | Confirm at Gate 1 |
| OQ-14 | Smallest supported Warden screen | 1280 px wide (1366 × 768 laptops included); below that, a notice with CONTINUE ANYWAY | Confirm at Gate 1 |
| OQ-15 | Spanish for "Warden" | Keep WARDEN (e.g. "CONSOLA DEL WARDEN"), as the designs do | Andrés, Gate 1 |
| OQ-16 | Home with the server unreachable: which blocks stay? | Release notes stay (they ship with the app); news is hidden | Andrés, Gate 1 |
| OQ-17 | Can a news post be published with its ES text missing? | Yes, with the MISSING warning the H-06 design shows | Andrés, Gate 1 |
| OQ-19 | ACC-06: a kick bans the address for 1 h, but a table often shares one public IP (one home network). Does the ban also stop the other players there? | No: the ban stops **new seats** from that address; a player who already holds a seat (a valid resume token) still gets back in. The kicked seat's own token is revoked | Answered 2026-10-01: accepted as the default (Andrés) |
| OQ-20 | A Rest Save with [+] or [-] can keep one of two dice of the same rank that relieve different Stress (the ones digit). Which is the better result? | Answered 2026-10-01: rank first, as in §5.4 (a critical success beats a success); between two of the same rank, [+] keeps the die that relieves more and [-] the one that relieves less | Andrés (closed) |
| OQ-21 | CRW-03 locks a player's core fields while SHEET LOCK is on, and START SESSION turns it on. A character created mid-session (after a death) still needs its skills and loadout entered by hand, and CRW-03 lists ammo as a trackable although it lives on the weapons | Answered 2026-10-02: with the lock on, stats, saves, class and max values come only from the server (the creation rolls and the pack), even in creation; skills, weapons and armor stay open while the character is in creation, then lock. Shots and spare magazines are trackables: a weapons edit that changes only those is allowed | Andrés (closed) |
| OQ-22 | A hidden Warden check on a character still keeps the books (§5.1): a failure adds Stress, which the owner sees on their sheet and every player in the roster. Should a hidden roll hold its consequences back? | No: the books are kept, so a hidden failure shows as Stress. The Warden rolls hidden knowing that, or rolls a free die and applies the effect by hand | Andrés / Gate 2 |
| OQ-23 | §5.8 gives the Scientist's assist to a failed Sanity Save. Does a failed Rest Save count when it is rolled with Sanity (the worst save)? | Answered 2026-10-02: yes. It is a Sanity Save, and the assist is only a prompt the Warden can HOLD | Andrés (closed) |
| OQ-18 | Phone body and input text: the public designs use 15 px, under the 16 px floor (iOS zooms on focus) | Answered 2026-09-27: `--fs-md` raised to 16 px in the design and theme tokens | Andrés (closed) |
| OQ-25 | §5.12 steps 7–8 with a pack: who may take a skill outside the catalog, and how a forgone loadout shows | Answered 2026-10-03 (the default, kept): with a skill catalog, players pick only from it and every catalog skill needs one of its prerequisites on the sheet; the Warden may add a skill by name (homebrew). The loadout is rolled once; forgoing it is the ×100 credits roll, and the public roll log shows which happened. Revised 2026-10-06 (external review Q-02): the ×10 credits come with the loadout, before or after it; only the ×100 roll forgoes it. Revised 2026-11-15 (#85): no prerequisite is asked. Revised 2026-11-16 (#86): asked again of a player, never of the Warden | Andrés (closed) |
| OQ-26 | Should a player's COMMIT under SHEET LOCK enforce the class's skill package (§5.12 step 7)? | Answered 2026-10-06 (external review Q-01): yes, for players: under SHEET LOCK their character commits with exactly its class's skills (`SKILL_BUDGET` otherwise). The Warden is exempt, for homebrew and advanced sheets. Revised 2026-11-15 (#85): no, the package is a guide. Revised 2026-11-16 (#86): yes again, as answered on 2026-10-06 | Andrés (closed) |
| OQ-24 | Some weapons roll their Wound at [+] or [-], the Laser Cutter on Bleeding or Gore, and the Vibechete on both the Bleeding and Gore columns. Neither §5 nor the engine covers it, and two catalog weapons have no dice formula (Foam Gun: 1 DMG; Unarmed: Strength/10) | Answered 2026-10-03: the private catalog keeps these in the weapon's notes, the Warden applies them by hand, and the two weapons without a formula stay out of the catalog (entered by hand) | Andrés (closed) |
| OQ-27 | At END SESSION, who gets High Score +1 by default: every active character (§5.13), or every **seated** character in play (§10.7)? An unassigned pre-rolled sheet differs | Every seated character in play (§10.7); the Warden can name others | Answered 2026-10-10 by Andrés: keep it as built; §5.13 aligned |
| OQ-28 | A hit that empties Health on a character already at max Wounds (one who survived the death save): the PSG asks for a Death Save on reaching max Wounds and says nothing of later hits | Absorbed: Health 0, no new wound, no new death save; the Warden judges | Answered 2026-10-11 by Andrés (deep review R-007) |
| OQ-29 | §5.8 has the player's panic dialog offer the Teamster's [+] too, but the crew PANIC takeover appears after the roll | Only the Warden's panic prompt applies it; the player asks for it aloud | Andrés, table test |
| OQ-30 | The deckplan's name (the Warden's text or the uploaded file's name) reaches every phone with the map, before any zone is revealed: NAV's head line shows it, as on the C-03-nav board. A revealing file name would tell (leak audit, 2026-10-17) | **Decided (Andrés, Gate 3, 2026-10-17): hidden.** A player's deckplan has no name until one of its zones is revealed (`mapFor` in `visibility.ts`); NAV reads DECKPLAN until then |
| OQ-31 | The W-07 SOUNDBOARD board lists each upload under BEDS or STINGERS but has one UPLOAD SOUND button, so where a track's kind is chosen is open | **Default: the upload names it** (`kind=bed|sting`); the soundboard's upload asks BED or STINGER. A track plays only as its kind (`NO_SUCH_TRACK` otherwise). **Confirmed by Andrés 2026-10-19** with the ported SOUNDBOARD: PLAY IT AS BED or STINGER, asked once the file is picked |
| OQ-32 | The W-07 board's THIS PRESET ALSO SETS names a zone (CARGO HOLD), but a preset is pack data with no room's zones, and the board has no zone picker | A preset's `env` names its scope (`ship` or `zone`) and its readings; a zone preset's row gets a zone menu (none picked, none sent); APPLY WITH THE BROADCAST sends them in the same `event:broadcast`. **Answered by Andrés 2026-10-21** |
| OQ-33 | NET-04 asks for a latency readout but no board shows one beyond the crew CONFIG's LATENCY and the console's LINK GOOD | Both screens ping every 10 s; the console's link readout turns amber LINK POOR at 500 ms or with no answer in 5 s, the ms in its tooltip; CONFIG reads the same measurement. **Answered by Andrés 2026-10-21** |
| OQ-34 | NOT-03 says "tabs, or notes per session" and no board shows either | Named tabs on W-08 in W-07's tab style: NEW NOTE, RENAME, DELETE (asked first; the last one stays); the dock edits the open note. A room's first note keeps what the single note held. **Answered by Andrés 2026-10-21** |
| OQ-35 | ATM-05 names the modes (dim, flicker, dark NAV) but not what triggers them or how strong they are, and no board shows them | The readings where the player stands (YOUR ZONE's own), else the ship's. Lights EMERGENCY: dimmed (88 %) with a rare flicker; lights or power OFF: 78 % (as dark as AA allows), NAV's deckplan near black; power RESERVE: a rare flicker. None under REDUCE FX. **Answered by Andrés 2026-10-21** |
| OQ-36 | Issue #4 says closed doors hide what is inside, but not what CLOSE does to a zone already seen, who works a door, or what windows and cameras do | CLOSE never hides a revealed zone again (the crew has seen it; HIDE stays by hand); only the Warden sets a door's state, the phones show it. **Decided (Andrés, 2026-10-22): a prop standing inside a hidden zone reaches no phone until that zone is revealed** (a door or window, in a wall, always shows); crew, NPC and monster tokens keep their own hidden flag. A hidden zone deleted or shrunk leaves its props in no fog, so they show (kept, Andrés 2026-10-22: zones change in SETUP, locked while live) Windows and cameras are objects with no fog link (a camera has ON/OFF). Objects travel in MAP-12's file; crew, NPC and monster tokens still don't | Andrés, when MAP-15 is built |
| OQ-37 | Issue #2 doesn't say what a restore brings back, or what a room file carries | A restore brings back the crew (characters, death saves, pending prompts), the map with its zones and tokens, the environment, the channels and the encounter, on today's seats: a character keeps its seat only if that seat is still here, a seat takes back the character it had at the save, a channel keeps only members still seated; characters made since are gone (the confirm says so). It keeps the seats, notes, uploads, messages, the saves and the log; timers are a session's, and START SESSION clears them anyway. Built 2026-10-22 (REP-05). The room file carries characters, the map with its objects, notes and channels; never the log, seats, messages or audio uploads; a channel comes with no members. Built 2026-10-22 (REP-06) | Andrés, when REP-05/06 are built |
| OQ-38 | HOM-05 describes a licensed game on a public page | Our own words (mechanics are numbers, #38), the "Unofficial. Compatible with Mothership® RPG" notice, the video credited to its channel, and our own poster (no YouTube thumbnail before PLAY). Gate 5's licence review reads it | Andrés, at Gate 5 · **Confirmed** by the signed licence review, 2026-10-23 |
| OQ-39 | CRW-10 doesn't say how the biomonitor's heart rate follows the sheet | 64 + 4 per Stress + 10 per wound, ±3 every 2 s, at most 190; unconscious about 45; dying erratic, 130–160; dead, a flatline. Cosmetic only, never sent; gone under REDUCE FX | Default, confirm at the table |
| OQ-40 | The AGPL asks a public instance to offer its users the source; the repository stays private (#73). Where does the source live (a release archive, a public mirror), and what does the footer link to? | **Answered 2026-11-14 (#80):** an archive in the image at `/source.tar.gz`, linked from the footer; the repository public later | Done |

### 15.2 Risks

| Risk | Impact | Mitigation |
|---|---|---|
| v1 scope grew (creation, damage, safety, environment) | Delays | Milestones with priorities; P2 items slip first; a playtest early |
| Design quality is subjective | Another "doesn't feel right" | Gate 1 on concrete boards; screenshots every milestone; Gate 2 on real devices |
| Licensing | A public repo or instance that has to come down | The pack split, `pack:guard`, and the licence review at Gate 5 |
| Rules complexity and edge cases | Wrong outcomes at the table | The §5.15 vectors; assisted prompts instead of silent automation |
| Agent drift (skipping gates, inventing scope) | A repeat of the legacy problem | §0 rules; the gate protocol; STATUS.md |

---

## 16. Appendices

### Appendix A: legacy screens → the new surfaces

| Legacy board | New home |
|---|---|
| 2a JOIN + BOOT | Crew access screen (ACC-01) |
| 2b CREW FILE | CREW program / the crew-file panel (CRW-04) |
| 2c ROLL RESULT | Roll result overlay (ROL-02) |
| 2d PANIC CHECK | Panic takeover (PAN-02), rules corrected |
| 2e NAV | NAV program (MAP-07) |
| 2f COMMS | COMMS program (COM-01…02) |
| 2g LOG | LOG program (LOG-01) |
| 2h SHIP EVENT TAKEOVER | Takeover and ticker (ATM-02) |
| 2i SETTINGS | CONFIG (SET-01) |
| 2j DISCONNECTED | Connection guard (NET-01) |
| 2k LIVE DASHBOARD | Warden **OPS** module |
| 2l MAP CONTROL + ZONE EDITOR / 2m TOKENS | Warden **MAP** module (+ the OPS mini-map) |
| 2n EVENTS + AUDIO | Warden **EVENTS** module |
| 2o COMMS CONTROL + NOTES | Warden **COMMS** module + the NOTES dock / module |
| 2p REPLAY TIMELINE | Warden **REPLAY** module |
| 2q ROOMS + LOBBY | Vessel registry + the **ROOM** module |
| *(new)* | Creation wizard, sheet editor, damage dialog, prompt queue, death state (NO SIGNAL), SAFETY panel and Warden safety alerts, encounter tracker, environment telemetry, desktop access doors, style tile |

### Appendix B: environment variables

| Variable | Purpose | Default |
|---|---|---|
| `PORT` / `HOST` | Listen address (in dev, `PORT` also moves the Vite proxy) | `8080` / `0.0.0.0` |
| `DATABASE_PATH` | SQLite file | `./data/4tl45.db` |
| `UPLOAD_DIR` | Tiles and audio | `./data/uploads` |
| `CONTENT_PACK_DIR` | **New.** The active content pack | `./content-packs/generic` |
| `PUBLIC_PACK_DIR` | The pack `/api/content` gives whoever may not see a private one (#78); the image sets it | `./content-packs/generic` |
| `PACK_EMAILS` | The Wardens who get a private pack, by sign-in address, comma-separated (#82) | Unset: every Warden signed in by email |
| `SESSION_SECRET` | Signs Warden cookies | One made on the first boot and kept beside the database (`session-secret`) |
| `PUBLIC_BASE_URL` | Absolute URL for magic links and the invite; https makes cookies Secure (`scripts/up.ps1` sets the PC's current address) | `http://localhost:8080` |
| `HOST_NAME` | The PC's name under Docker (compose fills it): with a localhost base, the invite offers `name.local` | unset |
| `RESEND_API_KEY` / `MAGIC_LINK_FROM` | Magic-link delivery | Unset → the link is written to the server log |
| `CLIENT_DIST` | Serve the built SPA from the server | Unset (API only) |
| `TRUST_PROXY` | Proxy hops to trust for client addresses (1 behind the tunnel) | `0` (X-Forwarded-For ignored) |
| `ROOM_LOG_MB` | A room's log budget (#71): past it, no new session, upload or import | `100` |
| `POSTHOG_KEY` / `POSTHOG_HOST` | Anonymous analytics sent by the server | Unset (off) |
| `SENTRY_DSN` | Error reports (server + relayed browser crashes) | Unset (off) |
| `S3_ENDPOINT` / `S3_BUCKET` / `S3_REGION` / `S3_KEY` / `S3_SECRET` | Litestream replica (profile `backup`) | Unset; region `auto` for R2 |
| `LOG_LEVEL` | Pino level | `info` |
| `ADMIN_EMAIL` | The news admin (OQ-13) | Unset (nobody can write news) |
| `INSTANCE_OWNER` / `INSTANCE_CONTACT` | Who runs this instance and how to reach them, shown on `/privacy` | Unset (the page says no contact was published) |
| `RELEASE` / `NODE_ENV` | Tags Sentry events / the environment | `dev` / `production` in the image |
| `LITESTREAM` | Litestream binary for `pnpm drill` | Unset (not installed on this machine) |
| `LOAD_ROOMS` / `LOAD_CLIENTS` / `LOAD_SECONDS` / `LOAD_INTERVAL_MS` / `LOAD_URL` | Load test tuning | 10 / 6 / 30 / 1000 / unset |

### Appendix D: source documents

**In this kit:**

| Path | What | Status |
|---|---|---|
| `docs/PRD.md` | This PRD | Canonical |
| `reference/legacy-v0.bundle` | The legacy build, including its `docs/SPEC.md` (the 2026-07-05 spec with decisions #1–#32), `docs/STATUS.md`, `docs/SELF-HOSTING.md` and `README.md` | Optional reference; `SELF-HOSTING.md` may be reused in M7 |
| `private/rules-reference/*.md` | Mothership 1e books converted to Markdown: Player's Survival Guide v1.2, Warden's Operations Manual v1.2, Unconfirmed Contact Reports v1.2, character profiles, ship manifest, NPC cards; modules (Another Bug Hunt, Gradient Descent, Haunting of Ypsilon 14) and pamphlets | Git-ignored; the private-pack source; **never copied into tracked files** |

**In the vault only** (`Estudio/Mothership/`, where the project started; not needed to build):

| Path | What | Status |
|---|---|---|
| `Idea.txt` | The original pitch (ES), 2026-07-05 | Quoted in Appendix E |
| `🛰️ 4TL45-9000 — Remake PRD.md` | Snapshot of this PRD at v1.0 | Historical |
| `Web-app Design/*.dc.html` | Shell studies (1a MU/TH/UR pure · 1b amber density · 1c hardware bezel, which was picked and is now retired as the layout) and the 17 legacy boards (2a–2q) | Optional background |
| `Docs/Game_Data/*.pdf` | The original Mothership PDFs | Needed to verify the private pack (§6.3) |
| `app/` | The legacy repository (tag `legacy-v0`) | Same content as the bundle |

### Appendix E: the original pitch (`Idea.txt`; wording verbatim, list formatting condensed)

> [!NOTE]
> **Propuesta de Producto: Mothership RPG (2026-07-05)**
>
> **Nombre del Producto:** Mothership Terminal System
> **Tagline:** "Your ship systems are online. Try not to die."
>
> **Descripción General:** Mothership Terminal es una plataforma web especializada en partidas de Mothership RPG. Conecta másters y jugadores en sesiones online, entregando una experiencia inmersiva que replica la estética de una computadora de nave de los años 70/80, inspirada directamente en Alien (1979). Todo corre directamente en el navegador, sin necesidad de instalar nada.
>
> **Público Objetivo:** Jugadores y másters de Mothership · Grupos que buscan una experiencia más inmersiva que las VTT tradicionales · Personas que valoran la estética retro-futurista y lo-fi de ciencia ficción de los 70s/80s
>
> **Funcionalidades Principales**
>
> **Para los Jugadores:** Acceso móvil-first (celulares y tablets optimizados, también funciona en PC) · Ficha de personaje en estilo terminal retro de alta calidad · Mapa interactivo que se revela progresivamente por zonas, controlado por el máster · Interfaz estilo Pip-Boy / computadora de nave — con scanlines, CRT effects, ruido analógico y tipografía auténtica · Recepción de mensajes del sistema y notificaciones push dentro de la sesión · Inventario visual y sistema de estrés simple · Soporte de sonido ambiental y efectos (alarmas de nave, estática, etc.)
>
> **Para el Máster:** Dashboard completo con vista de todas las fichas de los jugadores en tiempo real · Control total del mapa: revelado progresivo por sectores o habitaciones · Herramientas para actualizar estado de personajes, lesiones, y condiciones ambientales · Master Screen digital integrada con notas privadas y tiradas ocultas · Gestión de sala y códigos de invitación para jugadores
>
> **Aspectos Técnicos y de Experiencia:** Responsive design que detecta automáticamente el tipo de dispositivo y optimiza la interfaz · Estética ultra definida y consistente: todo debe sentirse como una terminal de la Nostromo · Todo basado en web — funciona en cualquier navegador moderno · Sistema de salas temporales por sesión de juego

**Traceability of the pitch → this PRD:** mobile-first → §7.2 · retro terminal sheet → CRW-04 · progressive map reveal → MAP-04/05 · Pip-Boy/CRT look → §7 · system messages and in-session notifications → ATM-01/02, ATM-06 · visual inventory → CRW-04 (glyph icons) · stress system → §5.6 · ambient sound → AUD · real-time Warden dashboard → OPS (§7.3) · full map control → MAP · character, injury and **environment** status tools → CRW-03, DMG, ATM-04 · master screen with private notes and hidden rolls → NOT-01, ROL-03 · rooms and invite codes → ACC-04/05 · device detection → §7.2 · Nostromo consistency → §7.4 · web-based → PWA · temporary rooms → ACC-07.

### Appendix F: legacy baseline numbers (for comparison)

| Metric | Legacy value (2026-09-24) |
|---|---|
| Commits | 8 (`57a33a6` baseline → `e444e8a` HEAD, branch `main`, no remote) |
| Source size | Server `src` ≈ 2,000 lines; client `src` ≈ 4,200; `crt.css` 783; tests and scripts ≈ 2,200 |
| i18n | 400 keys in EN and ES |
| Load | p95 1.8 ms (10 rooms × 6 clients, 8,880 deliveries, 0 lost); 16.6 ms at 20 rooms and 5 rolls/s; 4.5 ms through Docker |
| Image | Built in 39 s, 258 MB, boots healthy as uid 1000 with no `node_modules` |
| Restore drill | PASS on Litestream 0.5.17 (restore in 50 ms, Windows) |
| Audit | `pnpm audit` 0 advisories (esbuild override in place) |
