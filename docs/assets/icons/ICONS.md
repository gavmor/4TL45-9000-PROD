# 4TL45-9000 icon library

16x16 pixel icons in three sets and four color states. Scale by whole integers only (1x, 2x, 3x, 4x) with nearest-neighbor.

## Sets

- **A PHOSPHOR** (`phosphor`): 1-bit line glyphs in a single phosphor color. Densest, reads like the terminal font. Default for chrome, buttons, readouts.
- **B SPRITE** (`sprite`): Filled 8-color sprite: enclosed areas filled, top-left highlight, drop shadow. For tokens, inventory items, takeovers and bigger moments.
- **C SCHEMATIC** (`schematic`): Blueprint wireframe: solid areas hollowed to outlines, interiors hatched, registration marks and grid dots. For setup/editor modes, NAV map and reference screens.

## Color states

- **NOMINAL** (`nominal`): Default. Green phosphor: normal, OK, available. Ramp px-1..4: #1f4d1f, #1f9a1f, #33ff33, #d9ffd9
- **WARN** (`warn`): Amber: warning, private, attention needed. Ramp px-1..4: #5c4000, #a87400, #ffb000, #ffe6b0
- **ALERT** (`alert`): Red: panic, danger, destructive or broadcast actions only. Ramp px-1..4: #5c1712, #b02a22, #ff4136, #ffd6d2
- **OFFLINE** (`offline`): Grey: offline, dead hardware, disabled, replay. Ramp px-1..4: #26302a, #56615a, #8d9a92, #d3dad6

Color is never the only signal: pair a state color with its icon and a text label.

Files: `icons/svg/<set>/<id>.svg` (recolor with CSS vars `--px-1`..`--px-4`), `icons/png/<set>/1x|4x/<id>.png` (NOMINAL).

## MODULES / NAV (`mod`)

Module rail, F-key bar and program tabs.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `mod.ops` | OPS | Four panels, one with an LED | Warden module rail: OPS dashboard (key 1) | nominal |
| `mod.crew` | CREW | Person bust (head and shoulders) | CREW program / roster module (F1, key 2) | nominal |
| `mod.nav` | NAV / MAP | Folded map with three panels | NAV program (F2) and Warden MAP module (key 3) | nominal |
| `mod.comms` | COMMS | Speech bubble with text lines | COMMS program (F3, key 4) | nominal |
| `mod.log` | LOG | Printed sheet with lines | LOG program (F4) and Warden LOG dock tab | nominal |
| `mod.events` | EVENTS | Rotating warning beacon with rays | Warden EVENTS module (key 5) | nominal |
| `mod.notes` | NOTES | Spiral notepad | Warden NOTES module (key 6) and notes dock tab; player personal notes | nominal |
| `mod.replay` | REPLAY | Circular arrow turning back | Warden REPLAY module (key 7), replay picker. Grey = replay state | offline |
| `mod.room` | ROOM | Double door with handles | Warden ROOM module / lobby (key 8) | nominal |
| `mod.registry` | VESSEL REGISTRY | Small spaceship in profile | Vessel registry (room list), room cards, ENTER | nominal |
| `mod.config` | CONFIG | Gear with 8 teeth | CONFIG program (from status strip), room settings | nominal |

## SYSTEM (`sys`)

Access, identity, session and display settings.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `sys.power` | BOOT / POWER | Power symbol | Boot self-test, START / END SESSION | nominal |
| `sys.access` | ACCESS CODE | Key | ACCESS CODE entry, invite code, CREW ACCESS door | nominal |
| `sys.warden` | WARDEN | Monitor showing an eye | WARDEN CONSOLE door, Warden identity / clearance | nominal |
| `sys.language` | LANGUAGE | Globe with meridians | EN / ES language toggle | nominal |
| `sys.contrast` | HIGH CONTRAST | Circle half filled | HIGH CONTRAST setting | nominal |
| `sys.reduce_fx` | REDUCE FX | Screen with scanlines, struck through | REDUCE FX setting (disables animated CRT layers) | nominal |
| `sys.clock` | SESSION CLOCK | Clock face | Session clock in system bar / status strip | nominal |

## VITALS & STATUS (`vit`)

Crew vitals strip, crew cards and character status.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `vit.health` | HEALTH | Heart | Health cells gauge label, restore Health | nominal |
| `vit.wound` | WOUND | Circle with a jagged slash | Wound pips label, wound roll result, remove a Wound | warn |
| `vit.stress` | STRESS | Jagged spike wave | Stress readout, ±STRESS, stress changes in LOG | warn |
| `vit.stress_min` | MIN STRESS | Spike wave above a floor bar | Minimum Stress readout | warn |
| `vit.armor` | ARMOR | Shield | Armor AP / DR readout, cover presets | nominal |
| `vit.armor_destroyed` | ARMOR DESTROYED | Shield split by a crack | Armor DESTROYED state | alert |
| `vit.bleeding` | BLEEDING | Drop | Bleeding indicator (per round), clear bleeding | alert |
| `vit.condition` | CONDITION | Luggage tag | Condition chips (panic, wound, Warden, other) | warn |
| `vit.unconscious` | UNCONSCIOUS | Large and small Z | Status: unconscious | warn |
| `vit.dying` | DYING | Monitor with a weak heartbeat trace | Status: dying; death save pending; CHECK VITALS | alert |
| `vit.dead` | DEAD | Skull | Status: dead; campaign archive | offline |
| `vit.retired` | RETIRED | Archive box | Status: retired; campaign archive | offline |
| `vit.no_signal` | NO SIGNAL | Empty signal bars with an X | VITALS: NO SIGNAL dead-hardware state (death save hidden) | offline |
| `vit.high_score` | HIGH SCORE | Trophy cup | High Score on crew file and END SESSION survivors | nominal |

## ROLLS & DICE (`roll`)

Roll panel, roll feed, Warden dice, demand and panic.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `roll.dice` | ROLL | Die face showing five | ROLL button, roll panel, roll feed | nominal |
| `roll.d10` | D10 | Ten-sided die (kite) | d10 in Warden dice and damage formulas | nominal |
| `roll.d20` | D20 | Twenty-sided die (hexagon with triangle) | d20 in Warden dice; panic check die | nominal |
| `roll.d100` | D100 | Percent sign | d100 / percentile checks and saves | nominal |
| `roll.advantage` | ADVANTAGE [+] | Plus in square brackets | [+] toggle: roll twice, keep best | nominal |
| `roll.disadvantage` | DISADVANTAGE [-] | Minus in square brackets | [-] toggle: roll twice, keep worst | warn |
| `roll.target` | TARGET | Crosshair | Target number shown before rolling | nominal |
| `roll.success` | SUCCESS | Check mark | Outcome: SUCCESS | nominal |
| `roll.failure` | FAILURE | X in a box | Outcome: FAILURE | warn |
| `roll.crit_success` | CRIT SUCCESS | Eight-point star | Outcome: CRIT SUCCESS | nominal |
| `roll.crit_failure` | CRIT FAILURE | Double down chevron in a box | Outcome: CRIT FAILURE | alert |
| `roll.hidden` | HIDDEN ROLL | Eye struck through | Warden HIDDEN roll toggle; hidden rolls in feed (grey) | offline |
| `roll.open` | OPEN ROLL | Open eye | Warden OPEN roll toggle (visible to table) | nominal |
| `roll.demand` | DEMAND ROLL | Die with an exclamation mark | Warden DEMAND a roll composer; demand takeover on crew | warn |
| `roll.panic` | PANIC CHECK | Warning triangle with ! | PANIC check, panic takeover, prompt queue kind "panic due" | alert |
| `roll.rest` | REST SAVE | Crescent moon | Rest Save action | nominal |

## STATS & SAVES (`stat`)

The 4 stats and 3 saves on the crew file and roll panel.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `stat.strength` | STRENGTH | Dumbbell | Strength stat | nominal |
| `stat.speed` | SPEED | Double chevron right | Speed stat | nominal |
| `stat.intellect` | INTELLECT | Light bulb | Intellect stat | nominal |
| `stat.combat` | COMBAT | Crossed blades | Combat stat | nominal |
| `save.sanity` | SANITY SAVE | Head with an inner circle | Sanity save | nominal |
| `save.fear` | FEAR SAVE | Ghost | Fear save | nominal |
| `save.body` | BODY SAVE | Virus / pathogen with spikes | Body save (disease, poison, hunger) | nominal |

## CLASSES (`cls`)

Character class badges.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `cls.marine` | MARINE | Combat helmet with visor | Class badge: Marine | nominal |
| `cls.android` | ANDROID | Robot head with antenna | Class badge: Android | nominal |
| `cls.scientist` | SCIENTIST | Lab flask | Class badge: Scientist | nominal |
| `cls.teamster` | TEAMSTER | Wrench | Class badge: Teamster | nominal |

## WEAPONS & ITEMS (`item`)

Loadout, inventory, trinket, patch, credits.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `item.pistol` | PISTOL | Handgun, muzzle right | Sidearm weapons in loadout; FIRE | nominal |
| `item.rifle` | RIFLE | Long gun with scope, muzzle right | Rifles / long guns in loadout | nominal |
| `item.knife` | KNIFE | Blade with guard, diagonal | Melee weapons; USE | nominal |
| `item.grenade` | GRENADE | Round grenade with cap | Explosives in loadout | alert |
| `item.magazine` | MAGAZINE | Ammo magazine with a round on top | Shots / spare magazines count | nominal |
| `item.medkit` | MEDKIT | Case with a cross | Medical items; manual recovery actions | nominal |
| `item.stim` | STIM / DRUG | Syringe | Drugs and stims in inventory | nominal |
| `item.flashlight` | FLASHLIGHT | Torch with light rays | Lights / tools in inventory | nominal |
| `item.motion_tracker` | MOTION TRACKER | Screen with range arcs and a blip | Motion tracker items; token ping | nominal |
| `item.armor_vest` | ARMOR VEST | Plated vest | Armor items in loadout | nominal |
| `item.keycard` | KEYCARD | Card with a chip | Keycards / access items in inventory | nominal |
| `item.crate` | INVENTORY | Supply crate | Inventory list header; generic item fallback | nominal |
| `item.credits` | CREDITS | Coin marked C | Credits readout (e.g. 2.5KCR) | nominal |
| `item.trinket` | TRINKET | Cut gem | Trinket slot on crew file | nominal |
| `item.patch` | PATCH | Stitched cloth patch | Patch slot on crew file | nominal |

## MAP TOKENS & TOOLS (`map`)

NAV map, mini-map, zone editor, tokens and fog of war.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `map.token_crew` | TOKEN: CREW | Circle with a person | Crew token on the map (kind crew, green) | nominal |
| `map.token_self` | TOKEN: YOU | Person token inside corner brackets | Your own token, highlighted on NAV | nominal |
| `map.token_npc` | TOKEN: NPC | Diamond | NPC token (kind npc, amber) | warn |
| `map.token_monster` | TOKEN: MONSTER | Triangle with an eye | Monster token (kind monster, red); never shown to players while hidden | alert |
| `map.token_prop` | TOKEN: PROP | Nested squares | Prop token (kind prop, grey) | offline |
| `map.zone` | ZONE | Polygon with vertex handles | Zone editor: trace, edit points | nominal |
| `map.reveal` | REVEAL ZONE | Box half fogged with an arrow out | Reveal a zone (single or bulk) | nominal |
| `map.hide` | HIDE ZONE | Box fully fogged | Hide a zone (single or bulk) | offline |
| `map.fog` | FOG OF WAR | Cloud over haze lines | Fog of war indicator / legend | offline |
| `map.ruler` | RULER | Ruler with ticks | Tap-drag ruler (metres + range band) | nominal |
| `map.range` | RANGE BAND | Concentric rings | Range bands (Adjacent / Close / Long / Extreme) | nominal |
| `map.zoom_in` | ZOOM IN | Magnifier with plus | Zoom in (1x-4x) | nominal |
| `map.zoom_out` | ZOOM OUT | Magnifier with minus | Zoom out | nominal |
| `map.recenter` | RECENTER | Square with crosshair ticks | Recenter the map | nominal |
| `map.grid` | GRID | 3x3 grid | Grid scale settings, snap to grid | nominal |
| `map.deck` | DECKPLAN | Three stacked layers | Deckplan list / active deck | nominal |

## EVENTS (`evt`)

Event broadcaster presets, takeovers, tickers, timers.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `evt.alarm` | ALARM | Bell | Alarm event preset | alert |
| `evt.hull_breach` | HULL BREACH | Cracked wall panel | Hull breach event preset | alert |
| `evt.decompression` | DECOMPRESSION | Box with arrows blowing out to corners | Decompression event preset | alert |
| `evt.power_loss` | POWER LOSS | Lightning bolt struck through | Power loss event preset | warn |
| `evt.distress` | DISTRESS | Transmitter tower with signal waves | Distress signal event preset | warn |
| `evt.airlock` | AIRLOCK | Hatch wheel in a frame | Airlock event preset | warn |
| `evt.takeover` | TAKEOVER | Screen with ! | Takeover display mode (full-screen event) | alert |
| `evt.ticker` | TICKER | Strip with scrolling text blocks | Ticker display mode (non-blocking) | warn |
| `evt.broadcast` | BROADCAST | Megaphone | BROADCAST NOW; broadcast to everyone | alert |
| `evt.countdown` | COUNTDOWN | Hourglass | Countdown timers (self-destruct etc.) | warn |
| `evt.round` | ENCOUNTER ROUND | Stopwatch | ENCOUNTER toggle, round counter, ADVANCE ROUND | alert |

## ENVIRONMENT (`env`)

Environment telemetry readouts (global and per zone).

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `env.o2` | OXYGEN | Gas tank with valve | O2 % readout | nominal |
| `env.pressure` | PRESSURE | Dial gauge with needle | Pressure (kPa) readout | nominal |
| `env.temperature` | TEMPERATURE | Thermometer | Temperature (°C) readout | nominal |
| `env.radiation` | RADIATION | Radiation trefoil | Radiation level readout | warn |
| `env.gravity` | GRAVITY | Down arrow onto the floor | Gravity (g) readout | nominal |
| `env.atmosphere` | ATMOSPHERE | Wind lines | Atmosphere readout (breathable / thin / toxic / corrosive / vacuum) | nominal |
| `env.vacuum` | VACUUM | Broken empty circle | Atmosphere state: vacuum | alert |
| `env.toxic` | TOXIC | Bubbles rising from a pool | Atmosphere state: toxic / corrosive | alert |
| `env.power` | POWER | Lightning bolt | Power readout (main / reserve / off) | nominal |
| `env.lights` | LIGHTS | Ceiling lamp with rays | Lights readout (on / emergency / off) | nominal |

## SAFETY (`saf`)

X-card, pause, check-in, lines and veils.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `saf.xcard` | X-CARD | Card with an X | X-CARD: skip this content (anonymous) | alert |
| `saf.pause` | PAUSE | Pause bars in a box | PAUSE: I need a break (anonymous) | warn |
| `saf.alert` | SAFETY ALERT | Lifebuoy ring | Pinned safety alert on the Warden dock; SAFETY control. Distinct from red panic | warn |
| `saf.checkin` | CHECK-IN | Signal light with three lamps | CHECK-IN green / amber / red tally | nominal |
| `saf.lines_veils` | LINES & VEILS | Panel split: a hard line left, a veil right | Lines & veils panel | nominal |
| `saf.anonymous` | ANONYMOUS | Solid faceless silhouette | Anonymous marker (safety signals, suggestions, replay markers) | offline |
| `saf.undo` | UNDO | Curved arrow back | 3 s undo on safety signals; generic undo | nominal |

## COMMS & CONNECTION (`com`)

Channels, private lines, uplink and connection state.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `com.channel` | CHANNEL | Hash sign | Comms channels list | nominal |
| `com.message` | MESSAGE | Envelope | New message, compose | nominal |
| `com.private` | PRIVATE LINE | Speech bubble with a padlock | Private player-Warden line (amber, prefixed PRIVATE) | warn |
| `com.unread` | UNREAD | Speech bubble with a badge dot | Unread counter / F3 badge | warn |
| `com.uplink` | UPLINK | Four rising signal bars | Uplink strength / latency LED | nominal |
| `com.latency` | SYNC | Up and down arrows | Latency / sync readout | nominal |
| `com.led` | STATUS LED | Lit LED with bezel | Connection LED on crew cards (state colour = status) | nominal |
| `com.disconnected` | DISCONNECTED | Unplugged cable ends | Disconnected overlay; crew offline | offline |
| `com.crew_online` | CREW ONLINE | Two people | Crew online n/8, seat list | nominal |

## ACTIONS (`act`)

Buttons and quick actions across both surfaces.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `act.confirm` | CONFIRM | Check in a box | CONFIRM (prompts, dialogs, COMMIT) | nominal |
| `act.close` | CLOSE | Thick X | Close / dismiss overlay or panel | nominal |
| `act.adjust` | ADJUST | Two sliders | ADJUST on prompts; tune values | nominal |
| `act.hold` | HOLD / STOP | Stop square | HOLD on prompts; stop timers | warn |
| `act.add` | ADD | Plus | Add / create (room, character, token, zone) | nominal |
| `act.edit` | EDIT | Pencil | EDIT (crew card, sheet fields, zone) | nominal |
| `act.delete` | DELETE | Trash can | DELETE through the in-UI confirm panel | alert |
| `act.lock` | LOCK | Closed padlock | SHEET LOCK, token lock, LOCK ALL CREW | warn |
| `act.unlock` | UNLOCK | Open padlock | Sheet or token unlocked | nominal |
| `act.copy` | COPY | Two overlapping sheets | Copy invite link / code | nominal |
| `act.qr` | QR CODE | QR code | Show invite QR code | nominal |
| `act.menu` | MENU | Three bars | System bar menu | nominal |
| `act.kick` | KICK / EXIT | Arrow leaving through a door | KICK a seat; leave room | alert |
| `act.rename` | RENAME | Text cursor (I-beam) | RENAME seat / room; text input | nominal |
| `act.export` | EXPORT | Arrow down into a tray | Export log / comms as text; download | nominal |
| `act.upload` | UPLOAD | Arrow up out of a tray | Upload deckplan / audio | nominal |
| `act.increase` | INCREASE | Up triangle | +STRESS, +1:00, stepper up | nominal |
| `act.decrease` | DECREASE | Down triangle | -STRESS, -1:00, stepper down | nominal |
| `act.damage` | APPLY DAMAGE | Impact burst | DMG quick action, Apply Damage dialog | alert |
| `act.fire` | FIRE | Bullet with speed lines | FIRE (decrements shots) | alert |
| `act.reload` | RELOAD | Magazine with an up arrow | RELOAD (uses a spare magazine) | nominal |

## AUDIO (`aud`)

Audio bus, soundboard and per-client volume.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `aud.volume` | VOLUME | Speaker with sound waves | Per-client volume; AUDIO chip | nominal |
| `aud.mute` | MUTE | Speaker with an X | Mute (per client, never broadcast) | offline |
| `aud.bed` | AMBIENT BED | Two beamed notes | Looping ambient bed on the soundboard | nominal |
| `aud.stinger` | STINGER | Waveform bars | One-shot stinger on the soundboard | nominal |
| `aud.stop_all` | STOP ALL | Speaker with a stop square | STOP ALL audio | alert |

## NAVIGATION (`nav`)

Back, next and collapse controls. Added 2026-10-03 (ICONS-02, drawn for the Warden console): **PHOSPHOR set only** for now. The
Icon Library viewer (`Icon Library.dc.html`) embeds its own data from before ICONS-02, so it doesn't show these; `icons.json`
and the files do.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `nav.prev` | PREVIOUS | Single chevron pointing left | BACK in the creation wizard; BACK TO HOME | nominal |
| `nav.next` | NEXT | Single chevron pointing right | NEXT in the creation wizard | nominal |
| `nav.collapse` | COLLAPSE | Double chevron pointing left | COLLAPSE on the Warden module rail | nominal |

## OBJECTS (`obj`)

Map objects (MAP-14, MAP-15; issue #4). Added 2026-10-22 (ICONS-03, drawn for the project) in PHOSPHOR; their SPRITE and SCHEMATIC sets were derived from it by the library's rules in SPRITES-01 (`scripts/sprites.mjs`). Doors and
the window are plan symbols, as a deckplan draws them, so they still read when an object turns in 90° steps; the furniture is
drawn from the side or the front, which reads better at 16 px. A crate on the map uses `item.crate`.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `obj.door` | DOOR | Plan symbol: wall stubs, a leaf at the hinge and its swing arc | Door object on the map (MAP-14/15) | nominal |
| `obj.door_double` | DOUBLE DOOR | Plan symbol: two leaves and their swing arcs meeting mid-opening | Double door object on the map | nominal |
| `obj.door_slide` | SLIDING DOOR | Plan symbol: two offset panels in the wall, a double arrow above | Sliding door object on the map | nominal |
| `obj.window` | WINDOW | Plan symbol: a wall with a pane line between its frames | Window object on the map | nominal |
| `obj.chair` | CHAIR | Chair from the side: backrest, seat, legs | Chair object on the map | nominal |
| `obj.table` | TABLE | Table from the side: a thick top on two legs | Table object on the map | nominal |
| `obj.locker` | LOCKER | Two-door locker from the front, with vents and handles | Locker object on the map | nominal |
| `obj.console` | CONSOLE | Monitor with text lines on a desk, keyboard below | Console / terminal object on the map | nominal |
| `obj.camera` | SECURITY CAMERA | Box camera with its lens, hanging from a ceiling mount | Security camera object on the map | nominal |

## TOKEN SPRITES (`tok`)

Map tokens (M6's curated sprite batch, PRD §7.8). Added 2026-10-22 (SPRITES-01, drawn as 16×16 masks in `scripts/sprites.mjs`, the three sets derived by the library's own rules). The map (W-05, NAV, OPS's mini-map) draws every token and object in the SPRITE set, in its kind's color; lists and pickers keep PHOSPHOR (OQ-12). PLACE TOKEN offers people for crew and NPCs and creatures for monsters; a character's token takes its class's bust.

| ID | Name | Depicts | Use | Default state |
|---|---|---|---|---|
| `tok.marine` | MARINE | Bust in a combat helmet with a visor band, armored shoulders | Crew token on the map; a character's token takes its class's bust | nominal |
| `tok.android` | ANDROID | Synthetic bust: smooth head with an antenna, square eyes, jointed neck | Crew token on the map; a character's token takes its class's bust | nominal |
| `tok.scientist` | SCIENTIST | Bust with goggles on the brow and a lab coat's V collar | Crew token on the map; a character's token takes its class's bust | nominal |
| `tok.teamster` | TEAMSTER | Bust in a hard hat with a brim, work-suit straps | Crew token on the map; a character's token takes its class's bust | nominal |
| `tok.corporate` | CORPORATE | Bust with slicked hair, a suit's lapels and a tie | NPC token on the map | warn |
| `tok.security` | SECURITY | Bust in a peaked cap with a badge, a badge on the chest | NPC token on the map | warn |
| `tok.colonist` | COLONIST | Hooded figure: a face in the hood's opening, a cloak | NPC token on the map | warn |
| `tok.medic` | MEDIC | Bust with a cross on the chest | NPC token on the map | warn |
| `tok.creature` | CREATURE | Horned beast's head from the front: slanted eyes, a mouth of teeth | Monster token on the map; never shown to players while hidden | alert |
| `tok.crawler` | CRAWLER | Many-legged crawler from above: a body, a head with two eyes, four legs a side | Monster token on the map; never shown to players while hidden | alert |
| `tok.swarm` | SWARM | A cloud of small winged bodies | Monster token on the map; never shown to players while hidden | alert |
| `tok.horror` | HORROR | A shapeless mass with one great eye and tendrils | Monster token on the map; never shown to players while hidden | alert |
