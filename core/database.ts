// MongoDB: MISMA base de datos y mismas colecciones que el bot anterior (whatsappbot).
//   accounts      -> { _id: jid, wallet, bank, cooldowns, rachas, negocios, afk, profile, ... }
//   config        -> { _id: 'bot', ...ajustes editables }
//   warns         -> { _id: grupo, w: { numero: cantidad } }
//   grupos_config -> { _id: grupo, apagado, antilink, soloAdmins, ... }
//   baneos        -> { _id: 'global', comandos: [], categorias: [] }
//   alias_lid     -> { _id: lid, pn }
import { MongoClient, type Db } from 'mongodb'
import { config, EDITABLE } from './config.js'
import { log, errMsg } from './logger.js'
import type { Account } from './types.js'

let db: Db
export const col = (name: string) => db.collection(name)

export async function connectDB(retries = 5): Promise<Db | undefined> {
  for (let i = 1; i <= retries; i++) {
    const client = new MongoClient(config.mongoUri, { maxPoolSize: Number(process.env.MONGO_POOL) || 10, // lo comparten el principal y todos los subbots
      minPoolSize: 2, serverSelectionTimeoutMS: 10_000 })
    try {
      await client.connect()
      db = client.db(config.dbName)
      log.ok(`MongoDB conectado (${config.dbName})`)
      await Promise.all([loadConfig(), loadGroups(), loadBans()])
      createIndexes() // en segundo plano: si ya existen no hace nada
      await loadAfk().catch(err => log.warn('No pude cargar la lista de AFK:', errMsg(err)))
      return db
    } catch (err) {
      client.close().catch(() => {})
      if (/bad auth|authentication failed/i.test(errMsg(err))) {
        log.error('Atlas rechazó el usuario/contraseña de MONGO_URI. Revísalos en Database Access.')
        process.exit(1)
      }
      log.warn(`MongoDB no respondió (${errMsg(err)}) ${i}/${retries}`)
      if (i === retries) {
        log.error('No se pudo conectar a MongoDB')
        process.exit(1)
      }
      await new Promise(r => setTimeout(r, 4000))
    }
  }
}

// ═════════ Config del bot ═════════
async function loadConfig() {
  const doc = await col('config').findOne({ _id: 'bot' })
  if (doc) for (const k of EDITABLE) if (doc[k] !== undefined) (config as any)[k] = doc[k]
}

export async function saveConfig() {
  const set = Object.fromEntries(EDITABLE.map(k => [k, config[k]]))
  await col('config').updateOne({ _id: 'bot' }, { $set: set }, { upsert: true })
}

/** Vacía la memoria y vuelve a leer todo de Mongo (se usa después de restaurar un respaldo). */
export async function reloadMemory() {
  if (timer) clearTimeout(timer)
  timer = null
  cache.clear(); saved.clear(); optSnap.clear(); nuevos.clear(); dirty.clear(); loading.clear()
  await Promise.all([loadConfig(), loadGroups(), loadBans(), loadAfk()])
}

// ═════════ Cuentas (economía, perfil, rachas...) ═════════
// Se cargan al usarse y se guardan en lote. wallet/bank se guardan como DIFERENCIA ($inc),
// así dos cambios seguidos nunca se pisan.
const OPTIONAL = ['cooldowns', 'rachas', 'negocios', 'afk', 'profile', 'gachaClaim', 'prestamo', 'mascotas', 'stats', 'carros', 'carroPerfil']
const COOLDOWN_MAX_AGE = 8 * 86_400_000
const CACHE_MAX = 3000
const SAVE_DELAY = 2000

const cache = new Map<string, Account>()
const loading = new Map<string, Promise<Account>>()
const saved = new Map<string, { wallet: number; bank: number }>() // ya guardado en Mongo
const dirty = new Set<string>()
let timer: ReturnType<typeof setTimeout> | null = null

// Lo último que se guardó de cada campo opcional (como texto): al guardar solo se manda lo que cambió,
// en vez de reescribir perfil, mascotas, negocios... completos cada vez que alguien gana una moneda.
const optSnap = new Map<string, Record<string, string>>()
const nuevos = new Set<string>() // cuentas que todavía no existen en Mongo
const optText = (v: unknown) => (v === undefined || v === null || (typeof v === 'object' && Object.keys(v as object).length === 0) ? '' : JSON.stringify(v))

// Quién está AFK, en memoria: así el gancho de AFK no consulta Mongo con cada mensaje de cada persona.
const afkSet = new Set<string>()
export const isAfk = (jid: string) => afkSet.has(jid)
const trackAfk = (jid: string, acc: { afk?: unknown }) => void (acc.afk ? afkSet.add(jid) : afkSet.delete(jid))

async function loadAfk() {
  afkSet.clear()
  for (const d of await col('accounts').find({ afk: { $type: 'object' } }, { projection: { _id: 1 } }).toArray()) afkSet.add(String(d._id))
  log.info(`Usuarios AFK: ${afkSet.size}`)
}

// Índices para las búsquedas que se repiten (antes recorrían toda la colección, p. ej. el aviso de rachas cada 5 min)
function createIndexes() {
  const accounts = col('accounts')
  return Promise.all([
    accounts.createIndex({ 'cooldowns.daily': 1 }, { sparse: true }),
    accounts.createIndex({ 'profile.marriedTo': 1 }, { sparse: true }),
    accounts.createIndex({ afk: 1 }, { sparse: true })
  ]).catch(err => log.warn('No pude crear índices:', errMsg(err)))
}

const blank = (): Account => ({ wallet: 0, bank: 0, cooldowns: {}, rachas: {}, negocios: {}, afk: null })

export function getAccount(jid: string): Promise<Account> {
  const hit = cache.get(jid)
  if (hit) {
    cache.delete(jid) // se mueve al final: las cuentas más usadas son las últimas en salir de la memoria
    cache.set(jid, hit)
    return Promise.resolve(hit)
  }
  const inFlight = loading.get(jid)
  if (inFlight) return inFlight
  const p = col('accounts').findOne({ _id: jid as any }).then((doc: any) => {
    const { _id, ...rest } = doc || {}
    const acc: Account = { ...blank(), ...rest }
    acc.cooldowns ||= {}
    acc.rachas ||= {}
    acc.negocios ||= {}
    cache.set(jid, acc)
    saved.set(jid, { wallet: acc.wallet || 0, bank: acc.bank || 0 })
    optSnap.set(jid, Object.fromEntries(OPTIONAL.map(k => [k, optText((rest as any)[k])])))
    if (!doc) nuevos.add(jid)
    trackAfk(jid, acc)
    evict()
    return acc
  }).finally(() => loading.delete(jid))
  loading.set(jid, p)
  return p
}

function evict() {
  if (cache.size <= CACHE_MAX) return
  for (const jid of cache.keys()) {
    if (cache.size <= CACHE_MAX * 0.8) break
    if (!dirty.has(jid)) { cache.delete(jid); saved.delete(jid); optSnap.delete(jid); nuevos.delete(jid) }
  }
}

export function saveAccount(jid: string) {
  const acc = cache.get(jid)
  if (acc) trackAfk(jid, acc)
  dirty.add(jid)
  timer ??= setTimeout(flushAccounts, SAVE_DELAY)
}

function buildOp(jid: string) {
  const acc = cache.get(jid)!
  const base = saved.get(jid) || { wallet: 0, bank: 0 }
  const known = optSnap.get(jid) // si no se conoce lo guardado, se manda todo (como antes)
  const now = Date.now()
  for (const k of Object.keys(acc.cooldowns)) if (now - acc.cooldowns[k] > COOLDOWN_MAX_AGE) delete acc.cooldowns[k]

  const dWallet = (acc.wallet || 0) - base.wallet
  const dBank = (acc.bank || 0) - base.bank
  const $set: Record<string, any> = {}, $unset: Record<string, any> = {}, $inc: Record<string, any> = {}, $setOnInsert: Record<string, any> = {}
  const snap: Record<string, string> = { ...known }
  for (const k of OPTIONAL) {
    const v = (acc as any)[k]
    const text = optText(v)
    if (known && known[k] === text) continue // sin cambios: no se manda
    snap[k] = text
    if (text === '') $unset[k] = ''
    else $set[k] = v
  }
  if (dWallet) $inc.wallet = dWallet; else $setOnInsert.wallet = acc.wallet || 0
  if (dBank) $inc.bank = dBank; else $setOnInsert.bank = acc.bank || 0

  const update: Record<string, any> = {}
  for (const [k, v] of Object.entries({ $set, $unset, $inc, $setOnInsert })) if (Object.keys(v).length) update[k] = v
  // Cuenta que ya existe y no cambió nada: no hace falta ir a Mongo
  const nada = !!known && !nuevos.has(jid) && !Object.keys($set).length && !Object.keys($unset).length && !Object.keys($inc).length
  return {
    next: { wallet: acc.wallet || 0, bank: acc.bank || 0 },
    snap,
    op: nada ? null : { updateOne: { filter: { _id: jid as any }, update, upsert: true } }
  }
}

export async function flushAccounts() {
  if (timer) clearTimeout(timer)
  timer = null
  if (!dirty.size) return
  const batch = [...dirty].filter(j => cache.has(j))
  dirty.clear()
  const items = batch.map(jid => ({ jid, ...buildOp(jid) }))
  const sent = items.filter(i => i.op)
  const done = (i: { jid: string; next: { wallet: number; bank: number }; snap: Record<string, string> }) => {
    saved.set(i.jid, i.next)
    optSnap.set(i.jid, i.snap)
    nuevos.delete(i.jid)
  }
  for (const i of items) if (!i.op) done(i)
  if (!sent.length) return
  try {
    await col('accounts').bulkWrite(sent.map(i => i.op!), { ordered: false })
    for (const i of sent) done(i)
  } catch (err) {
    // Si Mongo dice cuáles fallaron, solo esos se reintentan: reenviar los que sí entraron duplicaría las monedas ($inc)
    const raw = (err as any)?.writeErrors
    const list: any[] = Array.isArray(raw) ? raw : raw ? [raw] : []
    const failed = list.length && list.every(e => typeof e?.index === 'number') ? new Set<number>(list.map(e => e.index)) : null
    sent.forEach((i, idx) => {
      if (failed && !failed.has(idx)) return done(i)
      dirty.add(i.jid)
    })
    log.error('No pude guardar cuentas (reintento en 10 s):', errMsg(err))
    timer = setTimeout(flushAccounts, SAVE_DELAY * 5)
  }
}

export const flushAll = flushAccounts

// Cooldown persistente. Devuelve ms restantes, o 0 si ya puede usarlo (y lo marca como usado).
export function useCooldown(jid: string, acc: Account, key: string, ms: number): number {
  const left = (acc.cooldowns[key] || 0) + ms - Date.now()
  if (left > 0) return left
  acc.cooldowns[key] = Date.now()
  saveAccount(jid)
  return 0
}

/** Quita esperas (cooldowns) de una cuenta o de todas. Devuelve cuántas cuentas tenían alguna de esas esperas. */
export async function resetCooldowns(keys: string[], target?: string | null): Promise<number> {
  if (!keys.length) return 0
  await flushAccounts()
  let affected = 0
  const strip = (jid: string, acc: Account) => {
    let had = false
    for (const k of keys) if (k in acc.cooldowns) { delete acc.cooldowns[k]; had = true }
    if (had) { affected++; saveAccount(jid) }
  }
  if (target) {
    strip(target, await getAccount(target))
    await flushAccounts()
    return affected
  }
  // Primero Mongo (cuentas que no están en memoria) y luego las que sí están, para que ambas queden iguales.
  const unset = Object.fromEntries(keys.map(k => [`cooldowns.${k}`, '']))
  const res = await col('accounts').updateMany({ $or: keys.map(k => ({ [`cooldowns.${k}`]: { $exists: true } })) }, { $unset: unset })
  for (const [jid, acc] of cache) for (const k of keys) if (k in acc.cooldowns) { delete acc.cooldowns[k]; saveAccount(jid); break }
  await flushAccounts()
  return Math.max(affected, res.modifiedCount)
}

export async function addCoins(jid: string, amount: number): Promise<Account> {
  const acc = await getAccount(jid)
  acc.wallet += amount
  saveAccount(jid)
  return acc
}

// Top de patrimonio (mano + banco)
export async function topAccounts(limit = 10): Promise<{ _id: string; total: number }[]> {
  await flushAccounts()
  const rows = await col('accounts').aggregate([
    { $project: { total: { $add: [{ $ifNull: ['$wallet', 0] }, { $ifNull: ['$bank', 0] }] } } },
    { $match: { total: { $gt: 0 } } },
    { $sort: { total: -1 } },
    { $limit: limit }
  ], { allowDiskUse: true, maxTimeMS: 30000 }).toArray()
  return rows as unknown as { _id: string; total: number }[]
}

// Une la cuenta de un LID con la de su número (cuando el bot aprende que son la misma persona)
export async function mergeAccounts(from: string, to: string): Promise<boolean> {
  if (!from || !to || from === to) return false
  await flushAccounts()
  const o: any = await col('accounts').findOne({ _id: from as any })
  if (!o) return false
  const d: any = (await col('accounts').findOne({ _id: to as any })) || { _id: to }
  const merged: any = {
    ...d,
    wallet: (d.wallet || 0) + (o.wallet || 0),
    bank: (d.bank || 0) + (o.bank || 0),
    cooldowns: { ...o.cooldowns, ...d.cooldowns },
    rachas: { ...o.rachas, ...d.rachas },
    negocios: { ...o.negocios, ...d.negocios }
  }
  for (const k of ['afk', 'gachaClaim', 'prestamo', 'mascotas', 'carroPerfil']) if (!d[k] && o[k]) merged[k] = o[k]
  if (o.carros) {
    merged.carros = { ...d.carros }
    for (const [id, n] of Object.entries(o.carros)) merged.carros[id] = (merged.carros[id] || 0) + Number(n)
  }
  if (o.profile) merged.profile = { ...o.profile, ...d.profile }
  if (o.stats) {
    const since = [d.stats?.desde, o.stats.desde].filter(Boolean)
    merged.stats = { comandos: (d.stats?.comandos || 0) + (o.stats.comandos || 0), desde: since.length ? Math.min(...since) : Date.now() }
  }
  await col('accounts').replaceOne({ _id: to }, merged, { upsert: true })
  await col('accounts').updateMany({ 'profile.marriedTo': from }, { $set: { 'profile.marriedTo': to } })
  await col('accounts').deleteOne({ _id: from })
  for (const j of [from, to]) { cache.delete(j); saved.delete(j); optSnap.delete(j); nuevos.delete(j); dirty.delete(j) }
  afkSet.delete(from)
  if (merged.afk) afkSet.add(to); else afkSet.delete(to)
  return true
}

// ═════════ Ajustes por grupo (grupos_config) ═════════
// Todo en memoria (es chico) para consultarlo en cada mensaje sin ir a Mongo.
let groups: Record<string, Record<string, any>> = {}

async function loadGroups() {
  const docs = await col('grupos_config').find({}).toArray()
  groups = {}
  for (const { _id, ...rest } of docs) groups[_id] = rest
  log.info(`Ajustes de grupos: ${docs.length}`)
}

export const groupCfg = (jid: string): Record<string, any> => groups[jid] || {}

export async function setGroupCfg(jid: string, key: string, value: unknown) {
  const entry = (groups[jid] ||= {})
  if (value === false || value == null || value === '') delete entry[key]
  else entry[key] = value
  const empty = !Object.keys(entry).length
  if (empty) delete groups[jid]
  const c = col('grupos_config')
  await (empty ? c.deleteOne({ _id: jid }) : c.replaceOne({ _id: jid }, { _id: jid, ...entry }, { upsert: true }))
}

// ═════════ Advertencias (warns) ═════════
export async function addWarn(group: string, user: string): Promise<number> {
  const field = `w.${user}`
  await col('warns').updateOne({ _id: group as any }, { $inc: { [field]: 1 } }, { upsert: true })
  const doc = await col('warns').findOne({ _id: group as any }, { projection: { [field]: 1 } })
  return Number(doc?.w?.[user]) || 1
}

export async function getWarns(group: string, user: string): Promise<number> {
  const doc = await col('warns').findOne({ _id: group as any }, { projection: { [`w.${user}`]: 1 } })
  return Number(doc?.w?.[user]) || 0
}

export async function removeWarns(group: string, user: string, amount = Infinity) {
  const before = await getWarns(group, user)
  if (!before) return { before: 0, removed: 0, left: 0 }
  const removed = Math.min(Math.max(1, amount), before)
  const left = before - removed
  const field = `w.${user}`
  await col('warns').updateOne({ _id: group as any }, left > 0 ? { $set: { [field]: left } } : { $unset: { [field]: '' } })
  if (!left) await col('warns').deleteOne({ _id: group, w: {} })
  return { before, removed, left }
}

// ═════════ Comandos baneados por el owner (baneos) ═════════
const bans = { comandos: new Set<string>(), categorias: new Set<string>() }

async function loadBans() {
  bans.comandos.clear()
  bans.categorias.clear()
  const doc = await col('baneos').findOne({ _id: 'global' })
  for (const c of doc?.comandos || []) bans.comandos.add(c)
  for (const c of doc?.categorias || []) bans.categorias.add(c)
}

// name: sin prefijo ("daily"). categoryTitle: "Economía"
export const isBanned = (name: string, categoryTitle: string) => bans.comandos.has(`.${name}`) || bans.categorias.has(categoryTitle)

export const listBans = () => ({ comandos: [...bans.comandos].sort(), categorias: [...bans.categorias].sort() })

/** Activa o quita un baneo global. `values`: comandos con punto (".play", todos sus alias) o títulos de categoría ("Descargas"). */
export async function setBan(kind: 'comandos' | 'categorias', values: string[], on: boolean) {
  const set = bans[kind]
  for (const v of values) on ? set.add(v) : set.delete(v)
  await col('baneos').updateOne({ _id: 'global' as any }, { $set: { comandos: [...bans.comandos], categorias: [...bans.categorias] } }, { upsert: true })
}
