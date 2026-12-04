// Metadatos de grupo con caché (compatible con LID: cada participante trae todos sus ids)
import { jidNormalizedUser } from './baileys.js'
import type { GroupMeta, Participant, Sock } from './types.js'

const TTL = 60_000
const cache = new Map<string, { meta: GroupMeta; at: number }>()
const pending = new Map<string, Promise<GroupMeta>>()

const norm = (jid: string) => (jid ? jidNormalizedUser(jid) : jid)

export function getGroup(sock: Sock, jid: string, force = false): Promise<GroupMeta> {
  const hit = cache.get(jid)
  if (!force && hit && hit.at + TTL > Date.now()) return Promise.resolve(hit.meta)
  const inFlight = pending.get(jid)
  if (inFlight) return inFlight
  const p = sock.groupMetadata(jid)
    .then((raw: any) => {
      const meta: GroupMeta = {
        id: raw.id,
        subject: raw.subject || '',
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

export const dropGroup = (jid: string) => cache.delete(jid)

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
