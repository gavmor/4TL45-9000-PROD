# 4TL45-9000 · Guía rápida: ponerlo en marcha en tu PC

*"LOS SISTEMAS DE TU NAVE ESTÁN EN LÍNEA. INTENTA NO MORIR."*

Necesitas **un PC** para el Warden (Windows, macOS o Linux). Los jugadores solo necesitan el navegador de su teléfono,
conectados a la **misma Wi-Fi** que ese PC: nada que instalar, ninguna cuenta. Hay dos formas de hacerlo; si dudas,
elige la primera.

La app sale en español si tu navegador está en español; si no, cámbiala en el selector **Idioma** (*Language*).

## Opción 1: con Docker (la más fácil)

Docker ejecuta la terminal como un paquete ya hecho: nada que compilar, y actualizar es un solo comando.

1. **Instala Docker.** En Windows o macOS, instala [Docker Desktop](https://www.docker.com/products/docker-desktop/) y
   ábrelo; espera a que diga *Engine running*. (En Windows quizá pida instalar WSL 2 y reiniciar: acepta.) En Linux,
   instala [Docker Engine](https://docs.docker.com/engine/install/) con su complemento Compose.
2. **Crea una carpeta** para la terminal, por ejemplo `4tl45` en tus Documentos, y guarda en ella estos archivos. Usa
   *Guardar enlace como…* del navegador y deja cada nombre tal cual (cuidado con un `.txt` añadido al final):
   - [`docker-compose.release.yml`](https://raw.githubusercontent.com/Gixar/4TL45-9000-PROD/main/docker-compose.release.yml), la receta;
   - [`up.ps1`](https://raw.githubusercontent.com/Gixar/4TL45-9000-PROD/main/scripts/up.ps1) en Windows, o
     [`up.sh`](https://raw.githubusercontent.com/Gixar/4TL45-9000-PROD/main/scripts/up.sh) en macOS o Linux: un
     arrancador que pone la dirección de red de tu PC en el código QR de la invitación, para que los teléfonos puedan
     escanearlo.
3. **Abre una terminal en esa carpeta.** En Windows, abre la carpeta en el Explorador de archivos, haz clic en la barra
   de direcciones, escribe `powershell` y pulsa Intro. En macOS, haz clic derecho sobre la carpeta en el Finder y elige
   *Nuevo terminal en la carpeta* (o abre Terminal, escribe `cd ` y arrastra la carpeta a la ventana).
4. **Arráncala.** La primera vez descarga la terminal, lo que tarda uno o dos minutos:
   ```bash
   powershell -ExecutionPolicy Bypass -File up.ps1 -f docker-compose.release.yml     # Windows
   sh up.sh -f docker-compose.release.yml                                            # macOS, Linux
   ```
   Responde *Phones join at http://192.168.1.20:8080* (con tu propia dirección). Sigue funcionando aunque cierres la
   terminal, y vuelve sola cuando arranca Docker Desktop; si la dirección de tu PC ha cambiado desde entonces (otra
   Wi-Fi, un reinicio del router), repite este paso. En Linux, si Docker se niega por falta de permisos, pon `sudo`
   delante del comando `sh`.
5. **Abre la consola** en [http://localhost:8080](http://localhost:8080) en ese PC y haz clic en **CONSOLA DEL WARDEN**.
   No hace falta cuenta: tus salas se guardan en este navegador (iniciar sesión las conserva entre dispositivos; mira
   más abajo). Crea una **NUEVA SALA** y pulsa **ENTRAR**.
6. **Invita a la tripulación.** **INVITACIÓN** (o la tecla Q) muestra el código QR de la sala y su código de seis
   caracteres. Los jugadores escanean el QR, o abren la dirección que mostró el arrancador y escriben el código.

**Si un teléfono no consigue abrirla:** comprueba que está en la misma Wi-Fi (no en una red de invitados) y deja pasar
la terminal por el cortafuegos del PC: cuando Windows pregunte si *Docker Desktop Backend* puede usar redes privadas,
haz clic en **Permitir**.

**El día a día**, desde una terminal en la misma carpeta:

| Para | Ejecuta |
|---|---|
| Pararla (tus salas se quedan) | `docker compose -f docker-compose.release.yml down` |
| Arrancarla otra vez | el paso 4 otra vez (lee la dirección actual de tu PC cada vez) |
| Actualizar a la última versión | `docker compose -f docker-compose.release.yml pull`, y luego el paso 4 |
| Ver los mensajes del servidor | `docker compose -f docker-compose.release.yml logs terminal` |
| Quitarla **con todas las salas** | `docker compose -f docker-compose.release.yml down -v` |

La página *Containers* de Docker Desktop también tiene botones para arrancarla y pararla. Sin el arrancador,
`docker compose -f docker-compose.release.yml up -d` funciona igual, pero el código QR lleva entonces el nombre de tu PC
en vez de su dirección, y algunos teléfonos no lo abren.

## Opción 2: sin Docker (Node.js)

La terminal se construye a partir de su código en tu PC. Unos pasos más, pero sin Docker, y el código QR de la
invitación conoce tu dirección por sí solo.

1. **Instala [Node.js](https://nodejs.org/) versión 24 o posterior** (el instalador *LTS*). En una terminal,
   `node --version` debe mostrar `v24` o superior.
2. **Instala pnpm**, la herramienta que descarga las piezas de la terminal: `npm install -g pnpm` (en macOS o Linux, si
   dice *permission denied*, `sudo npm install -g pnpm`).
3. **Consigue el código:** en la página del [repositorio](https://github.com/Gixar/4TL45-9000-PROD), haz clic en el
   botón verde **Code** → **Download ZIP** y descomprímelo donde quieras (o clónalo con `git clone`).
4. **Abre una terminal en la carpeta descomprimida** (la que contiene `package.json`), como en el paso 3 de la Opción 1.
5. **Constrúyela y arráncala.** Los dos primeros comandos tardan unos minutos, solo una vez:
   ```bash
   pnpm install
   pnpm build
   pnpm start          # http://localhost:8080
   ```
6. **Abre la consola e invita a la tripulación** como en los pasos 5 y 6 de la Opción 1. Si el cortafuegos pregunta por
   *Node.js*, permítelo en redes privadas.

Funciona mientras esa ventana de terminal siga abierta: **Ctrl+C** la para y `pnpm start` la vuelve a arrancar (no hace
falta construirla de nuevo). Tus salas viven en la carpeta `data` que hay dentro. Para actualizar, consigue el código
nuevo, copia en él tu carpeta `data` antigua y ejecuta otra vez los tres comandos.

## Iniciar sesión (opcional)

Sin cuenta, las salas viven en un solo navegador. Para conservarlas entre dispositivos, inicia sesión desde la página de
inicio con tu correo: el servidor envía un enlace de un solo uso. Una terminal en tu propio PC no tiene servicio de
correo, así que escribe ese enlace en sus mensajes: el comando `logs terminal` de Docker de más arriba, o la ventana
donde corre `pnpm start`. Abre el enlace en el mismo navegador. Para enviar correos de verdad, y para todo lo demás que
necesita una instancia pública (HTTPS, copias de seguridad, un dominio), mira
[`SELF-HOSTING.md`](SELF-HOSTING.md) (en inglés).

---

¿Algo no funciona, o se te ocurre una mejora? [Abre una incidencia](https://github.com/Gixar/4TL45-9000-PROD/issues) y
cuéntamelo. Cada aviso ayuda a que la próxima tripulación sobreviva.
