// Límite de descargas de Play y Spotify en los subbots normales (.code). Sin límite: bot principal, owners y subbots .codeprem.
import { col } from './database.js'
import { estadoPremium } from './web.js'
import { isOwner as esOwner, number } from './utils.js'
import type { Sock } from './types.js'

export const LIMITE_DESCARGAS = Number(process.env.LIMITE_DESCARGAS_SUB) || 15 // por subbot y por día

const cache = new Map<string, { vence: number; premium: boolean }>()

/** El subbot se creó con .codeprem y el premium de quien lo creó sigue activo. */
async function subbotPremium(sock: Sock): Promise<boolean> {
  const num = String(sock.numeroSubbot || '')
  const hit = cache.get(num)
  if (hit && hit.vence > Date.now()) return hit.premium
  const doc: any = await col('subbots').findOne({ _id: num as any }, { projection: { prem: 1, dueno: 1 } })
  let premium = false
  if (doc?.prem) {
    const dueno = String(doc.dueno || '')
    premium = esOwner(dueno) || (await estadoPremium(number(dueno))).premium || (await estadoPremium(num)).premium
  }
  cache.set(num, { vence: Date.now() + 60_000, premium })
  return premium
}

/** Anota una descarga del subbot (la cuenta es de la instancia, la comparten todos). Devuelve el aviso si ya no quedan, o null. */
export async function gastarDescarga(sock: Sock, isOwner: boolean): Promise<string | null> {
  if (!sock.esSubbot || isOwner || await subbotPremium(sock)) return null
  const subs = col('subbots')
  const _id = String(sock.numeroSubbot) as any
  const dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' })
  const sumar = () => subs.updateOne({ _id, 'descargas.dia': dia, 'descargas.n': { $lt: LIMITE_DESCARGAS } }, { $inc: { 'descargas.n': 1 } })
  if ((await sumar()).matchedCount) return null
  // primera descarga del día
  if ((await subs.updateOne({ _id, 'descargas.dia': { $ne: dia } }, { $set: { descargas: { dia, n: 1 } } })).matchedCount) return null
  if ((await sumar()).matchedCount) return null // otra descarga abrió el día al mismo tiempo
  return `⏳ Este subbot ya usó sus *${LIMITE_DESCARGAS} descargas* de hoy (Play y Spotify).\nCon premium puedes usar *.codeprem* y tener un bot con descargas ilimitadas.`
}
