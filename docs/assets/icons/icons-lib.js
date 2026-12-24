// 4TL45-9000 icon library: 16x16 pixel icons defined as drawing ops, rendered in 3 sets x 4 color states.
(function (G) {
  const STATES = {
    nominal: { label: 'NOMINAL', use: 'Default. Green phosphor: normal, OK, available.', c: ['#0a1a0a', '#1f4d1f', '#1f9a1f', '#33ff33', '#d9ffd9'] },
    warn:    { label: 'WARN', use: 'Amber: warning, private, attention needed.', c: ['#1a1300', '#5c4000', '#a87400', '#ffb000', '#ffe6b0'] },
    alert:   { label: 'ALERT', use: 'Red: panic, danger, destructive or broadcast actions only.', c: ['#1a0806', '#5c1712', '#b02a22', '#ff4136', '#ffd6d2'] },
    offline: { label: 'OFFLINE', use: 'Grey: offline, dead hardware, disabled, replay.', c: ['#101412', '#26302a', '#56615a', '#8d9a92', '#d3dad6'] }
  };
  const SETS = {
    phosphor:  { code: 'A', label: 'PHOSPHOR', desc: '1-bit line glyphs in a single phosphor color. Densest, reads like the terminal font. Default for chrome, buttons, readouts.' },
    sprite:    { code: 'B', label: 'SPRITE', desc: 'Filled 8-color sprite: enclosed areas filled, top-left highlight, drop shadow. For tokens, inventory items, takeovers and bigger moments.' },
    schematic: { code: 'C', label: 'SCHEMATIC', desc: 'Blueprint wireframe: solid areas hollowed to outlines, interiors hatched, registration marks and grid dots. For setup/editor modes, NAV map and reference screens.' }
  };
  const CATS = [
    ['mod', 'MODULES / NAV', 'Module rail, F-key bar and program tabs'],
    ['sys', 'SYSTEM', 'Access, identity, session and display settings'],
    ['vit', 'VITALS & STATUS', 'Crew vitals strip, crew cards and character status'],
    ['roll', 'ROLLS & DICE', 'Roll panel, roll feed, Warden dice, demand and panic'],
    ['stat', 'STATS & SAVES', 'The 4 stats and 3 saves on the crew file and roll panel'],
    ['cls', 'CLASSES', 'Character class badges'],
    ['item', 'WEAPONS & ITEMS', 'Loadout, inventory, trinket, patch, credits'],
    ['map', 'MAP TOKENS & TOOLS', 'NAV map, mini-map, zone editor, tokens and fog of war'],
    ['evt', 'EVENTS', 'Event broadcaster presets, takeovers, tickers, timers'],
    ['env', 'ENVIRONMENT', 'Environment telemetry readouts (global and per zone)'],
    ['saf', 'SAFETY', 'X-card, pause, check-in, lines and veils'],
    ['com', 'COMMS & CONNECTION', 'Channels, private lines, uplink and connection state'],
    ['act', 'ACTIONS', 'Buttons and quick actions across both surfaces'],
    ['aud', 'AUDIO', 'Audio bus, soundboard and per-client volume']
  ];
  // [id, name, defaultState(n/w/a/o), depicts, use, ops]
  const D = [
    ['mod.ops', 'OPS', 'n', 'Four panels, one with an LED', 'Warden module rail: OPS dashboard (key 1)', 'R 1 1 6 6;R 9 1 6 6;R 1 9 6 6;R 9 9 6 6;F 3 3 2 2'],
    ['mod.crew', 'CREW', 'n', 'Person bust (head and shoulders)', 'CREW program / roster module (F1, key 2)', 'C 8 4 3;L 3 15 3 12;L 4 11 5 10;L 6 9 10 9;L 11 10 12 11;L 13 12 13 15'],
    ['mod.nav', 'NAV / MAP', 'n', 'Folded map with three panels', 'NAV program (F2) and Warden MAP module (key 3)', 'L 1 3 5 1;L 5 1 10 3;L 10 3 14 1;L 14 1 14 12;L 14 12 10 14;L 10 14 5 12;L 5 12 1 14;L 1 14 1 3;L 5 1 5 12;L 10 3 10 14'],
    ['mod.comms', 'COMMS', 'n', 'Speech bubble with text lines', 'COMMS program (F3, key 4)', 'R 1 2 14 9;L 4 11 4 14;L 5 13 7 11;F 4 5 8 1;F 4 7 5 1'],
    ['mod.log', 'LOG', 'n', 'Printed sheet with lines', 'LOG program (F4) and Warden LOG dock tab', 'R 3 1 10 14;F 5 4 6 1;F 5 6 6 1;F 5 8 6 1;F 5 10 4 1'],
    ['mod.events', 'EVENTS', 'n', 'Rotating warning beacon with rays', 'Warden EVENTS module (key 5)', 'F 2 13 12 2;R 4 8 8 5;L 5 7 10 7;L 6 6 9 6;L 8 1 8 3;L 7 1 7 3;L 2 4 3 5;L 13 4 12 5'],
    ['mod.notes', 'NOTES', 'n', 'Spiral notepad', 'Warden NOTES module (key 6) and notes dock tab; player personal notes', 'R 2 3 12 12;L 5 1 5 4;L 8 1 8 4;L 11 1 11 4;F 4 7 8 1;F 4 9 8 1;F 4 11 5 1'],
    ['mod.replay', 'REPLAY', 'o', 'Circular arrow turning back', 'Warden REPLAY module (key 7), replay picker. Grey = replay state', 'C 8 9 5;X 9 2 6 5;L 8 4 10 4;L 9 2 11 4;L 11 4 9 6'],
    ['mod.room', 'ROOM', 'n', 'Double door with handles', 'Warden ROOM module / lobby (key 8)', 'R 2 1 12 15;L 8 2 8 14;L 7 2 7 14;P 5 8 10 8'],
    ['mod.registry', 'VESSEL REGISTRY', 'n', 'Small spaceship in profile', 'Vessel registry (room list), room cards, ENTER', 'R 2 6 10 4;L 12 6 14 7;L 14 8 12 9;L 3 5 5 2;L 5 2 8 2;L 8 2 9 5;L 3 10 5 13;L 5 13 8 13;L 8 13 9 10;F 0 7 2 2;F 9 7 2 2'],
    ['mod.config', 'CONFIG', 'n', 'Gear with 8 teeth', 'CONFIG program (from status strip), room settings', 'C 8 8 4;R 7 7 3 3;F 7 1 3 2;F 7 13 3 2;F 1 7 2 3;F 13 7 2 3;F 3 3 2 2;F 11 3 2 2;F 3 11 2 2;F 11 11 2 2'],

    ['sys.power', 'BOOT / POWER', 'n', 'Power symbol', 'Boot self-test, START / END SESSION', 'C 8 9 6;X 6 1 4 6;F 7 1 2 8'],
    ['sys.access', 'ACCESS CODE', 'n', 'Key', 'ACCESS CODE entry, invite code, CREW ACCESS door', 'C 4 8 3;L 7 8 14 8;F 12 9 1 3;F 14 9 1 2'],
    ['sys.warden', 'WARDEN', 'n', 'Monitor showing an eye', 'WARDEN CONSOLE door, Warden identity / clearance', 'R 1 1 14 10;L 4 6 6 4;L 6 4 9 4;L 9 4 11 6;L 11 6 9 8;L 9 8 6 8;L 6 8 4 6;F 7 5 2 2;L 7 11 8 11;F 6 12 4 1;F 4 14 8 1'],
    ['sys.language', 'LANGUAGE', 'n', 'Globe with meridians', 'EN / ES language toggle', 'C 8 8 6;L 8 2 8 14;L 2 8 14 8;L 6 3 5 5;L 5 5 5 11;L 5 11 6 13;L 10 3 11 5;L 11 5 11 11;L 11 11 10 13'],
    ['sys.contrast', 'HIGH CONTRAST', 'n', 'Circle half filled', 'HIGH CONTRAST setting', 'D 8 8 6;X 0 0 8 16;C 8 8 6'],
    ['sys.reduce_fx', 'REDUCE FX', 'n', 'Screen with scanlines, struck through', 'REDUCE FX setting (disables animated CRT layers)', 'R 1 2 14 10;L 3 5 12 5;L 3 7 12 7;L 3 9 12 9;L 1 14 14 1'],
    ['sys.clock', 'SESSION CLOCK', 'n', 'Clock face', 'Session clock in system bar / status strip', 'C 8 8 6;L 8 8 8 4;L 8 8 11 8'],

    ['vit.health', 'HEALTH', 'n', 'Heart', 'Health cells gauge label, restore Health', 'W 2 ...###....###...|..#...#..#...#..|.#.....##.....#.|.#............#.|.#............#.|..#..........#..|...#........#...|....#......#....|.....#....#.....|......#..#......|.......##.......'],
    ['vit.wound', 'WOUND', 'w', 'Circle with a jagged slash', 'Wound pips label, wound roll result, remove a Wound', 'C 8 8 6;L 4 12 7 7;L 7 7 9 9;L 9 9 12 4'],
    ['vit.stress', 'STRESS', 'w', 'Jagged spike wave', 'Stress readout, ±STRESS, stress changes in LOG', 'L 1 8 3 8;L 3 8 5 3;L 5 3 7 13;L 7 13 9 5;L 9 5 11 11;L 11 11 12 8;L 12 8 14 8'],
    ['vit.stress_min', 'MIN STRESS', 'w', 'Spike wave above a floor bar', 'Minimum Stress readout', 'L 1 7 3 7;L 3 7 5 3;L 5 3 7 11;L 7 11 9 4;L 9 4 11 9;L 11 9 12 7;L 12 7 14 7;F 1 13 14 2'],
    ['vit.armor', 'ARMOR', 'n', 'Shield', 'Armor AP / DR readout, cover presets', 'W 2 ..############..|..#..........#..|..#..........#..|..#..........#..|..#..........#..|...#........#...|...#........#...|....#......#....|.....#....#.....|......#..#......|.......##.......'],
    ['vit.armor_destroyed', 'ARMOR DESTROYED', 'a', 'Shield split by a crack', 'Armor DESTROYED state', 'W 2 ..############..|..#..........#..|..#..........#..|..#..........#..|..#..........#..|...#........#...|...#........#...|....#......#....|.....#....#.....|......#..#......|.......##.......;L 8 2 6 6;L 6 6 9 8;L 9 8 7 12'],
    ['vit.bleeding', 'BLEEDING', 'a', 'Drop', 'Bleeding indicator (per round), clear bleeding', 'W 1 .......##.......|.......##.......|......#..#......|......#..#......|.....#....#.....|....#......#....|....#......#....|...#........#...|...#........#...|...#........#...|....#......#....|.....#....#.....|......####......'],
    ['vit.condition', 'CONDITION', 'w', 'Luggage tag', 'Condition chips (panic, wound, Warden, other)', 'L 1 8 5 4;L 5 4 14 4;L 14 4 14 12;L 14 12 5 12;L 5 12 1 8;P 5 8'],
    ['vit.unconscious', 'UNCONSCIOUS', 'w', 'Large and small Z', 'Status: unconscious', 'L 2 3 8 3;L 8 3 2 9;L 2 9 8 9;L 10 8 14 8;L 14 8 10 12;L 10 12 14 12'],
    ['vit.dying', 'DYING', 'a', 'Monitor with a weak heartbeat trace', 'Status: dying; death save pending; CHECK VITALS', 'R 1 3 14 10;L 2 9 5 9;L 5 9 6 6;L 6 6 7 11;L 7 11 8 8;L 8 8 13 8'],
    ['vit.dead', 'DEAD', 'o', 'Skull', 'Status: dead; campaign archive', 'W 2 ....########....|...#........#...|..#..........#..|..#..........#..|..#.###..###.#..|..#.###..###.#..|..#..........#..|...#...##...#...|....#......#....|....#.#..#.#....|.....######.....'],
    ['vit.retired', 'RETIRED', 'o', 'Archive box', 'Status: retired; campaign archive', 'R 1 3 14 3;R 2 6 12 8;F 6 9 4 1'],
    ['vit.no_signal', 'NO SIGNAL', 'o', 'Empty signal bars with an X', 'VITALS: NO SIGNAL dead-hardware state (death save hidden)', 'R 1 11 2 3;R 5 8 2 6;R 9 5 2 9;R 13 2 2 12;L 1 1 7 7;L 7 1 1 7'],
    ['vit.high_score', 'HIGH SCORE', 'n', 'Trophy cup', 'High Score on crew file and END SESSION survivors', 'W 2 ..############..|..#..........#..|#.#..........#.#|#.#..........#.#|.##..........##.|..#..........#..|...#........#...|....##....##....|......#..#......|......#..#......|.....######.....|....########....'],

    ['roll.dice', 'ROLL', 'n', 'Die face showing five', 'ROLL button, roll panel, roll feed', 'R 2 2 12 12;F 4 4 2 2;F 10 4 2 2;F 7 7 2 2;F 4 10 2 2;F 10 10 2 2'],
    ['roll.d10', 'D10', 'n', 'Ten-sided die (kite)', 'd10 in Warden dice and damage formulas', 'L 8 1 14 7;L 14 7 8 14;L 8 14 2 7;L 2 7 8 1;L 2 7 8 9;L 8 9 14 7;L 8 9 8 14'],
    ['roll.d20', 'D20', 'n', 'Twenty-sided die (hexagon with triangle)', 'd20 in Warden dice; panic check die', 'L 8 1 14 4;L 14 4 14 11;L 14 11 8 14;L 8 14 2 11;L 2 11 2 4;L 2 4 8 1;L 8 4 12 10;L 12 10 4 10;L 4 10 8 4'],
    ['roll.d100', 'D100', 'n', 'Percent sign', 'd100 / percentile checks and saves', 'C 4 4 2;C 11 11 2;L 12 2 3 13'],
    ['roll.advantage', 'ADVANTAGE [+]', 'n', 'Plus in square brackets', '[+] toggle: roll twice, keep best', 'L 2 2 2 13;L 2 2 4 2;L 2 13 4 13;L 13 2 13 13;L 11 2 13 2;L 11 13 13 13;F 7 4 2 8;F 4 7 8 2'],
    ['roll.disadvantage', 'DISADVANTAGE [-]', 'w', 'Minus in square brackets', '[-] toggle: roll twice, keep worst', 'L 2 2 2 13;L 2 2 4 2;L 2 13 4 13;L 13 2 13 13;L 11 2 13 2;L 11 13 13 13;F 4 7 8 2'],
    ['roll.target', 'TARGET', 'n', 'Crosshair', 'Target number shown before rolling', 'C 8 8 6;C 8 8 2;L 8 0 8 3;L 8 13 8 15;L 0 8 3 8;L 13 8 15 8'],
    ['roll.success', 'SUCCESS', 'n', 'Check mark', 'Outcome: SUCCESS', 'L 2 8 6 12;L 6 12 14 4;L 2 9 6 13;L 6 13 14 5'],
    ['roll.failure', 'FAILURE', 'w', 'X in a box', 'Outcome: FAILURE', 'R 1 1 14 14;L 4 4 11 11;L 11 4 4 11'],
    ['roll.crit_success', 'CRIT SUCCESS', 'n', 'Eight-point star', 'Outcome: CRIT SUCCESS', 'W 1 .......##.......|.......##.......|......#..#......|......#..#......|#######..#######|.#............#.|..#..........#..|...#........#...|...#........#...|..#....##....#..|..#...#..#...#..|.#...#....#...#.|.#..#......#..#.|.###........###.'],
    ['roll.crit_failure', 'CRIT FAILURE', 'a', 'Double down chevron in a box', 'Outcome: CRIT FAILURE', 'R 1 1 14 14;L 4 4 8 8;L 8 8 12 4;L 4 8 8 12;L 8 12 12 8'],
    ['roll.hidden', 'HIDDEN ROLL', 'o', 'Eye struck through', 'Warden HIDDEN roll toggle; hidden rolls in feed (grey)', 'L 1 8 4 5;L 4 5 11 5;L 11 5 14 8;L 14 8 11 11;L 11 11 4 11;L 4 11 1 8;F 7 7 2 2;L 2 14 14 2'],
    ['roll.open', 'OPEN ROLL', 'n', 'Open eye', 'Warden OPEN roll toggle (visible to table)', 'L 1 8 4 5;L 4 5 11 5;L 11 5 14 8;L 14 8 11 11;L 11 11 4 11;L 4 11 1 8;R 6 6 4 4;F 7 7 2 2'],
    ['roll.demand', 'DEMAND ROLL', 'w', 'Die with an exclamation mark', 'Warden DEMAND a roll composer; demand takeover on crew', 'R 1 4 9 9;F 3 6 2 2;F 6 9 2 2;F 13 2 2 7;F 13 11 2 2'],
    ['roll.panic', 'PANIC CHECK', 'a', 'Warning triangle with !', 'PANIC check, panic takeover, prompt queue kind "panic due"', 'L 7 1 1 14;L 8 1 14 14;L 1 14 14 14;F 7 5 2 5;F 7 11 2 2'],
    ['roll.rest', 'REST SAVE', 'n', 'Crescent moon', 'Rest Save action', 'D 7 8 6;E 10 6 5'],

    ['stat.strength', 'STRENGTH', 'n', 'Dumbbell', 'Strength stat', 'F 1 5 2 6;F 3 3 2 10;F 11 3 2 10;F 13 5 2 6;F 5 7 6 2'],
    ['stat.speed', 'SPEED', 'n', 'Double chevron right', 'Speed stat', 'L 2 3 7 8;L 7 8 2 13;L 3 3 8 8;L 8 8 3 13;L 8 3 13 8;L 13 8 8 13;L 9 3 14 8;L 14 8 9 13'],
    ['stat.intellect', 'INTELLECT', 'n', 'Light bulb', 'Intellect stat', 'W 2 .....######.....|....#......#....|...#........#...|...#........#...|...#........#...|....#......#....|.....#....#.....|.....######.....|.....#....#.....|.....######.....|.......##.......'],
    ['stat.combat', 'COMBAT', 'n', 'Crossed blades', 'Combat stat', 'L 2 2 11 11;L 9 13 13 9;L 12 12 14 14;L 13 2 4 11;L 2 9 6 13;L 3 12 1 14'],
    ['save.sanity', 'SANITY SAVE', 'n', 'Head with an inner circle', 'Sanity save', 'C 8 7 6;C 8 7 2;L 6 13 6 15;L 10 13 10 15'],
    ['save.fear', 'FEAR SAVE', 'n', 'Ghost', 'Fear save', 'W 2 .....######.....|....#......#....|...#........#...|...#.##..##.#...|...#.##..##.#...|...#........#...|...#...##...#...|...#...##...#...|...#........#...|...#........#...|...#.#.##.#.#...|...##.#..#.##...'],
    ['save.body', 'BODY SAVE', 'n', 'Virus / pathogen with spikes', 'Body save (disease, poison, hunger)', 'C 8 8 4;L 8 1 8 3;L 8 13 8 15;L 1 8 3 8;L 13 8 15 8;L 3 3 4 4;L 13 3 12 4;L 3 13 4 12;L 12 12 13 13;P 7 7 9 9'],

    ['cls.marine', 'MARINE', 'n', 'Combat helmet with visor', 'Class badge: Marine', 'W 2 .....######.....|...##......##...|..#..........#..|.#............#.|.#............#.|.#.##########.#.|.#.#........#.#.|.#.##########.#.|.#............#.|.##..........##.|..###......###..'],
    ['cls.android', 'ANDROID', 'n', 'Robot head with antenna', 'Class badge: Android', 'R 3 3 10 10;F 7 0 2 3;F 5 6 2 2;F 9 6 2 2;L 5 10 10 10;F 1 6 2 3;F 13 6 2 3'],
    ['cls.scientist', 'SCIENTIST', 'n', 'Lab flask', 'Class badge: Scientist', 'W 2 .....######.....|......#..#......|......#..#......|......#..#......|.....#....#.....|....#......#....|...#........#...|..#..........#..|..#..######..#..|..#..........#..|...##########...'],
    ['cls.teamster', 'TEAMSTER', 'n', 'Wrench', 'Class badge: Teamster', 'L 2 12 9 5;L 3 13 10 6;C 11 4 3;X 11 0 5 4'],

    ['item.pistol', 'PISTOL', 'n', 'Handgun, muzzle right', 'Sidearm weapons in loadout; FIRE', 'R 1 3 14 3;F 1 6 4 7;L 5 8 7 8;L 7 6 7 8'],
    ['item.rifle', 'RIFLE', 'n', 'Long gun with scope, muzzle right', 'Rifles / long guns in loadout', 'F 1 6 14 2;R 5 3 5 3;F 0 6 2 5;F 6 8 2 3;F 9 8 2 4'],
    ['item.knife', 'KNIFE', 'n', 'Blade with guard, diagonal', 'Melee weapons; USE', 'L 6 9 13 2;L 7 10 14 3;L 4 9 7 12;L 2 12 4 14;L 3 11 5 13'],
    ['item.grenade', 'GRENADE', 'a', 'Round grenade with cap', 'Explosives in loadout', 'C 8 9 5;F 7 2 3 2;L 10 2 12 1;L 5 9 11 9'],
    ['item.magazine', 'MAGAZINE', 'n', 'Ammo magazine with a round on top', 'Shots / spare magazines count', 'R 4 2 7 13;L 5 5 9 5;L 5 8 9 8;L 5 11 9 11;F 6 0 3 2'],
    ['item.medkit', 'MEDKIT', 'n', 'Case with a cross', 'Medical items; manual recovery actions', 'R 1 4 14 10;R 5 2 6 2;F 7 6 2 6;F 5 8 6 2'],
    ['item.stim', 'STIM / DRUG', 'n', 'Syringe', 'Drugs and stims in inventory', 'L 2 13 4 11;L 4 10 9 5;L 6 12 11 7;L 4 10 6 12;L 9 5 11 7;L 11 5 13 3;L 12 2 14 4'],
    ['item.flashlight', 'FLASHLIGHT', 'n', 'Torch with light rays', 'Lights / tools in inventory', 'R 1 6 8 4;R 9 4 3 8;L 13 3 15 2;L 13 8 15 8;L 13 12 15 13'],
    ['item.motion_tracker', 'MOTION TRACKER', 'n', 'Screen with range arcs and a blip', 'Motion tracker items; token ping', 'C 8 13 4;C 8 13 8;X 0 0 16 1;X 0 0 1 16;X 15 0 1 16;R 1 1 14 14;F 10 5 2 2;F 7 12 2 2'],
    ['item.armor_vest', 'ARMOR VEST', 'n', 'Plated vest', 'Armor items in loadout', 'W 3 ...###....###...|..#..#....#..#..|.#....####....#.|.#............#.|.#............#.|.#.####..####.#.|.#............#.|.#.####..####.#.|.#............#.|.##############.'],
    ['item.keycard', 'KEYCARD', 'n', 'Card with a chip', 'Keycards / access items in inventory', 'R 1 4 14 9;F 3 6 4 3;L 9 7 12 7;L 9 9 12 9'],
    ['item.crate', 'INVENTORY', 'n', 'Supply crate', 'Inventory list header; generic item fallback', 'R 1 3 14 11;L 1 6 14 6;R 6 8 4 3'],
    ['item.credits', 'CREDITS', 'n', 'Coin marked C', 'Credits readout (e.g. 2.5KCR)', 'C 8 8 6;L 6 5 10 5;L 5 6 5 10;L 6 11 10 11'],
    ['item.trinket', 'TRINKET', 'n', 'Cut gem', 'Trinket slot on crew file', 'L 5 3 10 3;L 10 3 13 6;L 2 6 5 3;L 2 6 13 6;L 2 6 7 12;L 13 6 8 12;L 7 12 8 12;L 6 3 7 6;L 9 3 8 6'],
    ['item.patch', 'PATCH', 'n', 'Stitched cloth patch', 'Patch slot on crew file', 'R 1 3 14 10;P 3 5 5 5 7 5 9 5 11 5 3 10 5 10 7 10 9 10 11 10;F 6 7 4 2'],

    ['map.token_crew', 'TOKEN: CREW', 'n', 'Circle with a person', 'Crew token on the map (kind crew, green)', 'C 8 8 6;F 7 5 2 2;F 6 8 4 3'],
    ['map.token_self', 'TOKEN: YOU', 'n', 'Person token inside corner brackets', 'Your own token, highlighted on NAV', 'C 8 8 4;F 7 7 2 2;L 0 0 3 0;L 0 0 0 3;L 12 0 15 0;L 15 0 15 3;L 0 12 0 15;L 0 15 3 15;L 15 12 15 15;L 12 15 15 15'],
    ['map.token_npc', 'TOKEN: NPC', 'w', 'Diamond', 'NPC token (kind npc, amber)', 'L 7 1 1 7;L 8 1 14 7;L 1 8 7 14;L 14 8 8 14;F 7 7 2 2'],
    ['map.token_monster', 'TOKEN: MONSTER', 'a', 'Triangle with an eye', 'Monster token (kind monster, red); never shown to players while hidden', 'L 7 2 1 14;L 8 2 14 14;L 1 14 14 14;F 7 9 2 2'],
    ['map.token_prop', 'TOKEN: PROP', 'o', 'Nested squares', 'Prop token (kind prop, grey)', 'R 3 3 10 10;R 6 6 4 4'],
    ['map.zone', 'ZONE', 'n', 'Polygon with vertex handles', 'Zone editor: trace, edit points', 'L 2 3 10 1;L 10 1 14 7;L 14 7 9 14;L 9 14 2 11;L 2 11 2 3;F 1 2 2 2;F 9 0 2 2;F 13 6 2 2;F 8 13 2 2;F 1 10 2 2'],
    ['map.reveal', 'REVEAL ZONE', 'n', 'Box half fogged with an arrow out', 'Reveal a zone (single or bulk)', 'R 1 1 14 14;H 2 2 6 12;F 9 7 4 2;L 11 5 13 7;L 11 10 13 8'],
    ['map.hide', 'HIDE ZONE', 'o', 'Box fully fogged', 'Hide a zone (single or bulk)', 'R 1 1 14 14;H 2 2 12 12'],
    ['map.fog', 'FOG OF WAR', 'o', 'Cloud over haze lines', 'Fog of war indicator / legend', 'W 4 ......####......|.....#....#.....|..###......#....|.#..........##..|#.............#.|#.............#.|.##############.;L 1 12 12 12;L 4 14 14 14'],
    ['map.ruler', 'RULER', 'n', 'Ruler with ticks', 'Tap-drag ruler (metres + range band)', 'R 0 5 16 6;L 2 5 2 7;L 4 5 4 6;L 6 5 6 8;L 8 5 8 6;L 10 5 10 7;L 12 5 12 6;L 14 5 14 8'],
    ['map.range', 'RANGE BAND', 'n', 'Concentric rings', 'Range bands (Adjacent / Close / Long / Extreme)', 'C 8 8 7;C 8 8 4;F 8 8 1 1;F 7 7 2 2'],
    ['map.zoom_in', 'ZOOM IN', 'n', 'Magnifier with plus', 'Zoom in (1x-4x)', 'C 6 6 5;L 10 10 14 14;L 11 10 15 14;F 4 6 5 1;F 6 4 1 5'],
    ['map.zoom_out', 'ZOOM OUT', 'n', 'Magnifier with minus', 'Zoom out', 'C 6 6 5;L 10 10 14 14;L 11 10 15 14;F 4 6 5 1'],
    ['map.recenter', 'RECENTER', 'n', 'Square with crosshair ticks', 'Recenter the map', 'R 4 4 8 8;F 7 7 2 2;F 7 0 2 3;F 7 13 2 3;F 0 7 3 2;F 13 7 3 2'],
    ['map.grid', 'GRID', 'n', '3x3 grid', 'Grid scale settings, snap to grid', 'R 1 1 14 14;L 5 1 5 14;L 10 1 10 14;L 1 5 14 5;L 1 10 14 10'],
    ['map.deck', 'DECKPLAN', 'n', 'Three stacked layers', 'Deckplan list / active deck', 'L 1 5 8 2;L 8 2 14 5;L 14 5 8 8;L 8 8 1 5;L 1 8 8 11;L 8 11 14 8;L 1 11 8 14;L 8 14 14 11'],

    ['evt.alarm', 'ALARM', 'a', 'Bell', 'Alarm event preset', 'W 2 .......##.......|.....######.....|....#......#....|...#........#...|...#........#...|...#........#...|...#........#...|..#..........#..|.#............#.|.##############.|......####......'],
    ['evt.hull_breach', 'HULL BREACH', 'a', 'Cracked wall panel', 'Hull breach event preset', 'R 1 1 14 14;L 8 1 6 5;L 6 5 9 8;L 9 8 7 11;L 7 11 9 14;P 11 5 12 4 3 10 4 11'],
    ['evt.decompression', 'DECOMPRESSION', 'a', 'Box with arrows blowing out to corners', 'Decompression event preset', 'R 5 5 6 6;L 1 1 4 4;L 14 1 11 4;L 1 14 4 11;L 14 14 11 11;F 1 1 3 1;F 1 1 1 3;F 12 1 3 1;F 14 1 1 3;F 1 14 3 1;F 1 12 1 3;F 12 14 3 1;F 14 12 1 3'],
    ['evt.power_loss', 'POWER LOSS', 'w', 'Lightning bolt struck through', 'Power loss event preset', 'L 9 1 4 8;L 4 8 11 8;L 11 8 6 14;L 10 1 5 8;L 1 1 14 14'],
    ['evt.distress', 'DISTRESS', 'w', 'Transmitter tower with signal waves', 'Distress signal event preset', 'L 7 6 4 14;L 8 6 11 14;L 5 11 10 11;F 7 4 2 2;P 5 2 4 3 4 4 5 5 10 2 11 3 11 4 10 5;L 2 1 1 2;L 1 2 1 5;L 1 5 2 6;L 13 1 14 2;L 14 2 14 5;L 14 5 13 6'],
    ['evt.airlock', 'AIRLOCK', 'w', 'Hatch wheel in a frame', 'Airlock event preset', 'R 1 1 14 14;C 8 8 4;L 8 5 8 11;L 5 8 11 8'],
    ['evt.takeover', 'TAKEOVER', 'a', 'Screen with !', 'Takeover display mode (full-screen event)', 'R 1 2 14 12;F 7 4 2 5;F 7 10 2 2'],
    ['evt.ticker', 'TICKER', 'w', 'Strip with scrolling text blocks', 'Ticker display mode (non-blocking)', 'R 0 5 16 6;F 2 7 3 2;F 6 7 5 2;F 12 7 2 2'],
    ['evt.broadcast', 'BROADCAST', 'a', 'Megaphone', 'BROADCAST NOW; broadcast to everyone', 'R 1 6 3 4;L 4 6 11 2;L 4 9 11 13;L 11 2 11 13;L 13 6 13 9;L 5 10 6 13'],
    ['evt.countdown', 'COUNTDOWN', 'w', 'Hourglass', 'Countdown timers (self-destruct etc.)', 'L 3 1 12 1;L 3 14 12 14;L 4 2 7 7;L 11 2 8 7;L 7 8 4 13;L 8 8 11 13;F 6 3 4 1;F 7 11 2 2;F 6 13 4 1'],
    ['evt.round', 'ENCOUNTER ROUND', 'a', 'Stopwatch', 'ENCOUNTER toggle, round counter, ADVANCE ROUND', 'C 8 9 5;F 7 1 2 2;L 8 9 8 6;L 8 9 10 9;L 12 3 13 4'],

    ['env.o2', 'OXYGEN', 'n', 'Gas tank with valve', 'O2 % readout', 'R 5 3 6 12;F 6 1 4 2;F 7 0 2 1;R 7 8 2 3'],
    ['env.pressure', 'PRESSURE', 'n', 'Dial gauge with needle', 'Pressure (kPa) readout', 'C 8 9 6;X 3 13 11 3;L 8 9 11 5;F 7 9 2 2'],
    ['env.temperature', 'TEMPERATURE', 'n', 'Thermometer', 'Temperature (°C) readout', 'R 6 1 5 10;C 8 12 3;F 8 5 1 7;D 8 12 1;P 12 3 12 5 12 7'],
    ['env.radiation', 'RADIATION', 'w', 'Radiation trefoil', 'Radiation level readout', 'W 1 .####......####.|..####....####..|...###....###...|....##....##....|.......##.......|.......##.......|................|......####......|.....######.....|.....######.....|....########....'],
    ['env.gravity', 'GRAVITY', 'n', 'Down arrow onto the floor', 'Gravity (g) readout', 'F 7 1 2 9;L 3 6 7 10;L 12 6 8 10;F 1 13 14 2'],
    ['env.atmosphere', 'ATMOSPHERE', 'n', 'Wind lines', 'Atmosphere readout (breathable / thin / toxic / corrosive / vacuum)', 'L 1 5 11 5;L 11 5 13 3;L 13 3 12 2;L 1 9 13 9;L 13 9 14 10;L 14 10 14 11;L 1 13 8 13;L 8 13 9 12'],
    ['env.vacuum', 'VACUUM', 'a', 'Broken empty circle', 'Atmosphere state: vacuum', 'C 8 8 6;X 7 0 2 16;X 0 7 16 2'],
    ['env.toxic', 'TOXIC', 'a', 'Bubbles rising from a pool', 'Atmosphere state: toxic / corrosive', 'C 5 5 2;C 11 3 1;C 9 8 2;F 1 12 14 2;P 3 11 12 11'],
    ['env.power', 'POWER', 'n', 'Lightning bolt', 'Power readout (main / reserve / off)', 'L 9 1 4 8;L 4 8 11 8;L 11 8 6 14;L 10 1 5 8'],
    ['env.lights', 'LIGHTS', 'n', 'Ceiling lamp with rays', 'Lights readout (on / emergency / off)', 'F 7 0 2 3;L 5 3 10 3;L 5 3 2 7;L 10 3 13 7;L 2 7 13 7;L 7 9 7 11;L 8 9 8 11;L 3 9 2 11;L 12 9 13 11'],

    ['saf.xcard', 'X-CARD', 'a', 'Card with an X', 'X-CARD: skip this content (anonymous)', 'R 3 1 10 14;L 5 4 10 11;L 10 4 5 11;L 6 4 10 10;L 9 4 5 10'],
    ['saf.pause', 'PAUSE', 'w', 'Pause bars in a box', 'PAUSE: I need a break (anonymous)', 'R 1 1 14 14;F 5 4 2 8;F 9 4 2 8'],
    ['saf.alert', 'SAFETY ALERT', 'w', 'Lifebuoy ring', 'Pinned safety alert on the Warden dock; SAFETY control. Distinct from red panic', 'C 8 8 6;C 8 8 3;F 7 2 2 3;F 7 11 2 3;F 2 7 3 2;F 11 7 3 2'],
    ['saf.checkin', 'CHECK-IN', 'n', 'Signal light with three lamps', 'CHECK-IN green / amber / red tally', 'R 4 0 8 16;F 6 2 4 3;R 6 6 4 3;R 6 11 4 3'],
    ['saf.lines_veils', 'LINES & VEILS', 'n', 'Panel split: a hard line left, a veil right', 'Lines & veils panel', 'R 1 1 14 14;L 8 1 8 14;F 2 7 5 2;H 9 2 5 12'],
    ['saf.anonymous', 'ANONYMOUS', 'o', 'Solid faceless silhouette', 'Anonymous marker (safety signals, suggestions, replay markers)', 'D 8 5 3;F 4 10 9 5'],
    ['saf.undo', 'UNDO', 'n', 'Curved arrow back', '3 s undo on safety signals; generic undo', 'L 4 5 11 5;L 11 5 13 7;L 13 7 13 9;L 13 9 11 11;L 11 11 5 11;L 6 2 3 5;L 3 5 6 8'],

    ['com.channel', 'CHANNEL', 'n', 'Hash sign', 'Comms channels list', 'L 5 2 4 13;L 11 2 10 13;L 2 5 13 5;L 2 10 13 10'],
    ['com.message', 'MESSAGE', 'n', 'Envelope', 'New message, compose', 'R 1 3 14 10;L 2 4 7 8;L 8 8 13 4'],
    ['com.private', 'PRIVATE LINE', 'w', 'Speech bubble with a padlock', 'Private player-Warden line (amber, prefixed PRIVATE)', 'R 1 1 14 9;L 3 10 3 13;L 4 12 6 10;R 6 5 4 3;P 7 3 8 3 6 4 9 4'],
    ['com.unread', 'UNREAD', 'w', 'Speech bubble with a badge dot', 'Unread counter / F3 badge', 'R 1 4 12 8;L 3 12 3 14;L 4 13 6 11;D 13 3 2'],
    ['com.uplink', 'UPLINK', 'n', 'Four rising signal bars', 'Uplink strength / latency LED', 'F 1 11 2 3;F 5 8 2 6;F 9 5 2 9;F 13 2 2 12'],
    ['com.latency', 'SYNC', 'n', 'Up and down arrows', 'Latency / sync readout', 'L 4 3 4 13;L 1 6 4 3;L 4 3 7 6;L 11 2 11 12;L 8 9 11 12;L 11 12 14 9'],
    ['com.led', 'STATUS LED', 'n', 'Lit LED with bezel', 'Connection LED on crew cards (state colour = status)', 'D 8 8 3;C 8 8 6'],
    ['com.disconnected', 'DISCONNECTED', 'o', 'Unplugged cable ends', 'Disconnected overlay; crew offline', 'F 0 7 3 2;R 3 5 3 6;F 6 6 2 1;F 6 9 2 1;F 13 7 3 2;R 10 5 3 6;P 8 2 9 3 8 13 7 12'],
    ['com.crew_online', 'CREW ONLINE', 'n', 'Two people', 'Crew online n/8, seat list', 'C 5 4 2;L 2 11 2 9;L 3 8 7 8;L 8 9 8 11;C 11 6 2;L 8 14 8 12;L 9 11 13 11;L 14 12 14 14'],

    ['act.confirm', 'CONFIRM', 'n', 'Check in a box', 'CONFIRM (prompts, dialogs, COMMIT)', 'R 1 1 14 14;L 4 8 6 10;L 6 10 11 5;L 4 9 6 11;L 6 11 11 6'],
    ['act.close', 'CLOSE', 'n', 'Thick X', 'Close / dismiss overlay or panel', 'L 3 3 12 12;L 12 3 3 12;L 3 4 11 12;L 12 4 4 12'],
    ['act.adjust', 'ADJUST', 'n', 'Two sliders', 'ADJUST on prompts; tune values', 'L 1 4 14 4;L 1 11 14 11;F 9 2 3 5;F 3 9 3 5'],
    ['act.hold', 'HOLD / STOP', 'w', 'Stop square', 'HOLD on prompts; stop timers', 'R 2 2 12 12;F 5 5 6 6'],
    ['act.add', 'ADD', 'n', 'Plus', 'Add / create (room, character, token, zone)', 'F 7 2 2 12;F 2 7 12 2'],
    ['act.edit', 'EDIT', 'n', 'Pencil', 'EDIT (crew card, sheet fields, zone)', 'L 3 11 10 4;L 5 13 12 6;L 10 4 12 6;L 3 11 2 14;L 2 14 5 13;L 11 3 13 5'],
    ['act.delete', 'DELETE', 'a', 'Trash can', 'DELETE through the in-UI confirm panel', 'L 2 3 13 3;F 6 1 4 2;R 3 4 10 11;L 6 6 6 12;L 9 6 9 12'],
    ['act.lock', 'LOCK', 'w', 'Closed padlock', 'SHEET LOCK, token lock, LOCK ALL CREW', 'R 3 7 10 8;L 5 6 5 3;L 10 6 10 3;L 6 2 9 2;F 7 10 2 2'],
    ['act.unlock', 'UNLOCK', 'n', 'Open padlock', 'Sheet or token unlocked', 'R 3 7 10 8;L 5 6 5 3;L 6 2 9 2;L 10 3 10 4;F 7 10 2 2'],
    ['act.copy', 'COPY', 'n', 'Two overlapping sheets', 'Copy invite link / code', 'R 1 1 9 10;X 5 5 10 10;R 5 5 10 10'],
    ['act.qr', 'QR CODE', 'n', 'QR code', 'Show invite QR code', 'R 1 1 5 5;F 3 3 1 1;R 10 1 5 5;F 12 3 1 1;R 1 10 5 5;F 3 12 1 1;P 8 1 8 3 9 5 8 8 10 8 12 8 14 8 9 10 11 11 13 12 10 13 14 14 8 13 12 14 13 10'],
    ['act.menu', 'MENU', 'n', 'Three bars', 'System bar menu', 'F 2 3 12 2;F 2 7 12 2;F 2 11 12 2'],
    ['act.kick', 'KICK / EXIT', 'a', 'Arrow leaving through a door', 'KICK a seat; leave room', 'L 1 1 8 1;L 1 1 1 14;L 1 14 8 14;L 8 1 8 4;L 8 11 8 14;F 5 7 8 2;L 11 4 14 7;L 11 11 14 8'],
    ['act.rename', 'RENAME', 'n', 'Text cursor (I-beam)', 'RENAME seat / room; text input', 'L 5 2 10 2;L 5 13 10 13;F 7 2 2 12'],
    ['act.export', 'EXPORT', 'n', 'Arrow down into a tray', 'Export log / comms as text; download', 'F 7 1 2 8;L 3 5 7 9;L 12 5 8 9;L 1 11 1 14;L 1 14 14 14;L 14 14 14 11'],
    ['act.upload', 'UPLOAD', 'n', 'Arrow up out of a tray', 'Upload deckplan / audio', 'F 7 3 2 8;L 4 6 7 3;L 8 3 11 6;L 1 10 1 14;L 1 14 14 14;L 14 14 14 10'],
    ['act.increase', 'INCREASE', 'n', 'Up triangle', '+STRESS, +1:00, stepper up', 'W 5 .......##.......|......####......|.....######.....|....########....|...##########...|..############..'],
    ['act.decrease', 'DECREASE', 'n', 'Down triangle', '-STRESS, -1:00, stepper down', 'W 5 ..############..|...##########...|....########....|.....######.....|......####......|.......##.......'],
    ['act.damage', 'APPLY DAMAGE', 'a', 'Impact burst', 'DMG quick action, Apply Damage dialog', 'W 1 .......#........|.#.....#.....#..|..#...###...#...|...#.#####.#....|....#######.....|..###########...|#############...|..###########...|....#######.....|...#.#####.#....|..#...###...#...|.#.....#.....#..|.......#........'],
    ['act.fire', 'FIRE', 'a', 'Bullet with speed lines', 'FIRE (decrements shots)', 'L 4 6 10 6;L 4 9 10 9;L 4 6 4 9;L 10 6 13 7;L 13 8 10 9;L 0 5 2 5;L 0 10 2 10;L 1 7 2 7'],
    ['act.reload', 'RELOAD', 'n', 'Magazine with an up arrow', 'RELOAD (uses a spare magazine)', 'R 2 3 5 11;L 3 6 5 6;L 3 9 5 9;F 11 5 2 9;L 11 5 9 7;L 12 5 14 7'],

    ['aud.volume', 'VOLUME', 'n', 'Speaker with sound waves', 'Per-client volume; AUDIO chip', 'F 1 5 3 6;L 4 5 7 2;L 4 10 7 13;L 7 2 7 13;L 10 5 10 10;L 13 3 13 12;P 12 2 12 13 9 4 9 11'],
    ['aud.mute', 'MUTE', 'o', 'Speaker with an X', 'Mute (per client, never broadcast)', 'F 1 5 3 6;L 4 5 7 2;L 4 10 7 13;L 7 2 7 13;L 9 5 13 9;L 13 5 9 9'],
    ['aud.bed', 'AMBIENT BED', 'n', 'Two beamed notes', 'Looping ambient bed on the soundboard', 'L 5 3 5 12;L 12 1 12 10;L 5 3 12 1;L 5 4 12 2;D 3 12 2;D 10 10 2'],
    ['aud.stinger', 'STINGER', 'n', 'Waveform bars', 'One-shot stinger on the soundboard', 'F 1 7 1 2;F 3 5 1 6;F 5 2 1 12;F 7 6 1 4;F 9 3 1 10;F 11 5 1 6;F 13 7 1 2'],
    ['aud.stop_all', 'STOP ALL', 'a', 'Speaker with a stop square', 'STOP ALL audio', 'F 1 5 3 6;L 4 5 7 2;L 4 10 7 13;L 7 2 7 13;R 9 4 6 7;F 11 6 2 3']
  ];
  const SMAP = { n: 'nominal', w: 'warn', a: 'alert', o: 'offline' };
  const ICONS = D.map(([id, name, st, depicts, use, ops]) => ({ id, cat: id.split('.')[0] === 'save' ? 'stat' : id.split('.')[0], name, state: SMAP[st], depicts, use, ops }));

  function mask(icon) {
    const m = Array.from({ length: 16 }, () => new Array(16).fill(0));
    const set = (x, y, v = 1) => { if (x >= 0 && x < 16 && y >= 0 && y < 16) m[y][x] = v; };
    const line = (x0, y0, x1, y1) => { const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy; for (;;) { set(x0, y0); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } } };
    const circ = (cx, cy, r) => { let x = r, y = 0, err = 1 - r; while (x >= y) { [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]].forEach(([a, b]) => set(cx + a, cy + b)); y++; if (err < 0) err += 2 * y + 1; else { x--; err += 2 * (y - x) + 1; } } };
    const disk = (cx, cy, r, v) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.8) set(cx + x, cy + y, v); };
    icon.ops.split(';').forEach(op => {
      const [k, ...rest] = op.trim().split(' ');
      if (k === 'W') { const y0 = +rest[0]; rest.slice(1).join(' ').split('|').forEach((row, j) => [...row].forEach((c, i) => c === '#' && set(i, y0 + j))); return; }
      const a = rest.map(Number);
      if (k === 'R') { line(a[0], a[1], a[0] + a[2] - 1, a[1]); line(a[0], a[1] + a[3] - 1, a[0] + a[2] - 1, a[1] + a[3] - 1); line(a[0], a[1], a[0], a[1] + a[3] - 1); line(a[0] + a[2] - 1, a[1], a[0] + a[2] - 1, a[1] + a[3] - 1); }
      else if (k === 'F' || k === 'X' || k === 'H') { for (let y = a[1]; y < a[1] + a[3]; y++) for (let x = a[0]; x < a[0] + a[2]; x++) if (k !== 'H' || (x + y) % 2 === 0) set(x, y, k === 'X' ? 0 : 1); }
      else if (k === 'L') line(a[0], a[1], a[2], a[3]);
      else if (k === 'C') circ(a[0], a[1], a[2]);
      else if (k === 'D') disk(a[0], a[1], a[2], 1);
      else if (k === 'E') disk(a[0], a[1], a[2], 0);
      else if (k === 'P') for (let i = 0; i < a.length; i += 2) set(a[i], a[i + 1]);
    });
    return m;
  }
  // Returns 16x16 grid of palette indices (0 = transparent, 1..4 = state ramp c[1..4]).
  function grid(icon, setKey) {
    const m = mask(icon), g = Array.from({ length: 16 }, () => new Array(16).fill(0));
    const M = (x, y) => x >= 0 && x < 16 && y >= 0 && y < 16 && m[y][x] === 1;
    if (setKey === 'phosphor') { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (M(x, y)) g[y][x] = 3; return g; }
    const out = Array.from({ length: 16 }, () => new Array(16).fill(false)), q = [];
    for (let i = 0; i < 16; i++) [[i, 0], [i, 15], [0, i], [15, i]].forEach(([x, y]) => { if (!M(x, y) && !out[y][x]) { out[y][x] = true; q.push([x, y]); } });
    while (q.length) { const [x, y] = q.pop(); [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { const nx = x + dx, ny = y + dy; if (nx >= 0 && nx < 16 && ny >= 0 && ny < 16 && !out[ny][nx] && !M(nx, ny)) { out[ny][nx] = true; q.push([nx, ny]); } }); }
    const inner = (x, y) => x >= 0 && x < 16 && y >= 0 && y < 16 && !M(x, y) && !out[y][x];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (setKey === 'sprite') {
        if (M(x, y)) g[y][x] = (!M(x - 1, y) && !M(x, y - 1)) ? 4 : 3;
        else if (inner(x, y)) g[y][x] = (M(x, y - 1) || M(x - 1, y)) ? 2 : 1;
        else if (M(x - 1, y - 1) || inner(x - 1, y - 1)) g[y][x] = 1;
      } else {
        if (M(x, y)) { const edge = !M(x - 1, y) || !M(x + 1, y) || !M(x, y - 1) || !M(x, y + 1); g[y][x] = edge ? 3 : 0; }
        else if (inner(x, y)) g[y][x] = (x + y) % 3 === 0 ? 2 : 0;
        else if ((x < 2 || x > 13) && (y < 2 || y > 13) && (x === 0 || x === 15 || y === 0 || y === 15)) g[y][x] = 2;
        else if (x % 5 === 0 && y % 5 === 0) g[y][x] = 1;
      }
    }
    return g;
  }
  function svg(icon, setKey, stateKey) {
    const c = STATES[stateKey || 'nominal'].c, g = grid(icon, setKey); let r = '';
    for (let y = 0; y < 16; y++) { let x = 0; while (x < 16) { const v = g[y][x]; if (!v) { x++; continue; } let w = 1; while (x + w < 16 && g[y][x + w] === v) w++; r += `<rect x="${x}" y="${y}" width="${w}" height="1" fill="var(--px-${v}, ${c[v]})"/>`; x += w; } }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" shape-rendering="crispEdges"><title>${icon.id}: ${icon.name}</title>${r}</svg>`;
  }
  function paint(canvas, icon, setKey, stateKey, scale) {
    scale = scale || 1; canvas.width = canvas.height = 16 * scale;
    const ctx = canvas.getContext('2d'), c = STATES[stateKey].c, g = grid(icon, setKey);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (g[y][x]) { ctx.fillStyle = c[g[y][x]]; ctx.fillRect(x * scale, y * scale, scale, scale); }
    return canvas;
  }
  const files = id => ({
    svg: Object.fromEntries(Object.keys(SETS).map(s => [s, `icons/svg/${s}/${id}.svg`])),
    png1x: Object.fromEntries(Object.keys(SETS).map(s => [s, `icons/png/${s}/1x/${id}.png`])),
    png4x: Object.fromEntries(Object.keys(SETS).map(s => [s, `icons/png/${s}/4x/${id}.png`]))
  });
  function manifest() {
    return {
      name: '4TL45-9000 icon library', version: '1.0', grid: '16x16 px, nearest-neighbor, scale by integers only',
      naming: 'category.name (lowercase, snake_case). Category prefix = where it lives in the app.',
      sets: SETS,
      states: Object.fromEntries(Object.entries(STATES).map(([k, v]) => [k, { use: v.use, ramp: { 'px-1': v.c[1], 'px-2': v.c[2], 'px-3': v.c[3], 'px-4': v.c[4] } }])),
      recolor: 'SVGs paint with var(--px-1..4) and fall back to NOMINAL hex. Inline the SVG and set --px-1..4 from a state ramp to recolor. PNGs are exported in NOMINAL; recolor by mapping the nominal hex values to the target ramp.',
      categories: CATS.map(([id, label, where]) => ({ id, label, where })),
      icons: ICONS.map(i => ({ id: i.id, category: i.cat, name: i.name, depicts: i.depicts, use: i.use, default_state: i.state, files: files(i.id) }))
    };
  }
  function markdown() {
    let s = '# 4TL45-9000 icon library\n\n16x16 pixel icons in three sets and four color states. Scale by whole integers only (1x, 2x, 3x, 4x) with nearest-neighbor.\n\n## Sets\n\n';
    Object.entries(SETS).forEach(([k, v]) => { s += `- **${v.code} ${v.label}** (\`${k}\`): ${v.desc}\n`; });
    s += '\n## Color states\n\n';
    Object.entries(STATES).forEach(([k, v]) => { s += `- **${v.label}** (\`${k}\`): ${v.use} Ramp px-1..4: ${v.c.slice(1).join(', ')}\n`; });
    s += '\nColor is never the only signal: pair a state color with its icon and a text label.\n\nFiles: `icons/svg/<set>/<id>.svg` (recolor with CSS vars `--px-1`..`--px-4`), `icons/png/<set>/1x|4x/<id>.png` (NOMINAL).\n';
    CATS.forEach(([cid, label, where]) => {
      s += `\n## ${label} (\`${cid}\`)\n\n${where}.\n\n| ID | Name | Depicts | Use | Default state |\n|---|---|---|---|---|\n`;
      ICONS.filter(i => i.cat === cid).forEach(i => { s += `| \`${i.id}\` | ${i.name} | ${i.depicts} | ${i.use} | ${i.state} |\n`; });
    });
    return s;
  }
  G.ICONLIB = { STATES, SETS, CATS, ICONS, mask, grid, svg, paint, manifest, markdown };
})(typeof window !== 'undefined' ? window : globalThis);
