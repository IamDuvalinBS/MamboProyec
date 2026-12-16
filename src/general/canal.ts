import { card } from '../../core/style.js'
import { errMsg, log } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'

// .canal <enlace>  -> información pública de un canal (dentro de un canal, sin enlace, muestra el actual)
export default {
  name: 'canal',
  aliases: ['infocanal', 'canalinfo'],
  description: 'Información general de un canal de WhatsApp',
  usage: '<enlace del canal>',
  category: 'general',
  async run({ sock, from, text, reply, usedPrefix }) {
    const code = text.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i)?.[1]
    if (!code && !from.endsWith('@newsletter')) {
      return reply(`Uso: *${usedPrefix}canal https://whatsapp.com/channel/...*`)
    }
    try {
      const meta: any = code ? await sock.newsletterMetadata('invite', code) : await sock.newsletterMetadata('jid', from)
      if (!meta) return reply('❌ No encontré ese canal.')
      // Según la versión de la librería los datos vienen sueltos o dentro de thread_metadata
      const t = meta.thread_metadata ?? {}
      const nombre = t.name?.text ?? meta.name ?? 'Sin nombre'
      const desc = t.description?.text ?? meta.description ?? ''
      const subs = Number(t.subscribers_count ?? meta.subscribers)
      const creado = Number(t.creation_time ?? meta.creation_time)
      const verificado = String(t.verification ?? meta.verification ?? '').toUpperCase() === 'VERIFIED'
      const enlace = code ?? t.invite ?? meta.invite
      // WhatsApp no publica la lista de admins: solo la cantidad (normalmente si el bot es admin) y a veces el dueño
      const id = meta.id ?? from
      const admins = await sock.newsletterAdminCount?.(id).then(Number).catch(() => NaN)
      const dueno = String(meta.owner ?? t.owner ?? '')
      const rol = String(meta.viewer_metadata?.role ?? meta.viewerMetadata?.role ?? '').toUpperCase()
      const roles: Record<string, string> = { OWNER: 'dueño', ADMIN: 'admin', SUBSCRIBER: 'seguidor', GUEST: 'no lo sigue' }
      return reply(card({
        emoji: '📢',
        title: 'INFO DEL CANAL',
        lines: [
          `✦ Nombre: ${nombre}`,
          `✦ Seguidores: ${Number.isFinite(subs) ? subs.toLocaleString('es-MX') : 'no disponible'}`,
          `✦ Verificado: ${verificado ? 'sí ✅' : 'no'}`,
          `✦ Creado: ${creado ? new Date(creado * 1000).toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City' }) : 'no disponible'}`,
          `✦ ID: ${id}`,
          `✦ Dueño: ${dueno ? '+' + dueno.split('@')[0].split(':')[0] + (dueno.endsWith('@lid') ? ' (ID oculto)' : '') : 'WhatsApp no lo muestra'}`,
          `✦ Admins: ${Number.isFinite(admins) ? admins : 'no disponible (el bot debe ser admin)'}`,
          `✦ Rol del bot: ${roles[rol] ?? 'desconocido'}`,
          ...(enlace ? [`✦ Enlace: https://whatsapp.com/channel/${enlace}`] : []),
          '',
          '📝 Descripción:',
          desc || 'Sin descripción'
        ]
      }))
    } catch (err) {
      log.warn('canal:', errMsg(err))
      return reply('❌ No pude obtener los datos. Revisa que el enlace esté bien.')
    }
  }
} satisfies Plugin
