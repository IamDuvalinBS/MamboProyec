import { card } from '../../core/style.js'
import { log, errMsg } from '../../core/logger.js'
import { resetCooldowns } from '../../core/database.js'
import { formatTime } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'
import { cargarEvento, eventoActivo, eventoRestante, eventoHasta, fijarEvento, CLAVE_PESCA } from '../trabajos/pesca.js'
import { listarAvisos, agregarAviso, borrarAviso, borrarTodos, SECCION_DEFECTO, type Aviso } from './avisosevento.js'

// Comandos de owner para el evento de pesca y los avisos.
//   .eventopesca [on <1h|30m|2d>|off]   activa / apaga / consulta el evento
//   .addaviso [update|aviso|evento] [#Sección] Título | Texto   publica en la página UPDATES - AVISOS
//   .delaviso [n|todo]                  lista, borra uno o borra todos los avisos de la página
//   .aviso <mensaje> <link de grupo>    manda el mensaje a los grupos de los links

const MAX_EVENTO_MS = 7 * 24 * 3_600_000
const dormir = (ms: number) => new Promise(r => setTimeout(r, ms))

// El handler parte el mensaje por espacios y pierde los saltos de línea; aquí se recupera el texto original sin el comando.
const textoCrudo = (body: string, usedPrefix: string, respaldo: string) => {
  const t = body.trim()
  return (t.startsWith(usedPrefix) ? t.slice(usedPrefix.length).replace(/^\S+[ \t]*/, '') : respaldo).trim()
}

const hoyMX = () =>
  new Intl.DateTimeFormat('es-MX', { timeZone: process.env.GACHA_ZONA || 'America/Mexico_City', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date())
const horaMX = (ms: number) =>
  new Intl.DateTimeFormat('es-MX', { timeZone: process.env.GACHA_ZONA || 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms))

// "1h", "30m", "2 dias", "1 hora 30 min" → ms (0 si no entiende)
function parseDuracion(t: string): number {
  let total = 0
  for (const m of t.toLowerCase().matchAll(/(\d+(?:[.,]\d+)?)\s*(d|dias?|días?|h|horas?|hrs?|m|min|minutos?)\b/g)) {
    const n = parseFloat(m[1].replace(',', '.'))
    const u = m[2][0] === 'd' ? 86_400_000 : m[2][0] === 'h' ? 3_600_000 : 60_000
    total += n * u
  }
  return Math.round(total)
}

const eventopesca: Plugin = {
  name: 'eventopesca',
  aliases: ['evento'],
  description: 'Activa, apaga o consulta el evento navideño de pesca',
  usage: '[on <1h|30m|2d> | off]',
  owner: true,
  async run({ args, reply, usedPrefix }) {
    await cargarEvento()
    const sub = (args[0] || '').toLowerCase()
    if (['off', 'apagar', 'stop', 'desactivar'].includes(sub)) {
      const estaba = eventoActivo()
      await fijarEvento(0)
      return reply(estaba ? '🔕 El evento de pesca quedó *apagado*. Vuelve el cooldown normal.' : 'El evento ya estaba apagado.')
    }
    if (['on', 'activar', 'start', 'iniciar'].includes(sub)) {
      const resto = args.slice(1).join(' ')
      const dur = resto ? parseDuracion(resto) : 3_600_000
      if (!dur) return reply(`No entendí la duración. Ejemplos: *${usedPrefix}eventopesca on 1h*, *30m*, *2d*.`)
      if (dur > MAX_EVENTO_MS) return reply('La duración máxima del evento es de 7 días.')
      const hasta = Date.now() + dur
      // Al ENCENDER el evento se borran las esperas viejas de .pesca (si ya estaba activo y solo se alarga, no)
      const yaActivo = eventoActivo()
      const reiniciados = yaActivo ? 0 : await resetCooldowns([CLAVE_PESCA])
      await fijarEvento(hasta)
      return reply(card({
        emoji: '🎄',
        title: 'EVENTO DE PESCA ACTIVADO',
        lines: [`✦ Duración: ${formatTime(dur)}`, `✦ Termina: ${horaMX(hasta)}`, '✦ .pesca: 1:30 min de espera, 60% de escape', ...(reiniciados ? [`✦ Esperas viejas de .pesca reiniciadas: ${reiniciados}`] : []), '✦ Todos los peces pueden mutar (🎄 Navideño = bono)'],
        tip: `Avisa con ${usedPrefix}aviso <mensaje> <link del grupo>`
      }))
    }
    return reply(eventoActivo()
      ? `🎄 Evento *ACTIVO*. Termina en *${formatTime(eventoRestante())}* (${horaMX(eventoHasta())}).`
      : `Evento *apagado*.\n> Uso: ${usedPrefix}eventopesca on 1h · ${usedPrefix}eventopesca off`)
  }
}

const TIPOS: Record<string, Aviso['tipo']> = { update: 'UPDATE', aviso: 'AVISO', evento: 'EVENTO' }

const addaviso: Plugin = {
  name: 'addaviso',
  aliases: ['nuevoaviso', 'publicaraviso'],
  description: 'Publica un aviso en la página UPDATES - AVISOS',
  usage: '[update|aviso|evento] [dd/mm/aa] [#Sección] Título | Texto',
  owner: true,
  async run({ args, body, text, reply, usedPrefix }) {
    let cuerpo = textoCrudo(body, usedPrefix, text)
    let tipo: Aviso['tipo'] = 'EVENTO'
    const primera = (args[0] || '').toLowerCase()
    if (TIPOS[primera]) {
      tipo = TIPOS[primera]
      cuerpo = cuerpo.slice(args[0].length).trim()
    }
    // Fecha opcional que se muestra arriba en la tarjeta: .addaviso update 17/12/26 Título | Texto
    let fecha = hoyMX()
    const f = cuerpo.match(/^(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4})\s+/)
    if (f) {
      fecha = f[1]
      cuerpo = cuerpo.slice(f[0].length)
    }
    const i = cuerpo.indexOf('|')
    let titulo = (i >= 0 ? cuerpo.slice(0, i) : '').trim()
    // #Sección antes del | (usa _ para espacios: #Mini_juegos)
    const etiqueta = titulo.match(/(?:^|\s)#(\S+)/)
    const seccion = etiqueta ? etiqueta[1].replace(/_/g, ' ').slice(0, 24) : SECCION_DEFECTO
    if (etiqueta) titulo = titulo.replace(etiqueta[0], '').trim()
    const texto = (i >= 0 ? cuerpo.slice(i + 1) : '').trim()
    if (!titulo || !texto) {
      return reply(`Uso: *${usedPrefix}addaviso [update|aviso|evento] [17/12/26] [#Sección] Título | Texto*\n> Sin tipo se publica como evento. El texto acepta *negrita*, \`\`\`etiqueta\`\`\`, ==marcador==, etc.`)
    }
    if (titulo.length > 80) return reply('El título es muy largo (máx. 80 caracteres).')
    if (texto.length > 1500) return reply('El texto es muy largo (máx. 1500 caracteres).')
    const total = await agregarAviso({ fecha, tipo, titulo, texto, seccion })
    return reply(`✅ Aviso publicado en *UPDATES - AVISOS*, sección *${seccion}* (${total} guardados).`)
  }
}

const delaviso: Plugin = {
  name: 'delaviso',
  aliases: ['borraraviso', 'avisoslista'],
  description: 'Lista o borra avisos de la página',
  usage: '[número|todo]',
  owner: true,
  async run({ args, reply, usedPrefix }) {
    const lista = await listarAvisos()
    const n = parseInt(args[0] || '', 10)
    if (!args[0]) {
      if (!lista.length) return reply('No hay avisos guardados.')
      return reply(`📋 *Avisos guardados*\n${lista.map((a, k) => `${k + 1}. ${a.tipo} · ${a.titulo} (${a.fecha})`).join('\n')}\n\n> Borra con ${usedPrefix}delaviso <número> o ${usedPrefix}delaviso todo`)
    }
    if (args[0].toLowerCase() === 'todo') return reply(`🗑️ Se borraron todos los avisos (${await borrarTodos()}).`)
    const q = await borrarAviso(n)
    return reply(q ? `🗑️ Aviso borrado: *${q.titulo}*` : 'Ese número no existe. Mira la lista con el comando sin número.')
  }
}

const aviso: Plugin = {
  name: 'aviso',
  aliases: ['avisogrupo', 'avisargrupo'],
  description: 'Manda un mensaje (con tag all) a los grupos cuyos links pongas',
  usage: '<mensaje> <link del grupo>',
  owner: true,
  async run({ sock, body, text: textoPlano, reply, usedPrefix }) {
    const text = textoCrudo(body, usedPrefix, textoPlano)
    const codigos = [...new Set([...text.matchAll(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/gi)].map(m => m[1]))]
    const mensaje = text.replace(/https?:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]+\S*/gi, '').replace(/chat\.whatsapp\.com\/[A-Za-z0-9]+\S*/gi, '').replace(/[ \t]+\n/g, '\n').trim()
    if (!codigos.length || !mensaje) {
      return reply(`Uso: *${usedPrefix}aviso <mensaje> <link del grupo>*\n> Ej: ${usedPrefix}aviso ¡Hola! El evento se activó por 1 hora. Te deseo suerte https://chat.whatsapp.com/XXXX\n> Puedes poner varios links. El bot debe estar dentro del grupo.`)
    }
    if (codigos.length > 10) return reply('Máximo 10 grupos por aviso.')
    const res: string[] = []
    for (const code of codigos) {
      try {
        const info: any = await sock.groupGetInviteInfo(code)
        let meta: any
        try {
          meta = await sock.groupMetadata(info.id)
        } catch {
          res.push(`❌ ${info.subject || code}: el bot no está en ese grupo`)
          continue
        }
        // Tag all oculto: menciona a todos los miembros sin llenar el mensaje de @
        const todos: string[] = (meta?.participants ?? []).map((x: any) => x.id).filter(Boolean)
        await sock.sendMessage(info.id, { text: mensaje, mentions: todos })
        res.push(`✅ ${info.subject || code}`)
      } catch (err) {
        log.warn('aviso grupo:', errMsg(err))
        res.push(`❌ ${code}: link inválido o vencido`)
      }
      await dormir(1500)
    }
    return reply(`📨 *Aviso enviado*\n${res.join('\n')}`)
  }
}

export default [eventopesca, addaviso, delaviso, aviso] satisfies Plugin[]
