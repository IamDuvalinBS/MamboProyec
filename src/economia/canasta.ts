import * as Gacha from '../../core/GachaBase.js'
import { getProfile } from '../../core/profile.js'
import { regalarAleatorios } from '../cars/carros.js'
import { card, denied } from '../../core/style.js'
import { money, tag } from '../../core/utils.js'
import { cargar as cargarPesca } from '../trabajos/pesca.js'
import { trabajosRegistrados } from './oficios.js'
import type { Plugin } from '../../core/types.js'

const FIN = Date.parse('2027-01-01T00:00:00-06:00')
const INSIGNIA = '🎄 Felices Fiestas con Mambo 2026'

export default {
  name: 'canasta',
  aliases: ['canastanavidad'],
  description: 'Reclama tu canasta navideña 2026 (una sola vez)',
  async run({ sender, account, reply, save }) {
    if (Date.now() >= FIN) return reply(denied('La canasta navideña ya terminó.'))
    if (!Gacha.gachaListo()) return reply(denied('El gacha aún está cargando, intenta en un momento.'))
    const p: any = await getProfile(sender)
    // Se marca antes de entregar y sin await en medio: no se puede reclamar dos veces
    if (p.canasta2026) return reply(denied('Ya reclamaste tu canasta.'))
    p.canasta2026 = true
    p.insigniaNavidad = INSIGNIA
    p.suerteNavidad = Date.now() + 2 * 3_600_000
    account.wallet += 7000
    Gacha.sumarItem(sender, Gacha.itemTicket('supercell'), 3)
    const personajes: string[] = []
    for (let n = 0; n < 200 && personajes.length < 5; n++) {
      const x: any = Gacha.personajeAleatorio('supercell', { soloLibres: true })
      if (x && Gacha.reclamar(sender, x, Gacha.NIVEL_INICIAL) === 'ok') personajes.push(x.nombre)
    }
    const carros = regalarAleatorios(account, 2)
    Gacha.darFragmentos(sender, 20)
    const pesca: any = await cargarPesca(sender)
    pesca.inv ||= {}
    // La caña se guarda en usos: 2 cañas de fibra = 80
    for (const [item, n] of [['carnadapro', 10], ['carnadajefe', 5], ['cana2', 80]] as const) pesca.inv[item] = (pesca.inv[item] || 0) + n
    for (const clave of trabajosRegistrados.keys()) delete account.cooldowns[clave]
    save()
    return reply({
      text: card({
        emoji: '🎁', title: 'CANASTA NAVIDEÑA', story: `¡Felices fiestas, ${tag(sender)}!`,
        lines: [`✦ ${money(7000)}`, '✦ 3 tickets de Supercell', ...personajes.map(n => `✦ Personaje: ${n}`), ...carros, `✦ Insignia: ${INSIGNIA}`, '✦ 20 fragmentos', '✦ 10 carnadas premium y 5 para jefes', '✦ 2 cañas de fibra', '✦ Trabajos reiniciados', '✦ Suerte en .carro y pesca por 2 horas']
      }),
      mentions: [sender]
    })
  }
} satisfies Plugin
