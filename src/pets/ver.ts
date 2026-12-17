import type { Plugin } from '../../core/types.js'
import { getTarget } from '../../core/utils.js'
import { getProfile } from '../../core/profile.js'
import * as Gacha from '../../core/GachaBase.js'
import type { EstadoPets, Clima } from '../../core/PetsBase.js'
import { tarjeta, cargarMascotas, esDeNoche, htmlMascotas, obtenerClimaZonas, ZONAS, ESPECIES, RAREZAS, HUEVOS, CIUDAD, etapaDe, estadoActual, nivelDe, explorando, textoError } from '../../core/PetsBase.js'

const FIRMA = 'Powered By ItsDuva'
const category = 'Pets'

function textoMascotas(est: EstadoPets, clima: Clima) {
  const lineas = est.mascotas.map((m, i) => {
    const ex = m.expedicion
    const estado = m.perdida
      ? { emoji: '🌫️', texto: 'Perdida (usa .petllamar)' }
      : ex && explorando(m, Date.now())
        ? { emoji: '🔍', texto: `Investigando ${ZONAS[ex.zona].nombre}` }
        : estadoActual(m, clima.llueve)
    return `*${i + 1}.* ${ESPECIES[m.especie].emoji} *${m.nombre}* — Nv ${nivelDe(m)} · ${etapaDe(m.crec).nombre} · ${estado.emoji} ${estado.texto}\n     🍖 ${Math.round(m.hambre)}  ⚡ ${Math.round(m.energia)}  🎾 ${Math.round(m.diversion)}  🫧 ${Math.round(m.limpieza)}`
  })
  return tarjeta({ emoji: '🐾', titulo: 'TUS MASCOTAS', lineas, tip: 'Alimenta con *.petalimentar*, juega con *.petjugar* y descansa con *.petdormir*.' })
}

export default [
  {
    name: 'mispets',
    aliases: ['mismascotas', 'mascotas', 'pets'],
    category,
    description: 'Muestra tus mascotas o las de otra persona',
    usage: '[número | @usuario]',
    async run({ sock, from, sender, msg, args, reply }) {
      const objetivo = getTarget(msg, args.filter(a => !/^#?\d{1,2}$/.test(a))) || sender
      const propio = objetivo === sender
      const { cuenta, est, clima, ahora } = await cargarMascotas(objetivo)
      const sinNada = !est.mascotas.length && !est.incubadora && !Object.values(est.huevos).some(n => n > 0)
      if (sinNada && !propio) return reply(`🥚 @${objetivo.split('@')[0]} todavía no tiene mascotas.`, { mentions: [objetivo] })
      if (sinNada) {
        return reply(tarjeta({
          emoji: '🥚',
          titulo: 'SIN MASCOTAS',
          relato: 'Aún no tienes mascotas ni incubadora. Todo se compra con tus ¥enes.',
          lineas: ['1️⃣ *.petcomprar incubadora*', '2️⃣ *.petcomprar huevo*', '3️⃣ *.petincubar*', '4️⃣ *.petnacer* cuando termine'],
          tip: 'Usa *.pettienda* para ver todos los precios.'
        }))
      }
      if (typeof sock.sendHtml !== 'function' || (!est.mascotas.length && !est.incubadora)) {
        return reply(est.mascotas.length ? textoMascotas(est, clima) : 'Tienes huevos guardados. Colócalos en una incubadora con *.petincubar*.')
      }
      try {
        const numero = parseInt(args.find(a => /^#?\d{1,2}$/.test(a))?.replace('#', '') as string, 10)
        const climaZonas = est.mascotas.some(m => m.expedicion || m.perdida) ? await obtenerClimaZonas(ZONAS) : null
        const perfil = await getProfile(objetivo)
        const html = htmlMascotas({
          nombre: (propio && msg?.pushName) || perfil?.name || 'Entrenador',
          est, ahora, clima,
          noche: esDeNoche(ahora),
          inicial: Number.isInteger(numero) ? numero - 1 : 0,
          firma: FIRMA,
          climaZonas,
          cartera: propio ? cuenta.wallet : null
        })
        // Igual que el harem: HTML dentro del chat; si falla, botón con enlace; luego sendHtml
        if (await Gacha.enviarHtmlEmbebido({ sock, from, msg, titulo: '🐾 Mundo Pets', html, pestana: 'MIS MASCOTAS' })) return
        const url = Gacha.publicarHtml(html)
        if (url && typeof sock.sendMixedButtons === 'function') {
          const resumen = `🐾 *MUNDO PETS* de ${(propio && msg?.pushName) || perfil?.name || 'Entrenador'}\n> ${est.mascotas.length} ${est.mascotas.length === 1 ? 'mascota' : 'mascotas'}`
          return await sock.sendMixedButtons(from, resumen, [{ name: 'cta_url', params: { display_text: 'Abrir mis mascotas', url, merchant_url: url } }], { footer: FIRMA, quoted: msg })
        }
        await sock.sendHtml(from, html, [], msg, {})
      } catch (e) {
        console.log('[mispets] ERROR: ' + textoError(e))
        await reply(est.mascotas.length ? textoMascotas(est, clima) : '❌ No pude mostrar tus mascotas en este momento.')
      }
    }
  },
  {
    name: 'petespecies',
    aliases: ['petrazas'],
    category,
    description: 'Muestra las especies de mascotas, sus rasgos y las rarezas de cada huevo',
    async run({ reply }) {
      const especies = Object.values(ESPECIES).map(e => `${e.emoji} *${e.nombre}* — ${e.rasgo}`)
      const huevos = Object.values(HUEVOS).map(h => `${h.emoji} *${h.nombre}*: ${Object.keys(h.rarezas).map(r => `${RAREZAS[r].emoji} ${RAREZAS[r].nombre}`).join(' / ')}`)
      await reply(tarjeta({ emoji: '📖', titulo: 'ESPECIES Y HUEVOS', lineas: [...especies, '', ...huevos], tip: 'El dragón solo puede nacer con rareza Raro o superior.' }))
    }
  },
  {
    name: 'petclima',
    aliases: ['petweather'],
    category,
    description: 'Muestra el clima real que afecta a tus mascotas',
    async run({ sender, reply }) {
      const { clima } = await cargarMascotas(sender)
      if (!clima.disponible) return reply(`🌤️ No pude consultar el clima de *${CIUDAD.nombre}* en este momento. Se considerará que no llueve.`)
      await reply(tarjeta({
        emoji: clima.llueve ? '🌧️' : '☀️',
        titulo: `CLIMA EN ${CIUDAD.nombre.toUpperCase()}`,
        relato: clima.llueve ? 'Está lloviendo. Las mascotas sin casa ni impermeable se están mojando.' : 'No está lloviendo. Tus mascotas pueden estar tranquilas.',
        lineas: clima.temperatura !== null ? [`🌡️ *TEMPERATURA::* ${Math.round(clima.temperatura)}°C`] : [],
        tip: 'Una casa protege por completo de la lluvia; el impermeable amarillo protege en gran parte.'
      }))
    }
  }
] satisfies Plugin[]
