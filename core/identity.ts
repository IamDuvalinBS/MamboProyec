// WhatsApp a veces manda a una persona como LID (@lid) y a veces como número (@s.whatsapp.net).
// Aquí todo se convierte al NÚMERO, que es como están guardadas las cuentas en la base de datos.
import { jidNormalizedUser } from './baileys.js'
import { col, mergeAccounts } from './database.js'
import { getGroup } from './groups.js'
import { log, errMsg } from './logger.js'
import type { Msg, Sock } from './types.js'

const PN = '@s.whatsapp.net'
const alias = new Map<string, string>() // lid -> número
const sinNumero = new Map<string, number>() // LID que no se pudo resolver: no se vuelve a consultar en 1 minuto
const isLid = (jid: unknown): jid is string => typeof jid === 'string' && jid.endsWith('@lid')
const isPN = (jid: unknown): jid is string => typeof jid === 'string' && jid.endsWith(PN)

const asPN = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value) return null
  const jid = jidNormalizedUser(value.includes('@') ? value : value + PN)
  return isPN(jid) ? jid : null
}

export async function loadAliases() {
  for (const doc of await col('alias_lid').find({}).toArray()) {
    const pn = asPN(doc.pn)
    if (pn) alias.set(String(doc._id), pn)
  }
  log.info(`Identidades cargadas: ${alias.size} alias LID → número`)
  // Solo los LID que aún tienen cuenta, por lotes y de uno en uno (antes lanzaba ~60k a la vez y llenaba la RAM)
  const lids = [...alias.keys()]
  for (let i = 0; i < lids.length; i += 500) {
    const rows = await col('accounts').find({ _id: { $in: lids.slice(i, i + 500) } as any }).project({ _id: 1 }).toArray()
    for (const r of rows) await mergeAccounts(String(r._id), alias.get(String(r._id))!).catch(() => {})
  }
}

function learn(lidRaw: string, pnRaw: unknown) {
  const lid = jidNormalizedUser(lidRaw)
  const pn = asPN(pnRaw)
  if (!isLid(lid) || !pn || alias.get(lid) === pn) return
  alias.set(lid, pn)
  col('alias_lid').updateOne({ _id: lid }, { $set: { pn } }, { upsert: true }).catch(() => {})
  mergeAccounts(lid, pn)
    .then(merged => merged && log.info(`Cuentas unificadas: ${lid} → ${pn}`))
    .catch(err => log.warn('No pude unificar cuentas:', errMsg(err)))
}

export function learnParticipants(participants: any[] = []) {
  for (const p of participants) {
    const ids: string[] = [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean).map((j: string) => jidNormalizedUser(j))
    const lid = ids.find(isLid)
    const pn = ids.find(isPN)
    if (lid && pn) learn(lid, pn)
  }
}

// Número "alterno" que WhatsApp adjunta a la clave del mensaje
const altOf = (key: any) => asPN(key?.participant ? key.participantAlt || key.participantPn : key?.remoteJidAlt || key?.senderPn)

export async function resolve(sock: Sock, jid: string, { group, alt }: { group?: string; alt?: string | null } = {}): Promise<string> {
  if (!jid) return jid
  const clean = jidNormalizedUser(jid)
  if (!isLid(clean)) return clean
  if (alt) learn(clean, alt)
  const known = alias.get(clean)
  if (known) return known
  if ((sinNumero.get(clean) || 0) > Date.now()) return clean

  try {
    const pn = asPN(await sock.signalRepository?.lidMapping?.getPNForLID?.(clean))
    if (pn) { learn(clean, pn); return pn }
  } catch {}

  if (group?.endsWith('@g.us')) {
    try {
      const meta = await getGroup(sock, group)
      for (const p of meta.participants) {
        const lid = p.ids.find(isLid)
        const pn = p.ids.find(isPN)
        if (lid && pn) learn(lid, pn)
      }
      const known = alias.get(clean)
  if (known) return known
    } catch {}
  }
  if (sinNumero.size >= 2000) sinNumero.clear()
  sinNumero.set(clean, Date.now() + 60_000)
  return clean
}

// Resuelve al autor del mensaje y normaliza menciones / citas dentro del mensaje
export async function resolveMessage(sock: Sock, msg: Msg, raw: string): Promise<string> {
  const group = msg.key.remoteJid
  const sender = await resolve(sock, raw, { group, alt: altOf(msg.key) })
  try {
    for (const v of Object.values(msg.message || {}) as any[]) {
      const ci = v?.contextInfo
      if (!ci) continue
      if (Array.isArray(ci.mentionedJid)) ci.mentionedJid = await Promise.all(ci.mentionedJid.map((j: string) => resolve(sock, j, { group })))
      if (isLid(ci.participant)) ci.participant = await resolve(sock, ci.participant, { group })
    }
  } catch {}
  return sender
}
