// .ytperfil: perfil de un canal de YouTube con un botón para bajar su último video.
// Cada búsqueda puede dar ¥enes (con espera entre premios y una vez al día por canal).
import { Innertube } from 'youtubei.js'
import { card } from '../../core/style.js'
import { money } from '../../core/utils.js'
import { log, errMsg } from '../../core/logger.js'
import { enviarNativeFlow } from '../../core/GachaBase.js'
import type { Plugin } from '../../core/types.js'

const PIE = 'Pᴏᴡᴇʀᴇᴅ Bʏ • ItsDuva'
const PREMIO_MIN = 1000
const PREMIO_MAX = 5000
const ESPERA_PREMIO_MS = 5 * 60 * 1000
const ESPERA_MISMO_CANAL_MS = 24 * 60 * 60 * 1000

interface Item { id: string; titulo: string; publicado: string | null }
interface Perfil {
  id: string; nombre: string; handle: string | null; subs: string | null; videos: string | null; vistas: string | null
  creado: string | null; descripcion: string; tipo: string; avatar: string | null
  ultimoVideo: Item | null; ultimoShort: Item | null; enlace: string
}

let cliente: Promise<any> | null = null
const obtenerCliente = () => (cliente ??= Innertube.create({ lang: 'es', location: 'MX' }).catch(err => { cliente = null; throw err }))

const textoDe = (v: any): string | null => (v == null ? null : typeof v === 'string' ? v : typeof v.text === 'string' ? v.text : typeof v.simpleText === 'string' ? v.simpleText : null)

// Junta los textos de un objeto de youtubei.js (sin ciclos y con límite).
function juntarTextos(raiz: unknown, max = 600): string[] {
  const textos: string[] = []
  const visto = new Set<unknown>()
  const ignorada = /url|thumbnail|image|avatar|banner|endpoint|command|icon/i
  const ir = (nodo: any, prof: number) => {
    if (textos.length >= max || prof > 9 || nodo == null) return
    if (typeof nodo === 'string') { if (nodo.length <= 400 && !/^https?:\/\//i.test(nodo)) textos.push(nodo); return }
    if (typeof nodo === 'number') { textos.push(String(nodo)); return }
    if (typeof nodo !== 'object' || visto.has(nodo)) return
    visto.add(nodo)
    if (Array.isArray(nodo)) { for (const x of nodo) ir(x, prof + 1); return }
    for (const [k, v] of Object.entries(nodo)) if (!ignorada.test(k)) ir(v, prof + 1)
  }
  try { ir(raiz, 0) } catch {}
  return textos
}

const primero = (textos: string[], regex: RegExp, grupo = 1): string | null => {
  for (const t of textos) {
    const m = t.match(regex)
    if (m) return (m[grupo] || m[0]).trim()
  }
  return null
}

function idDeVideo(item: any, prof = 0): string | null {
  if (!item || typeof item !== 'object' || prof > 3) return null
  const candidatos = [item.video_id, item.id, item.content_id, item.entity_id, item.on_tap_endpoint?.payload?.videoId, item.endpoint?.payload?.videoId, item.navigation_endpoint?.payload?.videoId]
  for (const c of candidatos) if (typeof c === 'string' && /^[\w-]{11}$/.test(c)) return c
  return item.content ? idDeVideo(item.content, prof + 1) : null
}

function datosDeItem(item: any): Item | null {
  const id = idDeVideo(item)
  if (!id) return null
  const nodo = item.content && !item.title ? item.content : item
  return {
    id,
    titulo: textoDe(nodo.title) || textoDe(nodo.headline) || textoDe(nodo.overlay_metadata?.primary_text) || 'Sin título',
    publicado: textoDe(nodo.published)
  }
}

const TIPOS: [string, RegExp][] = [
  ['VTuber', /vtuber|v-tuber|live2d|hololive|nijisanji|avatar virtual/i],
  ['Gamer / Streamer', /gaming|gamer|gameplay|minecraft|fortnite|roblox|free ?fire|brawl|let'?s play|jugando|speedrun|streamer|walkthrough|pokemon|pokémon/i],
  ['Música', /music|música|musica|official video|lyrics|letra|remix|\bcover\b|canción|cancion|vevo|\bmv\b/i],
  ['Anime / Animación', /anime|animaci[oó]n|animation|manga|\bamv\b|fnf|friday night funkin/i],
  ['Humor / Entretenimiento', /humor|memes?|comedia|risa|reacci[oó]n|\breact\b|broma|sketch|challenge|reto/i],
  ['Tecnología', /tecnolog|\btech\b|review|unboxing|celular|smartphone|programaci[oó]n|android|iphone|gadget/i],
  ['Educativo', /tutorial|aprende|curso|educaci|clase|ciencia|historia|explicaci[oó]n/i],
  ['Cocina', /receta|cocina|recipe|comida|food/i],
  ['Vlogs / Estilo de vida', /vlog|lifestyle|rutina|viaje|travel|storytime/i],
  ['Deportes / Fitness', /f[uú]tbol|deporte|sports|\bnba\b|gym|fitness|entrenamiento/i],
  ['Noticias', /noticias|\bnews\b|pol[ií]tica/i]
]

function adivinarTipo(texto: string): string {
  let mejor = 'Variado'
  let puntos = 0
  for (const [nombre, regex] of TIPOS) {
    const n = (texto.match(new RegExp(regex.source, 'gi')) || []).length
    if (n > puntos) { puntos = n; mejor = nombre }
  }
  return mejor
}

const limpiar = (t: string) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

function distancia(a: string, b: string): number {
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let anterior = fila[0]
    fila[0] = i
    for (let j = 1; j <= b.length; j++) {
      const guardado = fila[j]
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, anterior + (a[i - 1] === b[j - 1] ? 0 : 1))
      anterior = guardado
    }
  }
  return fila[b.length]
}

// 1 si el candidato contiene lo escrito; si no, qué tan parecidos son (tolera errores de escritura).
function parecido(buscado: string, candidato: string): number {
  if (!buscado || !candidato) return 0
  if (candidato.includes(buscado)) return 1
  return 1 - distancia(buscado, candidato) / Math.max(buscado.length, candidato.length)
}

// "27,4 M de suscriptores", "850 mil", "1.2K"...
function numeroDeSubs(texto: string | null): number {
  const m = texto?.match(/(\d[\d.,]*)\s*(mil millones|millones|mill[oó]n|mill\.?|mil|[KMB])?/i)
  if (!m) return 0
  const n = /^\d{1,3}([.,]\d{3})+$/.test(m[1]) ? m[1].replace(/[.,]/g, '') : m[1].replace(',', '.')
  const base = parseFloat(n)
  if (!Number.isFinite(base)) return 0
  const suf = (m[2] || '').toLowerCase()
  const mult = suf === 'mil millones' || suf === 'b' ? 1e9 : /^mill/.test(suf) || suf === 'm' ? 1e6 : suf === 'mil' || suf === 'k' ? 1e3 : 1
  return base * mult
}

// Para un nombre suelto (sin @ ni enlace) no se usa el usuario que coincida exacto: se buscan canales y,
// entre los que se llaman parecido, gana el que tiene más suscriptores (el youtuber real, no un homónimo).
async function buscarCanal(yt: any, q: string): Promise<string | null> {
  const res = await yt.search(q, { type: 'channel' })
  const lista: any[] = res?.channels ?? (res?.results || []).filter((r: any) => /channel/i.test(r?.type || ''))
  const buscado = limpiar(q)
  const candidatos = (lista || []).map(c => {
    const textos = juntarTextos(c, 80)
    const nombre = [c?.author?.name, c?.title, c?.name].map(textoDe).find(Boolean) || primero(textos, /^(.{2,60})$/) || ''
    const handle = primero(textos, /(@[\w.\-]{3,})/)
    const id = [c?.id, c?.author?.id, c?.channel_id, c?.content_id].find(x => typeof x === 'string' && x.startsWith('UC')) as string | undefined
    const subs = numeroDeSubs(primero(textos, /(\d[\d.,]*\s?(?:mil millones|millones|mill[oó]n|mill\.?|mil|[KMB])?)\s*(?:de\s+)?(?:suscriptor|subscriber)/i))
    const sim = Math.max(parecido(buscado, limpiar(nombre)), handle ? parecido(buscado, limpiar(handle)) : 0)
    return { id, subs, sim }
  }).filter(c => c.id)
  const parecidos = candidatos.filter(c => c.sim >= 0.7).sort((a, b) => b.subs - a.subs || b.sim - a.sim)
  return (parecidos[0] || candidatos[0])?.id ?? null
}

async function resolverCanalId(yt: any, entrada: string): Promise<string> {
  const q = entrada.trim().replace(/^<|>$/g, '')
  const directo = q.match(/(UC[\w-]{22})/)
  if (directo) return directo[1]

  // Con el enlace de un video o short se toma el canal de ese video.
  const video = q.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/)
  if (video) {
    const info = await yt.getBasicInfo(video[1])
    const id = info?.basic_info?.channel_id || info?.basic_info?.channel?.id
    if (id) return id
  }

  const resolver = async (url: string) => {
    try {
      const id = (await yt.resolveURL(url))?.payload?.browseId
      return typeof id === 'string' && id.startsWith('UC') ? id : null
    } catch { return null }
  }

  // Enlace de canal o @usuario escrito a propósito: se respeta tal cual.
  if (/^https?:\/\//i.test(q)) {
    const id = await resolver(q)
    if (id) return id
  } else if (q.startsWith('@')) {
    const id = await resolver(`https://www.youtube.com/${q}`)
    if (id) return id
  }

  if (!/^https?:\/\//i.test(q) && !q.startsWith('@')) {
    try {
      const id = await buscarCanal(yt, q)
      if (id) return id
    } catch (err) {
      log.warn(`[ytperfil] La búsqueda de canales falló: ${errMsg(err).split('\n')[0]}`)
    }
    const id = await resolver(`https://www.youtube.com/@${q.replace(/\s+/g, '')}`)
    if (id) return id
  }
  throw new Error('No encontré ningún canal con ese nombre.')
}

async function ultimo(canal: any, tipo: 'video' | 'short'): Promise<Item | null> {
  try {
    const pestana = tipo === 'short' ? await canal.getShorts() : await canal.getVideos()
    let items: any[] = []
    try { items = pestana.videos || [] } catch {}
    if (!items.length) { try { items = pestana.current_tab?.content?.contents || [] } catch {} }
    for (const item of items) {
      const d = datosDeItem(item)
      if (d) return d
    }
  } catch (err) {
    log.warn(`[ytperfil] No pude leer los ${tipo}s: ${errMsg(err).split('\n')[0]}`)
  }
  return null
}

async function obtenerPerfil(entrada: string): Promise<Perfil> {
  const yt = await obtenerCliente()
  const id = await resolverCanalId(yt, entrada)
  const canal: any = await yt.getChannel(id)
  const [acerca, ultimoVideo, ultimoShort] = await Promise.all([canal.getAbout().catch(() => null), ultimo(canal, 'video'), ultimo(canal, 'short')])

  const meta = canal.metadata || {}
  const header = juntarTextos(canal.header)
  const about = acerca ? juntarTextos(acerca) : []
  const todos = [...header, ...about]

  const nombre = textoDe(meta.title) || textoDe(canal.header?.author?.name) || primero(header, /^(.{2,60})$/) || 'Desconocido'
  const handle = (String(meta.vanity_channel_url || '').match(/@[\w.\-]+/) || [])[0] || primero(todos, /(@[\w.\-]{3,})/)
  const descripcion = String(meta.description || '').replace(/\s+/g, ' ').trim()
  const avatar: string | null = meta.avatar?.[0]?.url || canal.header?.author?.best_thumbnail?.url || canal.header?.author?.thumbnails?.[0]?.url || null

  return {
    id, nombre, handle,
    subs: primero(todos, /(\d[\d.,]*\s?(?:mil millones|millones|mil|[KMB])?)\s*(?:de\s+)?(?:suscriptor|subscriber)/i),
    videos: primero(todos, /^(\d[\d.,]*\s?(?:mil|[KM])?)\s*(?:v[ií]deos?)$/i) || primero(todos, /(\d[\d.,]*\s?(?:mil|[KM])?)\s*v[ií]deos?\b/i),
    vistas: primero(todos, /(\d[\d.,]*)\s*(?:visualizaciones|vistas|views)/i),
    creado: primero(about, /(?:se uni[oó] el|joined)\s*(.+)$/i),
    descripcion: descripcion.length > 140 ? `${descripcion.slice(0, 137)}...` : descripcion,
    tipo: adivinarTipo([nombre, descripcion, ultimoVideo?.titulo, ultimoShort?.titulo].filter(Boolean).join(' ')),
    avatar: avatar ? (avatar.startsWith('//') ? `https:${avatar}` : avatar).replace(/=s\d+(-[^=?]*)?$/i, '=s800-c-k-c0x00ffffff-no-rj') : null,
    ultimoVideo, ultimoShort,
    enlace: handle ? `https://www.youtube.com/${handle}` : `https://www.youtube.com/channel/${id}`
  }
}

const linea = (emoji: string, etiqueta: string, valor: string) => `⧼${emoji}⧽ *${etiqueta}*:: ${valor}`
const conFecha = (i: Item) => `${i.titulo}${i.publicado ? ` · ${i.publicado}` : ''}`

export default {
  name: 'ytperfil', aliases: ['ytcanal', 'canalyt'], category: 'Descargas', description: 'Perfil de un canal de YouTube con su último video', usage: '<canal>',
  async run({ sock, from, sender, msg, text, reply, account, save, usedPrefix: p }) {
    if (!text) {
      return reply(card({
        emoji: '📺', title: 'PERFIL DE YOUTUBE',
        lines: [linea('✏️', 'Uso', `${p}ytperfil <canal>`), linea('💡', 'Ejemplo', `${p}ytperfil chuymineR`)],
        tip: 'Acepta el nombre, el @usuario o el enlace del canal (o de cualquier video suyo). Cada búsqueda te puede dar ¥enes.'
      }))
    }
    await sock.sendMessage(from, { react: { text: '🔎', key: msg.key } }).catch(() => {})

    let perfil: Perfil
    try {
      perfil = await obtenerPerfil(text)
    } catch (err) {
      log.warn('Error en .ytperfil:', errMsg(err).split('\n')[0])
      return reply(`❌ No se pudo obtener el perfil del canal.\n> ${errMsg(err).split('\n')[0]}`)
    }

    // Premio: espera general entre premios y una vez al día por canal.
    const ahora = Date.now()
    const claveCanal = `ytperfil:${perfil.id}`
    const faltaGlobal = (account.cooldowns.ytperfil || 0) + ESPERA_PREMIO_MS - ahora
    const faltaCanal = (account.cooldowns[claveCanal] || 0) + ESPERA_MISMO_CANAL_MS - ahora
    let premio = 0
    let motivo = ''
    if (faltaGlobal > 0) motivo = `Puedes ganar otra recompensa en ${Math.ceil(faltaGlobal / 60000)} min.`
    else if (faltaCanal > 0) motivo = 'Este canal ya te dio recompensa hoy; prueba con otro youtuber.'
    else {
      premio = PREMIO_MIN + Math.floor(Math.random() * (PREMIO_MAX - PREMIO_MIN + 1))
      account.wallet += premio
      account.cooldowns.ytperfil = ahora
      account.cooldowns[claveCanal] = ahora
      save()
    }

    const lineas = [
      linea('👤', 'Nombre', perfil.nombre),
      linea('🔖', 'Usuario', perfil.handle || 'No disponible'),
      linea('👥', 'Suscriptores', perfil.subs || 'Ocultos / no disponible'),
      ...(perfil.videos ? [linea('🎞️', 'Videos subidos', perfil.videos)] : []),
      linea('👁️', 'Vistas acumuladas', perfil.vistas || 'No disponible'),
      ...(perfil.creado ? [linea('📅', 'Canal creado', perfil.creado)] : []),
      linea('🎭', 'Tipo de YouTuber', perfil.tipo),
      ...(perfil.descripcion ? [linea('📝', 'Descripción', perfil.descripcion)] : []),
      linea('🎬', 'Último video', perfil.ultimoVideo ? conFecha(perfil.ultimoVideo) : 'No tiene videos'),
      linea('🩳', 'Último short', perfil.ultimoShort ? conFecha(perfil.ultimoShort) : 'No tiene shorts'),
      linea('🔗', 'Canal', perfil.enlace),
      ...(premio ? ['', linea('🪙', 'Recompensa', `+${money(premio)}`), linea('⛁', 'Cartera', money(account.wallet))] : [])
    ]
    const tip = [motivo && `🪙 ${motivo}`, perfil.ultimoVideo && 'Toca el botón para descargar el último video.'].filter(Boolean) as string[]
    const texto = card({ emoji: '📺', title: 'PERFIL DE YOUTUBE', lines: lineas, tip: tip.length ? tip : undefined })

    let imagen: Buffer | null = null
    if (perfil.avatar) {
      try {
        const res = await fetch(perfil.avatar, { signal: AbortSignal.timeout(10_000) })
        if (res.ok) imagen = Buffer.from(await res.arrayBuffer())
      } catch {}
    }

    // El id del botón es el comando que se ejecuta al tocarlo.
    const botones = [
      ...(perfil.ultimoVideo ? [{ name: 'quick_reply', params: { display_text: '🎬 Último video', id: `${p}mp4 https://www.youtube.com/watch?v=${perfil.ultimoVideo.id}` } }] : [])
    ]
    if (botones.length && await enviarNativeFlow({ sock, from, msg, texto, footer: PIE, imagen, botones, mentions: [sender] })) return

    // Sin botones: foto con texto y los enlaces para usar con .mp4
    const enlaces = [perfil.ultimoVideo && `${p}mp4 https://www.youtube.com/watch?v=${perfil.ultimoVideo.id}`].filter(Boolean)
    const completo = enlaces.length ? `${texto}\n\n> Para descargar usa:\n${enlaces.map(e => `> ${e}`).join('\n')}` : texto
    if (imagen) {
      try { return await reply({ image: imagen, caption: completo, mentions: [sender] }) } catch (err) { log.warn('[ytperfil] No se pudo enviar la foto: ' + errMsg(err)) }
    }
    await reply({ text: completo, mentions: [sender] })
  }
} satisfies Plugin
