// Metadatos de grupo con caché (compatible con LID: cada participante trae todos sus ids)
import { jidNormalizedUser } from './baileys.js'
import type { GroupMeta, Participant, Sock } from './types.js'

const TTL = 5 * 60_000 // los cambios del grupo (admins, miembros) la borran al momento con dropGroup
const cache = new Map<string, { meta: GroupMeta; at: number }>()
const pending = new Map<string, Promise<GroupMeta>>()

// Metadatos "crudos" tal como los devuelve WhatsApp. Baileys los necesita para cada mensaje que el bot manda a un grupo
// (lista de participantes para cifrar). Sin esta copia pide los datos a WhatsApp ANTES de cada respuesta en un grupo.
const RAW_TTL = 10 * 60_000
const RAW_MAX = 200
const rawCache = new Map<string, { raw: any; at: number }>()
const rawPending = new Map<string, Promise<any>>()

function fetchRaw(sock: Sock, jid: string): Promise<any> {
  const inFlight = rawPending.get(jid)
  if (inFlight) return inFlight
  const p = sock.groupMetadata(jid)
    .then((raw: any) => {
      rawCache.delete(jid)
      rawCache.set(jid, { raw, at: Date.now() })
      if (rawCache.size > RAW_MAX) rawCache.delete(rawCache.keys().next().value as string)
      return raw
    })
    .finally(() => rawPending.delete(jid))
  rawPending.set(jid, p)
  return p
}

/** Para la opción cachedGroupMetadata de Baileys: devuelve la copia o la pide una sola vez. Si falla, Baileys lo intenta por su cuenta. */
export async function cachedGroup(sock: Sock | undefined, jid: string): Promise<any> {
  if (!sock || !jid.endsWith('@g.us')) return undefined
  const hit = rawCache.get(jid)
  if (hit && Date.now() - hit.at < RAW_TTL) {
    rawCache.delete(jid); rawCache.set(jid, hit) // los grupos activos salen al último
    return hit.raw
  }
  try {
    return await fetchRaw(sock, jid)
  } catch {
    return undefined
  }
}

const norm = (jid: string) => (jid ? jidNormalizedUser(jid) : jid)

export function getGroup(sock: Sock, jid: string, force = false): Promise<GroupMeta> {
  const hit = cache.get(jid)
  if (!force && hit && hit.at + TTL > Date.now()) return Promise.resolve(hit.meta)
  const inFlight = pending.get(jid)
  if (inFlight) return inFlight
  const p = fetchRaw(sock, jid)
    .then((raw: any) => {
      const meta: GroupMeta = {
        id: raw.id,
        subject: raw.subject || '',
        creation: Number(raw.creation) || 0,
        participants: raw.participants.map((p: any) => ({
          id: p.id,
          ids: [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean).map(norm) as string[],
          admin: p.admin === 'admin' || p.admin === 'superadmin'
        }))
      }
      cache.set(jid, { meta, at: Date.now() })
      return meta
    })
    .catch((err: unknown) => {
      if (hit) return hit.meta
      throw err
    })
    .finally(() => pending.delete(jid))
  pending.set(jid, p)
  return p
}

export const dropGroup = (jid: string) => { rawCache.delete(jid); return cache.delete(jid) } // cambió algo del grupo: se vuelve a pedir

export const findParticipant = (meta: GroupMeta | undefined, jid: string): Participant | null => {
  const id = norm(jid)
  return meta?.participants.find(p => p.ids.includes(id)) || null
}

export const findBot = (sock: Sock, meta: GroupMeta): Participant | null =>
  [sock.user?.id, sock.user?.lid].filter(Boolean).map(norm).map((j: string) => findParticipant(meta, j)).find(Boolean) || null

// Número (sin @) con el que se guardan las advertencias: el del teléfono si se conoce, si no el LID
export const numberOf = (part: Participant) => {
  const id = part.ids.find((i) => i.endsWith('@s.whatsapp.net')) || part.id
  return String(id).split('@')[0].split(':')[0]
}
