// Sesión de WhatsApp. Mismo formato que el bot anterior (carpeta auth_info): NO hay que volver a vincular.
// Opcional: copia en Mongo (colección auth_principal) para hostings con disco temporal.
import fs from 'node:fs/promises'
import path from 'node:path'
import { BufferJSON, initAuthCreds, proto } from './baileys.js'
import { config } from './config.js'
import { col } from './database.js'
import { log, errMsg } from './logger.js'

const MIRROR_COLLECTION = 'auth_principal'
const HOSTS = ['RENDER', 'RAILWAY_ENVIRONMENT', 'KOYEB_APP_NAME', 'FLY_APP_NAME', 'DYNO', 'SPACE_ID']
// Cuándo se guarda la sesión en Mongo:
//  1) Hosting (Render, etc.): siempre, porque su disco se borra.
//  2) Termux/local: solo si lo prendes tú (SUBIR_SESION=1 o ESPEJO_SESION_MONGO=1 al arrancar)…
//  3) …o automáticamente cuando se pide un código de vinculación nuevo (no hay sesión): así la sesión nueva
//     queda en Mongo sin hacer nada. ESPEJO_SESION_MONGO=0 lo apaga todo (incluido este caso).
const MIRROR_VETO = process.env.ESPEJO_SESION_MONGO === '0'
const MIRROR_BASE =
  !MIRROR_VETO && (
    process.env.SUBIR_SESION === '1' || // SUBIR_SESION=1 npm start: sube la sesión local a Mongo (para pasarla a Render)
    process.env.ESPEJO_SESION_MONGO === '1' ||
    HOSTS.some(h => process.env[h])
  )
let MIRROR = MIRROR_BASE // puede activarse solo al vincular un número nuevo (ver useAuth)

const fileName = (name: string) => name.replace(/\//g, '__').replace(/:/g, '-')
const dir = config.authDir
const file = (name: string) => path.join(dir, fileName(name))

// Escritura atómica (temporal + renombrar): si se corta la luz a mitad, nunca queda un archivo a medias
async function writeAtomic(target: string, text: string) {
  const tmp = `${target}.${process.pid}.tmp`
  await fs.writeFile(tmp, text)
  await fs.rename(tmp, target)
}

async function read(name: string): Promise<any> {
  try {
    return JSON.parse(await fs.readFile(file(name), 'utf8'), BufferJSON.reviver)
  } catch {
    return undefined
  }
}

// ───── Espejo en Mongo ─────
const pending = new Map<string, string | null>()
let mirrorTimer: ReturnType<typeof setTimeout> | null = null

function mirror(name: string, text: string | null) {
  if (!MIRROR || name !== 'creds.json') return // en Mongo solo vive creds.json (1 documento); las claves se regeneran solas
  pending.set(fileName(name), text)
  mirrorTimer ??= setTimeout(pushMirror, 1500)
}

async function pushMirror() {
  mirrorTimer = null
  const batch = [...pending]
  pending.clear()
  if (!batch.length) return
  const ops = batch.map(([_id, v]) =>
    v === null
      ? { deleteOne: { filter: { _id } } }
      : { updateOne: { filter: { _id }, update: { $set: { v, actualizado: Date.now() } }, upsert: true } }
  )
  try {
    await col(MIRROR_COLLECTION).bulkWrite(ops as any[], { ordered: false })
  } catch (err) {
    log.warn('No pude copiar la sesión a Mongo (se reintenta):', errMsg(err))
    for (const [k, v] of batch) if (!pending.has(k)) pending.set(k, v)
  }
}

async function restoreFromMirror() {
  const docs = await col(MIRROR_COLLECTION).find({ _id: 'creds.json' as any }).toArray() // solo la sesión; ignora claves viejas
  let n = 0
  for (const d of docs) {
    if (!d._id || typeof d.v !== 'string') continue
    await fs.writeFile(path.join(dir, String(d._id)), d.v)
    n++
  }
  if (n) log.ok(`Sesión restaurada desde Mongo (${n} archivo)`)
}

// Sube solo la sesión (creds.json) a Mongo una vez: así Render la restaura y no pide código de vinculación
async function uploadLocal() {
  const names = (await fs.readdir(dir).catch(() => [])).filter(n => n === 'creds.json') // solo la sesión; las claves se regeneran solas
  const ops: any[] = []
  for (const n of names) {
    const v = await fs.readFile(path.join(dir, n), 'utf8')
    ops.push({ updateOne: { filter: { _id: n }, update: { $set: { v, actualizado: Date.now() } }, upsert: true } })
  }
  if (ops.length) await col(MIRROR_COLLECTION).bulkWrite(ops, { ordered: false })
  log.ok(`Sesión subida a Mongo (creds.json). Ya puedes apagar el bot y encender Render.`)
}

// `registered` puede quedar en false aunque la sesión sí esté vinculada: se miran también otros datos
export function estaVinculado(creds: any): boolean {
  if (!creds?.me) return false
  return Boolean(creds.account || creds.registered || creds.me.name !== '~')
}

// ───── Estado de autenticación ─────
export async function useAuth() {
  await fs.mkdir(dir, { recursive: true })
  const hasCreds = await fs.access(file('creds.json')).then(() => true, () => false)
  // Limpieza: en Mongo solo debe quedar creds.json; borra las claves viejas que quedaron de antes
  if (MIRROR) await col(MIRROR_COLLECTION).deleteMany({ _id: { $ne: 'creds.json' } as any }).catch(() => {})
  if (MIRROR && !hasCreds) await restoreFromMirror().catch((e: unknown) => log.warn('No pude restaurar la sesión:', errMsg(e)))
  if (MIRROR && hasCreds && process.env.SUBIR_SESION === '1') await uploadLocal().catch((e: unknown) => log.warn('No pude subir la sesión:', errMsg(e)))

  let creds = (await read('creds.json')) || (await read('creds.json.bak')) || initAuthCreds()
  // Vinculación a medias (se pidió código y nunca se escribió): esa sesión no sirve, se empieza de cero
  if (creds.me && !estaVinculado(creds)) creds = initAuthCreds()
  // Vinculación nueva (se va a pedir código): se activa el guardado en Mongo para que la sesión nueva no se pierda
    // Cambiaron NUMERO_BOT: la sesión guardada es de otro número, se borra para vincular el nuevo
  const guardado = String(creds.me?.id || '').split(/[:@]/)[0]
  if (guardado && config.pairingNumber && guardado.slice(-10) !== config.pairingNumber.slice(-10)) {
    log.warn(`La sesión es de otro número (termina en ${guardado.slice(-4)}): se borra y se pide código nuevo`)
    await wipeSession()
    creds = initAuthCreds()
  }
  if (!MIRROR && !MIRROR_VETO && !estaVinculado(creds)) {
    MIRROR = true
    mirrorEnabled = true
    log.ok('Vinculación nueva: la sesión se guardará en Mongo automáticamente')
    // Limpieza de claves viejas (igual que en modo hosting)
    await col(MIRROR_COLLECTION).deleteMany({ _id: { $ne: 'creds.json' } as any }).catch(() => {})
  }
  let lastBackup = 0
  let queue = Promise.resolve()

  const saveCreds = () => {
    queue = queue.catch(() => {}).then(async () => {
      if (Date.now() - lastBackup > 10 * 60_000) { // copia de seguridad (solo si el actual está sano)
        lastBackup = Date.now()
        try {
          const current = await fs.readFile(file('creds.json'), 'utf8')
          JSON.parse(current)
          await writeAtomic(file('creds.json.bak'), current)
        } catch {}
      }
      const text = JSON.stringify(creds, BufferJSON.replacer)
      await writeAtomic(file('creds.json'), text)
      mirror('creds.json', text)
    })
    return queue
  }

  const keys = {
    get: async (type: string, ids: string[]) => {
      const out: Record<string, any> = {}
      await Promise.all(ids.map(async id => {
        let value = await read(`${type}-${id}.json`)
        if (value === undefined) return
        if (type === 'app-state-sync-key' && proto?.Message?.AppStateSyncKeyData?.fromObject) {
          value = proto.Message.AppStateSyncKeyData.fromObject(value)
        }
        out[id] = value
      }))
      return out
    },
    set: async (data: Record<string, Record<string, any>>) => {
      const tasks: Promise<void>[] = []
      for (const type of Object.keys(data)) {
        for (const id of Object.keys(data[type])) {
          const name = `${type}-${id}.json`
          const value = data[type][id]
          tasks.push((async () => {
            if (value) {
              const text = JSON.stringify(value, BufferJSON.replacer)
              await writeAtomic(file(name), text)
              mirror(name, text)
            } else {
              await fs.unlink(file(name)).catch(() => {})
              mirror(name, null)
            }
          })())
        }
      }
      await Promise.all(tasks)
    }
  }

  return { state: { creds, keys }, saveCreds, flushMirror: pushMirror }
}

// Borra las sesiones de cifrado dañadas (conserva creds y claves de sincronización)
export async function clearSignalSessions() {
  let n = 0
  const re = /^(session|sender-key|sender-key-memory)-.*\.json$/
  for (const name of await fs.readdir(dir).catch(() => [])) {
    if (re.test(name)) await fs.unlink(path.join(dir, name)).then(() => n++, () => {})
  }
  if (MIRROR) await col(MIRROR_COLLECTION).deleteMany({ _id: { $regex: re.source } }).catch(() => {})
  return n
}

// Sesión cerrada desde WhatsApp: se borra todo para vincular de nuevo
export async function wipeSession() {
  for (const name of await fs.readdir(dir).catch(() => [])) await fs.unlink(path.join(dir, name)).catch(() => {})
  if (MIRROR) await col(MIRROR_COLLECTION).deleteMany({}).catch(() => {})
}

export let mirrorEnabled = MIRROR
