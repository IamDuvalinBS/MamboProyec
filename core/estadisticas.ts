// Contadores: comandos más usados (global) y mensajes/comandos por grupo y por usuario.
// Se acumulan en memoria y se guardan en lote cada 15 s para no pegarle a Mongo con cada mensaje.
// Colecciones (las mismas de Maxi): estadisticas { _id: comando, usos } · estadisticas_grupos { _id: grupo, mensajes, comandos, cmds, usr }
import { col } from './database.js'
import { flushHooks } from './GachaBase.js'

interface Pend { m: number; c: number; cmds: Record<string, number>; usr: Record<string, { m: number; c: number }> }
const nuevo = (): Pend => ({ m: 0, c: 0, cmds: {}, usr: {} })

const globales = new Map<string, number>()
const pendientes = new Map<string, Pend>()
let timer: ReturnType<typeof setInterval> | null = null
let pendientesCmd = 0

const limpiarClave = (s: string) => String(s).replace(/^[.!#]/, '').replace(/[.$\0]/g, '_').slice(0, 60)
// jid -> clave segura para Mongo (sin puntos) y de vuelta
export const claveUsuario = (jid: string) => {
  const [n, d] = String(jid).split('@')
  const digitos = n.split(':')[0].replace(/\D/g, '')
  return d === 'lid' ? `${digitos}_lid` : digitos
}
export const jidDeClave = (k: string) => (k.endsWith('_lid') ? `${k.slice(0, -4)}@lid` : `${k}@s.whatsapp.net`)

function arrancar() {
  if (!timer) { timer = setInterval(() => { guardarContadores().catch(() => {}) }, 5_000); timer.unref?.() }
}

function acumular(grupo: string, campo: 'm' | 'c', cmd: string | null, sender: string) {
  if (!grupo.endsWith('@g.us')) return
  const p = pendientes.get(grupo) || nuevo()
  if (campo === 'm') p.m++
  else { p.c++; if (cmd) { const k = limpiarClave(cmd); p.cmds[k] = (p.cmds[k] || 0) + 1 } }
  const u = sender && claveUsuario(sender)
  if (u) { const x = p.usr[u] || (p.usr[u] = { m: 0, c: 0 }); x[campo]++ }
  pendientes.set(grupo, p)
  arrancar()
}

export const contarMensajeGrupo = (grupo: string, sender: string) => acumular(grupo, 'm', null, sender)
export function contarComando(nombre: string, grupo: string | null, sender: string) {
  const k = limpiarClave(nombre)
  globales.set(k, (globales.get(k) || 0) + 1)
  if (grupo) acumular(grupo, 'c', nombre, sender)
  arrancar()
  if (++pendientesCmd >= 50) { pendientesCmd = 0; guardarContadores().catch(() => {}) } // ráfagas: se guarda sin esperar el timer
}

// Los guardados se encadenan (uno tras otro). Antes, si ya había uno en curso, el siguiente se salteaba y
// .topcomandos podía mostrar números viejos; ahora siempre espera a que lo pendiente quede guardado.
let cola: Promise<void> = Promise.resolve()
export function guardarContadores(): Promise<void> {
  cola = cola.then(escribir, escribir)
  return cola
}

async function escribir() {
  if (!pendientes.size && !globales.size) return
  const lote = [...pendientes]; pendientes.clear()
  const lGlobal = [...globales]; globales.clear()
  try {
    if (lGlobal.length) {
      await col('estadisticas').bulkWrite(
        lGlobal.map(([_id, n]) => ({ updateOne: { filter: { _id: _id as any }, update: { $inc: { usos: n } }, upsert: true } })),
        { ordered: false }
      ).catch(() => { for (const [k, n] of lGlobal) globales.set(k, (globales.get(k) || 0) + n) })
    }
    if (!lote.length) return
    await col('estadisticas_grupos').bulkWrite(lote.map(([grupo, p]) => {
      const inc: Record<string, number> = { mensajes: p.m, comandos: p.c }
      for (const [k, n] of Object.entries(p.cmds)) inc[`cmds.${k}`] = n
      for (const [u, x] of Object.entries(p.usr)) { if (x.m) inc[`usr.${u}.m`] = x.m; if (x.c) inc[`usr.${u}.c`] = x.c }
      return { updateOne: { filter: { _id: grupo as any }, update: { $inc: inc, $set: { ultimo: Date.now() } }, upsert: true } }
    }), { ordered: false })
  } catch {
    for (const [grupo, p] of lote) { // si falló, se devuelve a la cola para reintentar
      const q = pendientes.get(grupo) || nuevo()
      q.m += p.m; q.c += p.c
      for (const [u, x] of Object.entries(p.usr)) { const y = q.usr[u] || (q.usr[u] = { m: 0, c: 0 }); y.m += x.m; y.c += x.c }
      for (const [k, n] of Object.entries(p.cmds)) q.cmds[k] = (q.cmds[k] || 0) + n
      pendientes.set(grupo, q)
    }
  }
}
flushHooks.push(guardarContadores) // al apagar o reiniciar el bot

export async function topComandos(limite = 10) {
  await guardarContadores()
  const c = col('estadisticas')
  const [top, suma] = await Promise.all([
    c.find({}).sort({ usos: -1 }).limit(limite).toArray(),
    c.aggregate([{ $group: { _id: null, t: { $sum: '$usos' } } }]).toArray()
  ])
  return { top: top as unknown as { _id: string; usos: number }[], total: Number(suma[0]?.t) || 0 }
}

export async function estadisticasGrupo(grupo: string) {
  await guardarContadores()
  const doc: any = (await col('estadisticas_grupos').findOne({ _id: grupo as any })) || {}
  const usuarios = new Map<string, { m: number; c: number }>()
  for (const [k, x] of Object.entries<any>(doc.usr || {})) usuarios.set(k, { m: x.m || 0, c: x.c || 0 })
  return { mensajes: Number(doc.mensajes) || 0, comandos: Number(doc.comandos) || 0, usuarios }
}
