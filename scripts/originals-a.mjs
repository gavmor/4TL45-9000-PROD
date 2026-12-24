// PRD #91, phase A: the terminal's own panic, wound and death tables and the classes' trauma texts, written for this
// project (no book text: our ideas, words and effects, on the 1e dice), with the book's pages as references.
// `node scripts/originals-a.mjs` writes them into content-packs/generic/pack.json; edit them here, never there.

import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const file = path.join(root, "content-packs/generic/pack.json");

const T = (en, es) => ({ en, es });
const cond = (en, es, notesEn, notesEs) => ({ type: "condition", name: T(en, es), notes: T(notesEn, notesEs) });
const stress = (amount) => ({ type: "stress", amount });
const minStress = (amount) => ({ type: "minStress", amount });
const bleed = (amount) => ({ type: "bleeding", amount });
const stat = (key, amount) => ({ type: "stat", key, amount });
const save = (key, amount) => ({ type: "save", key, amount });
const note = (en, es) => ({ type: "note", text: T(en, es) });
const status = (value) => ({ type: "status", value });
const deathNow = { type: "deathSave", in: null };
/** One row per number, from `first`. */
const rows = (first, list) => list.map(([title, text, effects], i) => ({ from: first + i, to: first + i, title, text, effects }));

// Panic (d20 at or under Stress, so a higher entry means more Stress carried): from a flinch to a body giving up.
const panic = rows(1, [
  [T("FLINCH", "SOBRESALTO"), T("You jerk back from nothing. Nobody saw. Probably.", "Te echas atrás por nada. Nadie lo vio. Seguramente."), [stress(1)]],
  [T("DRY MOUTH", "BOCA SECA"), T("Your voice cracks on the comms.", "Se te quiebra la voz por el comunicador."), [cond("Dry mouth", "Boca seca", "[-] on speech, orders and comms until the scene ends.", "[-] al hablar, dar órdenes o usar el comunicador hasta que acabe la escena.")]],
  [T("TUNNEL VISION", "VISIÓN DE TÚNEL"), T("The edges of the room go dark.", "Los bordes de la sala se oscurecen."), [cond("Tunnel vision", "Visión de túnel", "[-] on noticing anything beside your task, for an hour.", "[-] al notar algo ajeno a tu tarea, durante una hora.")]],
  [T("COUNTING", "CONTAR"), T("You have to count something first: rounds, rivets, breaths.", "Primero tienes que contar algo: balas, remaches, respiraciones."), [cond("Counting", "Contar", "You act last each round until a crewmate talks you out of it.", "Actúas el último cada ronda hasta que alguien de la tripulación te saque de ahí.")]],
  [T("COLD SWEAT", "SUDOR FRÍO"), T("Your gloves are wet inside. Your grip slips.", "Tienes los guantes mojados por dentro. Se te resbala el agarre."), [cond("Cold sweat", "Sudor frío", "[-] on Combat checks until the end of the next fight.", "[-] en las tiradas de Combate hasta el final de la próxima pelea.")]],
  [T("FREEZE", "PARÁLISIS"), T("Your body stops taking orders.", "Tu cuerpo deja de obedecer."), [cond("Frozen", "Paralizado", "You can't act next round.", "No puedes actuar la próxima ronda."), stress(1)]],
  [T("EVERY SOUND", "CADA SONIDO"), T("Every hiss of the vents is something breathing.", "Cada siseo de los conductos es algo que respira."), [cond("On edge", "Al límite", "[-] on Fear saves until you rest.", "[-] en las salvaciones de Miedo hasta que descanses.")]],
  [T("RADIO SILENCE", "SILENCIO DE RADIO"), T("You stop talking. You won't say why.", "Dejas de hablar. No dirás por qué."), [cond("Silent", "En silencio", "You won't speak or use comms until the scene ends.", "No hablarás ni usarás el comunicador hasta que acabe la escena.")]],
  [T("LOST MINUTES", "MINUTOS PERDIDOS"), T("Time skips. You're somewhere else now.", "El tiempo salta. Ahora estás en otro sitio."), [note("The Warden decides where you are and what you did for the last 1d10 minutes.", "El Warden decide dónde estás y qué hiciste los últimos 1d10 minutos."), stress(1)]],
  [T("SCREAM", "GRITO"), T("It comes out of you before you can stop it. Everything hears it.", "Te sale antes de poder evitarlo. Todo lo oye."), [note("Anything nearby now knows where you are.", "Todo lo que esté cerca sabe ahora dónde estás."), stress(1)]],
  [T("THE SHAKES", "TEMBLORES"), T("Your hands won't stop.", "Las manos no te paran."), [cond("Shaking hands", "Manos temblorosas", "[-] on aiming, repairs and fine work until you rest.", "[-] al apuntar, reparar o hacer trabajos finos hasta que descanses."), minStress(1)]],
  [T("BURNED-IN IMAGE", "IMAGEN GRABADA"), T("What you saw is printed on the inside of your eyelids.", "Lo que viste se te quedó impreso dentro de los párpados."), [cond("Burned-in image", "Imagen grabada", "[-] on Sanity saves until your next rest.", "[-] en las salvaciones de Cordura hasta tu próximo descanso."), stress(1)]],
  [T("RUN", "CORRE"), T("Away from it, away from them, anywhere.", "Lejos de eso, lejos de ellos, a donde sea."), [cond("Fleeing", "Huyendo", "You spend your next actions getting as far away as you can.", "Dedicas tus próximas acciones a alejarte todo lo posible.")]],
  [T("SELF-DOUBT", "DUDA"), T("You stop trusting your own eyes.", "Dejas de fiarte de tus propios ojos."), [save("sanity", -5), minStress(1)]],
  [T("LASHING OUT", "ARREBATO"), T("Something has to break. Whatever is closest.", "Algo tiene que romperse. Lo que esté más cerca."), [cond("Lashing out", "Arrebato", "Next round you attack the nearest thing, friend or not, unless you pass a Sanity save.", "La próxima ronda atacas a lo más cercano, sea amigo o no, salvo que superes una salvación de Cordura.")]],
  [T("SHUTDOWN", "APAGÓN"), T("You sit down where you are and stop answering.", "Te sientas donde estás y dejas de responder."), [cond("Shut down", "Apagado", "Unresponsive for 1d10 rounds. A crewmate can drag you.", "Sin respuesta durante 1d10 rondas. Alguien de la tripulación puede arrastrarte.")]],
  [T("FIXATION", "FIJACIÓN"), T("The answer is back there. You have to go back.", "La respuesta está allí atrás. Tienes que volver."), [cond("Fixated", "Fijación", "You want to return to what frightened you and won't leave without it.", "Quieres volver a lo que te asustó y no te irás sin ello."), minStress(1)]],
  [T("COLLAPSE", "DESPLOME"), T("Your legs give out and the deck rushes up.", "Las piernas ceden y el suelo te sale al encuentro."), [status("unconscious"), note("Out for 1d10 minutes.", "Inconsciente durante 1d10 minutos.")]],
  [T("UNMOORED", "A LA DERIVA"), T("The ship is talking to you. It has been for a while.", "La nave te habla. Lleva un rato haciéndolo."), [save("sanity", "-1d10"), cond("Unmoored", "A la deriva", "The Warden feeds you false details, and you can't tell which.", "El Warden te da detalles falsos, y no sabes cuáles.")]],
  [T("NEURAL OVERLOAD", "SOBRECARGA NEURAL"), T("Something in your head gives way under the weight.", "Algo en tu cabeza cede bajo el peso."), [deathNow]],
]);

// Wounds (d10, 0 to 9, a column per kind of harm): from a scratch to the end.
const wounds = {
  blunt: rows(0, [
    [T("WINDED", "SIN AIRE"), T("The air leaves you in one hard shove.", "El aire se te va de un solo empujón."), [cond("Winded", "Sin aire", "[-] on your next action.", "[-] en tu próxima acción.")]],
    [T("RINGING EARS", "PITIDO"), T("A high whine drowns out the comms.", "Un pitido agudo tapa el comunicador."), [cond("Ringing ears", "Pitido", "[-] on anything that needs hearing until the scene ends.", "[-] en todo lo que dependa del oído hasta que acabe la escena.")]],
    [T("KNOCKED FLAT", "DERRIBADO"), T("You hit the deck hard and slide.", "Golpeas el suelo y resbalas."), [cond("Prone", "En el suelo", "Your next action is getting up.", "Tu próxima acción es levantarte.")]],
    [T("CRACKED RIBS", "COSTILLAS ROTAS"), T("Every breath is a knife.", "Cada respiración es un cuchillo."), [cond("Cracked ribs", "Costillas rotas", "[-] on Strength checks until treated.", "[-] en las tiradas de Fuerza hasta recibir tratamiento.")]],
    [T("DISLOCATED SHOULDER", "HOMBRO DISLOCADO"), T("Your arm hangs wrong.", "El brazo te cuelga mal."), [cond("Dislocated shoulder", "Hombro dislocado", "One arm is useless until someone sets it: a round and a successful check.", "Un brazo inútil hasta que alguien lo encaje: una ronda y una tirada superada.")]],
    [T("CONCUSSED", "CONMOCIONADO"), T("The lights smear. Words come out in the wrong order.", "Las luces se emborronan. Las palabras salen desordenadas."), [cond("Concussed", "Conmocionado", "[-] on Intellect checks until you rest.", "[-] en las tiradas de Intelecto hasta que descanses."), stress(1)]],
    [T("BROKEN LEG", "PIERNA ROTA"), T("You hear it before you feel it.", "Lo oyes antes de sentirlo."), [cond("Broken leg", "Pierna rota", "You can't run, and you move at half speed until it's set and splinted.", "No puedes correr y te mueves a media velocidad hasta que la encajen y entablillen.")]],
    [T("CRUSHED HAND", "MANO APLASTADA"), T("Fingers bend where fingers don't bend.", "Los dedos se doblan donde no se doblan."), [stat("combat", -5), cond("Crushed hand", "Mano aplastada", "That hand can't grip until surgery.", "Esa mano no puede agarrar hasta que la operen.")]],
    [T("SKULL FRACTURE", "FRACTURA DE CRÁNEO"), T("Something warm runs from your ear.", "Algo tibio te corre por la oreja."), [status("unconscious"), stat("intellect", "-1d10")]],
    [T("INTERNAL BLEEDING", "HEMORRAGIA INTERNA"), T("No blood outside. That's the problem.", "No hay sangre por fuera. Ese es el problema."), [deathNow]],
  ]),
  bleeding: rows(0, [
    [T("SHALLOW CUT", "CORTE SUPERFICIAL"), T("It stings more than it bleeds.", "Escuece más de lo que sangra."), [note("Patch it when you can.", "Tápalo cuando puedas.")]],
    [T("GASHED PALM", "PALMA ABIERTA"), T("Your grip goes slick and red.", "El agarre se te vuelve resbaladizo y rojo."), [cond("Slick grip", "Agarre resbaladizo", "[-] on Combat checks until bandaged.", "[-] en las tiradas de Combate hasta vendarlo.")]],
    [T("SCALP WOUND", "HERIDA EN LA CABEZA"), T("Head wounds bleed like the end of the world.", "Las heridas en la cabeza sangran como si fuera el fin del mundo."), [cond("Blood in your eyes", "Sangre en los ojos", "[-] on anything that needs sight until it's wiped and wrapped.", "[-] en todo lo que dependa de la vista hasta limpiarla y vendarla.")]],
    [T("DEEP SLASH", "TAJO PROFUNDO"), T("It opens like a mouth.", "Se abre como una boca."), [bleed(1)]],
    [T("SEVERED TENDON", "TENDÓN CORTADO"), T("Your fingers stop answering.", "Los dedos dejan de responder."), [cond("Severed tendon", "Tendón cortado", "One hand is useless until surgery.", "Una mano inútil hasta que la operen.")]],
    [T("PUNCTURED THIGH", "MUSLO PERFORADO"), T("Dark, steady, warm.", "Oscura, constante, tibia."), [bleed(2)]],
    [T("LOST FINGERS", "DEDOS PERDIDOS"), T("You count. You come up short.", "Cuentas. No te salen las cuentas."), [stat("combat", -5), cond("Missing fingers", "Dedos perdidos", "Permanent.", "Permanente.")]],
    [T("OPEN BELLY", "VIENTRE ABIERTO"), T("Hold it closed. Don't look down.", "Mantenlo cerrado. No mires abajo."), [bleed(3), cond("Open wound", "Herida abierta", "[-] on everything physical until sutured.", "[-] en todo lo físico hasta que te suturen.")]],
    [T("ARTERIAL SPRAY", "CHORRO ARTERIAL"), T("It pulses with your heartbeat, all over the wall.", "Late con tu corazón, por toda la pared."), [bleed(4)]],
    [T("RUN DRY", "DESANGRADO"), T("The cold climbs up your arms.", "El frío te sube por los brazos."), [deathNow]],
  ]),
  gunshot: rows(0, [
    [T("GRAZE", "ROCE"), T("It burns a line across your skin and keeps going.", "Te quema una línea en la piel y sigue de largo."), [stress(1)]],
    [T("SPALL", "ESQUIRLAS"), T("The round shatters something beside you, and you catch the pieces.", "La bala revienta algo a tu lado, y te llevas los trozos."), [bleed(1)]],
    [T("ARM HIT", "DISPARO EN EL BRAZO"), T("The arm goes numb, then loud.", "El brazo se adormece, y luego grita."), [cond("Arm wound", "Herida en el brazo", "[-] on two-handed actions until treated.", "[-] en acciones a dos manos hasta recibir tratamiento.")]],
    [T("SHOULDER HIT", "DISPARO EN EL HOMBRO"), T("It spins you round.", "Te hace girar en redondo."), [cond("Shoulder wound", "Herida en el hombro", "[-] on Combat checks until treated.", "[-] en las tiradas de Combate hasta recibir tratamiento."), bleed(1)]],
    [T("GUT SHOT", "DISPARO EN EL VIENTRE"), T("You fold over it.", "Te doblas sobre él."), [bleed(2), stress(1)]],
    [T("SHATTERED KNEE", "RODILLA DESTROZADA"), T("The leg stops being a leg.", "La pierna deja de ser una pierna."), [cond("Shattered knee", "Rodilla destrozada", "You crawl until it's braced; it takes surgery to walk normally again.", "Te arrastras hasta que la sujeten; hace falta cirugía para volver a caminar bien.")]],
    [T("COLLAPSED LUNG", "PULMÓN COLAPSADO"), T("You breathe, and nothing arrives.", "Respiras, y no llega nada."), [cond("Collapsed lung", "Pulmón colapsado", "[-] on everything until a medic relieves it, within the hour.", "[-] en todo hasta que un médico lo alivie, antes de una hora.")]],
    [T("SPINE HIT", "DISPARO EN LA COLUMNA"), T("Your legs go quiet.", "Las piernas se quedan en silencio."), [stat("speed", "-1d10"), cond("Spinal injury", "Lesión medular", "Your legs don't move until you're treated in a medbay.", "Las piernas no se mueven hasta que te traten en una enfermería.")]],
    [T("CHEST HIT", "DISPARO EN EL PECHO"), T("A hole where something important used to be.", "Un agujero donde había algo importante."), [bleed(3), stress(2)]],
    [T("HEADSHOT", "DISPARO EN LA CABEZA"), T("A round finds your skull. Whether it finds what's inside is up to the dice.", "Una bala encuentra tu cráneo. Si encuentra lo de dentro lo deciden los dados."), [deathNow]],
  ]),
  fire: rows(0, [
    [T("SINGED", "CHAMUSCADO"), T("The smell of burnt hair. Yours.", "Olor a pelo quemado. El tuyo."), [stress(1)]],
    [T("FLASH-BLIND", "DESLUMBRADO"), T("White, everywhere.", "Blanco, por todas partes."), [cond("Flash-blind", "Deslumbrado", "[-] on anything that needs sight for 1d10 rounds.", "[-] en todo lo que dependa de la vista durante 1d10 rondas.")]],
    [T("BLAST-DAZED", "ATURDIDO"), T("The shockwave rattles your teeth and your thoughts.", "La onda expansiva te sacude los dientes y las ideas."), [cond("Dazed", "Aturdido", "[-] on your next two actions.", "[-] en tus dos próximas acciones.")]],
    [T("BLISTERED HANDS", "MANOS AMPOLLADAS"), T("You grabbed something you shouldn't have.", "Agarraste algo que no debías."), [cond("Blistered hands", "Manos ampolladas", "[-] on fine work and Combat checks until bandaged.", "[-] en trabajos finos y tiradas de Combate hasta vendarlas.")]],
    [T("ALIGHT", "EN LLAMAS"), T("You're on fire. Drop. Roll. Scream.", "Estás ardiendo. Al suelo. Rueda. Grita."), [note("1 damage each round until someone puts you out or you spend a round rolling.", "1 de daño cada ronda hasta que alguien te apague o pases una ronda rodando.")]],
    [T("SHRAPNEL", "METRALLA"), T("The blast throws metal into you.", "La explosión te clava metal."), [bleed(2)]],
    [T("BURNS", "QUEMADURAS"), T("Skin weeps and peels across your back.", "La piel supura y se te despega por la espalda."), [{ type: "maxHealth", amount: -2 }, cond("Burns", "Quemaduras", "[-] on Body saves until treated.", "[-] en las salvaciones de Cuerpo hasta recibir tratamiento.")]],
    [T("MELTED VISOR", "VISOR FUNDIDO"), T("Your helmet's visor ran into your face.", "El visor del casco se te fundió en la cara."), [cond("Scarred face", "Cara marcada", "Permanent.", "Permanente."), stress(2)]],
    [T("CHARRED LIMB", "MIEMBRO CALCINADO"), T("It's still attached, but it isn't yours anymore.", "Sigue unido, pero ya no es tuyo."), [stat("strength", "-1d10"), cond("Charred limb", "Miembro calcinado", "Useless until amputated or rebuilt.", "Inútil hasta amputarlo o reconstruirlo.")]],
    [T("IMMOLATED", "CALCINADO"), T("The fire gets inside your suit.", "El fuego se mete dentro del traje."), [deathNow]],
  ]),
  gore: rows(0, [
    [T("SPATTERED", "SALPICADO"), T("Most of the blood isn't yours.", "La mayor parte de la sangre no es tuya."), [stress(1)]],
    [T("TORN EAR", "OREJA ARRANCADA"), T("Part of it is somewhere on the floor.", "Un trozo está en algún sitio del suelo."), [cond("Torn ear", "Oreja arrancada", "Permanent. [-] on anything that needs hearing.", "Permanente. [-] en todo lo que dependa del oído.")]],
    [T("RAKED", "ARAÑADO"), T("Four parallel lines across your chest.", "Cuatro líneas paralelas en el pecho."), [bleed(1)]],
    [T("BITTEN", "MORDIDO"), T("Something tasted you.", "Algo te ha probado."), [bleed(1), stress(1)]],
    [T("SHREDDED CALF", "PANTORRILLA DESGARRADA"), T("Muscle hangs in ribbons.", "El músculo cuelga en tiras."), [bleed(1), cond("Shredded calf", "Pantorrilla desgarrada", "You move at half speed until surgery.", "Te mueves a media velocidad hasta que te operen.")]],
    [T("IMPALED", "EMPALADO"), T("It's still in you. Don't pull it out.", "Sigue dentro. No lo saques."), [cond("Impaled", "Empalado", "Pulling it out gives Bleeding 3; leaving it in gives [-] on everything physical.", "Sacarlo da Hemorragia 3; dejarlo da [-] en todo lo físico.")]],
    [T("CAVED CHEST", "PECHO HUNDIDO"), T("You hear your own bones.", "Oyes tus propios huesos."), [stat("strength", "-1d10"), stress(2)]],
    [T("HAND TAKEN", "MANO CERCENADA"), T("Clean, at the wrist.", "Limpio, por la muñeca."), [bleed(2), cond("Missing hand", "Mano perdida", "Permanent.", "Permanente.")]],
    [T("OPENED UP", "ABIERTO EN CANAL"), T("You're holding parts of yourself in.", "Estás sujetando partes de ti dentro."), [bleed(4)]],
    [T("UNMADE", "DESHECHO"), T("There isn't enough of you left to save.", "No queda lo bastante de ti como para salvarte."), [status("dead")]],
  ]),
};

// Death (the hidden d10's outcome once vitals are checked): 0, 1–2, 3–4, 5–9.
const death = [
  { from: 0, to: 0, title: T("LAZARUS", "LÁZARO"), text: T("Your heart restarts on its own. You wake gasping, alive against every reading.", "El corazón vuelve a latir solo. Despiertas jadeando, vivo contra todo pronóstico."), effects: [status("unconscious"), { type: "maxHealth", amount: "-1d10" }] },
  { from: 1, to: 2, title: T("STABLE, BARELY", "ESTABLE, POR POCO"), text: T("Someone gets you breathing. You won't walk for a long time.", "Alguien consigue que respires. Tardarás mucho en volver a caminar."), effects: [status("unconscious"), cond("Long recovery", "Larga recuperación", "Out of action until you reach real medical care.", "Fuera de combate hasta llegar a una atención médica de verdad.")] },
  { from: 3, to: 4, title: T("SOMETHING STAYED BEHIND", "ALGO SE QUEDÓ ATRÁS"), text: T("You live. Part of you didn't make it back.", "Sobrevives. Una parte de ti no volvió."), effects: [status("unconscious"), stat("intellect", "-1d10"), save("body", "-1d10")] },
  { from: 5, to: 9, title: T("FLATLINE", "LÍNEA PLANA"), text: T("The vitals go flat and stay flat.", "Las constantes se aplanan y no vuelven."), effects: [status("dead")] },
];

// The classes' trauma responses, as flavour only: the terminal applies each class's rule itself, when it happens, and
// never spells the rule out (Andrés, 2026-12-24: the mechanics assist the table, they aren't taught or shared).
const trauma = {
  marine: T("COMBAT STRESS. Soldiers aren't supposed to break. When one does, everyone notices.", "ESTRÉS DE COMBATE. Los soldados no deberían quebrarse. Cuando uno lo hace, todos lo notan."),
  android: T("UNCANNY. Too still, too precise. People feel it before they can name it.", "INQUIETANTE. Demasiado quieto, demasiado preciso. La gente lo siente antes de poder nombrarlo."),
  scientist: T("BROKEN COMPOSURE. When the one with the answers loses it, the room loses it too.", "COMPOSTURA ROTA. Cuando quien tiene las respuestas se derrumba, la sala se derrumba con él."),
  teamster: T("SEEN WORSE. Long hauls in the dark taught you to keep working while your hands shake.", "HE VISTO COSAS PEORES. Los largos viajes a oscuras te enseñaron a seguir trabajando aunque te tiemblen las manos."),
};

const pack = JSON.parse(readFileSync(file, "utf8"));
pack.name = "4TL45-9000 originals";
pack.tables = { ...pack.tables, panic, wounds, death };
for (const c of pack.classes) if (trauma[c.trauma.key]) c.trauma = { key: c.trauma.key, text: trauma[c.trauma.key] };
// The book a Warden who owns it reads instead (THE BOOK), by page: Player's Survival Guide v1.2, the free PDF.
pack.book = { title: "Player's Survival Guide v1.2", pages: { panic: "21", wounds: "29", death: "29", trauma: "4–5", loadouts: "7", trinkets: "8", patches: "9" } };
writeFileSync(file, `${JSON.stringify(pack, null, 2)}\n`);
execFileSync(process.execPath, [path.join(root, "node_modules/prettier/bin/prettier.cjs"), "--write", file], { stdio: "inherit" });
console.log(`phase A: ${panic.length} panic, ${Object.values(wounds).flat().length} wounds, ${death.length} death, ${Object.keys(trauma).length} trauma`);
