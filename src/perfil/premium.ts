import { estadoPremium, vincularNumero } from '../../core/web.js'
import { card, warn } from '../../core/style.js'
import type { Plugin } from '../../core/types.js'

// ═════════ Premium y vínculo con la página ═════════
// El premium se gana en la página (sección Misiones) y dura 15 días. Aquí solo se vincula el número con la cuenta de la página
// y se consulta el estado. Los comandos que lo necesitan llevan `premium: true` (ej. src/anime/nsfw.ts).

const fecha = (ms: number) => new Date(ms).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short' })
const quedan = (ms: number) => {
  const d = Math.floor(ms / 86_400_000)
  const h = Math.floor((ms % 86_400_000) / 3_600_000)
  return d > 0 ? `${d} d ${h} h` : `${h} h ${Math.ceil((ms % 3_600_000) / 60_000)} min`
}

const vincular: Plugin = {
  name: 'vincular',
  aliases: ['webvin'],
  description: 'Vincula tu WhatsApp con tu cuenta de la página con el código de Perfil → Mi WhatsApp',
  usage: '<código>',
  // funciona en grupos: la página ata cada código a un número, así que a otra persona no le sirve
  async run({ reply, args, number, usedPrefix }) {
    const code = (args[0] || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (!code) return reply(`Uso: *${usedPrefix}vincular CÓDIGO*\n> Genera el código en la página: *Perfil → Mi WhatsApp → Generar código* (vence en 10 minutos).`)
    const r = await vincularNumero(number, code)
    if (!r.ok) return reply(warn(r.error || 'No se pudo vincular.'))
    const est = await estadoPremium(number, true)
    return reply(card({
      emoji: '🔗',
      title: 'WHATSAPP VINCULADO',
      story: `Tu número quedó vinculado${r.nombre ? ` con la cuenta *${r.nombre}*` : ' con tu cuenta de la página'}.`,
      lines: [est.premium ? `Premium:: *activo* hasta ${fecha(est.hasta)}` : 'Premium:: *no activo*'],
      tip: est.premium ? 'Ya puedes usar los comandos premium.' : 'Completa la misión Premium en la sección *Misiones* de la página.'
    }))
  }
}

const premium: Plugin = {
  name: 'mipremium', // (.premium ya es alias de .sprem)
  aliases: ['vip'],
  description: 'Mira si tienes premium activo y cuánto te queda',
  async run({ reply, number, isOwner, usedPrefix, config }) {
    if (isOwner) return reply(card({ emoji: '💎', title: 'PREMIUM', story: 'Eres owner: tienes premium permanente.' }))
    const est = await estadoPremium(number, true)
    const web = config.webLink.split('?')[0]
    if (est.error) return reply(warn('No pude comprobar tu premium ahora mismo. Inténtalo en un momento.'))
    if (!est.vinculado && !est.premium) {
      return reply(card({
        emoji: '💎', title: 'PREMIUM',
        story: 'Tu WhatsApp todavía no está vinculado a la página.',
        lines: ['Pasos:: Perfil → *Mi WhatsApp* → Generar código', `Luego:: *${usedPrefix}vincular CÓDIGO*`],
        tip: `Después completa la misión Premium en Misiones: ${web}`
      }))
    }
    if (!est.premium) {
      return reply(card({
        emoji: '💎', title: 'PREMIUM',
        story: est.hasta ? `Tu premium venció el ${fecha(est.hasta)}.` : 'Todavía no tienes premium.',
        tip: `Completa la misión Premium en la sección Misiones: ${web}`
      }))
    }
    return reply(card({ emoji: '💎', title: 'PREMIUM ACTIVO', story: 'Tienes acceso a los comandos premium.', lines: [`Te quedan:: *${quedan(est.hasta - Date.now())}*`, `Vence:: ${fecha(est.hasta)}`] }))
  }
}

export default [vincular, premium]
