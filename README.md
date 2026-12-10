# Mambo Bot

Bot de WhatsApp en **TypeScript** (Baileys + MongoDB). Misma base de datos y mismos datos que MaxiProyec, con una estructura mucho más corta.

## Arrancar

```bash
cp .env.example .env     # opcional: pon NUMERO_BOT la primera vez
npm install
npm start                # ejecuta TypeScript directo (tsx), sin compilar
```

- Copia tu carpeta `auth_info` del bot viejo aquí y **no hay que vincular de nuevo**.
- Una sola copia del bot por sesión (Termux y Render a la vez = "sesión reemplazada").
- `npm run dev` recarga los comandos al guardar. `npm run typecheck` revisa los tipos.

## Render

1. Sube la carpeta a GitHub → Render → **New + → Blueprint** → elige el repo (usa `render.yaml`).
2. Pon `NUMERO_BOT` en las variables. Abre la URL del servicio: ahí aparece el código de vinculación.
3. La sesión se guarda en Mongo (el disco de Render se borra en cada deploy) y el bot se hace ping a sí mismo para que el plan gratis no se duerma.

## Estructura

```
index.ts            arranque
core/               config, database (Mongo), auth, connection, handler, loader,
                    identity (LID→número), groups, profile, utils, style, server, types
src/<categoría>/    un archivo = un comando o varios relacionados (la carpeta es la categoría del menú)
src/subbots/        .code y todo el motor de subbots (code.ts) + .tagsubs (tagsubs.ts)
assets/             imágenes y video del menú
```

Sin carpetas `lib`: el código que comparten varios comandos vive dentro del comando "dueño" y los demás lo importan
(ej. `src/economia/fiados.ts` tiene la lógica y los 5 comandos de fiados juntos: el archivo exporta un arreglo `[fiado, aceptarfiado, ...]`).
Los datos largos van en el mismo archivo del comando (ej. los países dentro de `bombardear.ts`).

## Crear un comando

`src/economia/hola.ts`, y el menú se actualiza solo:

```ts
import type { Plugin } from '../../core/types.js'

export default {
  name: 'hola',
  aliases: ['hi'],
  description: 'Saluda',
  usage: '[@usuario]',            // lo muestra el menú
  // group / private / admin / botAdmin / owner: true  (opcionales)
  async run({ reply, account, save, sender, args, text, msg, sock, from }) {
    account.wallet += 100         // tu cuenta, la misma de siempre
    save()                        // se guarda en lote en Mongo
    await reply('Hola 👋')
  }
} satisfies Plugin
```

Ganchos opcionales en el mismo objeto: `before(ctx)` (cada mensaje, `true` corta), `start(sock)` (al conectar; debe ser idempotente) y `hooks.beforeCommand/afterCommand` (alrededor de cada comando).

## Datos (colecciones de siempre)

`accounts`, `config`, `warns`, `grupos_config`, `baneos`, `alias_lid`, `fiados`, `karma`, `auth_principal` (sesión), `respaldos` (nueva, solo con `.respaldo`), `subbots` y `subbots_keys` (sesiones de los subbots, las mismas de Maxi: los que ya estaban vinculados siguen funcionando sin volver a vincular).

## Subbots (`.code`)

Cualquier número puede volverse un bot más: `.code <número>` genera un código de vinculación (sin QR) y, al pegarlo en *Dispositivos vinculados → Vincular con el número de teléfono*, ese número queda conectado con los mismos comandos y datos que el bot principal.

| Comando | Quién | Qué hace |
| --- | --- | --- |
| `.code` (`.subbot`) | todos | Genera el código (vence en 2 min, espera de 30 s entre intentos) y manda botón de copiar |
| `.stopsub` (`.delsub`) | dueño del subbot / owner | Elimina el subbot y cierra su sesión |
| `.subs` (`.subbots`) | owner | Lista los subbots, su estado y la memoria que usa el bot |
| `.permitircode` · `.quitarcode` · `.listacode` | owner | Da/quita permiso para usar `.code` (solo importa con `CODE_SOLO_PERMITIDOS=1`) |
| `.tagsubs <mensaje>` | owner | Cada subbot menciona a todos en sus grupos (`-v` lista las menciones, `estado`, `stop`) |

Cómo funciona (todo en `src/subbots/code.ts`, sin archivos nuevos en `core/`):

- **Arranque**: el plugin enciende los subbots guardados con `start(sock)` cuando conecta el principal (de uno en uno, con pausa, y sin pasar el tope de RAM). Con `HOT_RELOAD` el estado vive en `globalThis`, así que recargar comandos no los desconecta.
- **Sesiones** en Mongo (`subbots`, `subbots_keys`) con las claves guardadas en lote y en orden. Al apagar o reiniciar se vacían solas (`flushHooks` de `core/GachaBase.ts`).
- **Prioridad del principal**: si el principal y un subbot están en el mismo grupo, responde solo uno (el principal va primero; el subbot espera `ESPERA_SUB_GRUPO_MS` y cede si el principal ya recibió el mensaje). Se aprovecha la consulta de grupos que `core/connection.ts` ya hace, sin pedirla dos veces.
- **Reconexión que no se rinde** (espera creciente), reparación automática de sesión dañada sin desvincular, salto del atraso viejo al reconectar, caché de dispositivos y de grupos compartida entre todos los subbots, versión de WhatsApp Web con caché de 30 min.
- **Seguridad**: lo que escribe el dueño de un subbot desde su celular **no** lo vuelve owner del bot (único cambio en `core/handler.ts`: `sock.esSubbot`).
- Si un código falla 2 veces seguidas se prueba la otra forma del número (México 52/521, Argentina 54/549).

Variables opcionales: `MAX_SUBBOTS` (30) · `SUBBOT_RAM_TOPE` (0.88, no crea más subbots por encima de ese uso de memoria) · `PAUSA_ENTRE_SUBS_MS` (2500) · `ESPERA_SUB_GRUPO_MS` (1500) · `CODIGO_VINCULACION` (`MAMBOBOT`, 8 letras/números) · `CODIGO_PAIS_DEFECTO` (`52`) · `CODE_SOLO_PERMITIDOS=1` (solo owners y usuarios con permiso) · `SALTAR_ATRASO=0` · `TAGSUBS_PAUSA_MIN` / `TAGSUBS_PAUSA_MAX`.

## Ya migrado

- **General**: menu, ping, mambo (on/off por grupo), update, richtest.
- **Economía**: banco/depositar/retirar, daily/dailypara + aviso de racha, tareas/hitos/recuperarmisiones, addcoin/removecoins/transferir, semanal/cofre, respaldo/restaurar, top/xptop/topusos/alltop (+ contador de comandos), trivia, afk, calculo, oficios, sueldo, winfo, fiado/aceptarfiado/pagarfiado/misfiados/deudores.
- **Trabajos**: trabajar, crimen, mazmorra, allw, explorar (+ zonas y menú), pesca (+ zonas y menú), niñero (+ bebé, lore y menú), superalbañil (+ menú) y las tiendas de trabajos.
- **Apuestas**: apuesta, dado, ruleta, bombardear.
- **Pets**: mispets, especies, clima, tienda, incubadora, cuidado, expediciones, árbol de comida y Pet Mania (`src/pets` + `core/PetsBase.ts`).
- **Gacha (waifus)**: rw, c (claim), harem, waifushop/waifucomprar/waifudar, waifutop, buscarpj, cimage, ginfo, ticket/darticket, regalar/regalartodo (`src/gacha` + `core/GachaBase.ts` y `GachaExtra.ts`).
- **Grupos**: add, kick, promote, demote, open/close, namegp, setdesc, fotogp, link, tag, del, warn/warns/unwarn/warnlist, antilink, onlyadmin, welcome/goodbye.
- **Perfil**: perfil, setname, setbio, setpasatiempo, setgame, setmusica, setbirthday, setgenero, setpfp, marry, divorciar.
- **Descargas**: play/mp3/mp4 (+ versión documento), play2 (álbum), spotify, tiktok, ig, x.
- **Stickers**: s, saudio, setmeta, spack, reacsticker.
- **Tools**: calc/calctext, clima.
- **Diversión y bromas**: reacciones (kiss, hug, pat, slap, cuddle, poke, bite, cry, dance, blush, happy, wave), azar, medidores y utilidades (quien, parejas, bola8, cuando, porcentaje, elegir, caraocruz, verdad, reto, piropo, chiste, consejo, roast, halago, apodo, profesion, animalespiritual, superpoder, destino, vs, podio…).
- **Subbots**: code, stopsub, subs, permitircode/quitarcode/listacode, tagsubs (ver sección de arriba).
- **Owner**: codigo (muestra el código de un comando o archivo).

## Pendiente (lo que Maxi tiene y Mambo todavía no)

- **Bot / owner**: banear (y usar la colección `baneos`), funar/desfunar/funados, configbot, setnombre, setfoto, setlink, setmoneda, setowner, prefijos, cambiar, ownermenu, resetesperas, idcuenta, normalizar, contador, topcomandos, report, sug, setreact/delreact/listreact, codigoayer.
- **Economía / apuestas**: préstamos (`.prestamo`; en `Account` ya existe el campo `prestamo`).
- **Negocios**: negocio, negocios, minegocios, ngpagar, ngreclamar.
- **Trabajos**: espiar, influencer, migajear, minar, uber, vendedor, youtuber.
- **Gacha** (solo está la parte de waifus): pokémon, brawlers, snakes, clash royale, call of duty y dragones (colecciones, tickets, tiendas, tops y PvP), banner, equipo, misiones, insignias, pase de temporada, muertos, poderes, sellos, yandere, votos, cubitos, ascender, duplicados, migraciones y herramientas de diagnóstico.
- **Descargas**: apk, dl/descargar, fb, yt/ytsearch, tt2, pin, reddit, ytaudio, ytperfil, peli, libro, animeon, diagred.
- **Stickers**: brat/bratv, packs (newpack, addpack, pack, packs, delpack, setpackmeta), qc, revelar, shelp, slist, smeme, sprem, take, toimg.
- **Tools**: google, letra, musica, convertir, divisa, traducir, hd, html, videonota.
- **Grupos**: banbot/unbanbot, gprefix, setprimary (bot principal por grupo), tratos (trato, aceptar, mistratos, perdon, buenaaccion, reportar).
- **Reacciones**: baka, bleh, bonk, celebrate, clap, cringe, dramatic, drunk, heat, jump, patear, killall, lewd, lick, peck, psycho, push, scream, seduce, shipear, shoot, shy, sing, smoke, step, surprised, tickle, top5, besosrecuperar.
- **Juegos** (la carpeta `juegos/` de Maxi: ajedrez, bolos, dino, gato, minigolf, pou, snake, uno, etc.) y su servidor de páginas.
- **Página web** (Firebase, misiones y vínculo de cuentas): en Maxi el permiso de `.code` por misiones dependía de la página; en Mambo es abierto o por lista (`CODE_SOLO_PERMITIDOS`).
