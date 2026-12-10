import { config } from '../../core/config.js'
import { col } from '../../core/database.js'
import { resolve } from '../../core/identity.js'
import { log, errMsg } from '../../core/logger.js'
import { FIRMA, FIRMA_TARJETA, sendProductCard } from '../../core/style.js'
import { getTarget, tag } from '../../core/utils.js'
import type { Plugin, Sock } from '../../core/types.js'

const HEADERS = { 'User-Agent': 'MamboBot/1.0 (WhatsApp bot, contacto en GitHub IamDuvalinBS)' }
const HEADERS_NAV = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36',
  Accept: 'application/json,image/*,*/*'
}
const PAUSA_CAIDA = 15 * 60 * 1000
const MIN_RESERVA = 10
const RECUERDA_USADAS = 40
const LISTAS = 6

const EXCLUIDOS = new Set(['comic', 'monochrome', 'greyscale', 'sketch', 'lineart', '4koma', '2koma', 'multiple_views', 'split_screen', 'chibi', 'manga'])
const FUENTES = [
  { tags: 'kiss screencap', paginas: 4 },
  { tags: 'kiss ratio:>1.4', paginas: 12 }
]

interface Post { id: string; url: string; link: string }
interface Lista { buffer: Buffer; link: string }

let canvasLib: any
const canvas = async () => (canvasLib ??= await import('@napi-rs/canvas'))

let caidoHasta = 0
let caidoOrgHasta = 0
const pool: Post[] = []
const usadas: string[] = []
let cargando: Promise<void> | null = null

const tagsRaros = (t: string[]) => ({
  noHetero: t.some(x => /yaoi|yuri|2boys|2girls|multiple|otoko|crossdress|genderswap|trap|androgynous|futanari/.test(x)),
  raro: t.some(x => x.includes('kiss') && /cheek|forehead|hand|blow|neck|foot|imminent|almost|incoming|interrupt/.test(x)),
  feo: t.some(x => EXCLUIDOS.has(x))
})

const esBeso = (p: any) => {
  const t = p.tag_string_general.split(' ')
  const { noHetero, raro, feo } = tagsRaros(t)
  return t.includes('1boy') && t.includes('1girl') && !noHetero && !raro && !feo
}

async function buscarPagina(tags: string, pagina: number): Promise<any[]> {
  try {
    const res = await fetch(`https://safebooru.donmai.us/posts.json?tags=${encodeURIComponent(tags)}&limit=100&page=${pagina}`, { headers: HEADERS_NAV, signal: AbortSignal.timeout(8000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const todos = ((await res.json()) as any[]).filter(
      p => p.rating === 'g' && p.large_file_url && /jpg|jpeg|png|webp/.test(p.file_ext) && p.tag_string_general.split(' ').includes('kiss')
    )
    const buenos = todos.filter(p => p.tag_count_character > 0 && esBeso(p))
    const base = buenos.length ? buenos : todos.filter(esBeso)
    const ancha = base.filter(p => p.image_width / p.image_height >= 1.4)
    const conOjos = ancha.filter(p => p.tag_string_general.split(' ').includes('closed_eyes'))
    return conOjos.length >= 5 ? conOjos : ancha
  } catch (err) {
    if (Date.now() >= caidoHasta) log.warn(`kiss: Safebooru falló (${errMsg(err)}); uso el respaldo por 15 min`)
    caidoHasta = Date.now() + PAUSA_CAIDA
    return []
  }
}

async function buscarPaginaOrg(pagina: number): Promise<Post[]> {
  try {
    const tags = 'kiss 1boy 1girl closed_eyes'
    const res = await fetch(`https://safebooru.org/index.php?page=dapi&s=post&q=index&json=1&limit=100&pid=${pagina}&tags=${encodeURIComponent(tags)}`, { headers: HEADERS_NAV, signal: AbortSignal.timeout(8000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const texto = await res.text()
    const lista = texto.trim() ? JSON.parse(texto) : []
    return (Array.isArray(lista) ? lista : [])
      .filter((p: any) => {
        const t = String(p.tags || '').split(' ')
        const { noHetero, raro, feo } = tagsRaros(t)
        return t.includes('kiss') && t.includes('1boy') && t.includes('1girl') && !noHetero && !raro && !feo && /\.(jpe?g|png|webp)$/i.test(p.image || '') && p.width / p.height >= 1.3
      })
      .map((p: any) => {
        const conMuestra = p.sample === true || p.sample === 1 || p.sample === '1' || p.sample === 'true'
        const url = conMuestra
          ? `https://safebooru.org/samples/${p.directory}/sample_${String(p.image).replace(/\.\w+$/, '.jpg')}`
          : `https://safebooru.org/images/${p.directory}/${p.image}`
        return { id: `org-${p.id}`, url, link: `https://safebooru.org/index.php?page=post&s=view&id=${p.id}` }
      })
  } catch (err) {
    if (Date.now() >= caidoOrgHasta) log.warn(`kiss: safebooru.org falló (${errMsg(err)}); lo pauso 15 min`)
    caidoOrgHasta = Date.now() + PAUSA_CAIDA
    return []
  }
}

const yaEsta = (id: string) => usadas.includes(id) || pool.some(x => x.id === id)

async function rellenar() {
  if (Date.now() >= caidoOrgHasta) {
    const paginas = [...new Set(Array.from({ length: 3 }, () => Math.floor(Math.random() * 8)))]
    for (const p of (await Promise.all(paginas.map(buscarPaginaOrg))).flat()) if (!yaEsta(p.id)) pool.push(p)
  }
  if (Date.now() < caidoHasta) return
  const trabajos = FUENTES.flatMap(f => [...new Set(Array.from({ length: 2 }, () => 1 + Math.floor(Math.random() * f.paginas)))].map(n => buscarPagina(f.tags, n)))
  for (const p of (await Promise.all(trabajos)).flat()) {
    const id = String(p.id)
    if (!yaEsta(id)) pool.push({ id, url: p.large_file_url, link: `https://safebooru.donmai.us/posts/${p.id}` })
  }
}

const recargar = () => (cargando ??= rellenar().catch(err => log.warn(`kiss: no pude recargar imágenes (${errMsg(err)})`)).finally(() => { cargando = null }))

async function siguiente(): Promise<Post | undefined> {
  const todoCaido = Date.now() < caidoHasta && Date.now() < caidoOrgHasta
  if (todoCaido && !pool.length) return undefined
  for (let i = 0; i < 3 && !pool.length && !todoCaido; i++) await recargar()
  const [elegido] = pool.splice(Math.floor(Math.random() * pool.length), 1)
  if (!elegido) return undefined
  usadas.push(elegido.id)
  if (usadas.length > RECUERDA_USADAS) usadas.shift()
  log.info(`kiss: post ${elegido.id} (reserva: ${pool.length})`)
  if (pool.length < MIN_RESERVA && !todoCaido) recargar()
  return elegido
}

async function dibujar(img: any): Promise<Buffer> {
  const { createCanvas } = await canvas()
  const W = 800
  const H = 450
  const lienzo = createCanvas(W, H)
  const ctx = lienzo.getContext('2d')
  const chico = createCanvas(32, 18)
  chico.getContext('2d').drawImage(img, 0, 0, 32, 18)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(chico, 0, 0, W, H)
  const s = Math.min(W / img.width, H / img.height)
  const w = Math.round(img.width * s)
  const h = Math.round(img.height * s)
  ctx.drawImage(img, Math.round((W - w) / 2), Math.round((H - h) / 2), w, h)
  return Buffer.from(await lienzo.encode('jpeg', 78)) // encode no bloquea el bot mientras comprime
}

async function bajarImagen(url: string): Promise<any> {
  const { loadImage } = await canvas()
  let ultimoError: unknown
  for (const headers of [HEADERS, HEADERS_NAV, {}]) {
    try {
      const archivo = await fetch(url, { headers, signal: AbortSignal.timeout(10000) })
      if (!archivo.ok) throw new Error(`HTTP ${archivo.status} al bajar la imagen (${new URL(url).host})`)
      return await loadImage(Buffer.from(await archivo.arrayBuffer()))
    } catch (err) {
      ultimoError = err
    }
  }
  throw ultimoError
}

const respaldo: { url: string; link: string }[] = []
const usadasRespaldo: string[] = []

const agregarRespaldo = (url?: string, link?: string) => {
  if (url && !usadasRespaldo.includes(url) && !respaldo.some(x => x.url === url)) respaldo.push({ url, link: link || url })
}

async function rellenarRespaldo() {
  const bust = Date.now()
  const fuentes = [
    async () => {
      const res = await fetch(`https://nekos.best/api/v2/kiss?amount=20&_=${bust}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) })
      if (!res.ok) throw new Error(`HTTP ${res.status} en nekos.best`)
      for (const item of ((await res.json()) as any).results || []) agregarRespaldo(item?.url, item?.source_url)
    },
    async () => {
      const res = await fetch('https://api.waifu.pics/many/sfw/kiss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(8000)
      })
      if (!res.ok) throw new Error(`HTTP ${res.status} en waifu.pics`)
      for (const url of ((await res.json()) as any).files || []) agregarRespaldo(url)
    }
  ]
  const resultados = await Promise.allSettled(fuentes.map(f => f()))
  const fallos = resultados.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => errMsg(r.reason))
  if (fallos.length) log.warn(`kiss: respaldo con fallos: ${fallos.join(' | ')}`)
}

async function imagenRespaldo(): Promise<Lista> {
  if (respaldo.length < 5) await rellenarRespaldo()
  if (!respaldo.length) {
    usadasRespaldo.length = 0
    await rellenarRespaldo()
  }
  const [item] = respaldo.splice(Math.floor(Math.random() * respaldo.length), 1)
  if (!item) throw new Error('el respaldo no devolvió imagen')
  usadasRespaldo.push(item.url)
  if (usadasRespaldo.length > 150) usadasRespaldo.shift()
  return { buffer: await dibujar(await bajarImagen(item.url)), link: item.link }
}

async function generarUna(): Promise<Lista | undefined> {
  for (let i = 0; i < 2; i++) {
    try {
      const elegido = await siguiente()
      if (!elegido) break
      return { buffer: await dibujar(await bajarImagen(elegido.url)), link: elegido.link }
    } catch (err) {
      log.warn(`kiss: error obteniendo imagen: ${errMsg(err)}`)
    }
  }
  try {
    return await imagenRespaldo()
  } catch (err) {
    log.warn(`kiss: error en el respaldo: ${errMsg(err)}`)
  }
  return undefined
}

const listas: Lista[] = []
let llenando: Promise<void> | null = null
let ultima: Lista | undefined

const llenar = () =>
  (llenando ??= (async () => {
    let fallos = 0
    while (listas.length < LISTAS && fallos < 2) {
      const una = await generarUna()
      if (una) listas.push(una)
      else fallos++
    }
  })().finally(() => { llenando = null }))

async function obtenerImagenBeso(): Promise<Lista | undefined> {
  const lista = listas.shift() ?? (await generarUna()) ?? ultima
  if (lista) ultima = lista
  llenar()
  return lista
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

export default {
  name: 'kiss',
  aliases: ['besar'],
  description: 'Besa a alguien y suma al contador de besos de ambos',
  usage: '[@usuario]',
  start() {
    recargar()
    llenar()
  },
  async run({ sock, from, sender, msg, args }) {
    const target = getTarget(msg, args) || sender
    const aSiMismo = target === sender
    const total = aSiMismo
      ? undefined
      : await registrarBeso(sock, sender, target).catch(err => {
          log.warn(`kiss: no pude registrar el beso (${errMsg(err)})`)
          return undefined
        })
    const imagen = await obtenerImagenBeso()

    const linea = aSiMismo ? `> ${tag(sender)} se mandó un beso al aire.` : `> ${tag(sender)} le dio un beso a ${tag(target)}.`
    const titulo = aSiMismo ? 'Beso al aire' : total === undefined ? 'Beso' : `${total} beso${total === 1 ? '' : 's'} en total`
    const mentions = aSiMismo ? [sender] : [sender, target]

    if (imagen) {
      const enviado = await sendProductCard(sock, from, {
        image: imagen.buffer,
        title: `${titulo}\n${FIRMA_TARJETA}`,
        description: FIRMA_TARJETA,
        text: linea,
        link: config.channelLink,
        mentions,
        quoted: msg
      })
      if (enviado) return
    }

    const mensaje: Record<string, any> = { text: imagen ? linea : `${linea}\n\n*${titulo}*\n${FIRMA}`, mentions }
    if (imagen) {
      mensaje.contextInfo = {
        externalAdReply: {
          title: titulo,
          body: FIRMA,
          mediaType: 1,
          thumbnail: imagen.buffer,
          sourceUrl: imagen.link,
          renderLargerThumbnail: true,
          showAdAttribution: false
        }
      }
    }
    await sock.sendMessage(from, mensaje, { quoted: msg })
  }
} satisfies Plugin
