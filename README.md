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

`accounts`, `config`, `warns`, `grupos_config`, `baneos`, `alias_lid`, `fiados`, `karma`, `auth_principal` (sesión), `respaldos` (nueva, solo con `.respaldo`).

## Ya migrado

General: menu, ping · Economía: banco/depositar/retirar (banco.ts), daily/dailypara/aviso de racha (daily.ts), tareas/hitos/recuperarmisiones (logros.ts), addcoin/removecoins/transferir (dinero.ts), semanal/cofre (recompensas.ts), respaldo/restaurar (respaldo.ts), top/xptop/topusos/alltop y contador de comandos (tops.ts), trivia, afk, calculo, oficios, sueldo, winfo, fiado/aceptarfiado/pagarfiado/misfiados/deudores (fiados.ts) · Apuestas: apuesta/dado/ruleta (apuesta.ts), bombardear · Grupos: warn/warns/unwarn (warns.ts), open/close (open-close.ts), kick, tag, antilink, mambo. · Diversión: kiss con tarjeta y contador de besos (kiss.ts) y reacciones básicas — hug, pat, slap, cuddle, poke, bite, cry, dance, blush, happy, wave (reacciones.ts). Los kaomojis, firmas y la tarjeta tipo producto viven en core/style.ts. · Owner: codigo (codigo.ts), manda el archivo de un comando o del bot.

## Pendiente

Trabajos (la base ya está en `src/economia/oficios.ts`: cada trabajo es `export default crearTrabajo({...})`), negocios, gacha, waifus, mascotas, perfil, descargas, stickers, juegos, welcome/goodbye, subbots, página web.
