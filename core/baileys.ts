// ÚNICO lugar donde se importa Baileys (fork de Fer). Si cambias de librería, se cambia solo aquí.
import * as ns from '@fer2809fl/baileys'

const def = ns.default
export const lib = def && typeof def === 'object' ? { ...ns, ...def } : ns

export const makeWASocket = lib.makeWASocket ?? (typeof def === 'function' ? def : null)
export const {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  Browsers,
  BufferJSON,
  initAuthCreds,
  proto,
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  downloadMediaMessage
} = lib

export const jidNormalizedUser =
  lib.jidNormalizedUser ??
  ((jid: string) => {
    if (!jid) return jid
    const [user, server] = jid.split('@')
    return `${user.split(':')[0]}@${server === 'c.us' ? 's.whatsapp.net' : server}`
  })
