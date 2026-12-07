import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { col } from '../../core/database.js'
import { resolve } from '../../core/identity.js'
import { log, errMsg } from '../../core/logger.js'
import { getTarget, pick, tag } from '../../core/utils.js'
import type { Ctx, Plugin, Sock } from '../../core/types.js'

const HEADERS = { 'User-Agent': 'MamboBot/1.0 (WhatsApp bot, contacto en GitHub IamDuvalinBS)' }
const RECUERDA_USADAS = 40

const pools = new Map<string, string[]>()
const usadas = new Map<string, string[]>()
const cargasEnCurso = new Map<string, Promise<void>>()
let ffmpegOk: boolean | null = null

async function pedirJson(url: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000), ...init })
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${new URL(url).host}`)
  return res.json()
}

async function listarUrls(accion: string): Promise<string[]> {
  const fuentes = await Promise.allSettled([
    pedirJson(`https://nekos.best/api/v2/${accion}?amount=20`).then(j => (j.results || []).map((r: any) => r.url)),
    pedirJson(`https://api.waifu.pics/many/sfw/${accion}`, {
      method: 'POST',
      headers: { ...HEADERS, 'Content-Type': 'application/json' },
      body: '{}'
    }).then(j => j.files || [])
  ])
  const fallos = fuentes.filter((f): f is PromiseRejectedResult => f.status === 'rejected').map(f => errMsg(f.reason))
  if (fallos.length) log.warn(`${accion}: fuentes con fallos (${fallos.join(' | ')})`)
  return fuentes
    .flatMap(f => (f.status === 'fulfilled' ? f.value : []))
    .filter((u: unknown): u is string => typeof u === 'string' && /\.gif(\?|$)/i.test(u))
}

function rellenar(accion: string): Promise<void> {
  let carga = cargasEnCurso.get(accion)
  if (!carga) {
    carga = listarUrls(accion)
      .then(urls => {
        const recientes = usadas.get(accion) ?? []
        const pool = pools.get(accion) ?? []
        const libres = urls.filter(u => !pool.includes(u))
        const nuevas = libres.filter(u => !recientes.includes(u))
        pools.set(accion, [...pool, ...(nuevas.length ? nuevas : libres)])
      })
      .finally(() => cargasEnCurso.delete(accion))
    cargasEnCurso.set(accion, carga)
  }
  return carga
}

async function siguienteUrl(accion: string): Promise<string | undefined> {
  if (!pools.get(accion)?.length) await rellenar(accion)
  const pool = pools.get(accion) ?? []
  if (!pool.length) return undefined
  const [url] = pool.splice(Math.floor(Math.random() * pool.length), 1)
  const recientes = usadas.get(accion) ?? []
  recientes.push(url)
  if (recientes.length > RECUERDA_USADAS) recientes.shift()
  usadas.set(accion, recientes)
  if (pool.length < 4) rellenar(accion).catch(() => {})
  return url
}

function convertirAMp4(gif: string, mp4: string): Promise<boolean> {
  if (ffmpegOk === false) return Promise.resolve(false)
  const args = ['-y', '-loglevel', 'error', '-i', gif, '-vf', 'scale=400:-2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'veryfast', '-movflags', 'faststart', '-an', mp4]
  return new Promise(done => {
    execFile('ffmpeg', args, { timeout: 20000 }, err => {
      if (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          ffmpegOk = false
          log.warn('Las reacciones se enviarán solo con texto: falta ffmpeg (Termux: pkg install ffmpeg)')
        }
        return done(false)
      }
      ffmpegOk = true
      done(true)
    })
  })
}

async function conseguirVideo(accion: string): Promise<Buffer | undefined> {
  for (let intento = 0; intento < 3; intento++) {
    const url = await siguienteUrl(accion)
    if (!url) return undefined
    const base = path.join(os.tmpdir(), `mambo-react-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(10000) })
      if (!res.ok) throw new Error(`HTTP ${res.status} al bajar el GIF`)
      await fs.promises.writeFile(`${base}.gif`, Buffer.from(await res.arrayBuffer()))
      if (await convertirAMp4(`${base}.gif`, `${base}.mp4`)) return await fs.promises.readFile(`${base}.mp4`)
      if (ffmpegOk === false) return undefined
    } catch (err) {
      log.warn(`Reacción ${accion}: ${errMsg(err)}`)
    } finally {
      await Promise.all([`${base}.gif`, `${base}.mp4`].map(f => fs.promises.rm(f, { force: true })))
    }
  }
  return undefined
}

async function mandar(ctx: Ctx, accion: string, caption: string, mentions: string[]) {
  const video = await conseguirVideo(accion)
  if (!video) return ctx.reply({ text: caption, mentions })
  return ctx.reply({ video, mimetype: 'video/mp4', gifPlayback: true, caption, mentions })
}

// ───── Contador de besos (colección `besos`, la misma de MaxiProyec) ─────
const besos = new Map<string, number>()
const parAClave = new Map<string, string>()
let cargaBesos: Promise<void> | null = null

const identidad = (jid: string) => {
  const [usuario, dominio] = jid.split('@')
  const digitos = usuario.split(':')[0].replace(/\D/g, '')
  return dominio === 's.whatsapp.net' && digitos.length >= 10 ? digitos.slice(-10) : jid
}
const parDe = (a: string, b: string) => [identidad(a), identidad(b)].sort().join('|')

function indexar(clave: string, total: number, par: string) {
  besos.set(clave, total)
  const actual = parAClave.get(par)
  if (!actual || total > (besos.get(actual) || 0)) parAClave.set(par, clave)
}

function cargarBesos(sock: Sock): Promise<void> {
  cargaBesos ??= (async () => {
    for (const doc of await col('besos').find({}).toArray()) {
      const clave = String(doc._id)
      const partes = clave.split('|')
      if (partes.length !== 2) continue
      const [a, b] = await Promise.all(partes.map(j => resolve(sock, j)))
      indexar(clave, Number(doc.total) || 0, parDe(a, b))
    }
    log.info(`Contadores de besos cargados: ${besos.size}`)
  })().catch(err => {
    cargaBesos = null
    throw err
  })
  return cargaBesos
}

async function registrarBeso(sock: Sock, a: string, b: string): Promise<number> {
  await cargarBesos(sock)
  const par = parDe(a, b)
  const clave = parAClave.get(par) ?? [a, b].sort().join('|')
  const doc = await col('besos').findOneAndUpdate({ _id: clave as any }, { $inc: { total: 1 } }, { upsert: true, returnDocument: 'after' })
  const total = Number(doc?.total) || (besos.get(clave) || 0) + 1
  indexar(clave, total, par)
  return total
}

const kiss: Plugin = {
  name: 'kiss',
  aliases: ['besar'],
  description: 'Besa a alguien y suma al contador de besos de ambos',
  usage: '[@usuario]',
  async run(ctx) {
    const { sock, sender, msg, args } = ctx
    const target = getTarget(msg, args) || sender
    const aSiMismo = target === sender
    const total = aSiMismo
      ? undefined
      : await registrarBeso(sock, sender, target).catch(err => {
          log.warn(`kiss: no pude registrar el beso (${errMsg(err)})`)
          return undefined
        })
    const linea = aSiMismo ? `> ${tag(sender)} se mandó un beso al aire.` : `> ${tag(sender)} le dio un beso a ${tag(target)}.`
    const titulo = aSiMismo ? 'Beso al aire' : total === undefined ? 'Beso' : `${total} beso${total === 1 ? '' : 's'} en total`
    return mandar(ctx, 'kiss', `${linea}\n\n*${titulo}*`, aSiMismo ? [sender] : [sender, target])
  }
}

// ───── Reacciones básicas ─────
interface Reaccion {
  name: string
  aliases: string[]
  description: string
  frases: [conOtro: string, solo: string][]
  disenos: string[]
}

const REACCIONES: Reaccion[] = [
  {
    name: 'hug', aliases: ['abrazar'], description: 'Abraza a alguien',
    frases: [
      ['le dio un abrazo a', 'se abrazó a sí mismo.'],
      ['abrazó muy fuerte a', 'se dio un abrazo para darse ánimos.'],
      ['corrió a abrazar a', 'se abrazó con mucho cariño.'],
      ['envolvió en un cálido abrazo a', 'se abrazó pensando en cosas bonitas.']
    ],
    disenos: ['(づ｡◕‿‿◕｡)づ', '(⊃｡•́‿•̀｡)⊃', '૮(˶ᵔᵕᵔ˶)ა', '(つ≧▽≦)つ', 'ʕ•́ᴥ•̀ʔっ']
  },
  {
    name: 'pat', aliases: ['acariciar'], description: 'Acaricia la cabeza de alguien',
    frases: [
      ['le dio unas palmaditas a', 'se acarició la cabeza.'],
      ['acarició con ternura a', 'se dio palmaditas de ánimo.'],
      ['le despeinó con cariño a', 'se consoló con una caricia.'],
      ['le dio un patpat a', 'se mimó un poquito.']
    ],
    disenos: ['(◠‿◠)', '૮(˶ᵔᵕᵔ˶)ა', '(✿◡‿◡)', '(⌒‿⌒)', 'ʕ•́ᴥ•̀ʔっ']
  },
  {
    name: 'slap', aliases: ['bofetada'], description: 'Da una bofetada a alguien',
    frases: [
      ['le dio una bofetada a', 'se dio una bofetada a sí mismo.'],
      ['le cruzó la cara de una cachetada a', 'se dio una cachetada para despertar.'],
      ['le soltó una bofetada sonora a', 'se abofeteó por haber hecho algo malo.'],
      ['le estampó la mano en la cara a', 'se dio una bofetada de la vergüenza.']
    ],
    disenos: ['(ง •̀_•́)ง', '(｀へ´)', '(>_<)', '(✪ω✪)', '(╬ Ò﹏Ó)']
  },
  {
    name: 'cuddle', aliases: ['acurrucar'], description: 'Acurrúcate con alguien',
    frases: [
      ['se acurrucó con', 'se acurrucó solo.'],
      ['se hizo bolita junto a', 'se envolvió en una manta calentita.'],
      ['se pegó cariñosamente a', 'se acurrucó con una almohada.'],
      ['le pidió acurrucarse con', 'buscó algo suave para acurrucarse.']
    ],
    disenos: ['(づ｡◕‿‿◕｡)づ', '૮(˶ᵔᵕᵔ˶)ა', '(⌒‿⌒)', 'ʕ•́ᴥ•̀ʔっ', '(✿◡‿◡)']
  },
  {
    name: 'poke', aliases: ['picar'], description: 'Pica a alguien para llamar su atención',
    frases: [
      ['le picó el hombro a', 'se picó a sí mismo.'],
      ['le dio un toquecito en la mejilla a', 'se picó la mejilla por aburrimiento.'],
      ['no deja de picar a', 'se picó para ver si dolía.'],
      ['quiere llamar la atención de', 'se dio un toquecito.']
    ],
    disenos: ['(¬‿¬)', '(✧ω✧)', '(・ω・)', '(꒪⌓꒪)', '(˘ω˘)']
  },
  {
    name: 'bite', aliases: ['morder'], description: 'Muerde a alguien',
    frases: [
      ['mordió a', 'se mordió a sí mismo.'],
      ['le dio un mordisco a', 'se mordió la mano por accidente.'],
      ['no pudo resistirse y mordió a', 'se mordió el labio sin querer.'],
      ['le clavó los dientes a', 'mordió el aire con hambre.']
    ],
    disenos: ['(✧ω✧)', '(・`ω´・)', 'ʕ•́ᴥ•̀ʔっ', '(꒪⌓꒪)', '(¬‿¬)']
  },
  {
    name: 'cry', aliases: ['llorar'], description: 'Llora, solo o frente a alguien',
    frases: [
      ['está llorando por', 'está llorando.'],
      ['se puso a llorar frente a', 'no puede parar de llorar.'],
      ['lloró en el hombro de', 'se echó a llorar en silencio.'],
      ['se quebró en lágrimas por culpa de', 'lloró a mares.']
    ],
    disenos: ['(╥﹏╥)', '(T_T)', '(；д；)', '(ㅇㅅㅇ❀)', '(∩︵∩)']
  },
  {
    name: 'dance', aliases: ['bailar'], description: 'Baila, solo o con alguien',
    frases: [
      ['está bailando con', 'está bailando solo.'],
      ['sacó a bailar a', 'se puso a bailar como si nadie lo viera.'],
      ['se lució bailando junto a', 'bailó con mucho ritmo.'],
      ['armó una fiesta de baile con', 'movió el esqueleto sin parar.']
    ],
    disenos: ['♪(´▽｀)', '(ﾉ◕ヮ◕)ﾉ*:･ﾟ✧', '┏(・o･)┛♪', '(*≧ω≦)', '(✯◕‿◕✯)']
  },
  {
    name: 'blush', aliases: ['sonrojar'], description: 'Sonrójate, solo o por alguien',
    frases: [
      ['se sonrojó por', 'se sonrojó.'],
      ['se puso rojito al ver a', 'se puso rojo sin motivo.'],
      ['no pudo evitar sonrojarse frente a', 'se tapó la cara de la vergüenza.'],
      ['se puso nervioso cerca de', 'se sonrojó tímidamente y desvió la mirada.']
    ],
    disenos: ['(⁄ ⁄>⁄ ▽ ⁄<⁄ ⁄)', '(⌒‿⌒)', '(✿◡‿◡)', '૮(˶ᵔᵕᵔ˶)ა', '(*≧ω≦)']
  },
  {
    name: 'happy', aliases: ['feliz'], description: 'Muestra tu felicidad, sola o junto a alguien',
    frases: [
      ['está feliz junto a', 'está muy feliz.'],
      ['se siente radiante con', 'no puede ocultar su felicidad.'],
      ['sonríe de pura alegría por', 'está saltando de felicidad.'],
      ['contagió su felicidad a', 'está de muy buen humor.']
    ],
    disenos: ['(◠‿◠)', '(*≧ω≦)', '(✿◡‿◡)', '٩(◕‿◕｡)۶', '(✯◕‿◕✯)']
  },
  {
    name: 'wave', aliases: ['saludar'], description: 'Saluda a alguien con la mano',
    frases: [
      ['está saludando a', 'se saludó a sí mismo.'],
      ['le mandó un saludo desde lejos a', 'saludó al aire con la mano.'],
      ['agitó la mano para saludar a', 'se saludó frente al espejo.'],
      ['le dijo «¡hola!» a', 'saludó a todo el mundo.']
    ],
    disenos: ['(ﾉ◕ヮ◕)ﾉ', '(◠‿◠)', '(✿◡‿◡)', '(*≧ω≦)', '٩(◕‿◕｡)۶']
  }
]

const crear = (r: Reaccion): Plugin => ({
  name: r.name,
  aliases: r.aliases,
  description: r.description,
  usage: '[@usuario]',
  async run(ctx) {
    const { sender, msg, args } = ctx
    const target = getTarget(msg, args) || sender
    const aSiMismo = target === sender
    const [conOtro, solo] = pick(r.frases)
    const caption = aSiMismo ? `${tag(sender)} ${solo} ${pick(r.disenos)}` : `${tag(sender)} ${conOtro} ${tag(target)}. ${pick(r.disenos)}`
    return mandar(ctx, r.name, caption, aSiMismo ? [sender] : [sender, target])
  }
})

export default [kiss, ...REACCIONES.map(crear)] satisfies Plugin[]
