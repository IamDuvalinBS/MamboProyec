import '../../core/config.js' // carga el .env antes de leer las variables de abajo
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { log, errMsg } from '../../core/logger.js'
import { getTarget, pick, tag } from '../../core/utils.js'
import type { Ctx, Plugin } from '../../core/types.js'

// Los GIFs salen de la carpeta "Kekes" de la página (API de assets). Se configura en el .env:
//   MAMBO_ASSETS_KEY=mb_...      (tu API key, obligatoria)
//   MAMBO_KEKE_ID=aagqvbuw       (ID de la carpeta; ya viene por defecto)
//   MAMBO_ASSETS_URL=https://... (opcional, la web)
const API = (process.env.MAMBO_ASSETS_URL || 'https://mamboweb.iamduvalin-43c.workers.dev').replace(/\/+$/, '')
const CARPETA = process.env.MAMBO_MACHETE_ID || 'r43wdfn6'
const HEADERS = { 'User-Agent': 'MamboBot/1.0 (WhatsApp bot, contacto en GitHub IamDuvalinBS)' }
const RECUERDA_USADOS = 15

const recientes: string[] = []
let ffmpegOk: boolean | null = null

// ───── Textos con variantes ─────
// [conOtro, solo]: "@a <conOtro> @b"  /  "@a <solo>"
const FRASES: [string, string][] = [
  ['le dio un machetazo a', 'se dio un machetazo accidentalmente.'],
  ['se lanzó contra', 'se puso a machetear el aire.'],
  ['le cayó por sorpresa a', 'se tropezó con su propio machete.'],
  ['le dio una buena macheteada a', 'se macheteó solito.'],
  ['sacó su machete y persiguió a', 'sacó su machete para practicar.'],
  ['le soltó un machetazo a', 'se puso a jugar con su machete.'],
  ['sorprendió a con su machete', 'se quedó admirando su machete.'],
  ['le dio un susto a con su machete', 'se asustó con su propia sombra.'],
  ['retó a un duelo de machetes a', 'se retó a sí mismo.'],
  ['le arruinó el peinado a', 'se cortó un mechón de cabello.'],
  ['le hizo una demostración de machete a', 'se puso a practicar frente al espejo.'],
  ['le presumió su machete a', 'se puso a presumir su machete.'],
  ['le dio una macheteada sorpresa a', 'se puso a bailar con el machete.'],
  ['intentó intimidar a', 'se intimidó a sí mismo.'],
  ['le declaró la guerra a', 'se declaró la guerra él solito.'],
  ['se fue directo contra', 'terminó atacando un arbusto.'],
  ['le dio un susto de muerte a', 'se asustó hasta de su machete.'],
  ['le hizo una visita inesperada a', 'se quedó macheteando el pasto.'],
];

const KAOMOJIS = ['(ง •̀_•́)ง⚔', '⚔(ಠ益ಠ)⚔', '(╬ Ò益Ó)ノ', 'ᕙ(⇀‸↼‶)ᕗ', '(ง`皿´)ง', '(ノ｀Д´)ノ彡⚔', 'ლ(ಠ益ಠ)ლ', '(งಠ_ಠ)ง', '(‡▼益▼)', 'ᕦ(ò_óˇ)ᕤ', '(╯°□°)╯︵ ⚔', '༺⚔༻', '꧁☠꧂', '𓆩⚔𓆪', '『☠』', '【⚔️】', '⛧⚔⛧', '†(•̀ᴗ•́)†', '⚔️(๑•̀ㅂ•́)و✧', '(ಠ_ಠ)']

// Cada decoración envuelve la frase con símbolos distintos
const DECORACIONES: ((t: string, k: string) => string)[] = [
  (t, k) => `🩸 ${t} ${k}`,
  (t, k) => `> ${t} ${k}`,
  (t, k) => `⚔ ${t} ⚔\n${k}`,
  (t, k) => `⚔️ *${t}* ⚔️`,
  (t, k) => `「🔪」${t} ${k}`,
  (t, k) => `🗡️ ${t} 🗡️`,
  (t, k) => `˚₊‧ 💀 ‧₊˚ ${t} ${k}`,
  (t, k) => `🏥 ${t} 🏥\n${k}`,
  (t, k) => `🪓 ${t} 🪓 ${k}`,
  (t, k) => `💣 ${t} 💣`
]

// ───── Descarga del GIF desde la página ─────
interface Archivo { buffer: Buffer; tipo: string }

async function bajar(url: string): Promise<{ buffer: Buffer; tipo: string }> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} al bajar el archivo`)
  return { buffer: Buffer.from(await res.arrayBuffer()), tipo: (res.headers.get('content-type') || '').split(';')[0].trim() }
}

async function traerArchivo(): Promise<Archivo> {
  const clave = process.env.MAMBO_ASSETS_KEY || 'mb_3gsbwg3hxqfzr7y4vsqqwe66'
  if (!clave) throw new Error('falta MAMBO_ASSETS_KEY en el .env')
  let ultimo: Archivo | undefined
  for (let intento = 0; intento < 4; intento++) {
    const res = await fetch(`${API}/api/assets/${CARPETA}?key=${encodeURIComponent(clave)}&_=${Date.now()}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) })
    if (!res.ok) {
      const detalle = ((await res.json().catch(() => null)) as any)?.error
      throw new Error(`HTTP ${res.status} en la página${detalle ? `: ${detalle}` : ''}`)
    }
    const tipoRespuesta = (res.headers.get('content-type') || '').split(';')[0].trim()

    let archivo: Archivo
    let id: string
    if (tipoRespuesta.includes('json')) {
      // { ok, id, tipo, url }
      const datos: any = await res.json()
      if (!datos?.ok || !datos.url) throw new Error(`la carpeta no devolvió archivo (${datos?.error || 'sin detalle'})`)
      const url = new URL(datos.url, API).href
      id = url.split('?')[0]
      if (recientes.includes(id) && intento < 3) continue // otro GIF distinto al de hace un momento
      const bajado = await bajar(url)
      archivo = { buffer: bajado.buffer, tipo: datos.tipo || bajado.tipo }
    } else {
      // por si la carpeta responde directo con el archivo
      archivo = { buffer: Buffer.from(await res.arrayBuffer()), tipo: tipoRespuesta }
      id = res.headers.get('x-asset-id') || `${archivo.tipo}:${archivo.buffer.length}`
      if (recientes.includes(id) && intento < 3) continue
    }
    recientes.push(id)
    if (recientes.length > RECUERDA_USADOS) recientes.shift()
    return archivo
  }
  throw new Error('no pude conseguir un GIF distinto')
}

// ───── Conversión a mp4 (WhatsApp reproduce así los GIFs) ─────
function convertirAMp4(entrada: string, salida: string): Promise<boolean> {
  if (ffmpegOk === false) return Promise.resolve(false)
  const args = ['-y', '-loglevel', 'error', '-i', entrada, '-vf', 'scale=400:-2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'veryfast', '-movflags', 'faststart', '-an', salida]
  return new Promise(done => {
    execFile('ffmpeg', args, { timeout: 20000 }, err => {
      if (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          ffmpegOk = false
          log.warn('keke: los GIFs no se pueden convertir: falta ffmpeg (Termux: pkg install ffmpeg)')
        }
        return done(false)
      }
      ffmpegOk = true
      done(true)
    })
  })
}

async function aMp4(archivo: Archivo): Promise<Buffer | undefined> {
  const base = path.join(os.tmpdir(), `mambo-keke-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  const ext = archivo.tipo.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'gif'
  try {
    await fs.promises.writeFile(`${base}.${ext}`, archivo.buffer)
    if (await convertirAMp4(`${base}.${ext}`, `${base}.mp4`)) return await fs.promises.readFile(`${base}.mp4`)
  } catch (err) {
    log.warn(`keke: no pude convertir el GIF (${errMsg(err)})`)
  } finally {
    await Promise.all([`${base}.${ext}`, `${base}.mp4`].map(f => fs.promises.rm(f, { force: true })))
  }
  return undefined
}

interface Listo { video?: Buffer; imagen?: Buffer }

async function preparar(archivo: Archivo): Promise<Listo | undefined> {
  const { tipo, buffer } = archivo
  if (tipo === 'video/mp4') return { video: buffer }
  if (tipo.startsWith('video/') || /gif|webp/.test(tipo)) {
    const mp4 = await aMp4(archivo)
    if (mp4) return { video: mp4 }
  }
  return tipo.startsWith('image/') ? { imagen: buffer } : undefined // imagen fija (o GIF sin ffmpeg)
}

const armar = (l: Listo, caption: string, mentions: string[]): Record<string, any> =>
  l.video ? { video: l.video, mimetype: 'video/mp4', gifPlayback: true, caption, mentions } : { image: l.imagen, caption, mentions }

// ───── Reserva: GIFs ya descargados y convertidos, para responder al instante ─────
const RESERVA = 5
const reserva: Listo[] = []
let llenando: Promise<void> | null = null

const llenar = () =>
  (llenando ??= (async () => {
    let fallos = 0
    while (reserva.length < RESERVA && fallos < 2) {
      try {
        const listo = await preparar(await traerArchivo())
        if (listo) reserva.push(listo)
        else fallos++
      } catch (err) {
        fallos++
        log.warn(`keke: no pude precargar GIFs (${errMsg(err)})`)
      }
    }
  })().finally(() => { llenando = null }))

async function mandar(ctx: Ctx, caption: string, mentions: string[]) {
  try {
    const listo = reserva.shift() ?? (await preparar(await traerArchivo()))
    llenar() // repone la reserva en segundo plano
    if (listo) return await ctx.reply(armar(listo, caption, mentions))
  } catch (err) {
    log.warn(`keke: ${errMsg(err)}`)
  }
  return ctx.reply({ text: caption, mentions }) // si falla la página, al menos va el texto
}

export default {
  name: 'machetear',
  aliases: ['machetear', 'machete'],
  description: 'Calla a alguien con un machetazo',
  usage: '[@usuario]',
  start() {
    llenar()
  },
  async run(ctx) {
    const { sender, msg, args } = ctx
    const target = getTarget(msg, args) || sender
    const aSiMismo = target === sender
    const [conOtro, solo] = pick(FRASES)
    const texto = aSiMismo ? `${tag(sender)} ${solo}` : `${tag(sender)} ${conOtro} ${tag(target)}.`
    return mandar(ctx, pick(DECORACIONES)(texto, pick(KAOMOJIS)), aSiMismo ? [sender] : [sender, target])
  }
} satisfies Plugin
