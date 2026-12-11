// Números "funados": el bot (principal y subbots) ignora todo lo que escriben (comandos, botones, stickers, juegos).
// Se guardan en MongoDB (colección "funados", la misma de Maxi) y la consulta es un Map en memoria.
import { col } from './database.js'
import { normNumber } from './utils.js'
import { log, errMsg } from './logger.js'

interface Funado { fecha: number; por: string }
const funados = new Map<string, Funado>()

// 5219611234567@s.whatsapp.net -> 529611234567 · 1234@lid -> 1234@lid
export const funadoKey = (jid: string) => {
  const text = String(jid || '')
  const base = text.split(':')[0].split('@')[0]
  return text.endsWith('@lid') ? `${base}@lid` : normNumber(base)
}

export async function loadFunados() {
  try {
    funados.clear()
    for (const d of await col('funados').find({}).toArray()) funados.set(String(d._id), { fecha: Number(d.fecha) || 0, por: String(d.por || '') })
    log.info(`Números funados: ${funados.size}`)
  } catch (err) {
    log.warn('No pude cargar los funados:', errMsg(err))
  }
}

export const isFunado = (jid: string) => funados.size > 0 && !!jid && funados.has(funadoKey(jid))
export const listFunados = () => [...funados.keys()]

export async function funar(jid: string, por: string): Promise<boolean> {
  const key = funadoKey(jid)
  if (!key || funados.has(key)) return false
  const data = { fecha: Date.now(), por }
  funados.set(key, data)
  await col('funados').updateOne({ _id: key as any }, { $set: data }, { upsert: true })
  return true
}

export async function desfunar(jid: string): Promise<boolean> {
  const key = funadoKey(jid)
  if (!funados.delete(key)) return false
  await col('funados').deleteOne({ _id: key as any })
  return true
}
