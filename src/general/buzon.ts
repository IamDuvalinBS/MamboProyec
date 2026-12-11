import { col } from '../../core/database.js'
import { card } from '../../core/style.js'
import { resolve } from '../../core/identity.js'
import { enviarRespuestaRica } from '../owner/codigo.js'
import { log, errMsg } from '../../core/logger.js'
import type { Ctx, Plugin } from '../../core/types.js'

// .report y .sug — cualquiera envía un reporte de error o una sugerencia. Los owners los ven y los quitan de la lista;
// borrar TODO (.report limpiar confirmar) es solo de dueños. Se guardan en Mongo (colecciones "reportes" y "sugerencias").
interface Buzon {
  coleccion: string
  emoji: string
  titulo: string // REPORTE
  plural: string // REPORTES
  comando: string // report
  nombres: string[]
  quitar: string[] // palabras que marcan uno como resuelto
  quitarAccion: string // la que se muestra en las instrucciones
  descripcion: string
  uso: string
  ejemplo: string
  pedir: string
  vacio: string
  enviado: string
  columna: string
}

const MIN = 8
const MAX = 200
const ESPERA_MS = 60_000
const MAX_PENDIENTES = 5
const POR_PAGINA = 10
const VER = ['ver', 'lista', 'list']

const recortar = (t: string, max: number) => {
  const s = String(t || '').trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}
const sinDispositivo = (jid: string) => String(jid || '').replace(/:\d+@/, '@')

function crearBuzon(b: Buzon): Plugin {
  const esperas = new Map<string, number>()
  const col_ = () => col(b.coleccion)
  const aviso = (texto: string, titulo = b.titulo) => card({ emoji: b.emoji, title: titulo, lines: [texto] })
  const listar = () => col_().find({}).sort({ fecha: 1, _id: 1 }).toArray() as Promise<any[]>

  async function mostrarLista({ sock, from, reply }: Ctx, pagina: number, forzarTexto: boolean) {
    const lista = await listar()
    if (!lista.length) return reply(aviso(b.vacio, b.plural))
    const paginas = Math.ceil(lista.length / POR_PAGINA)
    const actual = Math.min(Math.max(1, pagina), paginas)
    const desde = (actual - 1) * POR_PAGINA
    const trozo = lista.slice(desde, desde + POR_PAGINA)
    const pie = `> Para quitar uno de la lista: *.${b.comando} ${b.quitarAccion} <número>*${paginas > 1 ? `\n> Otra página: *.${b.comando} ver <página>*` : ''}`
    const cabecera = `${b.emoji} *${b.plural}* (${lista.length})${paginas > 1 ? ` · página ${actual}/${paginas}` : ''}`

    if (!forzarTexto) {
      const ok = await enviarRespuestaRica(sock, from, [
        { messageType: 2, messageText: `${cabecera}` },
        {
          messageType: 4,
          tableMetadata: {
            title: b.plural,
            rows: [
              { items: ['#', b.columna, 'Usuario', 'Número'], isHeading: true },
              ...trozo.map((r, i) => ({ items: [String(desde + i + 1), recortar(r.texto, 220), recortar(r.nombre, 30), r.numero], isHeading: false }))
            ]
          }
        },
        { messageType: 2, messageText: pie }
      ])
      if (ok) return
    }
    const filas = trozo.map((r, i) => `*${desde + i + 1}.* ${r.texto}\n> 👤 ${r.nombre} · 📱 ${r.numero}`)
    return reply([cabecera, '', ...filas, '', pie].join('\n'))
  }

  return {
    name: b.nombres[0],
    aliases: b.nombres.slice(1),
    description: b.descripcion,
    usage: b.uso,
    async run(ctx) {
      const { sock, from, sender, msg, args, text, reply, isOwner, isDueno } = ctx
      const primera = (args[0] || '').toLowerCase()
      const resto = args.slice(1)
      const soloNumeros = (xs: string[]) => xs.every(x => /^\d+$/.test(x))
      const soloOwners = () => reply(aviso(`Solo los owners pueden ver y eliminar los ${b.plural.toLowerCase()}.`))

      // ── ver lista ──
      if (VER.includes(primera) && resto.every(x => /^\d+$/.test(x) || x.toLowerCase() === 'texto')) {
        if (!isOwner) return soloOwners()
        return mostrarLista(ctx, Number(resto.find(x => /^\d+$/.test(x))) || 1, resto.some(x => x.toLowerCase() === 'texto'))
      }

      // ── quitar uno ──
      if (b.quitar.includes(primera) && args.length <= 2 && soloNumeros(resto)) {
        if (!isOwner) return soloOwners()
        const numero = Number(resto[0])
        if (!numero) return reply(aviso(`Indica el número de la lista.\n\n> Ejemplo: *.${b.comando} ${b.quitarAccion} 1*\n> Mira los números con *.${b.comando} ver*`))
        const lista = await listar()
        const elegido = lista[numero - 1]
        if (!elegido) return reply(aviso(`No existe el número ${numero}. Ahora hay ${lista.length} en la lista.`))
        await col_().deleteOne({ _id: elegido._id })
        return reply(aviso(`✅ Marcado como resuelto (#${numero}) y eliminado de la lista.\n\n> ${recortar(elegido.texto, 200)}\n\n> Los números se recorren: vuelve a usar *.${b.comando} ver* antes de quitar otro.`))
      }

      // ── vaciar todo (solo dueños) ──
      if (primera === 'limpiar' && args.length <= 2 && (!resto[0] || resto[0].toLowerCase() === 'confirmar')) {
        if (!isDueno) return reply(aviso('Vaciar toda la lista es solo de dueños.'))
        if ((resto[0] || '').toLowerCase() !== 'confirmar') return reply(aviso(`Esto borra TODOS los ${b.plural.toLowerCase()}. Si estás seguro usa *.${b.comando} limpiar confirmar*.`))
        await col_().deleteMany({})
        return reply(aviso(`Se borraron todos los ${b.plural.toLowerCase()}.`))
      }

      // ── enviar uno (público) ──
      const contenido = text.replace(/\s+/g, ' ').trim()
      if (!contenido) {
        return reply(aviso(`${b.pedir}\n\n> Uso: *.${b.comando} ${b.uso}*\n> Ejemplo: *.${b.comando} ${b.ejemplo}*${isOwner ? `\n\n> Owners: *.${b.comando} ver* · *.${b.comando} ${b.quitarAccion} <número>*` : ''}`))
      }
      if (contenido.length < MIN) return reply(aviso(`Explica un poco más (mínimo ${MIN} caracteres) para poder revisarlo.`))
      if (contenido.length > MAX) return reply(aviso(`Es muy largo (${contenido.length} caracteres). Máximo ${MAX}.`))

      // Número real de quien escribe; si solo se conoce su ID interno (@lid) se guarda ese
      let jid = sinDispositivo(sender)
      if (jid.endsWith('@lid')) jid = sinDispositivo(await resolve(sock, jid, { group: from }).catch(() => jid))
      const digitos = jid.split('@')[0]
      const conNumero = jid.endsWith('@s.whatsapp.net')
      const numero = conNumero ? `+${digitos}` : `Sin número (ID ${digitos})`

      const falta = ESPERA_MS - (Date.now() - (esperas.get(sender) || 0))
      if (falta > 0) return reply(aviso(`Espera ${Math.ceil(falta / 1000)}s antes de enviar otro.`))
      esperas.set(sender, Date.now())
      if (esperas.size > 800) esperas.delete(esperas.keys().next().value as string)

      try {
        const lista = await listar()
        const mios = lista.filter(r => r.usuario === jid || r.numero === numero)
        if (mios.length >= MAX_PENDIENTES) {
          esperas.delete(sender)
          return reply(aviso(`Ya tienes ${MAX_PENDIENTES} pendientes. Espera a que los revisen para enviar más.`))
        }
        if (mios.some(r => String(r.texto).toLowerCase() === contenido.toLowerCase())) {
          esperas.delete(sender)
          return reply(aviso('Ya enviaste exactamente eso y sigue pendiente.'))
        }
        await col_().insertOne({
          texto: contenido,
          nombre: recortar(String(msg?.pushName || 'Sin nombre').replace(/\s+/g, ' '), 40),
          numero,
          usuario: jid,
          grupo: String(from).endsWith('@g.us') ? from : null,
          fecha: Date.now()
        })
        return reply(aviso(`${b.enviado}\n\n> ${recortar(contenido, 200)}\n\n> Se guardó junto con ${conNumero ? 'tu número' : 'tu ID de WhatsApp'} para que un owner sepa quién lo envió.`, `${b.titulo} ENVIADO`))
      } catch (err) {
        esperas.delete(sender)
        log.warn(`[${b.comando}] No se pudo guardar:`, errMsg(err))
        return reply(aviso('No fue posible guardarlo ahora. Intenta de nuevo en un momento.'))
      }
    }
  }
}

export default [
  crearBuzon({
    coleccion: 'reportes', emoji: '🐞', titulo: 'REPORTE', plural: 'REPORTES', comando: 'report',
    nombres: ['report', 'reports', 'reportes'], quitar: ['arreglado', 'listo', 'eliminar', 'borrar', 'quitar'], quitarAccion: 'arreglado',
    descripcion: 'Reporta un error del bot o de un comando (owners: ver y quitar reportes)',
    uso: '<el error que encontraste>', ejemplo: 'el .tt no descarga videos de TikTok',
    pedir: 'Cuéntame qué falla en el bot o en un comando, con el nombre del comando y qué pasó.',
    vacio: 'No hay reportes pendientes.', enviado: 'Gracias, tu reporte quedó registrado y un owner lo va a revisar.', columna: 'Reporte'
  }),
  crearBuzon({
    coleccion: 'sugerencias', emoji: '💡', titulo: 'SUGERENCIA', plural: 'SUGERENCIAS', comando: 'sug',
    nombres: ['sug', 'sugs', 'sugerir', 'sugerencia', 'sugerencias'], quitar: ['listo', 'arreglado', 'eliminar', 'borrar', 'quitar'], quitarAccion: 'listo',
    descripcion: 'Sugiere un comando o función nueva (owners: ver y quitar sugerencias)',
    uso: '<tu idea>', ejemplo: 'un comando para ver el clima',
    pedir: 'Cuéntame qué comando o función nueva te gustaría que tuviera el bot.',
    vacio: 'No hay sugerencias pendientes.', enviado: 'Gracias, tu sugerencia quedó registrada y un owner la va a revisar.', columna: 'Sugerencia'
  })
] satisfies Plugin[]
