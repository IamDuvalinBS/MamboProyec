// GachaBase: TODO el gacha de waifus en un solo archivo (base + datos + reglas + motor + harem).
// Contiene: base (guardado al apagar + servidor de /col/<token>), datos (Mongo), reglas, imágenes, motor de tiradas,
// harem en HTML (plantilla, temas, miniaturas, botones), .rw/.c y la tienda de regalos.
// Aquí vive la LÓGICA; los comandos (rw, c, harem, waifushop, waifucomprar, waifudar) están en src/gacha.ts.
// Variables: HTML_BASE_URL · HTML_PORT · GACHA_HTML_SERVIDOR=0 · RENDER_EXTERNAL_URL. Miniaturas: npm i @napi-rs/canvas (opcional).
import { anotarGasto } from './profile.js'
import { decorarNavidad, esTemporadaNavidena, TEMA_NAVIDAD } from './NavidadHtml.js'
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { config, ROOT } from './config.js'
import { log, errMsg } from './logger.js'
import { col } from './database.js'
import { fmt, money, getContext, formatTime, getTarget } from './utils.js'
import { generateWAMessageFromContent, prepareWAMessageMedia } from './baileys.js'
import type { Ctx, Msg, Sock, Plugin } from './types.js'

// ═══════════ gacha-base.ts (antes core/gacha-base.ts) ═══════════
// Base del gacha (UN solo archivo en core; no hace falta editar ningún otro archivo de core).
//  · flushHooks  → el gacha registra aquí su guardado; se ejecuta al apagar / reiniciar el bot.
//  · publicarHtml → publica el HTML del harem en /col/<token> (30 min de vida) y devuelve su URL.
//  · Se monta solo en el servidor principal del bot (sin editar core/server.ts) y, si hay HTML_BASE_URL, en un servidor aparte (HTML_PORT, 8787).
//    Variables: HTML_BASE_URL (URL pública) · HTML_PORT · GACHA_HTML_SERVIDOR=0 (sin servidor aparte). En Render se usa RENDER_EXTERNAL_URL.

// ═════════ Guardado al apagar ═════════
export const flushHooks: (() => Promise<unknown>)[] = []
const flush = () => Promise.all(flushHooks.map(h => h().catch(() => {})))

for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => { flush().finally(() => process.kill(process.pid, s)) })

// .update / reinicios llaman a process.exit: se espera (máx. 4 s) a que el gacha termine de guardar
const exitOriginal = process.exit.bind(process)
let saliendo = false
process.exit = ((code?: number) => {
  if (saliendo) return undefined as never // ya se está guardando para salir (máx. 4 s)
  saliendo = true
  Promise.race([flush(), new Promise(r => setTimeout(r, 4000))]).finally(() => exitOriginal(code))
  return undefined as never
}) as typeof process.exit

// ═════════ Páginas HTML ═════════
const paginas = new Map<string, { html: string; vence: number }>()
const VIDA_MS = 30 * 60_000
const BASE_PROPIA = (process.env.HTML_BASE_URL || '').replace(/\/+$/, '')
const BASE = BASE_PROPIA || (process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '')
const PUERTO = Number(process.env.HTML_PORT || 8787)

/** Publica el HTML y devuelve su URL (o null si no hay URL pública configurada). */
export function publicarHtml(html: string): string | null {
  if (!BASE) return null
  const token = crypto.randomBytes(12).toString('hex')
  paginas.set(token, { html, vence: Date.now() + VIDA_MS })
  return `${BASE}/col/${token}`
}

setInterval(() => {
  const ahora = Date.now()
  for (const [t, p] of paginas) if (p.vence < ahora) paginas.delete(t)
}, 5 * 60_000).unref()

function atender(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  const m = /^\/col\/([a-f0-9]{24})$/.exec((req.url || '').split('?')[0])
  if (!m) return false
  const p = paginas.get(m[1])
  if (!p || p.vence < Date.now()) {
    res.writeHead(410, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Enlace expirado, vuelve a pedir tu colección')
    return true
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, max-age=600', 'access-control-allow-origin': '*' })
  res.end(p.html)
  return true
}

// Se engancha a las peticiones de cualquier servidor http (incluido el del bot) y atiende /col/<token> antes que nadie
const emitOriginal = http.Server.prototype.emit
http.Server.prototype.emit = function (this: http.Server, event: string | symbol, ...args: any[]) {
  if (event === 'request' && atender(args[0], args[1])) return true
  return emitOriginal.call(this, event, ...args)
} as typeof http.Server.prototype.emit

// Servidor aparte, solo con HTML_BASE_URL y si el puerto no es el del bot
if (BASE_PROPIA && process.env.GACHA_HTML_SERVIDOR !== '0' && PUERTO !== config.port) {
  http
    .createServer((req, res) => { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('No encontrado') })
    .on('error', err => log.error('Servidor HTML del gacha:', err.message))
    .listen(PUERTO, () => log.info(`[gacha] Colecciones servidas en el puerto ${PUERTO} (base: ${BASE})`))
}


// ═══════════ datos.ts (antes src/gacha/datos.ts) ═══════════
// Datos del gacha. Usa las MISMAS colecciones de Mongo que MaxiProyec, así que los personajes,
// colecciones, niveles e inventarios de siempre funcionan sin migrar nada:
//   gacha_personajes  -> catálogo (solo lectura aquí)
//   gacha_propiedad   -> quién tiene qué personaje (nivel, estrellas)
//   gacha_inventario  -> ítems por usuario (sellos, tickets, fragmentos, pity, comida...)
//   gacha_niveles_log -> historial de niveles
// Todo se carga a memoria una vez y se guarda en lote (igual que el motor de Maxi).

/** Categorías que este bot tiene activas. Al portar pokemon/brawler/etc. se agregan aquí y en CAT (reglas.ts). */
const CATEGORIAS_ACTIVAS = ['waifu', 'supercell']

const COL = {
  personajes: 'gacha_personajes',
  propiedad: 'gacha_propiedad',
  inventario: 'gacha_inventario',
  nivelesLog: 'gacha_niveles_log'
} as const

interface Personaje {
  id: number
  categoria: string
  clave: string
  nombre: string
  serie: string
  genero: string
  rareza: string
  valor: number
  img: string
  stats: any
  meta: any
  creado: number
}
interface Propiedad {
  usuario: string
  char_id: number
  obtenido: number
  nivel: number
  estrellas: number
}
/** Personaje tal como lo tiene un usuario */
type PersonajeDeUsuario = Personaje & { obtenido: number; nivel: number; estrellas: number }

const RANGO_RAREZA: Record<string, number> = {
  'Común': 1, 'Poco común': 2, 'Rara': 3, 'Súper rara': 4, 'Épica': 5, 'Mítica': 6, 'Legendaria': 7, 'Ultra legendaria': 8
}
const rangoDeRareza = (rareza: string) => RANGO_RAREZA[rareza] || 1

const HISTORIAL_NIVELES = 25
const RETARDO_GUARDADO_MS = 500
const LOTE_MONGO = 500

const personajes = new Map<number, Personaje>()
const porCategoria = new Map<string, Personaje[]>()
const propiedad = new Map<string, Map<number, Propiedad>>() // usuario -> personaje -> fila
const duenos = new Map<number, Map<string, Propiedad>>() // personaje -> usuario -> fila
const inventario = new Map<string, Map<string, number>>() // usuario -> ítem -> cantidad
const registroNiveles = new Map<string, any>()

const ahora = () => Math.floor(Date.now() / 1000)
const clon = <T>(v: T): T => (v == null ? v : structuredClone(v))
const nivelGuardado = (valor: unknown, porDefecto = 1) => {
  if (valor === null || valor === undefined || valor === '') return porDefecto
  const n = Number(valor)
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : porDefecto
}
const porValor = (a: Personaje, b: Personaje) => b.valor - a.valor || a.id - b.id
const copia = <E extends object = {}>(fila: Personaje | undefined | null, extra?: E) =>
  (fila ? { ...fila, stats: clon(fila.stats), meta: clon(fila.meta), ...extra } : null) as (Personaje & E) | null

// ═════════ Carga ═════════
let listo: Promise<void> | null = null

/** Espera a que el gacha esté cargado en memoria (la primera vez lo carga desde Mongo). */
function gachaListo(): Promise<void> {
  return (listo ??= cargar().catch(err => {
    listo = null
    log.error('Gacha: no se pudo cargar desde MongoDB:', errMsg(err))
    throw err
  }))
}

async function cargar() {
  const filtro = { categoria: { $in: CATEGORIAS_ACTIVAS } }
  const [docsPersonajes, docsPropiedad, docsInventario, docsNiveles] = await Promise.all([
    col(COL.personajes).find(filtro).toArray(),
    col(COL.propiedad).find({}).toArray(),
    col(COL.inventario).find({}).toArray(),
    col(COL.nivelesLog).find(filtro).toArray().catch(() => [])
  ])

  personajes.clear(); porCategoria.clear(); propiedad.clear(); duenos.clear(); inventario.clear(); registroNiveles.clear()

  for (const d of docsPersonajes as any[]) {
    const fila: Personaje = {
      id: Number(d._id), categoria: d.categoria, clave: String(d.clave), nombre: d.nombre,
      serie: d.serie ?? '', genero: d.genero ?? '', rareza: d.rareza ?? 'Común',
      valor: Number(d.valor) || 0, img: d.img, stats: d.stats ?? null, meta: d.meta ?? null,
      creado: Number(d.creado) || ahora()
    }
    personajes.set(fila.id, fila)
    let lista = porCategoria.get(fila.categoria)
    if (!lista) porCategoria.set(fila.categoria, (lista = []))
    lista.push(fila)
  }

  const filas = (docsPropiedad as any[]).sort((a, b) => (a.obtenido || 0) - (b.obtenido || 0))
  for (const d of filas) {
    const charId = Number(d.char_id)
    if (!personajes.has(charId)) continue // personaje de una categoría que este bot aún no usa
    const f: Propiedad = {
      usuario: d.usuario, char_id: charId, obtenido: Number(d.obtenido) || 0,
      nivel: nivelGuardado(d.nivel), estrellas: Number(d.estrellas) || 0
    }
    let m = propiedad.get(f.usuario)
    if (!m) propiedad.set(f.usuario, (m = new Map()))
    let o = duenos.get(charId)
    if (!o) duenos.set(charId, (o = new Map()))
    m.set(charId, f)
    o.set(f.usuario, f)
  }

  for (const d of docsInventario as any[]) {
    let m = inventario.get(d.usuario)
    if (!m) inventario.set(d.usuario, (m = new Map()))
    m.set(d.item, Number(d.cantidad) || 0)
  }

  for (const d of docsNiveles as any[]) {
    const { _id, ...resto } = d
    registroNiveles.set(String(_id), { ...resto, historial: Array.isArray(resto.historial) ? resto.historial : [] })
  }

  log.ok(`Gacha cargado: ${personajes.size} personajes, ${propiedad.size} coleccionistas`)
}

// ═════════ Guardado en lote ═════════
let sucio = new Map<string, Set<string>>()
let temporizador: ReturnType<typeof setTimeout> | null = null
let escribiendo: Promise<void> | null = null

function marcar(coleccion: string, id: string | number) {
  let s = sucio.get(coleccion)
  if (!s) sucio.set(coleccion, (s = new Set()))
  s.add(String(id))
  programar(RETARDO_GUARDADO_MS)
}

function programar(ms: number) {
  if (temporizador) return
  temporizador = setTimeout(() => {
    temporizador = null
    guardarGacha().catch(() => {})
  }, ms)
}

function documento(coleccion: string, id: string): Record<string, any> | null {
  const i = id.indexOf('|')
  if (coleccion === COL.propiedad) {
    const usuario = id.slice(0, i)
    const charId = Number(id.slice(i + 1))
    const f = propiedad.get(usuario)?.get(charId)
    return f ? { _id: id, usuario, char_id: charId, obtenido: f.obtenido, nivel: f.nivel, estrellas: f.estrellas || 0 } : null
  }
  if (coleccion === COL.inventario) {
    const usuario = id.slice(0, i)
    const item = id.slice(i + 1)
    const cantidad = inventario.get(usuario)?.get(item)
    return cantidad === undefined ? null : { _id: id, usuario, item, cantidad }
  }
  if (coleccion === COL.nivelesLog) {
    const r = registroNiveles.get(id)
    return r ? { _id: id, ...clon(r) } : null
  }
  return null
}

/** Guarda en Mongo todo lo pendiente (se llama solo, y también al apagar/reiniciar el bot). */
async function guardarGacha(): Promise<void> {
  if (temporizador) { clearTimeout(temporizador); temporizador = null }
  while (escribiendo) await escribiendo.catch(() => {})
  if (!sucio.size) return
  const lote = sucio
  sucio = new Map()
  const actual = (escribiendo = (async () => {
    try {
      for (const [coleccion, ids] of lote) {
        const ops: any[] = []
        for (const id of ids) {
          const doc = documento(coleccion, id)
          ops.push(doc
            ? { replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true } }
            : { deleteOne: { filter: { _id: id } } })
        }
        for (let i = 0; i < ops.length; i += LOTE_MONGO) await col(coleccion).bulkWrite(ops.slice(i, i + LOTE_MONGO), { ordered: false })
      }
    } catch (err) {
      log.error('Error guardando datos del gacha (reintento en 2.5 s):', errMsg(err))
      for (const [coleccion, ids] of lote) for (const id of ids) marcar(coleccion, id)
      programar(RETARDO_GUARDADO_MS * 5)
    }
  })())
  try { await actual } finally { if (escribiendo === actual) escribiendo = null }
}

// Que .update / reinicios / SIGTERM no pierdan lo que aún no se ha escrito
flushHooks.push(guardarGacha)

// ═════════ Registro de niveles ═════════
function registrarNivel(usuario: string, charId: number, antes: number, despues: number, via: string) {
  const id = `${usuario}|${charId}`
  const p = personajes.get(charId)
  const previo = registroNiveles.get(id)
  const r = previo
    ? { ...previo, historial: [...previo.historial] }
    : { usuario, char_id: charId, categoria: p?.categoria ?? null, nombre: p?.nombre ?? null, nivel: despues, historial: [] as any[] }
  r.nivel = despues
  r.actualizado = ahora()
  r.historial.push({ de: antes, a: despues, via, fecha: ahora() })
  if (r.historial.length > HISTORIAL_NIVELES) r.historial = r.historial.slice(-HISTORIAL_NIVELES)
  registroNiveles.set(id, r)
  marcar(COL.nivelesLog, id)
}

function olvidarNivel(usuario: string, charId: number) {
  const id = `${usuario}|${charId}`
  if (registroNiveles.delete(id)) marcar(COL.nivelesLog, id)
}

function agregarPropiedad(f: Propiedad) {
  let m = propiedad.get(f.usuario)
  if (!m) propiedad.set(f.usuario, (m = new Map()))
  let d = duenos.get(f.char_id)
  if (!d) duenos.set(f.char_id, (d = new Map()))
  m.set(f.char_id, f)
  d.set(f.usuario, f)
  marcar(COL.propiedad, `${f.usuario}|${f.char_id}`)
  if (f.nivel > 0) registrarNivel(f.usuario, f.char_id, 0, f.nivel, 'obtenido')
  else olvidarNivel(f.usuario, f.char_id)
}

// ═════════ Personajes ═════════
function personajePorId(id: number | string) {
  return copia(personajes.get(Number(id)))
}

function personajeAleatorio(categoria: string, { soloLibres = false } = {}) {
  const lista = porCategoria.get(categoria)
  if (!lista || !lista.length) return null
  const libre = (f: Personaje) => !duenos.has(f.id)
  const azar = () => lista[Math.floor(Math.random() * lista.length)]
  if (soloLibres) {
    for (let i = 0; i < 5; i++) {
      const f = azar()
      if (libre(f)) return copia(f)
    }
    const libres = lista.filter(libre)
    if (libres.length) return copia(libres[Math.floor(Math.random() * libres.length)])
  }
  return copia(azar())
}

function personajeAleatorioMinRareza(categoria: string, rangoMinimo: number, { soloLibres = false, excluirDe = null as string | null } = {}) {
  const lista = porCategoria.get(categoria)
  if (!lista || !lista.length) return null
  const candidatos = lista.filter(f => {
    if (rangoDeRareza(f.rareza) < rangoMinimo) return false
    if (soloLibres && duenos.has(f.id)) return false
    if (excluirDe && propiedad.get(excluirDe)?.has(f.id)) return false
    return true
  })
  if (!candidatos.length) return null
  return copia(candidatos[Math.floor(Math.random() * candidatos.length)])
}

/** Lista original (sin copiar): solo para leer. */
const filasPersonajes = (categoria: string): readonly Personaje[] => porCategoria.get(categoria) || []

const contarPersonajes = (categoria: string) => porCategoria.get(categoria)?.length || 0

type DatosPersonaje = Pick<Personaje, 'categoria' | 'clave' | 'nombre' | 'img'> & Partial<Pick<Personaje, 'serie' | 'genero' | 'rareza' | 'valor' | 'stats' | 'meta'>>

/** Busca un personaje por categoría y clave (copia), o null. */
const personajePorClave = (categoria: string, clave: string) => copia(porCategoria.get(categoria)?.find(f => f.clave === clave))

/**
 * Crea un personaje nuevo en el catálogo compartido (misma colección que usa Maxi).
 * Usa insertOne para no pisar nunca un personaje que el otro bot haya creado al mismo tiempo; si el ID ya existe, reintenta con el siguiente.
 */
let colaCreacion: Promise<unknown> = Promise.resolve()
function crearPersonajeNuevo(datos: DatosPersonaje): Promise<Personaje | null> {
  const turno = colaCreacion.then(() => crearPersonajeInterno(datos))
  colaCreacion = turno.catch(() => {})
  return turno
}

async function crearPersonajeInterno(datos: DatosPersonaje): Promise<Personaje | null> {
  if (!datos.categoria || datos.clave == null || !datos.nombre || !datos.img) return null
  const existente = porCategoria.get(datos.categoria)?.find(f => f.clave === String(datos.clave))
  if (existente) return copia(existente)
  for (let intento = 0; intento < 6; intento++) {
    const ultimo = await col(COL.personajes).find({}, { projection: { _id: 1 } }).sort({ _id: -1 }).limit(1).toArray()
    const enMemoria = Math.max(0, ...personajes.keys())
    const id = Math.max(Number(ultimo[0]?._id) || 0, enMemoria) + 1
    const fila: Personaje = {
      id, categoria: datos.categoria, clave: String(datos.clave), nombre: datos.nombre, serie: datos.serie ?? '', genero: datos.genero ?? '',
      rareza: datos.rareza ?? 'Común', valor: Number.isFinite(datos.valor) ? Math.round(datos.valor as number) : 1000, img: datos.img,
      stats: datos.stats ? clon(datos.stats) : null, meta: datos.meta ? clon(datos.meta) : null, creado: ahora()
    }
    try {
      await col(COL.personajes).insertOne({ _id: id as any, categoria: fila.categoria, clave: fila.clave, nombre: fila.nombre, serie: fila.serie, genero: fila.genero, rareza: fila.rareza, valor: fila.valor, img: fila.img, stats: fila.stats, meta: fila.meta, creado: fila.creado })
    } catch (err: any) {
      if (err?.code === 11000) continue
      throw err
    }
    personajes.set(fila.id, fila)
    let lista = porCategoria.get(fila.categoria)
    if (!lista) porCategoria.set(fila.categoria, (lista = []))
    lista.push(fila)
    return copia(fila)
  }
  return null
}

// ═════════ Propiedad ═════════
function propietarios(charId: number | string): string[] {
  const d = duenos.get(Number(charId))
  return d ? [...d.values()].sort((a, b) => a.obtenido - b.obtenido).map(f => f.usuario) : []
}

const leTiene = (usuario: string, charId: number | string) => !!propiedad.get(usuario)?.has(Number(charId))

/** 'ok' | 'repetido' (ya lo tenías) | 'ocupado' (lo tiene otra persona) */
function reclamar(usuario: string, personaje: { id: number }, nivel = 0): 'ok' | 'repetido' | 'ocupado' {
  if (leTiene(usuario, personaje.id)) return 'repetido'
  if (propietarios(personaje.id).length) return 'ocupado'
  agregarPropiedad({ usuario, char_id: Number(personaje.id), obtenido: ahora(), nivel: nivelGuardado(nivel, 0), estrellas: 0 })
  return 'ok'
}

function filasDe(usuario: string, categoria: string) {
  const out: { p: Personaje; prop: Propiedad }[] = []
  const m = propiedad.get(usuario)
  if (!m) return out
  for (const [charId, prop] of m) {
    const p = personajes.get(charId)
    if (p && p.categoria === categoria) out.push({ p, prop })
  }
  return out
}

const conDatosDeUsuario = (p: Personaje, prop: Propiedad) => copia(p, { obtenido: prop.obtenido, nivel: prop.nivel, estrellas: prop.estrellas || 0 })!

function coleccionDe(usuario: string, categoria: string, limite = 15, desplazamiento = 0): PersonajeDeUsuario[] {
  return filasDe(usuario, categoria)
    .sort((a, b) => porValor(a.p, b.p))
    .slice(desplazamiento, desplazamiento + limite)
    .map(({ p, prop }) => conDatosDeUsuario(p, prop))
}

function contarColeccion(usuario: string, categoria: string) {
  const filas = filasDe(usuario, categoria)
  return { n: filas.length, total: filas.reduce((a, f) => a + f.p.valor, 0) }
}

/** El personaje indicado, o (sin ID) el de mayor nivel del usuario. */
function mejorDe(usuario: string, categoria: string, charId: number | null = null): PersonajeDeUsuario | null {
  if (charId) {
    const prop = propiedad.get(usuario)?.get(Number(charId))
    const p = prop && personajes.get(Number(charId))
    if (!p || p.categoria !== categoria) return null
    return conDatosDeUsuario(p, prop)
  }
  const filas = filasDe(usuario, categoria).sort((a, b) => b.prop.nivel - a.prop.nivel || porValor(a.p, b.p))
  return filas.length ? conDatosDeUsuario(filas[0].p, filas[0].prop) : null
}

function setNivel(usuario: string, charId: number, nivel: number, via = 'subida') {
  const f = propiedad.get(usuario)?.get(Number(charId))
  if (!f) return
  const previo = f.nivel
  f.nivel = nivel
  marcar(COL.propiedad, `${usuario}|${f.char_id}`)
  if (nivel !== previo) registrarNivel(usuario, f.char_id, previo, nivel, via)
}

// ═════════ Inventario ═════════
const cantidadItem = (usuario: string, item: string) => inventario.get(usuario)?.get(item) || 0

function fijarItem(usuario: string, item: string, cantidad: number) {
  let m = inventario.get(usuario)
  if (!m) inventario.set(usuario, (m = new Map()))
  m.set(item, cantidad)
  marcar(COL.inventario, `${usuario}|${item}`)
}

function sumarItem(usuario: string, item: string, delta: number) {
  fijarItem(usuario, item, (inventario.get(usuario)?.get(item) || 0) + delta)
}

function fijarCantidadItem(usuario: string, item: string, cantidad: number) {
  const delta = cantidad - cantidadItem(usuario, item)
  if (delta) sumarItem(usuario, item, delta)
}


// ═══════════ reglas.ts (antes src/gacha/reglas.ts) ═══════════
// Reglas del gacha (portadas de MaxiProyec 2.0, mismos números y mismos ítems de inventario):
// categorías, niveles/estadísticas, tienda de regalos, sellos, tickets, reliquias, garantía (pity),
// destacado semanal, karma y los bloques de texto de cada personaje.

// ═════════ Ajustes ═════════
const COOLDOWN_TIRADA_MS = 20 * 60 * 1000
const PITY_TIRADAS = 25
const PITY_RANGO_MINIMO = 5
const PROBABILIDAD_BANNER = 0.12
const ZONA_HORARIA = 'America/Mexico_City'

function semilla(texto: unknown): number {
  let h = 2166136261
  for (const c of String(texto)) {
    h ^= c.codePointAt(0)!
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

const fechaLocal = (ms = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_HORARIA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))

function diasDesdeEpoca(ms = Date.now()) {
  const [a, m, d] = fechaLocal(ms).split('-').map(Number)
  return Math.floor(Date.UTC(a, m - 1, d) / 86400000)
}

const claveSemana = (ms = Date.now()) => Math.floor((diasDesdeEpoca(ms) + 3) / 7)

/** Enganches: src/gacha/misiones.ts registra el avance; las estadísticas (insignias) aún no existen. */
const ganchos = {
  actividad: async (_datos: { reply: (c: any, e?: any) => Promise<any>; sender: string; eventos: any[] }): Promise<void> => {},
  estadistica: (_sender: string, _clave: string, _cantidad: number): void => {}
}

// ═════════ Categorías ═════════
// Los comandos van SIN prefijo; se les antepone el prefijo con el que escribió la persona.
interface Categoria {
  clave: string; unidad: string; mejorado: string; emoji: string; titulo: string; singular: string; indef: string
  art: string; de: string; al: string; plural: string; unidades: string; reclamado: string
  rollCmd: string; claimCmd: string; coleccionCmd: string; topCmd: string; ticketCmd: string
  tituloColeccion: string; etiquetaTotal: string; etiquetaTickets: string; tituloLista: string
  emojiTotal: string; emojiValor: string; emojiLista: string
  descripcionColeccion: (p: string) => string
  subirNivel: (p: string) => string
}

const CAT: Record<string, Categoria> = {
  waifu: {
    clave: 'waifu', unidad: 'waifu', mejorado: 'WAIFU MEJORADA', emoji: '🌸', titulo: 'WAIFU', singular: 'waifu', indef: 'una waifu',
    art: 'la', de: 'de la', al: 'a la', plural: 'waifus', unidades: 'waifus', reclamado: 'WAIFU RECLAMADA',
    rollCmd: 'rw', claimCmd: 'c', coleccionCmd: 'harem', topCmd: 'waifutop', ticketCmd: 'ticket',
    tituloColeccion: 'TU HAREM', etiquetaTotal: 'Total de tus waifus', etiquetaTickets: 'Tickets de waifus', tituloLista: 'WAIFUS - DATOS',
    emojiTotal: '💖', emojiValor: '💎', emojiLista: '📜',
    descripcionColeccion: p => `Aquí aparecen todas las waifus que has reclamado. Para conseguir más usa *${p}rw*.`,
    subirNivel: p => `Para subirlas de nivel usa *${p}waifushop* y *${p}waifudar <número> <ID>*.`
  },
  supercell: {
    clave: 'supercell', unidad: 'personaje de Supercell', mejorado: 'PERSONAJE MEJORADO', emoji: '🌟', titulo: 'SUPERCELL',
    singular: 'personaje de Supercell', indef: 'un personaje de Supercell', art: 'el', de: 'del', al: 'al',
    plural: 'personajes de Supercell', unidades: 'personajes de Supercell', reclamado: 'PERSONAJE RECLUTADO',
    rollCmd: 'supercell', claimCmd: 'reclutar', coleccionCmd: 'missupercell', topCmd: 'supertop', ticketCmd: 'ticketsc',
    tituloColeccion: 'TUS PERSONAJES SUPERCELL', etiquetaTotal: 'Total de tus personajes', etiquetaTickets: 'Tickets de Supercell', tituloLista: 'SUPERCELL - DATOS',
    emojiTotal: '🎮', emojiValor: '💰', emojiLista: '⚔️',
    descripcionColeccion: p => `Aquí aparecen los personajes de Brawl Stars, Clash Royale y del resto del mundo Supercell que has reclutado. Para conseguir más usa *${p}supercell*.`,
    subirNivel: p => `Para subirlos de nivel usa *${p}supertienda* y *${p}supermejorar <número> <ID>*.`
  }
}

// ═════════ Niveles y estadísticas ═════════
const NIVEL_MAX: Record<string, number> = { waifu: 50, supercell: 30 }
const TIENE_NIVELES = (categoria: string) => categoria in NIVEL_MAX
const NIVEL_INICIAL = 0

const MAX_ESTRELLAS = 5
const NIVELES_POR_ESTRELLA = 10
const BONO_POR_ESTRELLA = 0.08
const ITEM_FRAGMENTO = 'fragmentos'

const hashTope = (texto: string) => {
  let h = 2166136261
  for (const c of String(texto)) {
    h ^= c.codePointAt(0)!
    h = Math.imul(h, 16777619) >>> 0
  }
  h ^= h >>> 15
  h = Math.imul(h, 2246822519) >>> 0
  h ^= h >>> 13
  return h >>> 0
}

function nivelTopeBase(categoria: string, id: number) {
  const max = NIVEL_MAX[categoria]
  if (!max) return 1
  const min = Math.min(max, Math.max(5, Math.round(max * 0.2)))
  return min + (hashTope(`${categoria}:${id}`) % (max - min + 1))
}

const nivelTopeDe = (categoria: string, p: { id?: number; nivel?: number; estrellas?: number } | null = null) => {
  if (!p || p.id === undefined) return NIVEL_MAX[categoria]
  const sobrante = (Number(p.nivel) || 0) - NIVELES_POR_ESTRELLA * Math.min(MAX_ESTRELLAS, p.estrellas || 0)
  return Math.max(nivelTopeBase(categoria, p.id), sobrante)
}

const nivelMaxDe = (categoria: string, estrellas = 0, p: { id?: number; nivel?: number; estrellas?: number } | null = null) =>
  nivelTopeDe(categoria, p) + NIVELES_POR_ESTRELLA * Math.min(MAX_ESTRELLAS, estrellas || 0)

const RAREZA_NOMBRES: Record<number, string> = { 1: 'Común', 2: 'Poco común', 3: 'Rara', 4: 'Súper rara', 5: 'Épica', 6: 'Mítica', 7: 'Legendaria' }
const estrellasTexto = (n: number) => (n ? '★'.repeat(n) : '')

const RANGO_STATS: Record<string, number> = {
  'Común': 1, 'Poco común': 2, 'Rara': 3, 'Súper rara': 4, 'Épica': 5, 'Mítica': 6, 'Legendaria': 7, 'Ultra legendaria': 7
}

interface Stats { hp: number; atk: number; def: number; spe: number; tipos?: string[] }

function estadisticasDeRango(clave: string, rango: number): Stats {
  const j = (n: number) => semilla(`${clave}:${n}`) % 21
  return { hp: 60 + rango * 11 + j(1), atk: 60 + rango * 9 + j(2), def: 55 + rango * 8 + j(3), spe: 60 + rango * 7 + j(4), tipos: [] }
}

const statsBase = (p: Pick<Personaje, 'stats' | 'categoria' | 'clave' | 'id' | 'rareza'>): Stats =>
  p.stats || estadisticasDeRango(`${p.categoria}:${p.clave ?? p.id}`, RANGO_STATS[p.rareza] || 1)

const CRECIMIENTO_NIVEL = 2.45
const BONO_NIVEL_EXTRA = 0.02

function statsEfectivas(p: Pick<Personaje, 'stats' | 'categoria' | 'clave' | 'id' | 'rareza'> & { estrellas?: number }, nivel = 1) {
  const s = statsBase(p)
  const L = Math.max(1, nivel)
  const max = NIVEL_MAX[p.categoria] || 50
  const estrellas = 1 + BONO_POR_ESTRELLA * Math.min(MAX_ESTRELLAS, p.estrellas || 0)
  const dentro = Math.min(L, max) - 1
  const extra = Math.max(0, L - max)
  const f = (1 + (CRECIMIENTO_NIVEL * dentro) / Math.max(1, max - 1) + BONO_NIVEL_EXTRA * extra) * estrellas
  const calcular = (base: number) => Math.max(1, Math.round(base * f))
  return { hp: calcular(s.hp), atk: calcular(s.atk), def: calcular(s.def), spe: calcular(s.spe), tipos: s.tipos || [], nivel: L }
}

const FRAGMENTOS_POR_RAREZA: Record<string, number> = {
  'Común': 1, 'Poco común': 1, 'Rara': 2, 'Súper rara': 2, 'Épica': 3, 'Mítica': 4, 'Legendaria': 5, 'Ultra legendaria': 6
}

function darFragmentos(sender: string, cantidad: number) {
  if (cantidad > 0) sumarItem(sender, ITEM_FRAGMENTO, cantidad)
  return cantidadItem(sender, ITEM_FRAGMENTO)
}

// ═════════ Reliquias (efectos de eventos de Maxi; si el usuario no tiene ninguna, no cambia nada) ═════════
const tieneReliquia = (usuario: string, id: string) => cantidadItem(usuario, `reliquia:${id}`) > 0
const probSelloExtra = (usuario: string) => (tieneReliquia(usuario, 'cempasuchil') ? 0.1 : 0)
const multFragmentos = (usuario: string) => (tieneReliquia(usuario, 'linterna') ? 1.5 : 1)
const pityMaximoDe = (usuario: string) => (tieneReliquia(usuario, 'telarana') ? 18 : PITY_TIRADAS)
const factorCooldown = (usuario: string) => (tieneReliquia(usuario, 'corona') ? 0.7 : 1)
const probBannerDe = (usuario: string) => (tieneReliquia(usuario, 'corona') ? Math.min(0.5, PROBABILIDAD_BANNER * 2) : PROBABILIDAD_BANNER)

// ═════════ Sellos de Reclamo (la waifu gasta uno por tirada) ═════════
const NOMBRE_SELLO = 'Sello de Reclamo'
const NOMBRE_SELLOS = 'Sellos de Reclamo'
const EMOJI_SELLO = '🔖'
const SELLOS_INICIALES = 3
const SELLOS_MAXIMOS = 50
const PROBABILIDAD_SELLO = 0.35
const VERSION_REINICIO_SELLOS = 2
const ITEM_SELLO = 'sello:reclamo'
const ITEM_SELLO_INICIO = 'sello:inicio'

const requiereSello = (categoria: string) => categoria === 'waifu'

function asegurarInicio(usuario: string) {
  if (cantidadItem(usuario, ITEM_SELLO_INICIO) >= VERSION_REINICIO_SELLOS) return
  fijarCantidadItem(usuario, ITEM_SELLO, SELLOS_INICIALES)
  fijarCantidadItem(usuario, ITEM_SELLO_INICIO, VERSION_REINICIO_SELLOS)
}

function sellosDe(usuario: string) {
  asegurarInicio(usuario)
  return cantidadItem(usuario, ITEM_SELLO)
}

function darSellos(usuario: string, cantidad: number) {
  const actual = sellosDe(usuario)
  const sumar = Math.max(0, Math.min(cantidad, SELLOS_MAXIMOS - actual))
  if (sumar) sumarItem(usuario, ITEM_SELLO, sumar)
  return { agregados: sumar, total: actual + sumar }
}

function gastarSello(usuario: string) {
  if (sellosDe(usuario) < 1) return false
  sumarItem(usuario, ITEM_SELLO, -1)
  return true
}

const probabilidadSelloDe = (usuario: string) => Math.min(1, PROBABILIDAD_SELLO + probSelloExtra(usuario))

function sorteoSello(usuario: string) {
  if (Math.random() >= probabilidadSelloDe(usuario)) return false
  return darSellos(usuario, 1).agregados > 0
}

// ═════════ Tickets ═════════
const PROBABILIDAD_TICKET = 0.01
const itemTicket = (categoria: string) => `ticket:${categoria}`
const ticketsDe = (usuario: string, categoria: string) => cantidadItem(usuario, itemTicket(categoria))

function sorteoTicket(usuario: string, categoria: string) {
  if (Math.random() >= PROBABILIDAD_TICKET) return false
  sumarItem(usuario, itemTicket(categoria), 1)
  return true
}

// ═════════ Karma (solo lectura: Mambo aún no lo tiene, pero la colección `karma` de Maxi sigue en la base) ═════════
interface NivelKarma { min: number; banner: number; legendario: number; rerollComun: [number, number, number] | null }
const NIVELES_KARMA: NivelKarma[] = [
  { min: 100, banner: 1.5, legendario: 0.04, rerollComun: null },
  { min: 80, banner: 1.2, legendario: 0.02, rerollComun: null },
  { min: 50, banner: 1, legendario: 0, rerollComun: null },
  { min: 30, banner: 0.7, legendario: 0, rerollComun: [0.4, 2, 3] },
  { min: 0, banner: 0, legendario: 0, rerollComun: [0.9, 8, 1] }
]
const KARMA_INICIAL = 100
const cacheKarma = new Map<string, { valor: number; hasta: number }>()

async function nivelKarma(jid: string): Promise<NivelKarma> {
  let valor = cacheKarma.get(jid)
  if (!valor || valor.hasta < Date.now()) {
    let karma = KARMA_INICIAL
    try {
      const doc = await col('karma').findOne({ _id: jid as any })
      if (doc && Number.isFinite(doc.karma)) karma = doc.karma
    } catch {}
    valor = { valor: karma, hasta: Date.now() + 60_000 }
    cacheKarma.set(jid, valor)
    if (cacheKarma.size > 2000) cacheKarma.delete(cacheKarma.keys().next().value as string)
  }
  return NIVELES_KARMA.find(n => valor!.valor >= n.min) || NIVELES_KARMA[NIVELES_KARMA.length - 1]
}

// ═════════ Garantía (pity) y destacado semanal ═════════
const cacheDestacado = new Map<string, { semana: number; id: number }>()

async function destacadoDe(categoria: string) {
  const semana = claveSemana()
  const guardado = cacheDestacado.get(categoria)
  if (guardado && guardado.semana === semana) {
    const vigente = personajePorId(guardado.id)
    if (vigente) return vigente
  }
  const todos = filasPersonajes(categoria)
  if (!todos.length) return null
  const buenos = todos.filter(f => rangoDeRareza(f.rareza) >= 3)
  const base = [...(buenos.length ? buenos : todos)].sort((a, b) => b.valor - a.valor || a.id - b.id)
  const cima = base.slice(0, Math.max(1, Math.ceil(base.length * 0.15)))
  const elegido = cima[semilla(`banner:${categoria}:${semana}`) % cima.length]
  if (elegido) cacheDestacado.set(categoria, { semana, id: elegido.id })
  return personajePorId(elegido.id)
}

const clavePity = (categoria: string) => `pity:${categoria}`
const pityDe = (usuario: string, categoria: string) => cantidadItem(usuario, clavePity(categoria))
const pityDespuesDe = (usuario: string, categoria: string, personaje: { rareza: string }) =>
  rangoDeRareza(personaje.rareza) >= PITY_RANGO_MINIMO ? 0 : pityDe(usuario, categoria) + 1

function registrarTirada(usuario: string, categoria: string, personaje: { rareza: string }) {
  if (rangoDeRareza(personaje.rareza) >= PITY_RANGO_MINIMO) fijarCantidadItem(usuario, clavePity(categoria), 0)
  else sumarItem(usuario, clavePity(categoria), 1)
}

const elegibleParaUsuario = (personaje: { id: number } | null, usuario: string) =>
  !!personaje && !leTiene(usuario, personaje.id) && !propietarios(personaje.id).length

type ViaTirada = 'normal' | 'banner' | 'pity'

async function elegirConGarantia({ categoria, sender, obtener, previo = null }: {
  categoria: string
  sender: string
  obtener: () => Promise<Personaje | null> | Personaje | null
  previo?: Personaje | null
}): Promise<{ personaje: Personaje | null; via: ViaTirada }> {
  const opciones = { soloLibres: categoria === 'waifu', excluirDe: sender }

  if (pityDe(sender, categoria) >= pityMaximoDe(sender) - 1) {
    const p = personajeAleatorioMinRareza(categoria, PITY_RANGO_MINIMO, opciones)
    if (p) return { personaje: p, via: 'pity' }
  }

  // El karma cambia la suerte del gacha (la garantía de arriba nunca se pierde).
  const karma = await nivelKarma(sender)

  if (Math.random() < Math.min(0.9, probBannerDe(sender) * karma.banner)) {
    const destacado = await destacadoDe(categoria)
    if (elegibleParaUsuario(destacado, sender)) return { personaje: destacado, via: 'banner' }
  }

  // Probabilidad extra de que la tirada sea Legendaria o mejor
  if (karma.legendario && Math.random() < karma.legendario) {
    const legendario = personajeAleatorioMinRareza(categoria, 7, opciones)
    if (legendario) return { personaje: legendario, via: 'normal' }
  }

  let personaje = previo || (await obtener())

  // Karma bajo: la tirada se repite en secreto buscando una rareza más baja
  const reintento = karma.rerollComun
  if (reintento && personaje && Math.random() < reintento[0]) {
    for (let i = 0; i < reintento[1] && rangoDeRareza(personaje.rareza) > reintento[2]; i++) {
      try {
        const otro = await obtener()
        if (otro && rangoDeRareza(otro.rareza) < rangoDeRareza(personaje.rareza)) personaje = otro
      } catch {}
    }
  }

  return { personaje, via: 'normal' }
}

// ═════════ Tienda de regalos (waifushop) ═════════
interface Tienda {
  titulo: string; emoji: string; nombre: string; plural: string
  comandoTienda: string; comandoComprar: string; comandoDar: string
  items: { nombre: string; emoji: string; precio: number; niveles: number }[]
}

const TIENDAS: Record<string, Tienda> = {
  waifu: {
    titulo: 'REGALOS WAIFU', emoji: '🎁', nombre: 'regalo', plural: 'regalos',
    comandoTienda: 'waifushop', comandoComprar: 'waifucomprar', comandoDar: 'waifudar',
    items: [
      { nombre: 'Chocolate', emoji: '🍫', precio: 1200, niveles: 1 },
      { nombre: 'Peluche', emoji: '🧸', precio: 4000, niveles: 4 },
      { nombre: 'Ramo de Flores', emoji: '💐', precio: 11000, niveles: 8 },
      { nombre: 'Anillo de Joya', emoji: '💍', precio: 32000, niveles: 15 }
    ]
  },
  supercell: {
    titulo: 'SUPERCELL COFRES', emoji: '💰', nombre: 'cofre', plural: 'cofres',
    comandoTienda: 'supertienda', comandoComprar: 'supercomprar', comandoDar: 'supermejorar',
    items: [
      { nombre: 'Bolsa de Oro', emoji: '👝', precio: 1200, niveles: 1 },
      { nombre: 'Cofre de Plata', emoji: '🥈', precio: 4500, niveles: 2 },
      { nombre: 'Cofre Dorado', emoji: '🥇', precio: 12000, niveles: 4 },
      { nombre: 'Cofre Mágico', emoji: '🔮', precio: 32000, niveles: 7 }
    ]
  }
}

const claveComida = (categoria: string, n: number) => `${categoria}:comida:${n}`
const comidaDe = (sender: string, categoria: string, n: number) => cantidadItem(sender, claveComida(categoria, n))

/** Cobra de `account.wallet`; quien llama debe hacer save(). */
function comprarComida({ categoria, sender, account, nItem, cantidad = 1 }: {
  categoria: string; sender: string; account: { wallet: number }; nItem: number; cantidad?: number
}) {
  const item = TIENDAS[categoria].items[nItem - 1]
  if (!item) return { ok: false as const, error: 'item' as const }
  const total = item.precio * cantidad
  if (account.wallet < total) return { ok: false as const, error: 'saldo' as const, item, total }
  account.wallet -= total
  void anotarGasto(sender, total)
  sumarItem(sender, claveComida(categoria, nItem), cantidad)
  return { ok: true as const, item, cantidad, total, tiene: comidaDe(sender, categoria, nItem) }
}

function darComida({ categoria, sender, nItem, charId, cantidad = 1 }: {
  categoria: string; sender: string; nItem: number; charId: number | null; cantidad?: number
}) {
  const item = TIENDAS[categoria].items[nItem - 1]
  if (!item) return { ok: false as const, error: 'item' as const }

  const p = mejorDe(sender, categoria, charId)
  if (!p) return charId ? { ok: false as const, error: 'ajeno' as const } : { ok: false as const, error: 'sinpersonajes' as const }

  const max = nivelMaxDe(categoria, p.estrellas, p)
  if (p.nivel >= max) return { ok: false as const, error: 'maximo' as const, p, max }

  const tiene = comidaDe(sender, categoria, nItem)
  if (tiene < 1) return { ok: false as const, error: 'sincomida' as const, item, p }

  const necesarias = Math.ceil((max - p.nivel) / item.niveles)
  const unidades = Math.min(cantidad, tiene, necesarias)
  const ganado = Math.min(unidades * item.niveles, max - p.nivel)
  const despues = p.nivel + ganado

  sumarItem(sender, claveComida(categoria, nItem), -unidades)
  setNivel(sender, p.id, despues)
  return {
    ok: true as const, item, p, unidades, ganado, antes: p.nivel, despues,
    restantes: tiene - unidades, stats: statsEfectivas(p, despues)
  }
}

// ═════════ Bloques de texto de un personaje ═════════
const LIMITE_CAPTION = 1000
const monto = money

const encabezado = (emoji: string, titulo: string) => `⧼${emoji}⧽ \`\`\`##\`\`\` *${titulo}*`

function fuenteDe(p: Pick<Personaje, 'categoria' | 'serie'>) {
  if (p.categoria === 'waifu' || p.categoria === 'supercell') return p.serie || 'Desconocida'
  return 'Desconocida'
}

const textoStats = (s: { hp: number; atk: number; def: number; spe: number }) => `❤️ ${s.hp}  ⚔️ ${s.atk}  🛡️ ${s.def}  💨 ${s.spe}`

function bloqueCabecera(categoria: string, titulo: string | undefined, lineas: string[] = []) {
  const cat = CAT[categoria]
  const partes = [encabezado(cat.emoji, titulo || cat.titulo)]
  if (lineas.length) partes.push('', ...lineas.map(l => (l.startsWith('>') ? l : `> ${l}`)))
  return partes.join('\n')
}

function bloqueCuriosidades(p: Personaje) {
  const lineas = [
    encabezado('🔍', 'CURIOSIDADES'),
    '',
    `🆔 *ID* ›› #${p.id}`,
    `✍🏻 *Nombre* ›› ${p.nombre}`,
    `🌐 *Fuente* ›› ${fuenteDe(p)}`
  ]
  if (p.categoria === 'waifu' && p.genero) lineas.push(`🚻 *Género* ›› ${p.genero}`)
  lineas.push(`✨ *Rareza* ›› ${p.rareza}`)
  lineas.push(`💴 *Valor* ›› ${monto(p.valor)}`)
  return lineas.join('\n')
}

function bloqueEstadisticas(p: Personaje & { estrellas?: number }, nivel = 0) {
  if (!TIENE_NIVELES(p.categoria)) return ''
  const s = statsEfectivas(p, nivel)
  const calidad = s.hp + s.atk + s.def + s.spe
  const tope = nivelMaxDe(p.categoria, p.estrellas || 0, { id: p.id, nivel })
  const par = (a: string, b: string) => `${a}  •  ${b}`
  return [
    encabezado('🛡️', 'ESTADÍSTICAS'),
    '',
    `> Estadísticas de *${p.nombre}* *(${p.rareza})*`,
    '',
    par(`📊 *Nivel* ${nivel}/${tope}`, `❤️ *Salud* ${s.hp}`),
    par(`⚔️ *Daño* ${s.atk}`, `🛡️ *Defensa* ${s.def}`),
    `💨 *Velocidad* ${s.spe}`,
    `💠 *Calidad* ${fmt(calidad)}`
  ].join('\n')
}

const bloquesDePersonaje = (p: Personaje, nivel = 0) => [bloqueCuriosidades(p), bloqueEstadisticas(p, nivel)].filter(Boolean)

function repartirBloques(bloques: string[], limite = LIMITE_CAPTION) {
  const principal: string[] = []
  const resto: string[] = []
  let largo = 0
  for (const bloque of bloques) {
    const nuevo = largo + bloque.length + (principal.length ? 2 : 0)
    if (!resto.length && nuevo <= limite) {
      principal.push(bloque)
      largo = nuevo
    } else {
      resto.push(bloque)
    }
  }
  return { principal: principal.join('\n\n'), resto: resto.join('\n\n') }
}


// ═══════════ imagenes.ts (antes src/gacha/imagenes.ts) ═══════════
// Descarga de imágenes de personajes (misma estrategia que Maxi, sin archivos temporales):
//  · prueba la URL directa y, si tarda más de ESCALONADO_MS o falla, lanza los proxies EN PARALELO (gana el primero)
//  · recuerda 30 min qué fuente funcionó para probarla primero
//  · límite de 5 descargas a la vez, 15 MB por imagen y caché en memoria (la usa también la precarga)

const UA = 'Mozilla/5.0 (compatible; MamboBot/1.0)'
const LIMITE_BYTES = 15 * 1024 * 1024
const MAX_DESCARGAS_SIMULTANEAS = Number(process.env.GACHA_DESCARGAS_SIMULTANEAS) || 5
const ESCALONADO_MS = Number(process.env.GACHA_T_ESCALONADO_MS) || 2500
const TIEMPO_RESPUESTA_MS = Number(process.env.GACHA_T_RESPUESTA_MS) || 12_000
const TIEMPO_INACTIVIDAD_MS = Number(process.env.GACHA_T_INACTIVIDAD_MS) || 15_000
const PRESUPUESTO_IMAGEN_MS = Number(process.env.GACHA_T_PRESUPUESTO_MS) || 75_000
const VIGENCIA_PREFERENCIA_MS = 30 * 60 * 1000
const PROXIES = (process.env.GACHA_PROXIES ?? 'https://wsrv.nl/?url=,https://images.weserv.nl/?url=')
  .split(',').map(x => x.trim()).filter(Boolean)

// Caché en memoria (las más recientes). Así la imagen precargada sale al instante en la siguiente tirada.
const CACHE_MAX_ENTRADAS = Number(process.env.GACHA_CACHE_IMAGENES) || 30
const CACHE_MAX_BYTES = (Number(process.env.GACHA_CACHE_MB) || 24) * 1024 * 1024
const cache = new Map<string, Buffer>()
let cacheBytes = 0

function guardarEnCache(url: string, buf: Buffer) {
  const previa = cache.get(url)
  if (previa) { cacheBytes -= previa.length; cache.delete(url) }
  cache.set(url, buf)
  cacheBytes += buf.length
  while ((cache.size > CACHE_MAX_ENTRADAS || cacheBytes > CACHE_MAX_BYTES) && cache.size > 1) {
    const vieja = cache.keys().next().value as string
    cacheBytes -= cache.get(vieja)!.length
    cache.delete(vieja)
  }
}

const imagenEnCache = (url: string) => {
  const buf = cache.get(url)
  if (buf) { cache.delete(url); cache.set(url, buf) } // la marca como reciente
  return buf || null
}

// Límite de descargas simultáneas. Cada tipo tiene su propio cupo: abrir un .harem (decenas de miniaturas)
// ya no hace esperar a quien tira un .rw.
type TipoCupo = 'tirada' | 'miniaturas'
const cupos: Record<TipoCupo, { activas: number; cola: (() => void)[]; max: number }> = {
  tirada: { activas: 0, cola: [], max: MAX_DESCARGAS_SIMULTANEAS },
  miniaturas: { activas: 0, cola: [], max: MAX_DESCARGAS_SIMULTANEAS + 3 }
}
async function conCupo<T>(fn: () => Promise<T>, tipo: TipoCupo = 'tirada'): Promise<T> {
  const c = cupos[tipo]
  if (c.activas >= c.max) await new Promise<void>(r => c.cola.push(r))
  c.activas++
  try {
    return await fn()
  } finally {
    c.activas--
    c.cola.shift()?.()
  }
}

// Fuente que funcionó la última vez
const preferencia = { indice: 0, hasta: 0 }
const recordarFuente = (indice: number) => {
  if (indice === 0) { preferencia.indice = 0; return }
  preferencia.indice = indice
  preferencia.hasta = Date.now() + VIGENCIA_PREFERENCIA_MS
}

interface Fuente { indice: number; url: string; nombre: string }

function fuentesDeDescarga(url: string): Fuente[] {
  const fuentes: Fuente[] = [{ indice: 0, url, nombre: 'directa' }]
  PROXIES.forEach((base, i) => {
    fuentes.push({ indice: i + 1, url: `${base}${encodeURIComponent(url)}&q=100`, nombre: base.replace(/^https?:\/\//, '').split('/')[0] })
  })
  if (preferencia.indice > 0 && Date.now() < preferencia.hasta) {
    const preferida = fuentes.find(f => f.indice === preferencia.indice)
    if (preferida) return [preferida, ...fuentes.filter(f => f !== preferida)]
  }
  return fuentes
}

function cabeceras(fuente: string): Record<string, string> {
  const h: Record<string, string> = { 'User-Agent': UA, 'Accept-Encoding': 'identity' }
  if (/donmai\.us/i.test(fuente)) h['User-Agent'] = 'MamboBot/1.0'
  if (/yande\.re/i.test(fuente) && !/[?&]url=/.test(fuente)) h.Referer = 'https://yande.re/'
  return h
}

async function pedir(fuente: string, senal: AbortSignal, limite: number): Promise<Buffer> {
  if (senal.aborted) throw new Error('descarga cancelada')
  if (Date.now() > limite) throw new Error('se agotó el tiempo disponible para la imagen')
  const control = new AbortController()
  const cancelar = () => control.abort()
  senal.addEventListener('abort', cancelar, { once: true })
  let inactividad: ReturnType<typeof setTimeout> | undefined
  const vigilar = (ms: number) => { clearTimeout(inactividad); inactividad = setTimeout(cancelar, ms) }
  try {
    vigilar(TIEMPO_RESPUESTA_MS)
    let res: Response
    try {
      res = await fetch(fuente, { headers: cabeceras(fuente), signal: control.signal, redirect: 'follow' })
    } catch (err) {
      throw new Error(senal.aborted ? 'descarga cancelada' : control.signal.aborted ? 'el servidor no respondió a tiempo' : String((err as Error).message || err))
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    if (/^text\//i.test(res.headers.get('content-type') || '')) throw new Error('la respuesta no es una imagen')
    if (Number(res.headers.get('content-length') || 0) > LIMITE_BYTES) throw new Error('imagen demasiado pesada')
    if (!res.body) throw new Error('respuesta vacía')

    const reader = res.body.getReader()
    const trozos: Buffer[] = []
    let total = 0
    try {
      vigilar(TIEMPO_INACTIVIDAD_MS)
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        vigilar(TIEMPO_INACTIVIDAD_MS)
        total += value.length
        if (total > LIMITE_BYTES) { control.abort(); throw new Error('imagen demasiado pesada') }
        trozos.push(Buffer.from(value))
      }
    } catch (err) {
      if ((err as Error).message === 'imagen demasiado pesada') throw err
      throw new Error(senal.aborted ? 'descarga cancelada' : 'la descarga se quedó sin datos')
    }
    if (!total) throw new Error('respuesta vacía')
    return Buffer.concat(trozos)
  } finally {
    clearTimeout(inactividad)
    senal.removeEventListener('abort', cancelar)
  }
}

// Lanza la primera fuente y, si tarda más de ESCALONADO_MS (o falla), arranca la siguiente sin cancelar la anterior.
// La primera que termine gana y las demás se cancelan.
function descargarEnCarrera(fuentes: Fuente[], limite: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const controles: AbortController[] = []
    let terminado = false
    let siguiente = 0
    let pendientes = fuentes.length
    let ultimoError = new Error('sin fuentes de descarga')
    let temporizador: ReturnType<typeof setTimeout> | undefined

    const lanzar = () => {
      clearTimeout(temporizador)
      if (terminado || siguiente >= fuentes.length) return
      const fuente = fuentes[siguiente++]
      const control = new AbortController()
      controles.push(control)
      if (siguiente < fuentes.length) temporizador = setTimeout(lanzar, ESCALONADO_MS)

      pedir(fuente.url, control.signal, limite).then(
        buf => {
          if (terminado) return
          terminado = true
          clearTimeout(temporizador)
          controles.forEach(c => c !== control && c.abort())
          recordarFuente(fuente.indice)
          resolve(buf)
        },
        err => {
          if (terminado) return
          ultimoError = err
          pendientes--
          log.warn(`[gacha] Falló la descarga (${fuente.nombre}): ${err.message}`)
          if (siguiente < fuentes.length) return lanzar()
          if (pendientes <= 0) { terminado = true; reject(ultimoError) }
        }
      )
    }
    lanzar()
  })
}

// Varias peticiones de la misma imagen a la vez (ej. precarga + tirada) comparten una sola descarga.
const enVuelo = new Map<string, Promise<Buffer>>()

function descargaCompartida(url: string, limite: number): Promise<Buffer> {
  const previa = enVuelo.get(url)
  if (previa) return previa
  const promesa = descargarEnCarrera(fuentesDeDescarga(url), limite)
    .then(buf => { guardarEnCache(url, buf); return buf })
    .finally(() => enVuelo.delete(url))
  enVuelo.set(url, promesa)
  return promesa
}

/** Devuelve la imagen de la primera URL que funcione (en caché o descargándola). */
function prepararImagen(urls: (string | null | undefined)[], tipo: TipoCupo = 'tirada'): Promise<Buffer> {
  return conCupo(async () => {
    let ultimoError = new Error('sin imágenes')
    const limite = Date.now() + PRESUPUESTO_IMAGEN_MS
    for (const url of urls.filter(Boolean) as string[]) {
      if (Date.now() > limite) break
      const guardada = imagenEnCache(url)
      if (guardada) return guardada
      try {
        return await descargaCompartida(url, limite)
      } catch (err) {
        ultimoError = err as Error
      }
    }
    throw ultimoError
  }, tipo)
}

/** Miniatura ya reducida por el proxy (unos KB) en vez de bajar la imagen original de varios MB. Si falla, devuelve null y se usa la descarga normal. */
async function bajarChica(url: string): Promise<Buffer | null> {
  const base = PROXIES[0]
  if (!base) return null
  const control = new AbortController()
  const temporizador = setTimeout(() => control.abort(), 5000)
  try {
    return await conCupo(() => pedir(`${base}${encodeURIComponent(url)}&w=192&h=192&fit=inside&output=jpg&q=80&bg=white`, control.signal, Date.now() + 5000), 'miniaturas')
  } catch {
    return null
  } finally {
    clearTimeout(temporizador)
  }
}


// ═══════════ motor.ts (antes src/gacha/motor.ts) ═══════════
// Motor del gacha (portado de MaxiProyec 2.0): tiradas, reclamo, colección y tienda.
// Los comandos de /src/waifu solo llaman a las funciones de aquí.


const arroba = (jid: string) => `@${jid.split('@')[0]}`

// ═════════ Cooldown de tiradas (en memoria, como en Maxi) ═════════
const cooldowns = new Map<string, number>()

function tomarCooldown(clave: string, ms: number): number {
  const ahora = Date.now()
  const vence = cooldowns.get(clave) || 0
  if (vence > ahora) return vence - ahora
  cooldowns.set(clave, ahora + ms)
  return 0
}
const soltarCooldown = (clave: string) => cooldowns.delete(clave)
const textoCooldown = (ms: number) => `⏳ Debes esperar *${formatTime(ms)}* para volver a usar este comando.`

setInterval(() => {
  const ahora = Date.now()
  for (const [k, v] of cooldowns) if (v < ahora) cooldowns.delete(k)
}, 10 * 60 * 1000).unref()

// ═════════ Personajes pendientes de reclamar ═════════
const EXCLUSIVO_MS = 45_000
const VIGENCIA_MS = 90_000

type PersonajeTirada = Personaje & { nivelInicial?: number }
interface Pendiente {
  from: string; personaje: PersonajeTirada; categoria: string; dueno: string
  creado: number; exclusivoHasta: number; vence: number
}
const pendientes = new Map<string, Pendiente>()

function registrarPendiente(idMensaje: string, from: string, personaje: PersonajeTirada, dueno: string) {
  const ahora = Date.now()
  pendientes.set(idMensaje, { from, personaje, categoria: personaje.categoria, dueno, creado: ahora, exclusivoHasta: ahora + EXCLUSIVO_MS, vence: ahora + VIGENCIA_MS })
  setTimeout(() => pendientes.delete(idMensaje), VIGENCIA_MS + 1000).unref()
}

type Evaluacion = { estado: 'vencido' } | { estado: 'ok' } | { estado: 'bloqueado'; restanteMs: number }

function evaluar(p: Pendiente, sender: string, ahora: number): Evaluacion {
  if (p.vence <= ahora) return { estado: 'vencido' }
  if (sender === p.dueno || ahora >= p.exclusivoHasta) return { estado: 'ok' }
  return { estado: 'bloqueado', restanteMs: p.exclusivoHasta - ahora }
}

type Busqueda =
  | { estado: 'nada' }
  | { estado: 'otra_categoria'; categoriaReal: string }
  | { estado: 'ok'; id: string; pendiente: Pendiente }
  | { estado: 'bloqueado'; id: string; pendiente: Pendiente; restanteMs: number }

function buscarPendiente({ from, categoria, idCitado, sender }: { from: string; categoria: string; idCitado: string | null; sender: string }): Busqueda {
  const ahora = Date.now()

  // Si respondió al mensaje de la tirada, se reclama exactamente esa
  if (idCitado && pendientes.has(idCitado)) {
    const p = pendientes.get(idCitado)!
    if (p.from === from) {
      if (p.categoria !== categoria) return { estado: 'otra_categoria', categoriaReal: p.categoria }
      const ev = evaluar(p, sender, ahora)
      if (ev.estado === 'ok') return { estado: 'ok', id: idCitado, pendiente: p }
      if (ev.estado === 'bloqueado') return { estado: 'bloqueado', id: idCitado, pendiente: p, restanteMs: ev.restanteMs }
    }
  }

  let libre: { id: string; pendiente: Pendiente; mio: number } | null = null
  let bloqueado: { id: string; pendiente: Pendiente; restanteMs: number } | null = null
  let otra: string | null = null
  for (const [id, p] of pendientes) {
    if (p.from !== from) continue
    if (p.categoria !== categoria) {
      if (p.vence > ahora && evaluar(p, sender, ahora).estado === 'ok') otra = otra || p.categoria
      continue
    }
    const ev = evaluar(p, sender, ahora)
    if (ev.estado === 'ok') {
      const mio = p.dueno === sender ? 1 : 0
      if (!libre || mio > libre.mio || (mio === libre.mio && p.creado > libre.pendiente.creado)) libre = { id, pendiente: p, mio }
    } else if (ev.estado === 'bloqueado') {
      if (!bloqueado || ev.restanteMs < bloqueado.restanteMs) bloqueado = { id, pendiente: p, restanteMs: ev.restanteMs }
    }
  }
  if (libre) return { estado: 'ok', id: libre.id, pendiente: libre.pendiente }
  if (bloqueado) return { estado: 'bloqueado', ...bloqueado }
  if (otra) return { estado: 'otra_categoria', categoriaReal: otra }
  return { estado: 'nada' }
}

// ═════════ Enviar el personaje de una tirada ═════════
class ErrorDeImagen extends Error {}

async function enviarPersonaje({ reply, personaje, titulo, lineasExtra = [], mentions = [], permitirSinImagen = true }: {
  reply: Ctx['reply']; personaje: PersonajeTirada; titulo?: string; lineasExtra?: string[]; mentions?: string[]; permitirSinImagen?: boolean
}) {
  // Las navideñas salen con su propio encabezado
  const navidena = !!personaje.meta?.navidad
  const cabecera = navidena
    ? bloqueCabecera(personaje.categoria, '🎄 ¡WAIFU NAVIDEÑA! 🎄', ['❄️ 🎅 *Edición de colección navideña* 🎁 ❄️', ...lineasExtra])
    : bloqueCabecera(personaje.categoria, titulo, lineasExtra)
  const { principal, resto } = repartirBloques([cabecera, ...bloquesDePersonaje(personaje, personaje.nivelInicial ?? NIVEL_INICIAL)])
  const enviarResto = async () => { if (resto) await reply({ text: resto, mentions }) }

  let imagen: Buffer
  const t0 = Date.now()
  try {
    imagen = await prepararImagen([personaje.img, ...(personaje.meta?.alt || [])])
  } catch (err) {
    if (!permitirSinImagen) throw new ErrorDeImagen(errMsg(err))
    log.warn(`[gacha] Se envía sin imagen a "${personaje.nombre}": ${errMsg(err)}`)
    const aviso = '> 🖼️ La imagen no está disponible en este momento. El personaje se puede reclamar con normalidad.'
    const enviado = await reply({ text: `${principal}\n\n${aviso}`, mentions })
    await enviarResto()
    return enviado
  }

  const t1 = Date.now()
  const enviado = await reply({ image: imagen, caption: principal, mentions })
  log.info(`[gacha] ${personaje.nombre}: imagen de ${Math.round(imagen.length / 1024)} KB lista en ${t1 - t0} ms, enviada en ${Date.now() - t1} ms`)
  await enviarResto()
  return enviado
}

function tarjetaTicket(sender: string, cat: (typeof CAT)[string], p: string) {
  return [
    encabezado('🎟️', 'TICKET OBTENIDO'),
    '',
    `> ${arroba(sender)} tuviste suerte y obtuviste *1 ticket* de ${cat.plural}.`,
    `> Úsalo con *${p}${cat.ticketCmd} <ID>* para conseguir el personaje que elijas.`
  ].join('\n')
}

// ═════════ Precarga: mientras esperas, el bot ya prepara tu siguiente tirada ═════════
const COLECCION_EN_PAGINA = process.env.GACHA_HTML_PAGINA === '1'
const PRECARGA_ACTIVA = process.env.GACHA_PRECARGA !== '0'
const precargas = new Map<string, Personaje>()

function tomarPrecarga(clave: string): Personaje | null {
  const guardado = precargas.get(clave)
  precargas.delete(clave)
  if (!guardado) return null
  const vigente = personajePorId(guardado.id)
  if (!vigente) return null
  if (propietarios(vigente.id).length) return null
  return vigente
}

function programarPrecarga({ clave, categoria, obtener }: { clave: string; categoria: string; obtener: () => Promise<Personaje | null> | Personaje | null }) {
  if (!PRECARGA_ACTIVA) return
  setTimeout(async () => {
    try {
      const personaje = await obtener()
      if (!personaje) return
      precargas.set(clave, personaje)
      if (precargas.size > 500) precargas.delete(precargas.keys().next().value as string)
      await prepararImagen([personaje.img, ...(personaje.meta?.alt || [])])
    } catch (err) {
      log.warn(`[gacha] Precarga omitida (${categoria}): ${errMsg(err)}`)
    }
  }, 3000).unref()
}

// ═════════ .rw ═════════
async function hacerRoll({ categoria, obtener, reply, sender, from, p, cooldownMs, titulo, textoVacio }: {
  categoria: string
  obtener: () => Promise<Personaje | null> | Personaje | null
  reply: Ctx['reply']
  sender: string
  from: string
  p: string
  cooldownMs: number
  titulo?: string
  textoVacio: string
}) {
  const cat = CAT[categoria]
  const rollCmd = `${p}${cat.rollCmd}`
  const claimCmd = `${p}${cat.claimCmd}`

  if (requiereSello(categoria) && sellosDe(sender) < 1) {
    return reply({
      text: [
        encabezado(EMOJI_SELLO, `SIN ${NOMBRE_SELLOS.toUpperCase()}`),
        '',
        `> ${arroba(sender)} no tienes *${NOMBRE_SELLOS}* para tirar con *${rollCmd}*.`,
        `> Consíguelos al azar al hacer tiradas en cualquier gacha o cobrando tus *${p}misiones*.`
      ].join('\n'),
      mentions: [sender]
    })
  }

  const clave = `roll:${categoria}:${sender}`
  const espera = tomarCooldown(clave, Math.round(cooldownMs * factorCooldown(sender)))
  if (espera > 0) return reply({ text: textoCooldown(espera) })

  let exito = false
  try {
    const INTENTOS = 2
    for (let intento = 0; intento < INTENTOS; intento++) {
      const previo = intento === 0 ? tomarPrecarga(clave) : null
      const { personaje: base, via } = await elegirConGarantia({ categoria, sender, obtener, previo })
      if (!base) return reply({ text: textoVacio })
      const personaje: PersonajeTirada = { ...base, nivelInicial: NIVEL_INICIAL }

      const duenos = propietarios(personaje.id)
      const mentions = [sender]
      const extra: string[] = []
      const esMio = duenos.includes(sender)
      if (esMio) {
        const fr = Math.ceil((FRAGMENTOS_POR_RAREZA[personaje.rareza] || 1) * multFragmentos(sender))
        const txtFr = `*${fr}* ${fr === 1 ? 'fragmento' : 'fragmentos'} de ascensión`
        extra.push(`Ya lo tienes en tu colección. Reclámalo con *${claimCmd}* en *${EXCLUSIVO_MS / 1000}s* y se convertirá en ${txtFr}.`)
      } else if (duenos.length) {
        extra.push(`Ya lo reclamó *${arroba(duenos[0])}*.`)
        mentions.push(duenos[0])
      } else {
        extra.push(`Disponible para *${arroba(sender)}*. Solo tú puedes reclamarlo con *${claimCmd}* en *${EXCLUSIVO_MS / 1000}s*.`)
      }

      if (via === 'banner') extra.unshift('⭐ *Destacado de la semana.*')
      if (via === 'pity') extra.unshift(`🍀 *Garantía activada:* rareza ${RAREZA_NOMBRES[PITY_RANGO_MINIMO]} o superior.`)
      extra.push(`Garantía ›› *${pityDespuesDe(sender, categoria, personaje)}/${pityMaximoDe(sender)}*`)

      if (requiereSello(categoria)) extra.push(`${EMOJI_SELLO} ${NOMBRE_SELLOS} ›› *${Math.max(0, sellosDe(sender) - 1)}*`)

      try {
        const enviado = await enviarPersonaje({ reply, personaje, titulo, lineasExtra: extra, mentions, permitirSinImagen: intento === INTENTOS - 1 })
        if ((!duenos.length || esMio) && enviado?.key?.id) registrarPendiente(enviado.key.id, from, personaje, sender)
        exito = true
        registrarTirada(sender, categoria, personaje)
        if (requiereSello(categoria)) gastarSello(sender)
        if (sorteoSello(sender)) {
          await reply({ text: `${EMOJI_SELLO} ${arroba(sender)} obtuviste *1 ${NOMBRE_SELLO}*. Ahora tienes *${sellosDe(sender)}*.`, mentions: [sender] })
        }
        if (sorteoTicket(sender, categoria)) {
          ganchos.estadistica(sender, 'tickets_suerte', 1)
          await reply({ text: tarjetaTicket(sender, cat, p), mentions: [sender] })
        }
        await ganchos.actividad({ reply, sender, eventos: [{ tipo: 'tirada', categoria }] })
        programarPrecarga({ clave, categoria, obtener })
        return
      } catch (err) {
        if (!(err instanceof ErrorDeImagen)) throw err
        log.warn(`[gacha] No se pudo preparar la imagen de "${personaje.nombre}" (${categoria}): ${err.message}`)
      }
    }
    await reply({ text: '❌ No se pudo preparar la imagen. Inténtalo de nuevo en un momento.' })
  } finally {
    if (!exito) soltarCooldown(clave)
  }
}

// ═════════ .c (reclamar) ═════════
const FIRMA_CLAIM = 'ByDuvalinBS'
const PREFIJO_CLAIM = '✿ '
const TEXTO_CLAIM_BASE = '{user} reclamó a {personaje} para seguir con su colección de {variante} ✨'
const VARIANTES: Record<string, string> = { waifu: 'Waifus', supercell: 'Supercell' }

function textoTiempoReclamo(ms: number) {
const segundos = Math.max(0, ms) / 1000
const redondeado = segundos < 100 ? segundos.toFixed(1) : String(Math.round(segundos))
return `*_( ${redondeado.replace(/\.0$/, '')} s )_*`.replace('*_( ', '*_(').replace(' )_*', ')_*')
}

/** El texto se puede personalizar por usuario y categoría (account.gachaClaim, el mismo campo de siempre). */
function mensajeReclamo({ categoria, sender, personaje, account, tiempoMs = null }: {
  categoria: string; sender: string; personaje: Personaje; account: Ctx['account']; tiempoMs?: number | null
}) {
  const variante = VARIANTES[categoria] || categoria
  const base: string = account.gachaClaim?.[categoria] || TEXTO_CLAIM_BASE
  const mentions: string[] = []
  const tiempo = tiempoMs === null ? '' : textoTiempoReclamo(tiempoMs)

  const texto = PREFIJO_CLAIM + base
    .replace(/\{user\}/gi, () => {
      if (!mentions.includes(sender)) mentions.push(sender)
      return arroba(sender)
    })
    .replace(/\{(personaje|nombre)\}/gi, `*${personaje.nombre}*`)
    .replace(/\{variante\}/gi, `*${variante}*`)
    .replace(/\{tiempo\}/gi, tiempo)

  return {
    texto: tiempo && !/\{tiempo\}/i.test(base)
      ? `${texto} ${tiempo}`
      : texto,
    mentions
  }
}

const NODO_BIZ = {
  tag: 'biz', attrs: {},
  content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }]
}

/** Mensaje con pie de página (sin botones), como el de Maxi. Si falla, se manda como texto normal. */
async function enviarReclamo({ sock, from, msg, texto, mentions, reply }: { sock: Sock; from: string; msg: Msg; texto: string; mentions: string[]; reply: Ctx['reply'] }) {
  try {
    const interactiveMessage: any = {
      body: { text: texto },
      footer: { text: FIRMA_CLAIM },
      header: { title: '', subtitle: '', hasMediaAttachment: false },
      nativeFlowMessage: { buttons: [], messageParamsJson: '' }
    }
    if (mentions.length) interactiveMessage.contextInfo = { mentionedJid: mentions }
    const armado = await generateWAMessageFromContent(from, {
      viewOnceMessage: {
        message: {
          messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2, messageSecret: crypto.randomBytes(32) },
          interactiveMessage
        }
      }
    }, { userJid: sock.user?.id, quoted: msg })
    await sock.relayMessage(from, armado.message, { messageId: armado.key.id, additionalNodes: [NODO_BIZ] })
    return
  } catch (err) {
    log.warn('[gacha] No se pudo enviar el reclamo con pie de página:', errMsg(err))
  }
  await reply({ text: `${texto}\n\n${FIRMA_CLAIM}`, mentions })
}

async function ejecutarClaim(ctx: Ctx, categoria: string) {
  await gachaListo()
  const { sock, from, sender, msg, reply, account, usedPrefix: p } = ctx
  const cat = CAT[categoria]
  const r = buscarPendiente({ from, categoria, idCitado: getContext(msg).stanzaId || null, sender })

  if (r.estado === 'otra_categoria') {
    const otra = CAT[r.categoriaReal]
    return reply({ text: `❌ Ese personaje es ${otra.indef} y se reclama con *${p}${otra.claimCmd}*.` })
  }
  if (r.estado === 'nada') {
    return reply({ text: `❌ No hay ${cat.indef} disponible para reclamar. Puede que el tiempo haya vencido o que ya lo hayan reclamado. Genera uno nuevo con *${p}${cat.rollCmd}*.` })
  }
  if (r.estado === 'bloqueado') {
    const dueno = r.pendiente.dueno
    return reply({
      text: `🔒 Este personaje pertenece a la tirada de ${arroba(dueno)}. Quedará libre para todos en *${Math.ceil(r.restanteMs / 1000)}s*.`,
      mentions: [dueno]
    })
  }

  const { pendiente } = r
  const personaje = pendiente.personaje
  const resultado = reclamar(sender, personaje, personaje.nivelInicial ?? NIVEL_INICIAL)
  if (resultado === 'ocupado') {
    pendientes.delete(r.id)
    return reply({ text: '💨 Otra persona lo reclamó primero.' })
  }
  if (resultado === 'repetido') {
    pendientes.delete(r.id)
    const fragmentos = Math.ceil((FRAGMENTOS_POR_RAREZA[personaje.rareza] || 1) * multFragmentos(sender))
    darFragmentos(sender, fragmentos)
    return reply({
      text: `📦 Ya tienes a *${personaje.nombre}* en tu colección. Se convirtió en *${fragmentos}* ${fragmentos === 1 ? 'fragmento' : 'fragmentos'} de ascensión. Úsalos con *${p}ascender*.`
    })
  }

  pendientes.delete(r.id)
  const { texto, mentions } = mensajeReclamo({ categoria, sender, personaje, account, tiempoMs: Date.now() - (pendiente.creado || Date.now()) })
  await enviarReclamo({ sock, from, msg, texto, mentions, reply })
  await ganchos.actividad({ reply, sender, eventos: [{ tipo: 'reclamar', categoria, rareza: personaje.rareza }] })
}

// ═════════ Tienda: .waifushop / .waifucomprar / .waifudar ═════════
const entero = (texto?: string) => (/^\d+$/.test(texto || '') ? parseInt(texto!, 10) : null)
const identificador = (texto?: string) => (/^#?\d+$/.test(texto || '') ? parseInt(String(texto).replace('#', ''), 10) : null)
const textoNiveles = (n: number) => `+${n} ${n === 1 ? 'nivel' : 'niveles'}`

async function mostrarTienda(ctx: Ctx, categoria: string) {
  await gachaListo()
  const { sender, reply, account, usedPrefix: p } = ctx
  const t = TIENDAS[categoria]
  const lineas = [encabezado(t.emoji, `SHOP - ${t.titulo}`), '']

  t.items.forEach((item, i) => {
    lineas.push(`${item.emoji} *${i + 1}. ${item.nombre}* ›› *${money(item.precio)}*`)
    lineas.push(`> Cantidad 1 = ${textoNiveles(item.niveles)}. Tienes ${comidaDe(sender, categoria, i + 1)}.`)
  })

  lineas.push(
    '',
    `⛁ *DINERO*:: ${money(account.wallet)}`,
    `✿ *Nivel Max.*:: ${NIVEL_MAX[categoria]} Niveles`,
    '',
    `> Para comprar usa *${p}${t.comandoComprar} <número> [cantidad]*.`,
    `> Para usar lo que compraste en un personaje usa *${p}${t.comandoDar} <número> [ID]*.`
  )
  return reply({ text: lineas.join('\n') })
}

async function comprarRegalo(ctx: Ctx, categoria: string) {
  await gachaListo()
  const { sender, reply, account, save, args, usedPrefix: p } = ctx
  const t = TIENDAS[categoria]
  const nItem = entero(args[0])
  const cantidad = entero(args[1]) || 1

  if (!nItem) {
    return reply({ text: `❌ Indica el número del artículo que deseas comprar. Ejemplo: *${p}${t.comandoComprar} 1*. Consulta la lista con *${p}${t.comandoTienda}*.` })
  }

  const r = comprarComida({ categoria, sender, account, nItem, cantidad })
  if (!r.ok) {
    if (r.error === 'item') return reply({ text: `❌ No existe el artículo ${nItem}. Consulta la lista con *${p}${t.comandoTienda}*.` })
    const faltante = r.total - account.wallet
    return reply({ text: `❌ Te faltan *${money(faltante)}* en mano para comprar ${cantidad} × ${r.item.nombre}. Usa *${p}retirar* para sacar dinero del banco.` })
  }
  save()

  const enviado = await reply({
    text: [
      encabezado(t.emoji, 'COMPRA REALIZADA'),
      '',
      `${r.item.emoji} *Compraste* ›› ${r.cantidad} × ${r.item.nombre}`,
      `> Pagaste ${money(r.total)}.`,
      `🎒 *Ahora tienes* ›› ${r.tiene}`,
      `⛁ *Dinero en mano* ›› ${money(account.wallet)}`,
      '',
      `> Úsalo con *${p}${t.comandoDar} ${nItem} [ID]*. Si no indicas el ID se elige el personaje de mayor nivel.`
    ].join('\n')
  })
  await ganchos.actividad({ reply, sender, eventos: [{ tipo: 'tienda', cantidad: r.cantidad }] })
  return enviado
}

async function darRegalo(ctx: Ctx, categoria: string) {
  await gachaListo()
  const { sender, reply, args, usedPrefix: p } = ctx
  const t = TIENDAS[categoria]
  const cat = CAT[categoria]
  const nItem = entero(args[0])
  const charId = identificador(args[1])
  const cantidad = entero(args[2]) || 1

  if (!nItem) {
    return reply({
      text: [
        encabezado(t.emoji, `USAR ${t.nombre.toUpperCase()}`),
        '',
        `> Sube de nivel ${cat.al} ${cat.singular} que elijas con ${t.plural} que ya hayas comprado.`,
        '',
        `✱ *Uso* ›› ${p}${t.comandoDar} <número> [ID] [cantidad]`,
        `✿ *Ejemplo* ›› ${p}${t.comandoDar} 1 #25`,
        '',
        `> Si no indicas el ID se usa ${cat.art} ${cat.singular} de mayor nivel.`,
        `> Para comprar ${t.plural} usa *${p}${t.comandoComprar} <número>*.`
      ].join('\n')
    })
  }

  const r = darComida({ categoria, sender, nItem, charId, cantidad })
  if (!r.ok) {
    if (r.error === 'item') return reply({ text: `❌ No existe el artículo ${nItem}. Consulta la lista con *${p}${t.comandoTienda}*.` })
    if (r.error === 'sinpersonajes') return reply({ text: `❌ Todavía no tienes ${cat.indef}. Consíguelo con *${p}${cat.rollCmd}* y *${p}${cat.claimCmd}*.` })
    if (r.error === 'ajeno') return reply({ text: `❌ No tienes ${cat.indef} con el ID #${charId}.` })
    if (r.error === 'maximo') {
      const pista = (r.p.estrellas || 0) < MAX_ESTRELLAS ? ` Extiéndelo con *${p}ascender ${categoria} ${r.p.id}*.` : ''
      return reply({ text: `🏆 *${r.p.nombre}* ya está en el nivel máximo (${r.max}).${pista}` })
    }
    return reply({ text: `❌ No tienes ${r.item.nombre}. Cómpralo con *${p}${t.comandoComprar} ${nItem}*.` })
  }

  const enviado = await reply({
    text: [
      encabezado(t.emoji, cat.mejorado),
      '',
      `✍🏻 *Nombre* ›› ${r.p.nombre} (#${r.p.id})`,
      `${r.item.emoji} *Usaste* ›› ${r.unidades} × ${r.item.nombre}`,
      `📊 *Nivel* ›› ${r.antes} → *${r.despues}* (${textoNiveles(r.ganado)})`,
      textoStats(r.stats),
      `🎒 *Te quedan* ›› ${r.restantes}`
    ].join('\n')
  })
  await ganchos.actividad({ reply, sender, eventos: [{ tipo: 'mejorar', cantidad: r.ganado }] })
  return enviado
}


// ═══════════ harem.ts (antes src/gacha/harem.ts) ═══════════
// .harem: tu colección de waifus (o la de otra persona) en HTML.
// Aquí viene TODO el HTML armado: plantilla y temas, miniaturas (canvas), botón "Abrir colección" y el armado de la vista.
// Cae a texto si algo falla. El servidor que sirve la página vive en core/gacha-base.ts.

// ═════════ Botones / mensajes interactivos ═════════
// Envío de mensajes interactivos para @fer2809fl/baileys (portado de Maxi: botones-nativos.js).
// enviarBotonHtml: tarjeta con botón "Abrir colección" · enviarHtmlEmbebido: mini-app HTML dentro del chat.

interface BotonNativo { name: string; params: Record<string, unknown> }

async function retransmitir(sock: Sock, from: string, msg: Msg, interactiveMessage: any) {
  const armado = await generateWAMessageFromContent(from, {
    viewOnceMessage: {
      message: {
        messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2, messageSecret: crypto.randomBytes(32) },
        interactiveMessage
      }
    }
  }, { userJid: sock.user?.id, quoted: msg })
  await sock.relayMessage(from, armado.message, { messageId: armado.key.id, additionalNodes: [NODO_BIZ] })
}

/** Mensaje con pie de página y botones (quick_reply, cta_url, cta_copy...). Devuelve true si se envió. */
async function enviarNativeFlow({ sock, from, msg, texto, footer, imagen, botones, mentions = [] }: {
  sock: Sock; from: string; msg: Msg; texto: string; footer?: string; imagen?: Buffer | null; botones: BotonNativo[]; mentions?: string[]
}): Promise<boolean> {
  if (typeof sock.sendMixedButtons === 'function') {
    try {
      await sock.sendMixedButtons(from, texto, botones, {
        footer,
        quoted: msg,
        ...(imagen ? { image: imagen } : {}),
        ...(mentions.length ? { mentions, contextInfo: { mentionedJid: mentions } } : {})
      })
      return true
    } catch (err) {
      log.warn('[botones-nativos] Falló sendMixedButtons:', errMsg(err))
    }
  }

  try {
    let header: any = { title: '', subtitle: '', hasMediaAttachment: false }
    if (imagen && prepareWAMessageMedia) {
      try {
        const media = await prepareWAMessageMedia({ image: imagen }, { upload: sock.waUploadToServer })
        header = { title: '', subtitle: '', hasMediaAttachment: true, ...media }
      } catch (err) {
        log.warn('[botones-nativos] No se pudo subir la imagen:', errMsg(err))
      }
    }
    const interactiveMessage: any = {
      body: { text: texto },
      footer: { text: footer || '' },
      header,
      nativeFlowMessage: { buttons: botones.map(b => ({ name: b.name, buttonParamsJson: JSON.stringify(b.params || {}) })), messageParamsJson: '' }
    }
    if (mentions.length) interactiveMessage.contextInfo = { mentionedJid: mentions }
    await retransmitir(sock, from, msg, interactiveMessage)
    return true
  } catch (err) {
    log.warn('[botones-nativos] No se pudo enviar:', err instanceof Error ? err.stack || err.message : String(err))
    return false
  }
}

const SIGNATURE_B64 =
  'TklYRUwuTWVzc2FnZUJ1aWxkZXJWNC44LVZlcmlmaWNhdGlvblNpZ25hdHVyZS5NZXRhZGF0YXcJdgmzQZeb4w=='
const CERT_CHAIN_B64 = [
  'TklYRUwuTWVzc2FnZUJ1aWxkZXJWNC44LUNlcnRpZmljYXRlQ2hhaW4uTWV0YWRhdGGxMv0VzhC05crJ62cOxs83V0ireYh5LuspYcuJEMpgiZ5rXJ0eMrW+hWpXVuxxx8PT3PDhjO6XMCYHGB4/QVZkxKrUNQUXNX6Vw9n3O6RoG9mdJigqWWpaCtha+4gyY79vb7CLSwSFimwqWW6c/iut+AzTQUjWIluqSlY5XDfApsr5qMNE3IkU7S5CEelal0sYES2SiLEAuqBhDfdgzyrTlgtnjl+0WFHPeYk7ILmVUJVVHORsv28jtRNyFIHpCjenZ4OiGlWkxfGPsVsYlcgueVFFQVQmqjKdYa4vSc9SatrNZTnohpE1FruLhnRvynIVcdEDw6a0cNXtvJSfmScA0mtvhaG6SZwIuHpn2B8qoc6Imh2OlxjapKBXUHBHhUamw5VIxcmwWoqc2Z8IE6CzqD2Yr54Pweb8O0N08gQmY4uPusqa3r7RL6iGt54U6/wzPFwY8Er2aAfruoXi4N0UldPaykEeG2XKQDmHxF0S+4anXoJ1ZJNt+A++Ow+hBopPmD845fup1fAiT+FEUvvMo0usqZ1xRXwm6D9FJL5OGsGReXKOxHfxicSq/cyzqyK4i1Ba98HQz3G2LgPzc9uADEYoikinusVeSqVx1PoodxrHWZ7d83W+Pg+MdLH9fFJyTKv85LrAVPqLV4uANdMYOKd9JNNUhOMxT/ioyyZwSf/LxgbdfH1pdvGmpSOtrersf3abwHRlh/SuRa7w/I1fghgHG8+nw4QVDWqTQ20vxlXTYR4KiVPHngGHrQqaWGr7sVpqWDVzvc9S6CsXQAQtx3ANW7Io4GmaDARzp2uU1Kg3cIkItDTPC40rmR4JtXhOnn8mobggHW0k',
  'TklYRUwuTWVzc2FnZUJ1aWxkZXJWNC44LUNlcnRpZmljYXRlQ2hhaW4uTWV0YWRhdGHT0tMEMe9RBYgqbOdpei2JqwNhOr0xUqbEdpeo0uiqmSjxFncZ038xs/q4cullme2OyrqvA7+UryOyiA36mZO2K+j6O9E6GeikXDlB8QgDqco8F6YameJQNt0aAKLnhBeU4df6PLT40gcxugXX8C/4e4zaOChpUtd8uATY3/Sofzc7yL1Ts7gSIuqeT9O9aL6lCCIE0gs4NW5rdfF+5Ft3kWMFYZ490WHjb5BvVdIXTUryLGTTBc7t3LoPLmDrkCEvjQW8ipePnms8OM///7sEEuKm3h+ZkUF9JSz2By8vyW2qmXe0Ke3N40ObvC98PgdrDZQrOY9ssB63x2kjPjO0BNrrNX7MHsNiJKA6rhd0Dwam7VJlZJBrPUOErgLhuxJKRu2oF1U6p5y/TU3oFDhhhtJzduTwW3QJ40gGFwMfZAT0fios09Byj2em+pigGdQochRQwNfnisvkx5bzEPiTbI8AkEbWGvTyxw8tQYWKLt+bgivLFdF42rhdGl5WqzxvIGHR8DO1gGBmFNG5GA5nUvEk505j8fqqHyK/FY4g39RRVHERpt0QKWW9WOiuNWon6N/ebM3TpHsemEaQWUG2afYXyr8+RRVZ7f+lcRLXJAX5DGYAF83qRoxA03YGE4NLXdUSP4yyRpBJdIoJGtcZW/6B59c8osMMFz9b25sZIHi3J5oNRA5pl6vNtoYr2ICnoJudfnSEvF5HUWEBcsDMsuoZtIAPl8Hve3iijBNXtNB0cl+VCvRlFyXwhH39QR4xQp9P0kbB+ufXyB1U3bdUlVd3erPbhA4swwQYYMNoRnDPMcMOI3t/En+3eJfp/XUlBMaFDFGxlbn/2AfelaeYRdcmJmqlzaGxGj4Apr8801hikoLhD3R13qf5uT/sbSGQYvR7lHGN00qvPIGPJTTDUkl+zLZiR+6Cyq7WklXAoAGuPgyd/kB+IiiCV86gVsPe6NlzeukUBPotMHWvVtCA5bDpPJDMuhh+U+9vNBOks9fBRtuLAGvsCxUgHgxMIYwCTuoKGY73xbWsaWiQgZwzStgOZiu2xCQGRKICWHsGAt8nS9E4ZsHH2I0BN3PJDmV7XsiLX/OakWTdC3vgr/cBaIxT6afkj64ciw=='
]

const FIRMA_BOT = Buffer.from(SIGNATURE_B64, 'base64');
const CADENA_BOT = CERT_CHAIN_B64.map((item: string) => Buffer.from(item, 'base64'));
const JID_BOT = '867051314767696@bot'
const URL_HTML = 'https://astabot.hidenplay.net'
const FUENTES_HTML = ['astabot.hidenplay.net', 'unpkg.com', 'cdn.jsdelivr'];

/**
 * Envía un HTML interactivo embebido (mini-app), igual que los comandos de juego.
 * Devuelve true si se envió y false si no se pudo, para que el llamador ponga su respaldo.
 */
async function enviarHtmlEmbebido({ sock, from, titulo, html, pestana = "ABRIR", url = URL_HTML, fuentes = FUENTES_HTML }: {
  sock: Sock; from: string; msg?: Msg; titulo: string; html: string; pestana?: string; url?: string; fuentes?: string[]
}): Promise<boolean> {
  if (process.env.GACHA_HTML_EMBEBIDO === "0") return false;
  if (!html || !from || typeof sock?.relayMessage !== "function") return false;

  const responseId = `AstaHtml_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const data = {
    response_id: responseId,
    sections: [{
      __typename: "GenAIUnifiedResponseSection",
      view_model: {
        __typename: "GenAISingleLayoutViewModel",
        primitive: { __typename: "GenAIBotProgressStatusPrimitive", title: titulo, is_in_progress: true }
      }
    }],
    embedded_screens: [{
      title: titulo,
      content: [{
        __typename: "FOAIDNixelButtonSheets",
        tabs: [{
          id: "tab_0",
          tab_header: pestana,
          sections: [{
            __typename: "GenAIUnifiedResponseSection",
            view_model: {
              __typename: "GenAISingleLayoutViewModel",
              primitive: { __typename: "GenAIaeacdsnwHtmlPrimitive", payload: html, url, trusted_sources: fuentes }
            }
          }],
          step_entries: []
        }]
      }]
    }]
  };

  const messageId =
    typeof sock.generateMessageTag === "function"
      ? await sock.generateMessageTag()
      : crypto.randomBytes(8).toString("hex").toUpperCase();

  try {
    await sock.relayMessage(
      from,
      {
        messageContextInfo: {
          deviceListMetadata: {},
          deviceListMetadataVersion: 2,
          botMetadata: {
            messageDisclaimerText: "",
            botResponseId: responseId,
            verificationMetadata: {
              proofs: [{ version: 1, useCase: 1, signature: FIRMA_BOT, certificateChain: CADENA_BOT }]
            }
          }
        },
        botForwardedMessage: {
          message: {
            richResponseMessage: {
              messageType: 1,
              unifiedResponse: { data: Buffer.from(JSON.stringify(data)) },
              contextInfo: {
                forwardingScore: 1,
                isForwarded: true,
                forwardedAiBotMessageInfo: { botJid: JID_BOT },
                forwardOrigin: 4
              }
            }
          }
        }
      },
      { messageId }
    );
    return true;
  } catch (e) {
    log.warn("[botones-nativos] El HTML embebido falló:", e instanceof Error ? e.stack || e.message : String(e));
    return false;
  }
}
/** Tarjeta con botón que abre un HTML publicado. Estilo Meta AI: texto corto + botón. */
async function enviarBotonHtml({ sock, from, msg, texto, footer, titulo, url, boton = "Abrir colección" }: {
  sock: Sock; from: string; msg: Msg; texto: string; footer?: string; titulo?: string; url?: string | null; boton?: string
}): Promise<boolean> {
  if (!url) return false;
  const botones: BotonNativo[] = [
    { name: "cta_url", params: { display_text: boton, url, merchant_url: url } }
  ];
  return enviarNativeFlow({ sock, from, msg, texto, footer: footer || titulo || "", botones });
}

// ═════════ Temas de la colección ═════════
const hv = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(";");

const BASE_H = { ink: "#ffe9d2", mut: "#c79ad8", btnt: "#1a0826", hdr: "#ffd9a8" };

const marco = (bg1: string, bg2: string, card: string, bd: string, acc: string, acc2: string, soft: string, extra: Record<string, string> = {}) =>
  hv({ ...BASE_H, bg1, bg2, card, bd, acc, acc2, btn: bd, soft, glow: bd + "59", ...extra });

const normal = (bg1: string, bg2: string, acc: string, acc2: string) => hv({ bg1, bg2, acc, acc2 });

const COMUN = {
  fr: ["¡Vamos! 💪", "¡A por todas!", "¡Qué bien se ve!", "¡Gracias, equipo!", "¡Listo para lo que sea!"],
  em: ["💪", "🔥", "😎"],
  inv: "🎉 Emotes"
};

const TEMAS_COLECCION: Record<string, any> = {
  brawler: {
    ...COMUN,
    logo: "⭐", logoH: "🎃",
    sub: "Colección de Brawlers", subH: "Brawlers de la noche embrujada",
    regl: "Registrados", reglH: "Almas reunidas",
    cmd: ".misbrawlers", u1: "brawler", u2: "brawlers",
    marca: ["⭐", "☆"], marcaH: ["🎃", "🕸️"],
    pag: "🦇", bats: ["🦇", "🦇", "🦇"], colg: "",
    frH: ["¡Buuu! 👻", "Dulce o truco 🎃", "Mmm… un caramelo 🍬", "Qué miedo… 😱", "¡Noche perfecta! 🦇"],
    emH: ["🎃", "👻", "🦇"], invH: "🕯️ Invocar al brawler",
    cmdTxt: "Súbelo de nivel de verdad: <b>.cubitos</b> y <b>.subirbrawler #ID</b><br>Arma tu equipo: <b>.equipo brawler</b> · <b>.poderes brawler</b>",
    varsN: "", varsH: ""
  },
  pokemon: {
    ...COMUN,
    logo: "🔴", logoH: "🧪",
    sub: "Tus Pokémon", subH: "Caldero Pokémon",
    regl: "Registrados", reglH: "Criaturas del caldero",
    cmd: ".mispokemon", u1: "pokémon", u2: "pokémon",
    marca: ["⭐", "☆"], marcaH: ["🧪", "🫧"],
    pag: "🧪", bats: ["🫧", "🦇", "🫧"], colg: "🧪",
    frH: ["¡Glub, glub! 🫧", "Poción lista 🧪", "Mmm… huele a hechizo 🍄", "¡Burbujea! 🫧", "¡Caldero a tope! 🧙‍♀️"],
    emH: ["🧪", "🍄", "🫧"], invH: "🧪 Remover el caldero",
    cmdTxt: "Súbelo de nivel de verdad: <b>.pokecomida</b> y <b>.pokedar # ID</b><br>Arma tu equipo: <b>.equipo pokemon</b> · <b>.poderes pokemon</b>",
    varsN: normal("#4b8dff", "#1c3f9c", "#ffd23f", "#ee4455"),
    varsH: marco("#06231c", "#0a0f0c", "#0d3b2a", "#84cc16", "#a3e635", "#22d3ee", "#14532d", { mut: "#9ad9a8" })
  },
  waifu: {
    ...COMUN,
    logo: "🌸", logoH: "🧙‍♀️",
    sub: "Tu harem", subH: "Harem de la bruja",
    regl: "Registradas", reglH: "Almas hechizadas",
    cmd: ".harem", u1: "waifu", u2: "waifus",
    marca: ["💖", "🤍"], marcaH: ["🔮", "🕸️"],
    pag: "🌙", bats: ["🦇", "🌙", "🦇"], colg: "🧹",
    fr: ["¡Kyaa! 💖", "¡Qué linda! 🌸", "¡Gracias por cuidarme!", "¡Sigamos juntas!", "¡Eres el mejor!"],
    em: ["💖", "🌸", "✨"],
    frH: ["¡Hechizo listo! 🔮", "Mi escoba te espera 🧹", "Un beso embrujado 💋", "¡Luna llena! 🌕", "¡Eres mi aprendiz! 🧙‍♀️"],
    emH: ["🔮", "🧙‍♀️", "🕯️"], invH: "🔮 Lanzar un hechizo",
    cmdTxt: "Súbela de nivel de verdad: <b>.waifushop</b> y <b>.waifudar # ID</b><br>Arma tu equipo: <b>.equipo waifu</b> · <b>.poderes waifu</b>",
    varsN: normal("#ff7eb6", "#a8227a", "#ffd0e6", "#ff5aa5"),
    varsH: marco("#1a0b2e", "#08020f", "#2a1245", "#f472b6", "#f9a8d4", "#c084fc", "#3b1a5c")
  },
  snake: {
    ...COMUN,
    logo: "🐍", logoH: "🪦",
    sub: "Tus Snakes", subH: "Serpientes de la tumba",
    regl: "Registrados", reglH: "Almas arrastradas",
    cmd: ".missnakes", u1: "snake", u2: "snakes",
    marca: ["🌻", "🌱"], marcaH: ["🪦", "🕸️"],
    pag: "🪦", bats: ["🦉", "🌫️", "🦉"], colg: "🪦",
    frH: ["Ssssss… 🐍", "Desde la tumba 🪦", "¡Niebla espesa! 🌫️", "Los búhos vigilan 🦉", "¡Hora de arrastrarse!"],
    emH: ["🪦", "🐍", "🦉"], invH: "🪦 Invocar desde la tumba",
    cmdTxt: "Súbelo de nivel de verdad: <b>.orbes</b> y <b>.darorbe # ID</b><br>Arma tu equipo: <b>.equipo snake</b> · <b>.poderes snake</b>",
    varsN: normal("#4cc16a", "#176b3a", "#ffe66d", "#ff8f3f"),
    varsH: marco("#10161a", "#05080a", "#1b272b", "#a3e635", "#bef264", "#34d399", "#2b3a3f", { mut: "#9db4a6" })
  },
  cod: {
    ...COMUN,
    logo: "🔫", logoH: "💀",
    sub: "Tu arsenal", subH: "Arsenal de esqueletos",
    regl: "Registrados", reglH: "Armas malditas",
    cmd: ".miscod", u1: "ítem", u2: "ítems",
    marca: ["🎖️", "▫️"], marcaH: ["💀", "🦴"],
    pag: "💀", bats: ["💀", "🦴", "💀"], colg: "💀",
    frH: ["¡Hueso duro! 🦴", "Sin piel, sin miedo 💀", "Recargando almas 🩸", "¡Fuego del más allá!", "¡A la tumba, soldado!"],
    emH: ["💀", "🦴", "🩸"], invH: "💀 Despertar al esqueleto",
    cmdTxt: "Súbelo de nivel de verdad: <b>.codtienda</b> y <b>.codmejorar # ID</b><br>Arma tu equipo: <b>.equipo cod</b> · <b>.poderes cod</b>",
    varsN: normal("#5b6b86", "#1d2538", "#ffce1f", "#ff5a36"),
    varsH: marco("#1a0808", "#080202", "#2d1010", "#f87171", "#fca5a5", "#fb923c", "#431818")
  },
  dragon: {
    ...COMUN,
    logo: "🐉", logoH: "👻",
    sub: "Tus dragones", subH: "Dragones de la cripta",
    regl: "Registrados", reglH: "Huevos espectrales",
    cmd: ".misdragones", u1: "dragón", u2: "dragones",
    marca: ["🔥", "🥚"], marcaH: ["👻", "🕸️"],
    pag: "👻", bats: ["👻", "🌫️", "👻"], colg: "👻",
    frH: ["¡Buuu! 👻", "Fuego fantasma 🔥", "Desde la cripta 🏚️", "¡Rugido espectral!", "¡Noche de dragones! 🐉"],
    emH: ["👻", "🐉", "🔥"], invH: "👻 Invocar al espectro",
    cmdTxt: "Súbelo de nivel de verdad: <b>.dragonfood</b> y <b>.dragondar # ID</b><br>Arma tu equipo: <b>.equipo dragon</b> · <b>.poderes dragon</b>",
    varsN: normal("#ff9a3d", "#a3340f", "#ffe066", "#34d399"),
    varsH: marco("#08141f", "#02070d", "#0f2e33", "#5eead4", "#99f6e4", "#a78bfa", "#134e4a")
  },
  clash: {
    ...COMUN,
    logo: "👑", logoH: "🔮",
    sub: "Tus cartas", subH: "Leyendas malditas",
    regl: "Desbloqueadas", reglH: "Cartas selladas",
    cmd: ".miscartas", u1: "carta", u2: "cartas",
    marca: ["👑", "🃏"], marcaH: ["🔮", "🕸️"],
    pag: "🔮", bats: ["🔮", "🦇", "🔮"], colg: "⚗️",
    frH: ["¡Leyenda maldita! 🔮", "Poción dorada ⚗️", "El rey duerme 👑", "¡Sello roto!", "¡La noche es mía! 🌙"],
    emH: ["🔮", "⚗️", "👑"], invH: "🔮 Romper el sello",
    cmdTxt: "Súbelo de nivel de verdad: <b>.clashtienda</b> y <b>.clashmejorar # ID</b><br>Arma tu equipo: <b>.equipo clash</b> · <b>.poderes clash</b>",
    varsN: normal("#4a8dff", "#1b2f8f", "#ffd23f", "#ff5a36"),
    varsH: marco("#1a1205", "#080501", "#2b1f0a", "#facc15", "#fde68a", "#c084fc", "#3d2b0c")
  }
};

// ═════════ Plantilla HTML ═════════
// Plantilla HTML de la colección (copiada de MaxiProyec: misma vista, mismos temas).
const PLANTILLA = String.raw`<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
body{--bg1:#2d6bff;--bg2:#1a2f9c;--card:#fff;--ink:#0d1330;--mut:#5c6896;--bd:#0d1330;--acc:#ffce1f;--acc2:#ff5a36;--btn:#0d1330;--btnt:#fff;--soft:#e9efff;--glow:rgba(13,19,48,.28);--hdr:#fff;
background:linear-gradient(170deg,var(--bg1),var(--bg2));color:var(--ink);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:13px;padding:12px;overflow-x:hidden;overscroll-behavior:none;min-height:100vh;position:relative}
html{background:#1a2f9c;overflow-x:hidden}
body.h{--bg1:#2a0b3a;--bg2:#0d0414;--card:#1d0c2b;--ink:#ffe9d2;--mut:#c79ad8;--bd:#ff7a1a;--acc:#ff9a1f;--acc2:#8dff3f;--btn:#ff7a1a;--btnt:#1a0826;--soft:#2b1240;--glow:rgba(255,122,26,.35);--hdr:#ffd9a8}
button{font:inherit;cursor:pointer;border:0;color:inherit}
small{color:var(--mut);font-size:11px}
.wb{position:absolute;width:96px;height:96px;pointer-events:none;opacity:.55;display:none}
body.h .wb{display:block}
.wb.a{top:0;left:0}.wb.b{top:0;right:0;transform:scaleX(-1)}
.wb svg{width:100%;height:100%}
.bats{position:absolute;left:0;top:0;right:0;height:80px;overflow:hidden;pointer-events:none;display:none}
body.h .bats{display:block}
.bat{position:absolute;font-size:18px;left:-30px;animation:vuela 9s linear infinite}
@keyframes vuela{0%{transform:translate(0,30px) scale(.8)}50%{transform:translate(55vw,6px) scale(1.1)}100%{transform:translate(115vw,40px) scale(.8)}}
.cab{position:relative;display:flex;align-items:center;gap:10px;margin-bottom:12px;padding:8px 10px;background:var(--card);border:3px solid var(--bd);border-radius:18px;box-shadow:0 4px 0 var(--bd),0 0 18px var(--glow)}
.logo{width:42px;height:42px;flex:none;border-radius:12px;border:3px solid var(--bd);background:var(--acc);display:flex;align-items:center;justify-content:center;font-size:22px;transform:rotate(-6deg)}
.tit{flex:1;min-width:0}
.tit b{display:block;font-size:18px;line-height:1.1;font-weight:900;letter-spacing:.2px;overflow-wrap:anywhere}
.res{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;margin-bottom:6px;color:var(--hdr)}
.res small{color:var(--hdr);opacity:.85}
.res b{display:block;font-size:15px;font-weight:900}
.res .d{text-align:right}
.bar{height:9px;border-radius:6px;background:rgba(0,0,0,.28);overflow:hidden;border:1.5px solid var(--bd)}
.bar i{display:block;height:100%;border-radius:5px}
.rar{display:flex;flex-wrap:wrap;gap:5px;margin:10px 0 12px}
.rc{font-size:11px;font-weight:900;padding:3px 9px;border-radius:20px;color:#fff;background:var(--c);border:2px solid var(--bd);text-shadow:0 1px 2px rgba(0,0,0,.5)}
.rc.sl{display:inline-flex;align-items:center;gap:5px;font-size:12.5px;padding:5px 13px;background:linear-gradient(135deg,#ffd43b,#ff8a1f);color:#2a1500;text-shadow:none;border:2.5px solid var(--bd);box-shadow:0 3px 0 var(--bd),0 0 14px #ffb300;cursor:pointer;animation:lat 1.6s ease-in-out infinite}
.rc.sl.on{background:var(--card);color:var(--ink);animation:none;box-shadow:0 3px 0 var(--bd)}
.rc.sl:active{transform:translateY(2px)}
@keyframes lat{0%,100%{transform:scale(1);box-shadow:0 3px 0 var(--bd),0 0 8px #ffb300}50%{transform:scale(1.07);box-shadow:0 3px 0 var(--bd),0 0 20px #ffd43b}}
.sec{display:none;background:var(--card);border:3px solid var(--bd);border-radius:20px;box-shadow:0 5px 0 var(--bd),0 0 22px var(--glow);padding:16px 14px;margin-bottom:14px;text-align:center}
.sec.on{display:block}
.sec .num{font-size:46px;font-weight:900;line-height:1.1;color:var(--acc)}
.sec h3{font-size:17px;font-weight:900;margin-bottom:2px}
.sec ul{list-style:none;text-align:left;margin:12px 0;font-size:12px;line-height:1.6;color:var(--mut)}
.sec li{margin-bottom:6px;padding:7px 10px;border-radius:12px;background:var(--soft)}
.sec li b{color:var(--ink)}
.sec .bk{width:100%;height:38px;border-radius:19px;background:var(--btn);color:var(--btnt);font-size:13px;font-weight:900;border:2.5px solid var(--bd);box-shadow:0 3px 0 var(--bd)}
.det{position:relative;background:var(--card);border:3px solid var(--bd);border-radius:20px;overflow:hidden;box-shadow:0 5px 0 var(--bd),0 0 22px var(--glow);margin-bottom:14px}
.hero{position:relative;padding:14px 10px 12px;text-align:center;overflow:hidden}
.hero .wb{opacity:.7;width:80px;height:80px}
.spw{position:relative;display:inline-block}
.spw.reb{animation:reb .55s ease}
.big{display:block;width:128px;height:128px;object-fit:contain;filter:drop-shadow(0 6px 5px rgba(0,0,0,.4));animation:flot 3s ease-in-out infinite;will-change:transform}
.sin{display:flex;align-items:center;justify-content:center;font-size:40px;color:#fff;font-weight:900}
.fl{position:absolute;bottom:45%;font-size:18px;pointer-events:none;animation:sube 1.2s ease-out forwards}
.bub{position:absolute;top:6px;right:6px;max-width:60%;background:#fff;color:#0d1330;font-size:12px;font-weight:800;padding:5px 9px;border-radius:12px;border:2px solid #0d1330;opacity:0;transform:scale(.8);transition:all .2s;z-index:2}
body.h .bub{background:#1a0826;color:#ffd9a8;border-color:#ff7a1a}
.bub.on{opacity:1;transform:none}
.hn{font-size:21px;font-weight:900;color:#fff;text-shadow:-2px -2px 0 #0d1330,2px -2px 0 #0d1330,-2px 2px 0 #0d1330,2px 2px 0 #0d1330,0 4px 0 #0d1330;margin-top:4px;line-height:1.15;overflow-wrap:anywhere}
.hs{font-size:11.5px;color:#fff;opacity:.95;text-shadow:0 1px 3px rgba(0,0,0,.6);margin-top:3px}
.tps{display:flex;flex-wrap:wrap;justify-content:center;gap:5px;margin-top:8px}
.tp{font-size:11.5px;font-weight:900;color:#fff;padding:3px 10px;border-radius:20px;border:2px solid #0d1330;text-shadow:0 1px 2px rgba(0,0,0,.5)}
.cu{padding:12px 14px 14px}
.nv{display:flex;justify-content:space-between;font-size:12px;color:var(--mut);margin-bottom:5px}
.nv b{color:var(--ink)}
.sr{display:grid;grid-template-columns:62px 34px minmax(0,1fr);align-items:center;gap:8px;margin-top:8px}
.sr span{color:var(--mut)}
.sr b{text-align:right}
.feed{margin-top:14px;padding:10px;border-radius:14px;background:var(--soft);text-align:center;border:2px dashed var(--bd)}
.ft{font-weight:900;font-size:13px}
.fb{display:flex;justify-content:center;gap:10px;margin:8px 0 6px}
.fb button{width:48px;height:48px;border-radius:50%;background:var(--card);border:3px solid var(--bd);font-size:22px;box-shadow:0 3px 0 var(--bd)}
.fb button:active{transform:translateY(2px);box-shadow:0 1px 0 var(--bd)}
.hr{font-size:15px;letter-spacing:2px;min-height:20px}
.cmd{margin-top:10px;padding:9px 11px;border-radius:12px;background:var(--soft);font-size:11.5px;line-height:1.55;color:var(--mut)}
.cmd b{color:var(--ink)}
.frow{display:flex;align-items:center;gap:6px;margin-bottom:10px}
.mv{flex:none;width:30px;height:30px;border-radius:50%;background:var(--btn);color:var(--btnt);font-size:17px;line-height:1;border:2px solid var(--bd)}
.fil{flex:1;min-width:0;display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:2px}
.fil::-webkit-scrollbar{display:none}
.ch{flex:none;border:2.5px solid var(--bd);background:var(--card);color:var(--ink);border-radius:20px;padding:4px 11px;font-size:12px;font-weight:900}
.ch.on{background:var(--c,var(--acc));color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.55)}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
.t{min-width:0;background:var(--card);border:3px solid var(--bd);border-radius:16px;padding:6px 5px 7px;text-align:center;border-bottom:7px solid var(--r);box-shadow:0 3px 0 var(--bd);cursor:pointer}
.t.sel{outline:3px solid var(--acc);outline-offset:1px}
.t.e{visibility:hidden}
.ti{border-radius:12px;width:100%;aspect-ratio:1/1;display:flex;align-items:center;justify-content:center;overflow:hidden}
.sp{width:92%;height:92%;object-fit:contain}
.pn{font-size:24px;font-weight:900}
.tn{min-height:2.5em;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:900;line-height:1.2;overflow-wrap:anywhere;margin-top:3px}
.tl{font-size:10px;color:var(--mut);font-weight:700}
.pag{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:14px}
.pag .fl2{width:46px;height:36px;border-radius:12px;background:var(--btn);color:var(--btnt);font-size:18px;font-weight:900;border:2.5px solid var(--bd);box-shadow:0 3px 0 var(--bd)}
.pag .fl2:disabled{opacity:.3}
.lib{flex:1;height:36px;border-radius:18px;background:var(--card);color:var(--ink);font-size:13px;font-weight:900;border:2.5px solid var(--bd);box-shadow:0 3px 0 var(--bd)}
.lib.on{background:var(--acc);color:#0d1330}
.pie{margin-top:14px;text-align:center;font-size:11px;color:var(--hdr);opacity:.9;line-height:1.6;min-height:36px;position:relative}
.pie b{color:var(--acc)}
@keyframes flot{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
@keyframes reb{0%{transform:scale(1)}30%{transform:scale(1.18,.86)}60%{transform:scale(.92,1.12)}100%{transform:scale(1)}}
@keyframes sube{from{opacity:1;transform:translateY(0)}to{opacity:0;transform:translateY(-70px)}}
@keyframes cuelga{0%,100%{transform:rotate(-7deg)}50%{transform:rotate(7deg)}}
.ara{position:absolute;top:0;right:54px;transform-origin:top center;animation:cuelga 3.4s ease-in-out infinite;display:none;pointer-events:none;z-index:1}
body.h .ara{display:block}
</style><style>__VARS__</style></head><body class="__TEMA__">
<div class="bats"><span class="bat" style="top:6px;animation-delay:0s">__B1__</span><span class="bat" style="top:24px;animation-delay:3.2s">__B2__</span><span class="bat" style="top:2px;animation-delay:6s">__B3__</span></div>
<div class="wb a" data-w="1"></div><div class="wb b" data-w="1"></div>
<div class="cab"><div class="logo" id="logo"></div><div class="tit"><b id="nom"></b><small id="sub"></small></div></div>
<div class="res"><div class="v"><small>Valor total</small><b id="val"></b></div><div class="d"><small id="regl">Registrados</small><b id="pt"></b></div></div>
<div class="bar"><i id="pb"></i></div>
<div class="rar" id="rar"></div>
<div class="sec" id="sec"></div>
<div class="det" id="det"></div>
<div class="frow" id="frow"><button class="mv" id="fl">‹</button><div class="fil" id="fil"></div><button class="mv" id="fr">›</button></div>
<div class="grid" id="grid"></div>
<div class="pag" id="pagbar"><button class="fl2" id="ant">‹</button><button class="lib" id="lib"><span id="pg"></span></button><button class="fl2" id="sig">›</button></div>
<div class="pie" id="pie"></div>
<script>
(function(){
var D=__DATA__;
var H=!!D.halloween;var C=D.cfg,SN=!!C.sinNivel;
var CC={'Tank':'#d9534f','Assassin':'#7b3fe4','Marksman':'#e8890c','Sniper':'#e8890c','Artillery':'#c0392b','Controller':'#16a085','Support':'#27ae60','Damage Dealer':'#f0b90b','Thrower':'#c0392b','Skirmisher':'#2f80ed'};
var CCH={'Tank':'#8e3b5a','Assassin':'#5a1fa8','Marksman':'#a85a0a','Sniper':'#a85a0a','Artillery':'#7a1c12','Controller':'#0b6b58','Support':'#17753f','Damage Dealer':'#a97d00','Thrower':'#7a1c12','Skirmisher':'#1f55a8'};
var RC={'Común':'#8d97a8','Rara':'#2fa36b','Súper rara':'#2d8cf0','Épica':'#9b4dea','Mítica':'#e0344f','Legendaria':'#f59e0b','Ultra legendaria':'#ec4899'};
var FR=H?C.frH:C.fr;
var EM=H?C.emH:C.em;
var PER=9,fil='',pag=D.pag||0,libro=false,BOC={},tb=0,sel=D.items.length?(D.items[pag*PER]||D.items[0]).id:0;
var MX=null,WS='',seccionSellos=false;
function $(i){return document.getElementById(i)}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function hu(c){var h=0,i;c=String(c);for(i=0;i<c.length;i++)h=(h*31+c.charCodeAt(i))%360;return h}
function col(c){return (H?CCH[c]:CC[c])||(H?'hsl('+hu(c)+',42%,30%)':'hsl('+hu(c)+',52%,46%)')}
function rcol(r){return RC[r]||'#ec4899'}
function img(it,cls){return it.img?'<img class="'+cls+'" src="'+it.img+'" alt="" decoding="async">':'<div class="'+cls+' sin">?</div>'}
function lista(){if(!fil)return D.items;return D.items.filter(function(it){return it.clase===fil})}
function buscar(id){for(var i=0;i<D.items.length;i++)if(D.items[i].id===id)return D.items[i];return null}
function paginas(){return Math.max(1,Math.ceil(lista().length/PER))}
function gpag(p){return (D.parte-1)*Math.ceil(D.porParte/PER)+p+1}
function vacios(h,n){for(;n<PER;n++)h+='<div class="t e"><div class="ti"></div><div class="tn"></div><div class="tl">.</div></div>';return h}
function web(){if(WS)return WS;
var a=[0,22.5,45,67.5,90],R=[26,50,76,100],s='',i,j,p,q,m,r;
function pt(g,r){var t=g*Math.PI/180;return [(r*Math.cos(t)).toFixed(1),(r*Math.sin(t)).toFixed(1)]}
for(i=0;i<a.length;i++){p=pt(a[i],100);s+='<line x1="0" y1="0" x2="'+p[0]+'" y2="'+p[1]+'"/>'}
for(j=0;j<R.length;j++){r=R[j];p=pt(a[0],r);s+='<path d="M'+p[0]+' '+p[1];
for(i=1;i<a.length;i++){q=pt(a[i],r);m=pt((a[i]+a[i-1])/2,r*.8);s+=' Q'+m[0]+' '+m[1]+' '+q[0]+' '+q[1]}
s+='" fill="none"/>'}
return WS='<svg viewBox="0 0 100 100" stroke="#e9e3f5" stroke-width="1.1" stroke-linecap="round">'+s+'</svg>'}
function arana(){return '<svg width="30" height="74" viewBox="0 0 30 74"><line x1="15" y1="0" x2="15" y2="44" stroke="#e9e3f5" stroke-width="1"/><g stroke="#140820" stroke-width="2" fill="none" stroke-linecap="round"><path d="M10 52 L2 46 L0 56"/><path d="M10 56 L1 60 L3 70"/><path d="M11 60 L6 66 L9 73"/><path d="M11 48 L5 40 L1 42"/><path d="M20 52 L28 46 L30 56"/><path d="M20 56 L29 60 L27 70"/><path d="M19 60 L24 66 L21 73"/><path d="M19 48 L25 40 L29 42"/></g><ellipse cx="15" cy="56" rx="7.5" ry="9" fill="#140820"/><circle cx="15" cy="47" r="5" fill="#140820"/><circle cx="13" cy="46" r="1.2" fill="#ff3b3b"/><circle cx="17" cy="46" r="1.2" fill="#ff3b3b"/><path d="M13 55 L15 59 L17 55 Z" fill="#ff7a1a"/></svg>'}
function adornos(){
var w=document.querySelectorAll('[data-w]'),i;
for(i=0;i<w.length;i++)w[i].innerHTML=web();
if(H){var h=document.createElement('div');h.className='ara';h.innerHTML=C.colg?'<div style="font-size:34px;margin-top:-2px">'+C.colg+'</div>':arana();document.querySelector('.cab').appendChild(h)}}
function cabecera(){
$('logo').textContent=H?C.logoH:C.logo;
$('nom').textContent=D.nombre;
$('sub').textContent=H?C.subH:C.sub;
$('regl').textContent=H?C.reglH:C.regl;
$('val').textContent=D.valorTxt;
$('pb').style.width=Math.max(2,Math.round(D.n/D.total*100))+'%';
$('pb').style.background='linear-gradient(90deg,var(--acc),var(--acc2))';
$('pt').textContent=D.n+' / '+D.total;
$('rar').innerHTML=(D.sellos?'<button class="rc sl'+(seccionSellos?' on':'')+'" data-sl="1">🔖 Sellos '+D.sellos.n+'</button>':'')+D.rarezas.map(function(r){return '<span class="rc" style="--c:'+rcol(r.n)+'">'+esc(r.n)+' '+r.c+'</span>'}).join('');
$('pie').innerHTML=(D.n>PER?'Usa <b>'+C.cmd+' &lt;página&gt;</b> para ir directo a otra<br>':'')+'__FIRMA__'}
function filtros(){
var c={},k,h='<button class="ch'+(fil?'':' on')+'" data-f="">Todos '+D.items.length+'</button>';
D.items.forEach(function(it){var k=it.clase;if(!c[k])c[k]={n:it.claseN,c:0};c[k].c++});
for(k in c)h+='<button class="ch'+(fil===k?' on':'')+'" data-f="'+esc(k)+'" style="--c:'+col(k)+'">'+esc(c[k].n)+' '+c[k].c+'</button>';
$('fil').innerHTML=h}
function grid(){
var L=lista(),n=paginas(),h='',p,it,c,vis;
if(pag>=n)pag=n-1;
if(libro){
for(p=0;p<n;p++){it=L[p*PER];c=Math.min(PER,L.length-p*PER);
h+='<div class="t'+(p===pag?' sel':'')+'" data-p="'+p+'" style="--r:'+(H?'#ff7a1a':'#ffce1f')+'"><div class="ti" style="background:'+col(it.clase)+'55"><span class="pn">'+(fil?p+1:gpag(p))+'</span></div><div class="tn">'+c+' '+(c===1?C.u1:C.u2)+'</div><div class="tl">página</div></div>'}
h=vacios(h,n)}
else{
vis=L.slice(pag*PER,pag*PER+PER);
vis.forEach(function(it){
h+='<div class="t'+(it.id===sel?' sel':'')+'" data-id="'+it.id+'" style="--r:'+rcol(it.rareza)+'"><div class="ti" style="background:'+col(it.clase)+'66">'+img(it,'sp')+'</div><div class="tn">'+esc(it.nombre)+'</div><div class="tl">'+(SN?esc(it.rareza):'Nv. '+it.nivel+'/'+it.max+(it.estrellas?' ★'+it.estrellas:''))+'</div></div>'});
h=vacios(h,vis.length)}
$('grid').innerHTML=h;
$('pg').textContent=libro?'Elegir página':(H?C.pag+' ':'')+'Pág. '+(fil?pag+1:gpag(pag))+' / '+(fil?n:Math.max(1,Math.ceil(D.n/PER)));
$('lib').className='lib'+(libro?' on':'');
$('ant').disabled=pag<=0;$('sig').disabled=pag>=n-1}
function marcas(id){var n=Math.min(5,BOC[id]||0),h='',i,a=H?C.marcaH[0]:C.marca[0],b=H?C.marcaH[1]:C.marca[1];for(i=0;i<5;i++)h+=i<n?a:b;return h}
function maximos(){if(MX)return MX;MX={hp:1,atk:1,def:1,spe:1};D.items.forEach(function(x){if(x.st)for(var k in MX)if(x.st[k]>MX[k])MX[k]=x.st[k]});return MX}
function detalle(){
var it=buscar(sel);if(!it){$('det').innerHTML='';return}
var c1=col(it.clase),s=it.st,mx=maximos();
var filas=SN?'':[['hp','PS',H?'#8dff3f':'#34c38f'],['atk','Ataque',H?'#ff7a1a':'#f0765a'],['def','Defensa',H?'#b45cff':'#f5b83d'],['spe','Velocidad',H?'#35e0d0':'#ec6fb5']].map(function(r){
return '<div class="sr"><span>'+r[1]+'</span><b>'+s[r[0]]+'</b><div class="bar"><i style="width:'+Math.max(4,Math.round(s[r[0]]/mx[r[0]]*100))+'%;background:'+r[2]+'"></i></div></div>'}).join('');
var tps='<span class="tp" style="background:'+c1+'">'+esc(it.claseN)+'</span><span class="tp" style="background:'+rcol(it.rareza)+'">'+esc(it.rareza)+'</span>';
var fondo=H?'linear-gradient(160deg,'+c1+',#1a0826 85%)':'linear-gradient(150deg,'+c1+',#0d1330 160%)';
var emb=EM.map(function(e){return '<button data-c="'+e+'">'+e+'</button>'}).join('');
$('det').innerHTML='<div class="hero" style="background:'+fondo+'">'+(H?'<div class="wb a" data-w="1"></div><div class="wb b" data-w="1"></div>':'')+'<div class="bub" id="bub"></div><div class="spw" id="spw">'+img(it,'big')+'</div><div class="hn">'+esc(it.nombre)+(it.estrellas?' '+new Array(it.estrellas+1).join('★'):'')+'</div><div class="hs">'+esc(it.serie)+' · ID #'+it.id+'</div><div class="tps">'+tps+'</div></div>'+
'<div class="cu">'+(SN?'<div class="nv"><span>Valor</span><span><b>'+esc(it.valorTxt||'')+'</b></span></div>':'<div class="nv"><span>Nivel</span><span><b>'+it.nivel+'</b> / '+it.max+'</span></div><div class="bar"><i style="width:'+Math.min(100,Math.round(it.nivel/it.max*100))+'%;background:'+(H?'linear-gradient(90deg,#ff7a1a,#b45cff)':'linear-gradient(90deg,#ffce1f,#ff5a36)')+'"></i></div>'+filas)+
'<div class="feed"><div class="ft">'+(H?C.invH:C.inv)+' <small>(solo visual)</small></div><div class="fb">'+emb+'</div><div class="hr" id="hr">'+marcas(it.id)+'</div></div>'+
'<div class="cmd">'+C.cmdTxt.replace('#ID','#'+it.id)+'</div></div>';
var w=$('det').querySelectorAll('[data-w]'),i;for(i=0;i<w.length;i++)w[i].innerHTML=web()}
function quitar(e){setTimeout(function(){if(e.parentNode)e.parentNode.removeChild(e)},1500)}
function emote(c){
var it=buscar(sel);if(!it)return;
BOC[it.id]=(BOC[it.id]||0)+1;
var n=BOC[it.id],sp=$('spw'),b=$('bub'),hr=$('hr'),i,e;
if(hr)hr.textContent=marcas(it.id);
if(b){b.textContent=n>=5?(H?'¡La noche es nuestra! 🌙':'¡Somos imparables! 🏆'):FR[n%FR.length];b.className='bub on';clearTimeout(tb);tb=setTimeout(function(){b.className='bub'},1600)}
if(sp){sp.className='spw';void sp.offsetWidth;sp.className='spw reb';
for(i=0;i<3;i++){e=document.createElement('span');e.className='fl';e.textContent=i===1?c:(i?(H?'🕸️':'✨'):(H?'🔮':'💥'));e.style.left=(25+Math.random()*50)+'%';e.style.animationDelay=(i*0.12)+'s';sp.appendChild(e);quitar(e)}}}
function panelSellos(){var S=D.sellos;if(!S)return;
$('sec').innerHTML='<h3>🔖 '+esc(S.nombre)+'</h3><small>Para tirar con '+esc(S.cmd)+'</small><div class="num">'+S.n+'<small> / '+S.max+'</small></div><ul><li>Cada <b>'+esc(S.cmd)+'</b> gasta <b>1 sello</b>. El tiempo de espera de la tirada no cambia.</li><li>Ganas <b>1 sello</b> con <b>'+S.prob+'%</b> de probabilidad al hacer una tirada en cualquier gacha.</li><li>Las misiones diarias dan <b>1 a 3 sellos</b> cada una y <b>+3</b> al completar las tres (usa <b>.misiones cobrar</b>).</li><li>Sin sellos no puedes tirar con '+esc(S.cmd)+'.</li></ul><button class="bk" data-bk="1">‹ Volver al harem</button>'}
function vista(){var on=seccionSellos,k=['det','frow','grid','pagbar'],i;
$('sec').className='sec'+(on?' on':'');
for(i=0;i<k.length;i++)$(k[i]).style.display=on?'none':'';
cabecera();if(on)panelSellos()}
$('rar').addEventListener('click',function(e){var t=e.target;if(t&&t.getAttribute&&t.getAttribute('data-sl')){seccionSellos=!seccionSellos;vista()}});
$('sec').addEventListener('click',function(e){var t=e.target;if(t&&t.getAttribute&&t.getAttribute('data-bk')){seccionSellos=false;vista()}});
function mover(d){var f=$('fil'),x=f.scrollLeft+d*110;try{f.scrollTo({left:x,behavior:'smooth'})}catch(e){f.scrollLeft=x}}
$('grid').addEventListener('click',function(e){var t=e.target;
while(t&&t!==this&&!(t.getAttribute&&(t.getAttribute('data-id')||t.getAttribute('data-p')!==null)))t=t.parentNode;
if(!t||t===this)return;
var p=t.getAttribute('data-p');
if(p!==null&&p!==undefined){pag=+p;libro=false;grid();return}
sel=+t.getAttribute('data-id');grid();detalle()});
$('det').addEventListener('click',function(e){var t=e.target;
while(t&&t!==this&&!(t.getAttribute&&t.getAttribute('data-c')))t=t.parentNode;
if(!t||t===this)return;emote(t.getAttribute('data-c'))});
$('fil').addEventListener('click',function(e){var t=e.target;if(!t||!t.hasAttribute||!t.hasAttribute('data-f'))return;fil=t.getAttribute('data-f');pag=0;libro=false;filtros();grid()});
$('fl').addEventListener('click',function(){mover(-1)});
$('fr').addEventListener('click',function(){mover(1)});
$('ant').addEventListener('click',function(){if(pag>0){pag--;grid()}});
$('sig').addEventListener('click',function(){if(pag<paginas()-1){pag++;grid()}});
$('lib').addEventListener('click',function(){libro=!libro;grid()});
adornos();cabecera();filtros();grid();detalle();
})();
</script>
</body></html>`;

function htmlColeccionGeneral(datos: any): string {
  const c = datos.cfg
  const json = JSON.stringify(datos).replace(/</g, "\\u003c");
  const vars = `body.n{${c.varsN || ""}}body.h{${c.varsH || ""}}`;
  return PLANTILLA
    .replace("__VARS__", () => vars)
    .replace("__TEMA__", datos.halloween ? "h" : "n")
    .replace("__B1__", () => c.bats[0])
    .replace("__B2__", () => c.bats[1])
    .replace("__B3__", () => c.bats[2])
    .replace("__FIRMA__", () => datos.firma)
    .replace("__DATA__", () => json);
}

// ═════════ Miniaturas ═════════
// Miniaturas de 128 px (data URI webp) para la colección en HTML. Se guardan en disco (cache/miniaturas) como en Maxi.
// Usa @napi-rs/canvas; si no está instalado, la colección sale igual pero sin imágenes.

const DIR_MINIATURAS = path.join(ROOT, 'cache', 'miniaturas')
const LIMITE_ARCHIVOS = 6000
const ESCRITURAS_ENTRE_PODAS = 300
let escrituras = 0

try { fs.mkdirSync(DIR_MINIATURAS, { recursive: true }) } catch (err) { log.warn('[gacha] No se pudo crear la carpeta de miniaturas:', errMsg(err)) }

const rutaDe = (clave: string) => path.join(DIR_MINIATURAS, `${crypto.createHash('sha1').update(String(clave)).digest('hex')}.uri`)

async function leerMiniatura(clave: string): Promise<string> {
  try { return await fs.promises.readFile(rutaDe(clave), 'utf8') } catch { return '' }
}

async function podar() {
  try {
    const nombres = await fs.promises.readdir(DIR_MINIATURAS)
    if (nombres.length <= LIMITE_ARCHIVOS) return
    const info = await Promise.all(nombres.map(async n => {
      const ruta = path.join(DIR_MINIATURAS, n)
      const st = await fs.promises.stat(ruta).catch(() => null)
      return st ? { ruta, tiempo: st.mtimeMs } : null
    }))
    const ordenados = info.filter((x): x is { ruta: string; tiempo: number } => !!x).sort((a, b) => a.tiempo - b.tiempo)
    const sobrantes = ordenados.length - Math.floor(LIMITE_ARCHIVOS * 0.8)
    await Promise.all(ordenados.slice(0, Math.max(0, sobrantes)).map(a => fs.promises.rm(a.ruta, { force: true })))
  } catch (err) {
    log.warn('[gacha] No se pudieron depurar las miniaturas:', errMsg(err))
  }
}

async function guardarMiniatura(clave: string, uri: string) {
  if (!uri) return
  try {
    const destino = rutaDe(clave)
    const temporal = `${destino}.parcial`
    await fs.promises.writeFile(temporal, uri)
    await fs.promises.rename(temporal, destino)
    if (++escrituras % ESCRITURAS_ENTRE_PODAS === 0) podar()
  } catch (err) {
    log.warn('[gacha] No se pudo guardar la miniatura:', errMsg(err))
  }
}

let canvas: any
async function cargarCanvas() {
  if (canvas !== undefined) return canvas
  try { const mod = '@napi-rs/canvas'; canvas = await import(mod) } catch (err) {
    log.warn('[gacha] @napi-rs/canvas no está instalado: la colección en HTML saldrá sin miniaturas:', errMsg(err))
    canvas = null
  }
  return canvas
}

const enMemoria = new Map<string, string>()

async function miniaturaDe(c: Pick<Personaje, 'categoria' | 'id' | 'img' | 'nombre' | 'meta'>): Promise<string> {
  const clave = `${c.categoria}:${c.id}`
  const guardada = enMemoria.get(clave)
  if (guardada !== undefined) return guardada
  const claveDisco = `miniatura:${clave}:${c.img}`
  let uri = await leerMiniatura(claveDisco)
  if (uri) { enMemoria.set(clave, uri); return uri }

  const lib = await cargarCanvas()
  if (!lib) return ''
  try {
    const fuentes = [c.img, ...(c.meta?.alt || [])].filter(Boolean) as string[]
    let buf: Buffer | null = null
    for (const u of fuentes.slice(0, 2)) { buf = await bajarChica(u); if (buf) break }
    if (!buf) buf = await prepararImagen(fuentes, 'miniaturas')
    const origen = await lib.loadImage(buf)
    const lado = 128
    const lienzo = lib.createCanvas(lado, lado)
    const ctx = lienzo.getContext('2d')
    const k = Math.min(lado / origen.width, lado / origen.height)
    const w = Math.round(origen.width * k)
    const h = Math.round(origen.height * k)
    ctx.drawImage(origen, Math.round((lado - w) / 2), Math.round((lado - h) / 2), w, h)
    try {
      uri = 'data:image/webp;base64,' + lienzo.toBuffer('image/webp', 70).toString('base64')
    } catch {
      uri = 'data:image/png;base64,' + lienzo.toBuffer('image/png').toString('base64')
    }
  } catch (err) {
    log.warn(`[gacha] Miniatura omitida (${c.nombre}): ${errMsg(err)}`)
  }
  if (uri) {
    if (enMemoria.size > 600) enMemoria.delete(enMemoria.keys().next().value as string)
    enMemoria.set(clave, uri)
    guardarMiniatura(claveDisco, uri)
  }
  return uri
}

// ═════════ .harem ═════════
const POR_PAGINA = 15
const POR_PARTE_HTML = 36
const POR_PAGINA_HTML = 9 // igual que PER en la plantilla
const PRESUPUESTO_MINIATURAS_MS = Number(process.env.GACHA_T_MINIATURAS_MS) || 20_000

function claseDe(c: PersonajeDeUsuario, categoria: string, series: Map<string, number>) {
  if (categoria === 'waifu') return (series.get(c.serie || 'Desconocida') || 0) >= 2 ? (c.serie || 'Desconocida') : 'Otras'
  if (categoria === 'supercell') return c.meta?.juego || c.meta?.tipo || c.rareza
  return c.meta?.tipo || c.rareza
}

/** Colección en HTML. Devuelve true si se envió (botón con URL, HTML embebido o sock.sendHtml). */
async function enviarColeccionHtml({ sock, from, msg, categoria, dueno, p, pagina, todos, n, titulo, pista, ajena }: {
  sock: Sock; from: string; msg: Msg; categoria: string; dueno: string; p: string; pagina: number
  todos: PersonajeDeUsuario[]; n: number; titulo: string; pista: string; ajena: boolean
}): Promise<boolean> {
  const cat = CAT[categoria]
  const partes = Math.max(1, Math.ceil(todos.length / POR_PARTE_HTML))
  const totalPaginas = Math.max(1, Math.ceil(todos.length / POR_PAGINA_HTML))
  const numPagina = Math.min(Math.max(1, pagina || 1), totalPaginas)
  const porParte = POR_PARTE_HTML / POR_PAGINA_HTML
  const parte = Math.ceil(numPagina / porParte)
  const trozo = todos.slice((parte - 1) * POR_PARTE_HTML, parte * POR_PARTE_HTML)

  const imagenes: string[] = new Array(trozo.length).fill('')
  const trabajos = trozo.map((c, i) => miniaturaDe(c).then(uri => { imagenes[i] = uri }, () => {}))
  let temporizador: ReturnType<typeof setTimeout> | undefined
  await Promise.race([Promise.all(trabajos), new Promise<void>(r => { temporizador = setTimeout(r, PRESUPUESTO_MINIATURAS_MS) })])
  clearTimeout(temporizador)

  const conteo = new Map<string, number>()
  const series = new Map<string, number>()
  for (const c of todos) {
    conteo.set(c.rareza, (conteo.get(c.rareza) || 0) + 1)
    if (categoria === 'waifu') series.set(c.serie || 'Desconocida', (series.get(c.serie || 'Desconocida') || 0) + 1)
  }
  const conNivel = TIENE_NIVELES(categoria)
  const tema = TEMAS_COLECCION[categoria] || TEMAS_COLECCION.brawler
  const valorTxt = money(todos.reduce((a, c) => a + c.valor, 0))

  const navidad = categoria === 'waifu' && esTemporadaNavidena()

  const datos = {
    halloween: false,
    pag: (numPagina - 1) % porParte,
    cfg: { ...tema, ...(navidad ? TEMA_NAVIDAD : {}), sinNivel: !conNivel },
    nombre: msg?.pushName || arroba(dueno),
    n,
    total: Math.max(n, contarPersonajes(categoria)),
    valorTxt,
    rarezas: [...conteo].map(([nombre, c]) => ({ n: nombre, c })),
    parte,
    partes,
    porParte: POR_PARTE_HTML,
    firma: 'Powered By ItsDuva',
    sellos: requiereSello(categoria)
      ? { n: sellosDe(dueno), max: SELLOS_MAXIMOS, prob: Math.round(probabilidadSelloDe(dueno) * 100), nombre: NOMBRE_SELLOS, cmd: `${p}${cat.rollCmd}` }
      : null,
    items: trozo.map((c, i) => {
      const clase = claseDe(c, categoria, series)
      const item: Record<string, any> = { id: c.id, nombre: c.nombre, clase, claseN: clase, serie: fuenteDe(c), rareza: c.rareza, valorTxt: money(c.valor), img: imagenes[i] }
      if (conNivel) {
        const st = statsEfectivas(c, c.nivel)
        Object.assign(item, { nivel: c.nivel, max: nivelMaxDe(categoria, c.estrellas, c), estrellas: c.estrellas || 0, st: { hp: st.hp, atk: st.atk, def: st.def, spe: st.spe } })
      } else {
        Object.assign(item, { nivel: 0, max: 0, estrellas: 0, st: null })
      }
      return item
    })
  }

  const base = htmlColeccionGeneral(datos)
  const html = navidad ? decorarNavidad(base) : base
  const encabezadoCol = `${cat.emoji} ${titulo || cat.tituloColeccion}`

  // Igual que MaxiProyec: la colección se abre dentro del chat (HTML embebido), sin mandarte a una página web.
  // La página con el botón "Abrir colección" queda solo de respaldo si el HTML embebido falla.
  // Para volver al comportamiento de antes (primero la página): GACHA_HTML_PAGINA=1
  const embeber = () => enviarHtmlEmbebido({ sock, from, msg, titulo: encabezadoCol, html, pestana: 'MI COLECCIÓN' })

  if (!COLECCION_EN_PAGINA && await embeber()) {
    return true
  }

  const url = publicarHtml(html)
  if (url) {
    const resumen = [
      `*${encabezadoCol}*`,
      `> ${n} ${n === 1 ? cat.unidad : cat.unidades} · ${valorTxt}`,
      `> Página ${numPagina} de ${totalPaginas}`,
      ...(pista ? [`> ${pista}`] : [])
    ].join('\n')
    const enviado = await enviarBotonHtml({
      sock, from, msg,
      texto: resumen,
      footer: ajena ? 'Toca el botón para abrir su colección' : 'Toca el botón para abrir tu colección',
      titulo: encabezadoCol,
      url
    })
    if (enviado) return true
  }

  if (COLECCION_EN_PAGINA && await embeber()) return true

  // El fork de Baileys de Fer trae sock.sendHtml
  await sock.sendHtml(from, html, [], msg, {})
  return true
}

/** `dueno`: de quién es la colección (otra persona o la tuya). `pagina`: número de página pedido. */
async function mostrarColeccion({ sock, from, msg, categoria, sender, dueno: objetivo = null, pagina: paginaPedida, reply, p, titulo = '', pista = '' }: {
  sock: Sock; from: string; msg: Msg
  categoria: string; sender: string; dueno?: string | null; pagina: number; reply: Ctx['reply']; p: string; titulo?: string; pista?: string
}) {
  const dueno = objetivo || sender
  const ajena = dueno !== sender
  if (ajena) {
    titulo = `Colección de ${dueno.split('@')[0]}`
    pista = ''
  }
  const cat = CAT[categoria]
  const pagina = Math.max(1, paginaPedida || 1)
  const { n, total } = contarColeccion(dueno, categoria)
  const tickets = ticketsDe(dueno, categoria)

  // Vista en HTML (como Maxi): solo si el cliente la soporta (fork de Baileys de Fer); si falla, cae al texto
  if (n && sock && from && typeof sock.sendHtml === 'function') {
    try {
      const todos = coleccionDe(dueno, categoria, 100000, 0)
      if (await enviarColeccionHtml({ sock, from, msg, categoria, dueno, p, pagina, todos, n, titulo, pista, ajena })) return
    } catch (err) {
      log.warn(`[gacha] La colección en HTML falló (${categoria}), se envía en texto:`, err instanceof Error ? err.stack || err.message : String(err))
    }
  }

  if (!n) {
    return reply({
      text: [
        encabezado(cat.emoji, cat.tituloColeccion),
        '',
        `> Todavía no tienes ${cat.unidades} en tu cuenta. Genera uno con *${p}${cat.rollCmd}* y reclámalo con *${p}${cat.claimCmd}*.`
      ].join('\n')
    })
  }

  const paginas = Math.ceil(n / POR_PAGINA)
  const pag = Math.min(pagina, paginas)
  const conNivel = TIENE_NIVELES(categoria)
  const filas = coleccionDe(dueno, categoria, POR_PAGINA, (pag - 1) * POR_PAGINA).flatMap(c => {
    const detalle = [conNivel ? `Nivel ${c.nivel}${c.estrellas ? ` ${estrellasTexto(c.estrellas)}` : ''}` : null, c.rareza, `ID :: #${c.id}`]
    if (categoria === 'waifu' && c.serie) detalle.push(c.serie)
    return [`✦ *${c.nombre}*`, `> · ${detalle.filter(Boolean).join(' · ')}`]
  })

  const partes = [
    encabezado(cat.emoji, titulo || cat.tituloColeccion),
    '',
    `> ${cat.descripcionColeccion(p)}`,
    ...(pista ? ['', `> ${pista}`] : []),
    `⧼${cat.emojiTotal}⧽ *${cat.etiquetaTotal}* ››`,
    `> ${fmt(n)} ${n === 1 ? cat.unidad : cat.unidades} en tu cuenta.`,
    `⧼${cat.emojiValor}⧽ *Valor total* ››`,
    `> ${money(total)} en total.`,
    `⧼🎟️⧽ *${cat.etiquetaTickets}* ››`,
    `> ${tickets} ${tickets === 1 ? 'ticket' : 'tickets'} en tu cuenta.`,
    '',
    `〔${cat.emojiLista}〕 *${cat.tituloLista}*`,
    '',
    ...filas,
    '',
    paginas > pag
      ? `> Página ${pag}/${paginas}. Usa *${p}${cat.coleccionCmd} ${pag + 1}* para ver la siguiente página.`
      : `> Página ${pag}/${paginas}.`,
    `> ${cat.subirNivel(p)}`,
    `> Arma tu equipo con *${p}equipo ${cat.clave}* y mira sus poderes con *${p}poderes ${cat.clave}*.`,
    `> Para obtener uno por su ID usa *${p}${cat.ticketCmd} <ID>*.`
  ]
  return reply({ text: partes.join('\n') })
}

// ═══════════ Exportaciones (las usan los comandos de src/gacha.ts) ═══════════
export { gachaListo, mostrarColeccion, hacerRoll, ejecutarClaim, personajeAleatorio, COOLDOWN_TIRADA_MS, mostrarTienda, comprarRegalo, darRegalo, enviarHtmlEmbebido, enviarBotonHtml, COLECCION_EN_PAGINA }
// Internos que usa core/GachaExtra.ts
export {
  CAT, COL, encabezado, arroba, personajes, propiedad, duenos, cooldowns, NIVEL_INICIAL,
  filasPersonajes, personajePorClave, crearPersonajeNuevo, filasDe, propietarios, leTiene, contarColeccion, personajePorId, agregarPropiedad,
  olvidarNivel, marcar, reclamar, ticketsDe, itemTicket, sumarItem, enviarPersonaje, prepararImagen,
  ganchos, cantidadItem, darFragmentos, darSellos, NOMBRE_SELLOS, enviarNativeFlow
}
