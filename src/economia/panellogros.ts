import * as Gacha from '../../core/GachaBase.js'
import { htmlLogros, type DatosLogros, type Logro } from '../../core/LogrosHtml.js'
import { getTarget, fmt, tag } from '../../core/utils.js'
import { getProfile } from '../../core/profile.js'
import { log, errMsg } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'
import { cadenasDe, hitosDe, patrimonio, revisarHitos, premioEnTexto, fechaCorta } from './logros.js'

// .logros: reúne en un solo panel las insignias de fortuna (.hitos), las metas permanentes (.tareas fijas)
// la colección del gacha y los coleccionables de temporada. Solo muestra: las metas se siguen cobrando con .tareas cobrar.

const FIRMA = 'Powered By ItsDuva'
const sinEmoji = (s: string) => s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/ {2,}/g, ' ').trim()

const ICONO_META: Record<string, string> = {
  trabajos: 'pico', daily: 'sol', semanal: 'calendario', apuestas: 'dado', ganadas: 'trebol', depositos: 'banco',
  transferencias: 'manos', negocios: 'tienda', ganado: 'flecha', jornadas: 'calendario', sueldos: 'maletin',
  misiones: 'lista', trivias: 'foco', cofres: 'cofre', pescador: 'pez', cazararos: 'cola',
  pecestotal: 'pez', jefes: 'corona', bebe: 'biberon', gastador: 'bolsa'
}

const simple = (icono: string, nombre: string, desc: string, valor: number, meta: number, extra: Partial<Logro> = {}): Logro =>
  ({ icono, nombre, desc, valor, meta, nivel: valor >= meta ? 1 : 0, niveles: 1, ...extra })

async function fortuna(jid: string): Promise<Logro[]> {
  const actual = await patrimonio(jid)
  return (await hitosDe(jid)).map((h, i) => ({
    ...simple(i >= 7 ? 'corona' : i >= 5 ? 'banco' : 'moneda', h.nombre, `Llega a ${fmt(h.meta)} entre mano y banco.`, actual, h.meta),
    // La insignia ganada no se pierde aunque después gastes el dinero
    nivel: h.logrado ? 1 : 0,
    premio: sinEmoji(premioEnTexto(h)),
    fecha: h.logrado ? fechaCorta(h.logrado) : undefined
  }))
}

async function metas(jid: string): Promise<Logro[]> {
  return (await cadenasDe(jid)).map(c => {
    const nivel = c.tramos.filter(t => c.progreso >= t.meta).length
    const tramo = c.tramos[Math.min(nivel, c.tramos.length - 1)]
    return {
      icono: ICONO_META[c.id] || 'estrella',
      nombre: c.nombre,
      desc: sinEmoji(c.texto(tramo.meta)),
      nivel,
      niveles: c.tramos.length,
      valor: c.progreso,
      meta: tramo.meta,
      premio: sinEmoji(premioEnTexto(tramo)),
      como: c.como
    }
  })
}

async function coleccion(jid: string): Promise<Logro[]> {
  await Gacha.gachaListo()
  const filas = ['waifu', 'supercell'].flatMap(cat => Gacha.filasDe(jid, cat))
  const total = filas.length
  const valor = filas.reduce((a, f) => a + f.p.valor, 0)
  const estrellas = filas.reduce((a, f) => Math.max(a, f.prop.estrellas || 0), 0)
  const legendarios = filas.filter(f => /legendaria/i.test(f.p.rareza)).length
  const gachas = new Set(filas.map(f => f.p.categoria)).size
  return [
    {
      icono: 'cartas', nombre: 'Coleccionista', desc: 'Reúne personajes en tu harem y en Supercell.',
      valor: total, nivel: [10, 50, 200].filter(n => total >= n).length, niveles: 3,
      meta: [10, 50, 200].find(n => total < n) ?? 200, como: '.rw y .c'
    },
    simple('gema', 'Tesoro vivo', 'Junta 1,000,000 de valor entre tus personajes.', valor, 1_000_000),
    simple('corona', 'Cazaleyendas', 'Consigue un personaje de rareza legendaria.', legendarios, 1),
    simple('estrella', 'Ascendido', 'Asciende un personaje por primera vez.', estrellas, 1),
    simple('estrella', 'Constelación', 'Lleva un personaje a 5 estrellas.', estrellas, 5),
    simple('cartas', 'Dos mundos', 'Ten al menos un personaje de cada gacha.', gachas, 2)
  ]
}

// Coleccionables de Halloween y Día de Muertos 2026. Se ganaron en MaxiProyec y están en la misma base
// (gacha_inventario). La temporada ya terminó: aquí solo se muestran, no se otorgan.
const TEMPORADA: [string, string, string, string][] = [
  ['hwi_vigilante', 'vela', 'Vigilante de la Noche', 'Juega al gacha en 15 días distintos durante el evento.'],
  ['hwi_cazador', 'calavera', 'Cazador de Almas', 'Reclama 120 personajes durante el evento.'],
  ['hwi_invocador', 'luna', 'Invocador Eterno', 'Haz 400 tiradas durante el evento.'],
  ['hwi_verdugo', 'espada', 'Verdugo de Medianoche', 'Gana 50 combates PvP durante el evento.'],
  ['hwi_general', 'espada', 'General de la Legión', 'Gana 20 batallas por equipos durante el evento.'],
  ['hwi_cripta', 'cofre', 'Cripta de Leyendas', 'Reclama 5 personajes Legendarios o superiores durante el evento.'],
  ['hwi_alquimista', 'matraz', 'Gran Alquimista', 'Sube 300 niveles a tus personajes durante el evento.'],
  ['hwi_heraldo', 'lista', 'Heraldo Maldito', 'Completa 10 misiones exclusivas de Halloween.'],
  ['hwi_supremo', 'corona', 'Señor de Halloween', 'Consigue las otras 8 insignias de la temporada.'],
  ['mu_ofrendador', 'vela', 'Ofrendador', 'Participa en la Ofrenda de Día de Muertos con 100 comandos de economía.'],
  ['mu_guardian', 'calavera', 'Guardián de la Ofrenda', 'Recibe el premio final de la Ofrenda de Día de Muertos.']
]

const RELIQUIAS: [string, string, string, string][] = [
  ['linterna', 'foco', 'Linterna Eterna', 'Reliquia: +50% de fragmentos al reclamar un personaje repetido.'],
  ['telarana', 'estrella', 'Telaraña del Destino', 'Reliquia: la garantía se activa a las 18 tiradas en vez de 25.'],
  ['corona', 'corona', 'Corona de Halloween', 'Reliquia: menos espera al tirar y más probabilidad del destacado semanal.'],
  ['cempasuchil', 'sol', 'Cempasúchil Eterno', 'Reliquia: +10% de probabilidad de Sello de Reclamo en cada tirada.']
]

async function temporada(jid: string): Promise<Logro[]> {
  await Gacha.gachaListo()
  const pieza = (prefijo: string) => ([id, icono, nombre, desc]: [string, string, string, string]) =>
    simple(icono, nombre, desc, Gacha.cantidadItem(jid, `${prefijo}:${id}`) > 0 ? 1 : 0, 1, { cerrado: true, estilo: 'hw' })
  return [...TEMPORADA.map(pieza('insignia')), ...RELIQUIAS.map(pieza('reliquia'))]
}

// La insignia de Navidad la entrega .canasta (se guarda en el perfil) hasta el 31 de diciembre de 2026
const FIN_CANASTA = Date.parse('2027-01-01T00:00:00-06:00')

async function navidad(jid: string): Promise<Logro[]> {
  const p: any = await getProfile(jid)
  const tiene = p.insigniaNavidad || p.canasta2026 ? 1 : 0
  const cerrado = Date.now() >= FIN_CANASTA
  return [simple('nieve', 'Felices Fiestas con Mambo 2026', 'Reclama tu canasta navideña. Disponible hasta el 31 de diciembre.', tiene, 1,
    { estilo: 'nav', cerrado, como: '.canasta' })]
}

async function datosDe(jid: string, nombre: string): Promise<DatosLogros> {
  const secciones: DatosLogros['secciones'] = [
    { id: 'fortuna', titulo: 'Fortuna', logros: await fortuna(jid) },
    { id: 'metas', titulo: 'Metas', logros: await metas(jid) }
  ]
  // Si el gacha no carga, el resto del panel sale igual
  try {
    secciones.push({ id: 'coleccion', titulo: 'Colección', logros: await coleccion(jid) })
    secciones.push({ id: 'temporada', titulo: 'Halloween', logros: await temporada(jid) })
  } catch (err) {
    log.warn('logros: sin colección:', errMsg(err))
  }
  secciones.push({ id: 'navidad', titulo: 'Navidad', logros: await navidad(jid) })
  return { nombre, firma: FIRMA, secciones }
}

function resumenTexto(jid: string, datos: DatosLogros) {
  const lineas = datos.secciones.map(s => {
    const ganadas = s.logros.reduce((a, l) => a + l.nivel, 0)
    const total = s.logros.reduce((a, l) => a + l.niveles, 0)
    return `> ${s.titulo}: *${ganadas}/${total}*`
  })
  return [`*LOGROS* de ${tag(jid)}`, '', ...lineas].join('\n')
}

// Se manda igual que el harem: HTML dentro del chat; si falla, botón con enlace; luego sock.sendHtml
async function enviarPanel({ sock, from, msg, html, resumen, ajeno }: { sock: any; from: string; msg: any; html: string; resumen: string; ajeno: boolean }) {
  if (typeof sock.sendHtml !== 'function') return false
  const titulo = ajeno ? 'SUS LOGROS' : 'TUS LOGROS'
  const embeber = () => Gacha.enviarHtmlEmbebido({ sock, from, msg, titulo, html, pestana: 'MIS LOGROS' })
  if (!Gacha.COLECCION_EN_PAGINA && await embeber()) return true

  const url = Gacha.publicarHtml(html)
  if (url) {
    const footer = ajeno ? 'Toca el botón para abrir sus logros' : 'Toca el botón para abrir tus logros'
    if (await Gacha.enviarBotonHtml({ sock, from, msg, texto: resumen, footer, titulo, url, boton: 'Abrir logros' })) return true
  }

  if (Gacha.COLECCION_EN_PAGINA && await embeber()) return true
  await sock.sendHtml(from, html, [], msg, {})
  return true
}

const logrosCmd: Plugin = {
  name: 'logros',
  aliases: ['achievements', 'vitrina'],
  description: 'Tu vitrina de medallas: fortuna, metas, colección, Halloween y Navidad',
  usage: '[@usuario]',
  async run({ sock, from, sender, msg, args, reply }) {
    const objetivo = getTarget(msg, args) || sender
    const propio = objetivo === sender
    if (propio) await revisarHitos(sender)
    const perfil = await getProfile(objetivo)
    const nombre = sinEmoji((propio && msg?.pushName) || perfil.name || '') || objetivo.split('@')[0]
    const datos = await datosDe(objetivo, nombre)
    const resumen = resumenTexto(objetivo, datos)
    try {
      if (await enviarPanel({ sock, from, msg, html: htmlLogros(datos), resumen, ajeno: !propio })) return
    } catch (err) {
      log.warn('logros: no se pudo enviar el HTML:', errMsg(err))
    }
    await reply({ text: resumen, mentions: [objetivo] })
  }
}

export default logrosCmd
