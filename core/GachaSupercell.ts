// GachaSupercell: categoría "supercell" del gacha (Brawl Stars, Clash Royale y el resto del mundo Supercell).
// Mismo comportamiento que en MaxiProyec: Brawl Stars y Clash Royale viven en la base (claves brawl:<id> y cr:<key>);
// los demás juegos (Clash of Clans, Hay Day, Boom Beach, Squad Busters, Clash Mini) se leen de sus wikis de Fandom
// y solo entran a la base cuando salen en una tirada. Una fuente que no responde, o que bloquea al bot, se ignora sola.
// Variables: GACHA_SUPERCELL_ESPERA_MS (espera máxima por tirada, 8000) · GACHA_CLASH_FUENTES (URLs de cartas, separadas por coma).
import { log, errMsg } from './logger.js'
import { filasPersonajes, personajePorClave, crearPersonajeNuevo, disponible } from './GachaBase.js'

export const CATEGORIA = 'waifu' // el gacha es uno solo; Supercell se distingue por meta.juego
export const JUEGO_BRAWL = 'Brawl Stars'
export const JUEGO_CLASH_ROYALE = 'Clash Royale'

const AGENTES = [
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'MamboBot/1.0 (importador del gacha)'
]
const PRESUPUESTO_FUENTES_MS = Number(process.env.GACHA_SUPERCELL_ESPERA_MS) || 8000
const VIGENCIA_OK_MS = 12 * 60 * 60 * 1000
const REINTENTO_FALLO_MS = 30 * 60 * 1000
const MINIMO_PERSONAJES = 4

// ═════════ Utilidades ═════════
interface Datos {
  categoria: string; clave: string; nombre: string; serie: string; genero: string; rareza: string
  valor: number; img: string; stats: Stats; meta: Record<string, any>
}
interface Stats { hp: number; atk: number; def: number; spe: number; tipos: string[] }
type Ajuste = Partial<Record<'hp' | 'atk' | 'def' | 'spe', number>>

const pausa = (ms: number) => new Promise(r => setTimeout(r, ms))

function semilla(texto: unknown): number {
  let h = 2166136261
  for (const c of String(texto)) {
    h ^= c.codePointAt(0)!
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

const RAREZAS = [
  { nombre: 'Común', peso: 45, rango: 1, base: 1000 },
  { nombre: 'Poco común', peso: 25, rango: 2, base: 2500 },
  { nombre: 'Rara', peso: 15, rango: 3, base: 5500 },
  { nombre: 'Súper rara', peso: 8, rango: 4, base: 11000 },
  { nombre: 'Épica', peso: 4, rango: 5, base: 22000 },
  { nombre: 'Mítica', peso: 2, rango: 6, base: 40000 },
  { nombre: 'Legendaria', peso: 1, rango: 7, base: 80000 }
]
type RarezaInfo = (typeof RAREZAS)[number]

function rarezaEstable(clave: string): RarezaInfo {
  let x = semilla(`rareza:${clave}`) % RAREZAS.reduce((suma, r) => suma + r.peso, 0)
  for (const r of RAREZAS) if ((x -= r.peso) < 0) return r
  return RAREZAS[0]
}

const rarezaPorRango = (rango: number): RarezaInfo => RAREZAS.find(r => r.rango === rango) || RAREZAS[0]

function estadisticasDeRango(clave: string, rango: number, ajuste: Ajuste = {}): Stats {
  const j = (n: number) => semilla(`${clave}:${n}`) % 21
  return {
    hp: 60 + rango * 11 + j(1) + (ajuste.hp || 0),
    atk: 60 + rango * 9 + j(2) + (ajuste.atk || 0),
    def: 55 + rango * 8 + j(3) + (ajuste.def || 0),
    spe: 60 + rango * 7 + j(4) + (ajuste.spe || 0),
    tipos: []
  }
}

const valorDe = (st: Stats, r: RarezaInfo, clave: string) => (st.hp + st.atk + st.def + st.spe) * 10 + r.base + (semilla(`valor:${clave}`) % 400)

const slug = (texto: unknown) =>
  String(texto).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

async function pedirJson(url: string, { params = {}, tiempo = 20000, intento = 0, referer = '' }: { params?: Record<string, string | number>; tiempo?: number; intento?: number; referer?: string } = {}): Promise<any> {
  const destino = new URL(url)
  for (const [k, v] of Object.entries(params)) destino.searchParams.set(k, String(v))
  const cabeceras: Record<string, string> = { 'User-Agent': AGENTES[intento % AGENTES.length], Accept: 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9' }
  if (referer) cabeceras.Referer = referer
  const r = await fetch(destino, { headers: cabeceras, signal: AbortSignal.timeout(tiempo), redirect: 'follow' })
  if (!r.ok) throw Object.assign(new Error(`Request failed with status code ${r.status}`), { estado: r.status })
  return r.json()
}

// ═════════ Wikis (MediaWiki de Fandom) ═════════
const ESTADOS_REINTENTABLES = new Set([403, 429, 502, 503, 520, 522, 524])

async function consultar(base: string, params: Record<string, string | number>): Promise<any> {
  let ultimo: any = null
  for (let intento = 0; intento < AGENTES.length; intento++) {
    try {
      const data = await pedirJson(`${base}/api.php`, { params: { format: 'json', formatversion: 2, ...params }, intento, referer: `${base}/` })
      if (data?.error) throw new Error(data.error.info || data.error.code || 'error de la wiki')
      return data
    } catch (e: any) {
      ultimo = e
      if (!e.estado || !ESTADOS_REINTENTABLES.has(e.estado)) break
      await pausa(1200 * (intento + 1))
    }
  }
  throw new Error(`${base.replace('https://', '')}: ${ultimo?.message || 'error desconocido'}`)
}

const tituloDeCategoria = (c: string) => (/^(Category|Categoría):/i.test(c) ? c : `Category:${c}`)

interface Miembro { titulo: string; imagen: string | null }

async function miembrosDeCategoria(base: string, categoria: string): Promise<Miembro[]> {
  const out: Miembro[] = []
  let seguir: Record<string, any> = {}
  for (let i = 0; i < 80; i++) {
    const data = await consultar(base, {
      action: 'query', generator: 'categorymembers', gcmtitle: tituloDeCategoria(categoria), gcmnamespace: 0, gcmlimit: 50,
      prop: 'pageimages', piprop: 'original', pilimit: 50, ...seguir
    })
    for (const pg of data.query?.pages || []) out.push({ titulo: pg.title, imagen: pg.original?.source || null })
    if (!data.continue) break
    seguir = data.continue
    await pausa(250)
  }
  return out
}

async function subcategoriasDe(base: string, categoria: string): Promise<string[]> {
  const out: string[] = []
  let seguir: Record<string, any> = {}
  for (let i = 0; i < 20; i++) {
    const data = await consultar(base, { action: 'query', list: 'categorymembers', cmtitle: tituloDeCategoria(categoria), cmtype: 'subcat', cmlimit: 500, ...seguir })
    for (const m of data.query?.categorymembers || []) out.push(m.title)
    if (!data.continue) break
    seguir = data.continue
    await pausa(250)
  }
  return out
}

async function buscarCategorias(base: string, texto: string, limite = 15): Promise<string[]> {
  const data = await consultar(base, { action: 'query', list: 'search', srsearch: texto, srnamespace: 14, srlimit: limite })
  return (data.query?.search || []).map((r: any) => String(r.title).replace(/^[^:]+:/, ''))
}

async function miembrosRecursivo(base: string, categoria: string, profundidad = 1, maxCategorias = 6): Promise<Miembro[]> {
  const pendientes = [{ titulo: categoria, nivel: 0 }]
  const vistas = new Set<string>()
  const paginas = new Map<string, Miembro>()
  while (pendientes.length && vistas.size < maxCategorias) {
    const { titulo, nivel } = pendientes.shift()!
    const clave = tituloDeCategoria(titulo).toLowerCase()
    if (vistas.has(clave)) continue
    vistas.add(clave)
    try {
      for (const m of await miembrosDeCategoria(base, titulo)) if (!paginas.has(m.titulo)) paginas.set(m.titulo, m)
      if (nivel < profundidad) for (const sub of await subcategoriasDe(base, titulo)) pendientes.push({ titulo: sub, nivel: nivel + 1 })
    } catch (e) {
      if (nivel === 0) throw e
    }
    await pausa(150)
  }
  return [...paginas.values()]
}

// ═════════ Juegos y fuentes ═════════
interface FuenteWiki {
  id: string; juego: string; emoji: string; alias: string[]; bases: string[]
  categorias: { nombre: string; tipo: string }[]; busqueda: string[]
}

const FUENTES_WIKI: FuenteWiki[] = [
  {
    id: 'coc', juego: 'Clash of Clans', emoji: '🏰', alias: ['coc', 'clashofclans', 'clans'], bases: ['https://clashofclans.fandom.com'],
    categorias: [{ nombre: 'Troops', tipo: 'Tropa' }, { nombre: 'Heroes', tipo: 'Héroe' }, { nombre: 'Super Troops', tipo: 'Súper tropa' }, { nombre: 'Siege Machines', tipo: 'Máquina de asedio' }, { nombre: 'Pets', tipo: 'Mascota' }],
    busqueda: ['troops', 'heroes']
  },
  {
    id: 'hayday', juego: 'Hay Day', emoji: '🌾', alias: ['hayday', 'hay', 'granja'], bases: ['https://hayday.fandom.com'],
    categorias: [{ nombre: 'Animals', tipo: 'Animal' }, { nombre: 'Pets', tipo: 'Mascota' }, { nombre: 'Characters', tipo: 'Personaje' }, { nombre: 'Neighbors', tipo: 'Vecino' }],
    busqueda: ['animals', 'characters']
  },
  {
    id: 'boombeach', juego: 'Boom Beach', emoji: '🏝️', alias: ['boombeach', 'boom', 'beach'], bases: ['https://boombeach.fandom.com'],
    categorias: [{ nombre: 'Troops', tipo: 'Tropa' }, { nombre: 'Heroes', tipo: 'Héroe' }, { nombre: 'Boss Troops', tipo: 'Jefe' }],
    busqueda: ['troops', 'heroes']
  },
  {
    id: 'squadbusters', juego: 'Squad Busters', emoji: '🪖', alias: ['squadbusters', 'squad', 'busters', 'sb'], bases: ['https://squad-busters.fandom.com', 'https://squadbusters.fandom.com'],
    categorias: [{ nombre: 'Characters', tipo: 'Personaje' }, { nombre: 'Squaddies', tipo: 'Squaddie' }, { nombre: 'Boss Monsters', tipo: 'Jefe' }],
    busqueda: ['characters', 'squaddies']
  },
  {
    id: 'clashmini', juego: 'Clash Mini', emoji: '♟️', alias: ['clashmini', 'mini', 'minis'], bases: ['https://clashmini.fandom.com'],
    categorias: [{ nombre: 'Minis', tipo: 'Mini' }, { nombre: 'Heroes', tipo: 'Héroe' }],
    busqueda: ['minis', 'heroes']
  }
]

interface JuegoInfo { id: string; juego: string; emoji: string; alias: string[] }
const JUEGOS_BASE: JuegoInfo[] = [
  { id: 'brawl', juego: JUEGO_BRAWL, emoji: '⭐', alias: ['brawl', 'brawlstars', 'bs', 'brawler', 'brawlers'] },
  { id: 'clash', juego: JUEGO_CLASH_ROYALE, emoji: '👑', alias: ['clash', 'clashroyale', 'royale', 'cr', 'carta', 'cartas'] }
]

export const TODOS_LOS_JUEGOS: JuegoInfo[] = [...JUEGOS_BASE, ...FUENTES_WIKI.map(({ id, juego, emoji, alias }) => ({ id, juego, emoji, alias }))]

const normalizar = (t: unknown) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')

export function resolverJuego(texto: string): JuegoInfo | null {
  const clave = normalizar(texto)
  if (!clave) return null
  return TODOS_LOS_JUEGOS.find(j => j.id === clave || j.alias.includes(clave) || normalizar(j.juego) === clave) || null
}

// ═════════ Brawl Stars ═════════
const API_BRAWL = 'https://api.brawlapi.com/v1/brawlers'
const RANGO_BRAWL: [string, number][] = [['ultra', 7], ['legend', 6], ['mythic', 5], ['epic', 4], ['super', 3], ['rare', 2]]
const RAREZA_BRAWL: Record<number, string> = { 1: 'Común', 2: 'Rara', 3: 'Súper rara', 4: 'Épica', 5: 'Mítica', 6: 'Legendaria', 7: 'Ultra legendaria' }

function rangoBrawl(nombre = '') {
  const n = nombre.toLowerCase()
  for (const [clave, valor] of RANGO_BRAWL) if (n.includes(clave)) return valor
  return 1
}

function estadisticasBrawl(id: number, rango: number, clase = ''): Stats {
  const c = clase.toLowerCase()
  const jitter = (n: number) => ((Number(id) * 2654435761 + n * 40503) >>> 0) % 21
  let hp = 60 + rango * 11, atk = 60 + rango * 9, def = 55 + rango * 8, spe = 60 + rango * 7
  if (c.includes('tank')) { hp += 25; def += 15; spe -= 10 }
  else if (c.includes('assassin')) { atk += 20; spe += 20; hp -= 15 }
  else if (c.includes('marksman') || c.includes('sniper')) { atk += 20; hp -= 10; def -= 5 }
  else if (c.includes('artillery')) { atk += 15; def -= 10 }
  else if (c.includes('support') || c.includes('controller')) { def += 10; spe += 5 }
  return { hp: hp + jitter(1), atk: atk + jitter(2), def: def + jitter(3), spe: spe + jitter(4), tipos: [] }
}

function convertirBrawler(b: any): Datos | null {
  if (!b || b.released === false || !b.name || b.id == null) return null
  const rango = rangoBrawl(b.rarity?.name)
  const st = estadisticasBrawl(b.id, rango, b.class?.name)
  return {
    categoria: CATEGORIA, clave: `brawl:${b.id}`, nombre: b.name.charAt(0) + b.name.slice(1).toLowerCase(),
    serie: b.class?.name ? `${JUEGO_BRAWL} · ${b.class.name}` : JUEGO_BRAWL, genero: '',
    rareza: RAREZA_BRAWL[rango], valor: (st.hp + st.atk + st.def + st.spe) * 10 + rango * 1500,
    img: b.imageUrl || `https://cdn.brawlify.com/brawlers/borders/${b.id}.png`, stats: st,
    meta: { juego: JUEGO_BRAWL, rango, clase: b.class?.name || null }
  }
}

async function sincronizarBrawl() {
  const data = await pedirJson(API_BRAWL, { tiempo: 25000 })
  const lista: any[] = Array.isArray(data) ? data : data?.list || data?.brawlers || []
  if (!lista.length) throw new Error('la fuente no devolvió brawlers')
  let nuevos = 0
  for (const b of lista) {
    const d = convertirBrawler(b)
    if (!d || personajePorClave(CATEGORIA, d.clave)) continue
    if (await crearPersonajeNuevo(d)) nuevos++
  }
  return { total: lista.length, nuevos }
}

// ═════════ Clash Royale ═════════
const FUENTES_CLASH = (process.env.GACHA_CLASH_FUENTES ??
  'https://raw.githubusercontent.com/RoyaleAPI/cr-api-data/master/json/cards.json,https://raw.githubusercontent.com/RoyaleAPI/cr-api-data/main/json/cards.json,https://royaleapi.github.io/cr-api-data/json/cards.json')
  .split(',').map(x => x.trim()).filter(Boolean)

const RAREZA_CLASH: Record<string, number> = { common: 1, rare: 3, epic: 5, legendary: 7, champion: 6 }
const TIPO_CLASH: Record<string, string> = { troop: 'Tropa', spell: 'Hechizo', building: 'Estructura' }

function convertirCartaClash(carta: any): Datos | null {
  const nombre = carta?.name || carta?.key
  const original = carta?.key || (nombre ? slug(nombre) : null)
  if (!nombre || !original) return null
  const rango = RAREZA_CLASH[String(carta.rarity || '').toLowerCase()] || 1
  const elixir = Number(carta.elixir)
  const costo = Number.isFinite(elixir) ? elixir : 3
  const tipoBase = String(carta.type || '').toLowerCase()
  const ajuste: Required<Ajuste> = { hp: costo * 6, atk: costo * 5, def: costo * 3, spe: -costo * 2 }
  if (tipoBase === 'spell') { ajuste.atk += 18; ajuste.hp -= 20 }
  if (tipoBase === 'building') { ajuste.def += 15; ajuste.spe -= 20 }
  const rareza = rarezaPorRango(rango)
  const st = estadisticasDeRango(`clash:${original}`, rango, ajuste)
  return {
    categoria: CATEGORIA, clave: `cr:${original}`, nombre, serie: JUEGO_CLASH_ROYALE, genero: '', rareza: rareza.nombre,
    valor: valorDe(st, rareza, original),
    img: `https://raw.githubusercontent.com/RoyaleAPI/cr-api-assets/master/cards/${original}.png`, stats: st,
    meta: {
      juego: JUEGO_CLASH_ROYALE, tipo: TIPO_CLASH[tipoBase] || carta.type || 'Carta', elixir: Number.isFinite(elixir) ? elixir : null,
      alt: [`https://cdn.royaleapi.com/static/img/cards-150/${original}.png`]
    }
  }
}

async function sincronizarClashRoyale() {
  let lista: any[] | null = null
  let ultimoError: any = null
  for (const url of FUENTES_CLASH) {
    try {
      const data = await pedirJson(url, { tiempo: 12000 })
      lista = Array.isArray(data) ? data : data?.items || data?.cards || null
      if (lista?.length) break
    } catch (e) {
      ultimoError = e
    }
  }
  if (!lista?.length) throw new Error(ultimoError ? ultimoError.message : 'la fuente no devolvió cartas')
  let nuevos = 0
  for (const carta of lista) {
    const d = convertirCartaClash(carta)
    if (!d || personajePorClave(CATEGORIA, d.clave)) continue
    if (await crearPersonajeNuevo(d)) nuevos++
  }
  return { total: lista.length, nuevos }
}

// ═════════ Otros juegos de Supercell (wikis) ═════════
const AJUSTE_TIPO: Record<string, Ajuste> = {
  'Héroe': { hp: 20, atk: 15, def: 10 }, 'Jefe': { hp: 30, atk: 10, def: 15 }, 'Tropa': { atk: 5 },
  'Súper tropa': { hp: 10, atk: 10 }, 'Máquina de asedio': { hp: 15, def: 15, spe: -15 }, 'Animal': { hp: 10, spe: -5 }, 'Mascota': { spe: 10 }
}
const TITULO_INVALIDO = /[:/]|^(list|table|category|categoría)\b|\b(levels?|strateg(y|ies)|guide|gallery|trivia|updates?|history)\b/i

function convertirMiembroWiki(fuente: FuenteWiki, base: string, miembro: Miembro, tipo: string): Datos | null {
  const titulo = String(miembro?.titulo || '').trim()
  if (!titulo || TITULO_INVALIDO.test(titulo) || !miembro.imagen || !slug(titulo)) return null
  const clave = `${fuente.id}:${slug(titulo)}`
  const rareza = rarezaEstable(clave)
  const st = estadisticasDeRango(clave, rareza.rango, AJUSTE_TIPO[tipo] || {})
  return {
    categoria: CATEGORIA, clave, nombre: titulo, serie: `${fuente.juego} · ${tipo}`, genero: '', rareza: rareza.nombre,
    valor: valorDe(st, rareza, clave), img: miembro.imagen, stats: st,
    meta: { juego: fuente.juego, tipo, wiki: `${base}/wiki/${encodeURIComponent(titulo.replace(/ /g, '_'))}` }
  }
}

interface EstadoFuente {
  ok: boolean; base?: string; motivo?: string; personajes: Datos[]; diagnostico: string[]; hasta: number; cargando: Promise<EstadoFuente> | null
}
const estado = new Map<string, EstadoFuente>()

async function probarCategoria(fuente: FuenteWiki, base: string, nombre: string, tipo: string) {
  const miembros = await miembrosRecursivo(base, nombre)
  return miembros.map(m => convertirMiembroWiki(fuente, base, m, tipo)).filter((x): x is Datos => !!x)
}

async function descubrirFuente(fuente: FuenteWiki) {
  const diagnostico: string[] = []
  for (const base of fuente.bases) {
    const porClave = new Map<string, Datos>()
    let respondio = false
    for (const { nombre, tipo } of fuente.categorias) {
      try {
        const lista = await probarCategoria(fuente, base, nombre, tipo)
        respondio = true
        diagnostico.push(`${nombre}: ${lista.length}`)
        for (const p of lista) if (!porClave.has(p.clave)) porClave.set(p.clave, p)
      } catch (e: any) {
        diagnostico.push(`${nombre}: ${e.message}`)
        if (/\b(403|404|429|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|timeout|fetch failed|aborted)\b/i.test(e.message) && !respondio) break
      }
      await pausa(120)
    }
    if (porClave.size < MINIMO_PERSONAJES && respondio) {
      for (const palabra of fuente.busqueda) {
        try {
          for (const nombre of (await buscarCategorias(base, palabra, 4)).slice(0, 3)) {
            const lista = await probarCategoria(fuente, base, nombre, 'Personaje').catch(() => [] as Datos[])
            diagnostico.push(`búsqueda ${nombre}: ${lista.length}`)
            for (const p of lista) if (!porClave.has(p.clave)) porClave.set(p.clave, p)
          }
        } catch (e: any) {
          diagnostico.push(`búsqueda ${palabra}: ${e.message}`)
        }
        if (porClave.size >= MINIMO_PERSONAJES) break
      }
    }
    if (porClave.size >= MINIMO_PERSONAJES) return { base, personajes: [...porClave.values()], diagnostico }
  }
  throw Object.assign(new Error('no respondió o no trae personajes con imagen'), { diagnostico })
}

function cargarFuente(fuente: FuenteWiki): Promise<EstadoFuente> {
  const actual = estado.get(fuente.id)
  if (actual?.cargando) return actual.cargando
  if (actual && Date.now() < actual.hasta) return Promise.resolve(actual)
  const cargando: Promise<EstadoFuente> = descubrirFuente(fuente).then(
    r => {
      const nuevo: EstadoFuente = { ok: true, base: r.base, personajes: r.personajes, diagnostico: r.diagnostico, hasta: Date.now() + VIGENCIA_OK_MS, cargando: null }
      estado.set(fuente.id, nuevo)
      return nuevo
    },
    (e: any) => {
      const previo = estado.get(fuente.id)
      const nuevo: EstadoFuente = previo?.ok
        ? { ...previo, hasta: Date.now() + REINTENTO_FALLO_MS, cargando: null }
        : { ok: false, motivo: e.message, personajes: [], diagnostico: e.diagnostico || [], hasta: Date.now() + REINTENTO_FALLO_MS, cargando: null }
      estado.set(fuente.id, nuevo)
      return nuevo
    }
  )
  estado.set(fuente.id, { ...(actual || { ok: false, personajes: [], diagnostico: [] }), hasta: 0, cargando })
  return cargando
}

async function conPresupuesto(promesas: Promise<unknown>[], ms: number) {
  let temporizador: ReturnType<typeof setTimeout> | undefined
  const limite = new Promise(r => { temporizador = setTimeout(r, ms) })
  try {
    await Promise.race([Promise.allSettled(promesas), limite])
  } finally {
    clearTimeout(temporizador)
  }
}

// ═════════ API pública ═════════
const filasDeJuego = (juego: string) => filasPersonajes(CATEGORIA).filter(f => f.meta?.juego === juego && disponible(f))
export const contarJuego = (juego: string) => filasDeJuego(juego).length

async function asegurarBase() {
  const trabajos: Promise<unknown>[] = []
  if (!contarJuego(JUEGO_BRAWL)) trabajos.push(sincronizarBrawl().catch(e => log.warn(`[gacha] Brawl Stars (cargar): ${errMsg(e)}`)))
  if (!contarJuego(JUEGO_CLASH_ROYALE)) trabajos.push(sincronizarClashRoyale().catch(e => log.warn(`[gacha] Clash Royale (cargar): ${errMsg(e)}`)))
  if (trabajos.length) await Promise.all(trabajos)
}

type JuegoDisponible = JuegoInfo & { tipo: 'base' | 'wiki' }

async function juegosDisponibles(filtro: JuegoInfo | null = null): Promise<JuegoDisponible[]> {
  await asegurarBase()
  const fuentes = filtro ? FUENTES_WIKI.filter(f => f.id === filtro.id) : FUENTES_WIKI
  await conPresupuesto(fuentes.map(cargarFuente), PRESUPUESTO_FUENTES_MS)
  const salida: JuegoDisponible[] = []
  for (const j of JUEGOS_BASE) {
    if (filtro && filtro.id !== j.id) continue
    if (contarJuego(j.juego) > 0) salida.push({ ...j, tipo: 'base' })
  }
  for (const f of fuentes) {
    const e = estado.get(f.id)
    if (e?.ok && e.personajes.length) salida.push({ id: f.id, juego: f.juego, emoji: f.emoji, alias: f.alias, tipo: 'wiki' })
  }
  return salida
}

const elegir = <T>(lista: T[]): T => lista[Math.floor(Math.random() * lista.length)]

async function personajeDeWiki(fuenteId: string) {
  const e = estado.get(fuenteId)
  if (!e?.ok || !e.personajes.length) return null
  const plantilla = elegir(e.personajes)
  return (await crearPersonajeNuevo(plantilla)) || personajePorClave(CATEGORIA, plantilla.clave)
}

function personajeDeBase(juego: string) {
  const filas = filasDeJuego(juego)
  return filas.length ? personajePorClave(CATEGORIA, elegir(filas as any[]).clave) : null
}

/** Cuántos personajes tiene un juego (guardados o disponibles en su wiki). */
const tamano = (juego: string, id: string) => Math.max(contarJuego(juego), estado.get(id)?.personajes.length || 0)

export const totalSupercell = () => [...JUEGOS_BASE, ...FUENTES_WIKI].reduce((a, j) => a + tamano(j.juego, j.id), 0)

/** Personaje al azar: todos los personajes de todos los juegos tienen la misma probabilidad. */
export async function supercellAleatorio({ filtro = null }: { filtro?: JuegoInfo | null } = {}) {
  const pendientes = [...(await juegosDisponibles(filtro))]
  while (pendientes.length) {
    let x = Math.random() * pendientes.reduce((a, j) => a + tamano(j.juego, j.id), 0)
    const i = Math.max(0, pendientes.findIndex(j => (x -= tamano(j.juego, j.id)) < 0))
    const [juego] = pendientes.splice(i, 1)
    try {
      const p = juego.tipo === 'wiki' ? await personajeDeWiki(juego.id) : personajeDeBase(juego.juego)
      if (p) return p
    } catch (e) {
      log.warn(`[gacha] Supercell (${juego.juego}): ${errMsg(e)}`)
    }
  }
  return null
}

export async function listaDeJuegos() {
  return juegosDisponibles()
}

/** Vuelve a leer todas las fuentes (solo owners). */
export async function actualizarSupercell() {
  estado.clear()
  const informe: { juego: string; ok: boolean; detalle: string }[] = []
  for (const [nombre, tarea] of [[JUEGO_BRAWL, sincronizarBrawl], [JUEGO_CLASH_ROYALE, sincronizarClashRoyale]] as const) {
    try {
      const r = await tarea()
      informe.push({ juego: nombre, ok: true, detalle: `fuente ${r.total}, nuevos ${r.nuevos}` })
    } catch (e) {
      informe.push({ juego: nombre, ok: false, detalle: errMsg(e) })
    }
  }
  await Promise.allSettled(FUENTES_WIKI.map(cargarFuente))
  for (const f of FUENTES_WIKI) {
    const e = estado.get(f.id)
    informe.push(e?.ok
      ? { juego: f.juego, ok: true, detalle: `${e.personajes.length} personajes con imagen (${(e.base || '').replace('https://', '')})` }
      : { juego: f.juego, ok: false, detalle: e?.motivo || 'sin respuesta' })
  }
  return informe
}

export function resumenFuentes() {
  const filas: { juego: string; emoji: string; activa: boolean; guardados: number; detalle: string }[] = []
  for (const j of JUEGOS_BASE) filas.push({ juego: j.juego, emoji: j.emoji, activa: contarJuego(j.juego) > 0, guardados: contarJuego(j.juego), detalle: 'guardados en la base' })
  for (const f of FUENTES_WIKI) {
    const e = estado.get(f.id)
    filas.push({
      juego: f.juego, emoji: f.emoji, activa: !!e?.ok, guardados: contarJuego(f.juego),
      detalle: !e ? 'sin probar todavía' : e.ok ? `${e.personajes.length} disponibles en ${(e.base || '').replace('https://', '')}` : `ignorada: ${e.motivo}`
    })
  }
  return filas
}
