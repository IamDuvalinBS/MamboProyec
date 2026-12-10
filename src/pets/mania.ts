import type { Plugin } from '../../core/types.js'
import { getProfile } from '../../core/profile.js'
import { tarjeta, cargarMascotas, htmlMania, textoError } from '../../core/PetsBase.js'

const FIRMA = 'ItsDuva'

export default {
  name: 'mania',
  aliases: ['petmania'],
  category: 'Pets',
  description: 'Abre Pet Mania: isla, batallas y entrenamiento de tus mascotas',
  async run({ sock, from, sender, msg, reply }) {
    const { est } = await cargarMascotas(sender)
    const vivas = est.mascotas.filter(m => !m.perdida)
    if (!vivas.length) {
      return reply(tarjeta({
        emoji: '🥚', titulo: 'PET MANIA',
        relato: 'Necesitas al menos una mascota para entrar a Pet Mania.',
        lineas: ['1️⃣ *.petcomprar incubadora*', '2️⃣ *.petcomprar huevo*', '3️⃣ *.petincubar*', '4️⃣ *.petnacer* cuando termine'],
        tip: 'Usa *.pettienda* para ver todos los precios.'
      }))
    }
    if (typeof sock.sendHtml !== 'function') return reply('❌ Este bot no puede abrir páginas dentro de WhatsApp.')
    try {
      const perfil = await getProfile(sender)
      const html = htmlMania({ nombre: msg?.pushName || perfil?.name || 'Entrenador', est, firma: FIRMA })
      await sock.sendHtml(from, html, [], msg, {})
    } catch (e) {
      console.log('[mania] ERROR: ' + textoError(e))
      await reply('❌ No pude abrir Pet Mania en este momento.')
    }
  }
} satisfies Plugin
