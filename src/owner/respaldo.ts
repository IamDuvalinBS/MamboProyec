import { createHash } from 'node:crypto'
import { col, flushAccounts, reloadMemory } from '../../core/database.js'
import { log, errMsg } from '../../core/logger.js'
import { card } from '../../core/style.js'
import type { Plugin } from '../../core/types.js'

// ═════════ Respaldo ═════════
// respaldo y restaurar.
// Cada comando sigue siendo independiente: se exporta un arreglo y el loader los registra por separado.

// ───────────── Comando .respaldo ─────────────

// ═════════ Código compartido (d-respaldo) ═════════
// Respaldo con MongoDB (el bot ya no usa Turso): una foto de cada documento en la colección `respaldos`.
//   respaldos -> { _id: "coleccion/id", coleccion, id, datos: "<json>", huella, actualizado }
// Solo se reescribe lo que cambió (por huella), igual que el respaldo anterior.

export const MINUTOS = Math.max(5, Number(process.env.RESPALDO_MINUTOS) || 30)
const COLECCIONES = ['accounts', 'config', 'warns', 'grupos_config', 'baneos', 'alias_lid']
const LOTE = 500

export interface Resultado { fecha: number; ok: true; nuevos: number; actualizados: number; eliminados: number; sinCambios: number; total: number; colecciones: number }
type Ultimo = Resultado | { fecha: number; ok: false; error: string }

let ocupado = false
let ultimo: Ultimo | null = null
let timers: NodeJS.Timeout[] = []

export const estadoRespaldo = () => ({ minutos: MINUTOS, ultimo })

async function enLotes<T>(ops: T[], run: (lote: T[]) => Promise<unknown>) {
  for (let i = 0; i < ops.length; i += LOTE) await run(ops.slice(i, i + LOTE))
}

export async function respaldarAhora(): Promise<Resultado | { omitido: true }> {
  if (ocupado) return { omitido: true }
  ocupado = true
  try {
    await flushAccounts()
    const previos = new Map<string, string>()
    for (const d of await col('respaldos').find({}).project({ huella: 1 }).toArray()) previos.set(String(d._id), d.huella)

    const r = { nuevos: 0, actualizados: 0, eliminados: 0, sinCambios: 0 }
    const vistos = new Set<string>()
    const ahora = Date.now()
    const escribir: any[] = []

    for (const coleccion of COLECCIONES) {
      for (const doc of await col(coleccion).find({}).toArray()) {
        const id = String(doc._id), clave = `${coleccion}/${id}`
        const datos = JSON.stringify(doc)
        const huella = createHash('sha1').update(datos).digest('hex')
        vistos.add(clave)
        const previa = previos.get(clave)
        if (previa === huella) { r.sinCambios++; continue }
        previa === undefined ? r.nuevos++ : r.actualizados++
        escribir.push({ updateOne: { filter: { _id: clave }, update: { $set: { coleccion, id, datos, huella, actualizado: ahora } }, upsert: true } })
      }
    }
    if (vistos.size) {
      for (const clave of previos.keys()) {
        if (vistos.has(clave)) continue
        r.eliminados++
        escribir.push({ deleteOne: { filter: { _id: clave } } })
      }
    }
    await enLotes(escribir, lote => col('respaldos').bulkWrite(lote, { ordered: false }))
    return (ultimo = { fecha: ahora, ok: true, ...r, total: vistos.size, colecciones: COLECCIONES.length })
  } catch (err) {
    ultimo = { fecha: Date.now(), ok: false, error: errMsg(err) }
    throw err
  } finally {
    ocupado = false
  }
}

/** Devuelve { coleccion: cantidad de documentos restaurados }. */
export async function restaurarDesdeRespaldo(): Promise<Record<string, number>> {
  if (ocupado) throw new Error('Hay un respaldo en curso. Intenta de nuevo en un momento.')
  ocupado = true
  try {
    await flushAccounts()
    const filas = await col('respaldos').find({}).toArray()
    if (!filas.length) throw new Error('El respaldo está vacío.')
    const porColeccion = new Map<string, any[]>()
    for (const { coleccion, datos } of filas) {
      if (!COLECCIONES.includes(coleccion)) continue
      porColeccion.set(coleccion, [...(porColeccion.get(coleccion) || []), JSON.parse(datos)])
    }
    const resumen: Record<string, number> = {}
    for (const [coleccion, docs] of porColeccion) {
      await enLotes(docs, lote => col(coleccion).bulkWrite(lote.map(doc => ({ replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true } })), { ordered: false }))
      resumen[coleccion] = docs.length
    }
    return resumen
  } finally {
    ocupado = false
  }
}

/** Respaldo automático cada MINUTOS minutos. Solo si defines RESPALDO_MINUTOS en el .env (duplica la base en Atlas). Idempotente. */
export function iniciarRespaldo() {
  timers.forEach(clearTimeout)
  if (!process.env.RESPALDO_MINUTOS) return
  const correr = () => respaldarAhora()
    .then(r => 'omitido' in r || log.info(`Respaldo: ${r.nuevos} nuevos, ${r.actualizados} actualizados, ${r.eliminados} eliminados, ${r.sinCambios} sin cambios`))
    .catch(err => log.warn(`Respaldo fallido: ${errMsg(err)}`))
  timers = [setTimeout(correr, 15_000).unref(), setInterval(correr, MINUTOS * 60_000).unref()]
}

const fecha = (marca: number) => new Date(marca).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' })

const respaldoCmd = {
  name: 'respaldo',
  aliases: ['respaldar', 'backup'],
  description: 'Copia las colecciones de MongoDB a la colección de respaldos o muestra el estado (solo dueños)',
  usage: '[estado]',
  dueno: true,
  start: iniciarRespaldo,

  async run({ text, reply }) {
    if (/\bestado\b/i.test(text)) {
      const { minutos, ultimo } = estadoRespaldo()
      const lineas = [`⏱️ *FRECUENCIA::* cada ${minutos} minutos`]
      if (!ultimo) lineas.push('📭 *ÚLTIMO::* todavía no se ha ejecutado')
      else if (ultimo.ok) lineas.push(`📅 *ÚLTIMO::* ${fecha(ultimo.fecha)}`, `📦 *DOCUMENTOS::* ${ultimo.total}`, `🆕 *NUEVOS::* ${ultimo.nuevos}`, `♻️ *ACTUALIZADOS::* ${ultimo.actualizados}`, `🗑️ *ELIMINADOS::* ${ultimo.eliminados}`)
      else lineas.push(`📅 *ÚLTIMO::* ${fecha(ultimo.fecha)}`, `❌ *ERROR::* ${ultimo.error}`)
      return reply(card({ emoji: '🗄️', title: 'ESTADO DEL RESPALDO', subtitle: 'MONGODB', lines: lineas, tip: 'Usa .respaldo para ejecutar un respaldo inmediato.' }))
    }

    await reply('⏳ Respaldando los datos en MongoDB, espera un momento...')
    let r
    try {
      r = await respaldarAhora()
    } catch (err) {
      return reply(`❌ No se pudo completar el respaldo: ${errMsg(err)}`)
    }
    if ('omitido' in r) return reply('⚠️ Ya hay un respaldo o una restauración en curso. Intenta de nuevo en un momento.')

    await reply(card({
      emoji: '🗄️',
      title: 'RESPALDO COMPLETADO',
      subtitle: 'MONGODB',
      lines: [`📂 *COLECCIONES::* ${r.colecciones}`, `📦 *DOCUMENTOS::* ${r.total}`, `🆕 *NUEVOS::* ${r.nuevos}`, `♻️ *ACTUALIZADOS::* ${r.actualizados}`, `🗑️ *ELIMINADOS::* ${r.eliminados}`, `✅ *SIN CAMBIOS::* ${r.sinCambios}`],
      tip: 'Solo se copian los documentos que cambiaron desde el último respaldo.'
    }))
  }
} satisfies Plugin

// ───────────── Comando .restaurar ─────────────

const restaurarCmd = {
  name: 'restaurar',
  aliases: ['restore'],
  description: 'Restaura MongoDB desde la colección de respaldos (solo dueños)',
  usage: 'confirmar',
  dueno: true,

  async run({ text, reply }) {
    if (!/\bconfirmar\b/i.test(text)) {
      return reply('⚠️ Este comando sobrescribe en MongoDB los documentos que existen en el respaldo.\n\n> Para continuar escribe: *.restaurar confirmar*')
    }
    await reply('⏳ Restaurando los datos desde el respaldo, espera un momento...')
    let resumen
    try {
      resumen = await restaurarDesdeRespaldo()
      await reloadMemory()
    } catch (err) {
      return reply(`❌ No se pudo restaurar el respaldo: ${errMsg(err)}`)
    }
    await reply(card({
      emoji: '♻️',
      title: 'RESTAURACIÓN COMPLETADA',
      subtitle: 'MONGODB',
      lines: Object.entries(resumen).map(([coleccion, n]) => `📂 *${coleccion.toUpperCase()}::* ${n}`),
      tip: 'Los datos ya fueron cargados de nuevo en MongoDB y el bot recargó su memoria.'
    }))
  }
} satisfies Plugin

export default [respaldoCmd, restaurarCmd] satisfies Plugin[]
