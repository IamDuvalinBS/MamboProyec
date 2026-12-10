// Lo que comparten los comandos de bromas (azar.ts y medidores.ts): barras, menciones, envío con edición y GIFs.
// No exporta comandos, así que el loader lo salta solo.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { jidNormalizedUser } from '../../core/baileys.js'
import { findBot, getGroup } from '../../core/groups.js'
import { resolve } from '../../core/identity.js'
import { terminacionDe, terminacionPareja } from '../perfil/ajustes.js'
import { log, errMsg } from '../../core/logger.js'
import { getContext, number, pick, sleep } from '../../core/utils.js'
import type { Ctx, Msg, Sock } from '../../core/types.js'

export const BLOQUES = 10
export const ESPERA_MS = 1800

// ───── Azar ─────
export const elegir = pick
export const azar = (n: number) => Math.floor(Math.random() * n)
export const porcentaje = () => Math.round(Math.random() * 1000) / 10

export function mezclar<T>(lista: T[]): T[] {
  const copia = [...lista]
  for (let i = copia.length - 1; i > 0; i--) {
    const j = azar(i + 1)
    ;[copia[i], copia[j]] = [copia[j], copia[i]]
  }
  return copia
}

export function barra(pct: number): string {
  const llenos = Math.round((pct / 100) * BLOQUES)
  return `${'█'.repeat(llenos)}${'▒'.repeat(BLOQUES - llenos)} ${pct}%`
}

/** Elige una de 4 frases según el porcentaje (0-24, 25-49, 50-74, 75-100). */
export const tramo = (pct: number, frases: string[]) => frases[pct < 25 ? 0 : pct < 50 ? 1 : pct < 75 ? 2 : 3]

// ───── Texto y personas ─────
/** Todo lo que se escribió después del comando, sin las @menciones. */
export const sinMenciones = (texto: string) => texto.replace(/@\d{5,}/g, '').replace(/\s+/g, ' ').trim()

/** Personas mencionadas en el mensaje (y la del mensaje respondido), sin repetir. */
export function personasDe(msg: Msg): string[] {
  const info = getContext(msg)
  const lista: string[] = [...(info.mentionedJid || []), ...(info.participant ? [info.participant] : [])]
  const vistos = new Set<string>()
  return lista.map(jid => jidNormalizedUser(jid)).filter(jid => {
    const n = number(jid)
    if (vistos.has(n)) return false
    vistos.add(n)
    return true
  })
}

/** La persona mencionada, o quien escribió el comando. */
export const objetivoDe = (msg: Msg, sender: string) => personasDe(msg)[0] || sender

/** ¿Son la misma persona aunque una venga como @lid y la otra como número? */
export async function mismaPersona(sock: Sock, a: string, b: string): Promise<boolean> {
  if (number(a) === number(b)) return true
  const [ra, rb] = await Promise.all([resolve(sock, a), resolve(sock, b)]).catch(() => [a, b])
  return number(ra) === number(rb)
}

/** Participantes del grupo (sin el bot), listos para mencionar. */
export async function participantesDelGrupo(sock: Sock, from: string): Promise<string[]> {
  const meta = await getGroup(sock, from)
  const bot = findBot(sock, meta)
  return meta.participants
    .filter(p => p !== bot)
    .map(p => p.ids.find(i => i.endsWith('@s.whatsapp.net')) || p.id)
}

// ───── Género (según el perfil: Mujer → a, Hombre → o, sin género → x) ─────
/** Terminación de una persona según su perfil: 'a', 'o' o 'x' si no puso género. */
export async function generoDe(sock: Sock, jid: string): Promise<string> {
  return terminacionDe(await resolve(sock, jid).catch(() => jid), 'x')
}

/** Terminación plural de dos personas: 'as' (las dos mujeres), 'os' (hay algún hombre) o 'xs' (falta algún género). */
export async function generoPareja(sock: Sock, a: string, b: string): Promise<string> {
  const [ra, rb] = await Promise.all([resolve(sock, a), resolve(sock, b)]).catch(() => [a, b])
  return terminacionPareja(ra, rb, 'x')
}

/**
 * Aplica el género a un texto con marcas:
 *   {o}          → la terminación tal cual (o / a / x, o os / as / xs en pareja):  "conocid{o}"
 *   {m|f|x}      → una forma por género (puede ir vacía):  "domador{|a|x}", "{el|la|lx} Valiente"
 */
export function conGenero(texto: string, terminacion: string): string {
  return texto.replace(/\{([^{}]*)\}/g, (_, marca: string) => {
    const formas = marca.split('|')
    if (formas.length === 1) return terminacion
    return formas['oax'.indexOf(terminacion[0])] ?? ''
  })
}

/** Formato de respuesta de las bromas: ⧼🎲⧽ *TÍTULO* + cuerpo + nota con el uso. */
export const bloque = (titulo: string, emoji: string, cuerpo: string, uso?: string) =>
  `⧼${emoji}⧽ *${titulo}*\n\n${cuerpo}${uso ? `\n\n> ${uso}` : ''}`

// ───── Envío ─────
interface Opciones {
  texto: string
  mentions?: string[]
}

export const enviarTexto = (ctx: Ctx, texto: string, mentions: string[] = []) => ctx.reply({ text: texto, mentions })

/** Manda "inicio", espera un momento y lo edita con el resultado. Si WhatsApp no deja editar, manda el resultado normal. */
export async function enviarConEdicion(ctx: Ctx, { inicio, mentions, texto, espera = ESPERA_MS, etiqueta = 'bromas' }: Opciones & { inicio: string; espera?: number; etiqueta?: string }) {
  const enviado = await ctx.reply({ text: inicio, mentions })
  await sleep(espera)
  try {
    await ctx.sock.sendMessage(ctx.from, { text: texto, mentions, edit: enviado.key })
  } catch (err) {
    log.warn(`${etiqueta}: no pude editar el mensaje (${errMsg(err)})`)
    await ctx.reply({ text: texto, mentions })
  }
}

async function mandarGif(ctx: Ctx, clave: string, buffer: Buffer, { texto, mentions = [] }: Opciones) {
  try {
    await ctx.reply({ video: buffer, mimetype: 'video/mp4', gifPlayback: true, caption: texto, mentions })
  } catch (err) {
    log.warn(`${clave}: no pude mandar el GIF (${errMsg(err)})`)
    await enviarTexto(ctx, texto, mentions)
  }
}

/** Resultado con GIF (si hay) y el texto de pie. Sin GIF, solo texto. */
export async function enviarConGif(ctx: Ctx, clave: string, { texto, mentions = [] }: Opciones) {
  const buffer = tieneGif(clave) ? await conseguirGif(clave) : null
  if (!buffer) return enviarTexto(ctx, texto, mentions)
  return mandarGif(ctx, clave, buffer, { texto, mentions })
}

/** Igual que enviarConGif pero con "escribiendo..." y una pausa para dar suspenso; sin GIF usa el mensaje que se edita. */
export async function enviarResultado(ctx: Ctx, clave: string, { inicio, mentions = [], texto, espera = ESPERA_MS }: Opciones & { inicio: string; espera?: number }) {
  if (!tieneGif(clave)) return enviarConEdicion(ctx, { inicio, mentions, texto, espera, etiqueta: clave })
  ctx.sock.sendPresenceUpdate('composing', ctx.from).catch(() => {})
  const [buffer] = await Promise.all([conseguirGif(clave), sleep(espera)])
  if (!buffer) return enviarConEdicion(ctx, { inicio, mentions, texto, espera: 1200, etiqueta: clave })
  return mandarGif(ctx, clave, buffer, { texto, mentions })
}

// ───── GIFs ─────
// Cada comando tiene sus fuentes en FUENTES. Además puedes poner tus propios archivos (gif, mp4 o webp) en
// src/bromas/gifs/<comando>/ (ej. src/bromas/gifs/uwu/risa.gif) y esos tienen prioridad.
type Proveedor = 'nekos' | 'otaku' | 'waifu'

const CARPETA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'gifs')
const EXTENSIONES = /\.(gif|mp4|webp)$/i
const HEADERS = { 'User-Agent': 'MamboBot/1.0 (WhatsApp bot, contacto en GitHub IamDuvalinBS)' }
const TIEMPO_MAX_MS = 9000

const FUENTES: Record<string, [Proveedor, string][]> = {
  uwu: [['nekos', 'happy'], ['nekos', 'blush']],
  fiel: [['nekos', 'pat']],
  infiel: [['nekos', 'smug']],
  cachudo: [['nekos', 'shrug']],
  toxicidad: [['nekos', 'angry'], ['otaku', 'mad']],
  idiota: [['nekos', 'facepalm']],
  emo: [['otaku', 'sad'], ['nekos', 'cry']],
  simp: [['nekos', 'blush'], ['otaku', 'love']],
  rizz: [['nekos', 'wink'], ['nekos', 'smug']],
  aura: [['nekos', 'smug']],
  carisma: [['nekos', 'smile'], ['nekos', 'happy']],
  iq: [['nekos', 'think']],
  genio: [['nekos', 'think']],
  suerte: [['otaku', 'yay'], ['nekos', 'happy']],
  ligon: [['nekos', 'wink']],
  celoso: [['nekos', 'stare'], ['nekos', 'pout']],
  chismoso: [['nekos', 'lurk']],
  mentiroso: [['nekos', 'shrug']],
  dormilon: [['nekos', 'sleep'], ['nekos', 'yawn']],
  flojo: [['nekos', 'bored'], ['nekos', 'sleep']],
  payaso: [['nekos', 'laugh']],
  troll: [['nekos', 'smug']],
  miedoso: [['otaku', 'scared']],
  valiente: [['nekos', 'nod']],
  comelon: [['nekos', 'nom']],
  grunon: [['nekos', 'pout'], ['nekos', 'angry']],
  amargado: [['nekos', 'pout'], ['nekos', 'angry']],
  loco: [['nekos', 'shocked']],
  fantasma: [['nekos', 'lurk']],
  guapo: [['nekos', 'smile'], ['nekos', 'blush']],
  romantico: [['otaku', 'love'], ['nekos', 'blush']],
  tacano: [['nekos', 'nope']],
  intenso: [['nekos', 'stare']],
  tardon: [['nekos', 'run'], ['nekos', 'bored']],
  fiestero: [['nekos', 'dance']],
  bromista: [['nekos', 'laugh'], ['nekos', 'smug']],
  nerd: [['nekos', 'think']],
  dramatico: [['otaku', 'sigh'], ['nekos', 'facepalm']],
  curioso: [['nekos', 'think'], ['nekos', 'stare']],
  famoso: [['nekos', 'wave']],
  amistad: [['nekos', 'highfive'], ['nekos', 'handshake']],
  rivalidad: [['nekos', 'stare'], ['nekos', 'punch']],
  duo: [['nekos', 'highfive']],
  telepatia: [['nekos', 'stare']],
  hermanos: [['nekos', 'hug']],
  complices: [['nekos', 'smug'], ['nekos', 'wink']],
  chismeamigos: [['nekos', 'lurk']],
  parejas: [['nekos', 'handhold'], ['nekos', 'blush']],
  vs: [['nekos', 'punch']],
  roast: [['nekos', 'smug']],
  halago: [['nekos', 'thumbsup'], ['nekos', 'happy']],
  piropo: [['nekos', 'wink']],
  chiste: [['nekos', 'laugh']],
  verdad: [['nekos', 'think']]
}

let ffmpegOk: boolean | null = null

function archivosLocales(clave: string): string[] {
  const dir = path.join(CARPETA, clave)
  try {
    return fs.readdirSync(dir).filter(f => EXTENSIONES.test(f)).map(f => path.join(dir, f))
  } catch {
    return []
  }
}

export const tieneGif = (clave: string) => ffmpegOk !== false && (Boolean(FUENTES[clave]) || archivosLocales(clave).length > 0)

const tmp = (ext: string) => path.join(os.tmpdir(), `mambo-broma-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`)

function convertirAMp4(entrada: string): Promise<Buffer | null> {
  if (ffmpegOk === false) return Promise.resolve(null)
  const salida = tmp('mp4')
  const args = ['-y', '-loglevel', 'error', '-i', entrada, '-vf', 'scale=400:-2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'veryfast', '-movflags', 'faststart', '-an', salida]
  return new Promise(listo => {
    execFile('ffmpeg', args, { timeout: 20000 }, async err => {
      if (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          ffmpegOk = false
          log.warn('Las bromas se enviarán solo con texto: falta ffmpeg (Termux: pkg install ffmpeg)')
        }
        return listo(null)
      }
      ffmpegOk = true
      try {
        listo(await fs.promises.readFile(salida))
      } catch {
        listo(null)
      } finally {
        fs.promises.rm(salida, { force: true }).catch(() => {})
      }
    })
  })
}

async function pedirJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(6000) })
  return res.ok ? res.json() : null
}

async function urlDeFuente([proveedor, categoria]: [Proveedor, string]): Promise<string | undefined> {
  try {
    if (proveedor === 'nekos') return (await pedirJson(`https://nekos.best/api/v2/${categoria}`))?.results?.[0]?.url
    if (proveedor === 'otaku') return (await pedirJson(`https://api.otakugifs.xyz/gif?reaction=${categoria}`))?.url
    return (await pedirJson(`https://api.waifu.pics/sfw/${categoria}`))?.url
  } catch {
    return undefined
  }
}

async function descargarATemporal(url: string): Promise<string> {
  const ruta = tmp('gif')
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} al bajar el GIF`)
  await fs.promises.writeFile(ruta, Buffer.from(await res.arrayBuffer()))
  return ruta
}

async function desdeLocal(clave: string): Promise<Buffer | null> {
  const lista = archivosLocales(clave)
  if (!lista.length) return null
  const archivo = pick(lista)
  return /\.mp4$/i.test(archivo) ? fs.promises.readFile(archivo) : convertirAMp4(archivo)
}

async function desdeApi(clave: string): Promise<Buffer | null> {
  const limite = Date.now() + TIEMPO_MAX_MS
  for (const fuente of FUENTES[clave] || []) {
    if (Date.now() > limite || ffmpegOk === false) break
    const url = await urlDeFuente(fuente)
    if (!url) continue
    let temporal: string | undefined
    try {
      temporal = await descargarATemporal(url)
      const buffer = await convertirAMp4(temporal)
      if (buffer) return buffer
    } catch (err) {
      log.warn(`${clave}: ${errMsg(err)}`)
    } finally {
      if (temporal) fs.promises.rm(temporal, { force: true }).catch(() => {})
    }
  }
  return null
}

export async function conseguirGif(clave: string): Promise<Buffer | null> {
  try {
    return (await desdeLocal(clave)) || (await desdeApi(clave))
  } catch (err) {
    log.warn(`${clave}: ${errMsg(err)}`)
    return null
  }
}
