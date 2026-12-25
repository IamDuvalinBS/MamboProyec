import * as Gacha from '../../core/GachaBase.js'
import { getProfile } from '../../core/profile.js'
import { regalarAleatorios } from '../cars/carros.js'
import { regalarNavidenas } from '../../core/Navidad.js'
import { regalarPremium } from '../../core/web.js'
import { card, denied } from '../../core/style.js'
import { money, tag, number } from '../../core/utils.js'
import { cargar as cargarPesca } from '../trabajos/pesca.js'
import { trabajosRegistrados } from './oficios.js'
import type { Plugin } from '../../core/types.js'

const FIN = Date.parse('2027-01-01T00:00:00-06:00')
const INSIGNIA = '🎄 Felices Fiestas con Mambo 2026'

// Premium según nivel: nivel 1 = 1 hora, nivel 50 o más = 48 horas (2 días)
const NIVEL_TOPE = 50
const horasPremium = (nivel: number) => Math.round(1 + (Math.min(Math.max(nivel, 1), NIVEL_TOPE) - 1) * 47 / (NIVEL_TOPE - 1))
const duracion = (h: number) => h >= 24 ? `${Math.floor(h / 24)} d${h % 24 ? ` ${h % 24} h` : ''}` : `${h} h`

async function darPremium(sender: string, nivel: number) {
  const h = horasPremium(nivel)
  await regalarPremium(number(sender), h * 3_600_000)
  return `✦ Premium por ${duracion(h)} (nivel ${nivel})`
}

const WAIFUS_CANASTA = 2

// Se apartan antes de buscar (para no entregarlas dos veces) y, si alguna falla, queda pendiente
async function darWaifus(sender: string, p: any, save: () => void) {
  const tenia = p.canastaWaifus || 0
  p.canastaWaifus = WAIFUS_CANASTA
  let dadas: Awaited<ReturnType<typeof regalarNavidenas>> = []
  try {
    dadas = await regalarNavidenas(sender, WAIFUS_CANASTA - tenia)
  } finally {
    p.canastaWaifus = tenia + dadas.length
    save()
  }
  const lineas = dadas.map(w => `✦ Waifu: ${w.nombre} (${w.serie || 'Original'}) · ID #${w.id}`)
  if (p.canastaWaifus < WAIFUS_CANASTA) lineas.push('✦ Faltan waifus: manda .canasta otra vez en un momento')
  return lineas
}

// 2 waifus normales (las navideñas van aparte)
function darNormales(sender: string, p: any) {
  const lineas: string[] = []
  let tiene = p.canastaNormales || 0
  for (let n = 0; n < 200 && tiene < WAIFUS_CANASTA; n++) {
    const w: any = Gacha.personajeAleatorio('waifu', { soloLibres: true })
    if (w && !w.meta?.navidad && Gacha.reclamar(sender, w) === 'ok') {
      tiene++
      lineas.push(`✦ Waifu: ${w.nombre} (${w.serie || 'Original'}) · ID #${w.id}`)
    }
  }
  p.canastaNormales = tiene
  return lineas
}

export default {
  name: 'canasta',
  aliases: ['canastanavidad'],
  description: 'Reclama tu canasta navideña 2026 (una sola vez)',
  async run({ sender, account, reply, save }) {
    if (Date.now() >= FIN) return reply(denied('La canasta navideña ya terminó.'))
    if (!Gacha.gachaListo()) return reply(denied('El gacha aún está cargando, intenta en un momento.'))
    const p: any = await getProfile(sender)
    // Se marca antes de entregar y sin await en medio: no se puede reclamar dos veces
    if (p.canasta2026) {
      // Reclamó antes: recibe solo lo que le falte (premium o waifus navideñas)
      const faltaPremium = !p.canastaPremium
      const faltanWaifus = (p.canastaWaifus || 0) < WAIFUS_CANASTA
      const faltanNormales = (p.canastaNormales || 0) < WAIFUS_CANASTA
      if (!faltaPremium && !faltanWaifus && !faltanNormales) return reply(denied('Ya reclamaste tu canasta.'))
      p.canastaPremium = true
      const lineas = darNormales(sender, p)
      if (faltanWaifus) lineas.push(...await darWaifus(sender, p, save))
      if (faltaPremium) lineas.push(await darPremium(sender, p.level))
      save()
      return reply({ text: card({ emoji: '🎁', title: 'CANASTA NAVIDEÑA', story: `¡Te faltaba esto, ${tag(sender)}!`, lines: lineas }), mentions: [sender] })
    }
    p.canasta2026 = true
    p.canastaPremium = true
    p.insigniaNavidad = INSIGNIA
    p.suerteNavidad = Date.now() + 2 * 3_600_000
    account.wallet += 7000
    Gacha.sumarItem(sender, Gacha.itemTicket('supercell'), 3)
    const personajes: string[] = []
    for (let n = 0; n < 200 && personajes.length < 5; n++) {
      const x: any = Gacha.personajeAleatorio('supercell', { soloLibres: true })
      if (x && Gacha.reclamar(sender, x, Gacha.NIVEL_INICIAL) === 'ok') personajes.push(`✦ Personaje: ${x.nombre} (${x.serie || 'Supercell'})`)
    }
    const normales = darNormales(sender, p)
    const carros = regalarAleatorios(account, 2)
    Gacha.darFragmentos(sender, 20)
    const pesca: any = await cargarPesca(sender)
    pesca.inv ||= {}
    // La caña se guarda en usos: 2 cañas de fibra = 80
    for (const [item, n] of [['carnadapro', 10], ['carnadajefe', 5], ['cana2', 80]] as const) pesca.inv[item] = (pesca.inv[item] || 0) + n
    for (const clave of trabajosRegistrados.keys()) delete account.cooldowns[clave]
    save()
    const waifus = await darWaifus(sender, p, save)
    const premium = await darPremium(sender, p.level)
    const seccion = (emoji: string, titulo: string, lineas: string[]) => ['', `⧼${emoji}⧽ \`\`\`##\`\`\` *${titulo}*`, '', ...lineas]
    return reply({
      text: card({
        emoji: '🎁', title: 'CANASTA NAVIDEÑA',
        story: `¡Felices fiestas, ${tag(sender)}! Te deseamos una feliz Navidad y un próspero año nuevo, con amor del equipo administrativo de MamboProyec.`,
        lines: [
          `✦ ${money(7000)}`, '✦ 3 tickets de Supercell',
          ...seccion('🧸', 'PERSONAJES', personajes),
          ...seccion('🌸', 'WAIFUS', normales),
          ...seccion('🎅', 'WAIFUS NAVIDEÑAS', waifus),
          ...seccion('🚗', 'CARROS', carros.map(c => `✦ ${c}`)),
          ...seccion('💎', 'PREMIUM', [premium]),
          ...seccion('🎣', 'PESCA', ['✦ 10 carnadas premium y 5 para jefes', '✦ 2 cañas de fibra']),
          ...seccion('🎄', 'EXTRAS', [`✦ Insignia: ${INSIGNIA}`, '✦ 20 fragmentos', '✦ Trabajos reiniciados', '✦ Suerte en .carro y pesca por 2 horas'])
        ]
      }),
      mentions: [sender]
    })
  }
} satisfies Plugin
