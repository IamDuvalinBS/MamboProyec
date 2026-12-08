import fs from 'node:fs'
import path from 'node:path'
import { lib } from '../../core/baileys.js'
import { ROOT } from '../../core/config.js'
import { col, saveAccount } from '../../core/database.js'
import { getGroup } from '../../core/groups.js'
import { getProfile } from '../../core/profile.js'
import { card } from '../../core/style.js'
import { getContext, getTarget, tag } from '../../core/utils.js'
import type { Ctx, Plugin, Sock } from '../../core/types.js'

// ═════════ Ajustes del perfil ═════════
// .setname, .setbio, .setbirthday, .setpasatiempo, .setgame, .setmusica, .setgenero, .setpfp,
// .marry (con AceptarMarry / RechazarMarry) y .divorciar. Todo vive en account.profile (igual que en MaxiProyec).
// Este archivo es el "dueño" del código compartido (género, cumpleaños, cónyuge, foto): perfil.ts lo importa.
// Cada comando sigue siendo independiente: se exporta un arreglo y el loader los registra por separado.

// ───────────── Código compartido ─────────────

const PERFILES_DIR = path.join(ROOT, 'perfiles')

// Géneros: la clave es lo que se guarda en profile.gender (mismo formato que MaxiProyec)
const GENEROS: Record<string, { nombre: string; terminacion: string }> = {
  masculino: { nombre: 'Hombre', terminacion: 'o' },
  femenino: { nombre: 'Mujer', terminacion: 'a' },
  gay: { nombre: 'Gay', terminacion: 'o' },
  lesbiana: { nombre: 'Lesbiana', terminacion: 'a' }
}
const SINONIMOS_GENERO: Record<string, string> = {
  hombre: 'masculino', masculino: 'masculino', varon: 'masculino', 'varón': 'masculino', h: 'masculino',
  mujer: 'femenino', femenino: 'femenino', m: 'femenino',
  gay: 'gay',
  lesbiana: 'lesbiana', lesbi: 'lesbiana'
}
const normalizarGenero = (texto: string) => SINONIMOS_GENERO[texto.trim().toLowerCase()] || ''

async function generoDe(jid: string) {
  const g = (await getProfile(jid)).gender
  return GENEROS[g] ? g : ''
}
export const nombreGenero = async (jid: string) => GENEROS[await generoDe(jid)]?.nombre || ''

/** "o" / "a" según el género guardado. Sin género devuelve `sinGenero` ("x" en el perfil, "o" en el resto). */
export async function terminacionDe(jid: string, sinGenero = 'o') {
  return GENEROS[await generoDe(jid)]?.terminacion || sinGenero
}

/** Plural de una pareja: "as" si ambas son femeninas, "os" si hay algún masculino, y `sinGenero` + "s" si falta algún género. */
export async function terminacionPareja(a: string, b: string, sinGenero = 'o') {
  const ta = await terminacionDe(a, '')
  const tb = await terminacionDe(b, '')
  if (ta === 'a' && tb === 'a') return 'as'
  if (!ta || !tb) return sinGenero + 's'
  return 'os'
}

/** Cónyuge de `jid`. Si su perfil no lo tiene pero el del otro sí apunta a él, lo recupera y lo repara (matrimonio de un solo lado). */
export async function getConyuge(jid: string): Promise<string> {
  const p = await getProfile(jid)
  if (p.marriedTo) return p.marriedTo
  const otro = await col('accounts').findOne({ 'profile.marriedTo': jid, _id: { $ne: jid as any } }, { projection: { profile: 1 } })
  if (!otro) return ''
  p.marriedTo = String(otro._id)
  p.marriedSince = otro.profile?.marriedSince || ''
  saveAccount(jid)
  return p.marriedTo
}

// Cumpleaños: acepta DD/MM, DD/MM/AA y DD/MM/AAAA (también con - o .)
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const pad = (n: number) => String(n).padStart(2, '0')
const diasDelMes = (mes: number, anio: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate()

interface Cumple { dia: number; mes: number; anio: number | null }

function leerCumple(texto: unknown): Cumple | null {
  const m = String(texto || '').trim().match(/^(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2}|\d{4}))?$/)
  if (!m) return null
  const dia = Number(m[1])
  const mes = Number(m[2])
  let anio: number | null = null
  if (m[3]) {
    anio = Number(m[3])
    if (m[3].length === 2) anio += anio <= new Date().getFullYear() % 100 ? 2000 : 1900
  }
  if (mes < 1 || mes > 12 || dia < 1) return null
  if (dia > diasDelMes(mes, anio || 2000)) return null
  if (anio !== null && (anio < 1900 || anio > new Date().getFullYear())) return null
  return { dia, mes, anio }
}

const guardarCumple = ({ dia, mes, anio }: Cumple) => (anio ? `${pad(dia)}/${pad(mes)}/${anio}` : `${pad(dia)}/${pad(mes)}`)

/** "Viernes 13 de Noviembre" (o con año). Sin año, el día de la semana es el de la próxima vez que cae. */
export function textoCumple(guardado: string) {
  const c = leerCumple(guardado)
  if (!c) return guardado || ''
  let anio = c.anio
  if (!anio) {
    const hoy = new Date()
    const inicioHoy = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
    anio = hoy.getFullYear()
    while (Date.UTC(anio, c.mes - 1, c.dia) < inicioHoy || c.dia > diasDelMes(c.mes, anio)) {
      anio++
      if (anio > hoy.getFullYear() + 8) { anio = hoy.getFullYear(); break }
    }
  }
  const base = `${DIAS[new Date(Date.UTC(anio, c.mes - 1, c.dia)).getUTCDay()]} ${c.dia} de ${MESES[c.mes - 1]}`
  return c.anio ? `${base} de ${c.anio}` : base
}


const fechaHoy = () => {
  const d = new Date()
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`
}


// Foto / video / GIF de perfil guardado en disco (un archivo por usuario + ".tipo" con image | video | gif)
export const pfpPath = (jid: string) => path.join(PERFILES_DIR, `${jid.replace(/[^a-zA-Z0-9]/g, '_')}.jpg`)

// ───────────── Comandos: .setname .setbio .setpasatiempo .setgame .setmusica ─────────────
// Todos guardan un texto en el perfil; solo cambian el campo y los mensajes.

function crearSetTexto(opts: { name: string; aliases: string[]; description: string; usage: string; campo: string; ok: string }): Plugin {
  return {
    name: opts.name,
    aliases: opts.aliases,
    description: opts.description,
    usage: opts.usage,
    async run({ sender, text, usedPrefix: p, reply }) {
      const valor = text.trim()
      if (!valor) return reply(`⚙️ Uso: *${p}${opts.name} ${opts.usage}*`)
      ;(await getProfile(sender))[opts.campo] = valor
      saveAccount(sender)
      await reply(`✅ ${opts.ok}: *${valor}*`)
    }
  }
}

const setNameCmd = crearSetTexto({ name: 'setname', aliases: ['setnombreperfil'], description: 'Cambiar el nombre que aparece en tu perfil', usage: '<nombre>', campo: 'name', ok: 'Nombre de perfil actualizado a' })
const setBioCmd = crearSetTexto({ name: 'setbio', aliases: ['setbiografia'], description: 'Establecer tu biografía en el perfil', usage: '<texto>', campo: 'bio', ok: 'Biografía actualizada' })
const setPasatiempoCmd = crearSetTexto({ name: 'setpasatiempo', aliases: ['sethobby'], description: 'Establecer tu pasatiempo en el perfil', usage: '<texto>', campo: 'hobby', ok: 'Pasatiempo actualizado' })
const setGameCmd = crearSetTexto({ name: 'setgame', aliases: ['setjuego'], description: 'Establecer tu juego favorito en el perfil', usage: '<nombre del juego>', campo: 'favGame', ok: 'Juego favorito actualizado' })
const setMusicaCmd = crearSetTexto({ name: 'setmusica', aliases: ['setcancion', 'setmusic'], description: 'Establece tu canción favorita en el perfil', usage: '<canción>', campo: 'favMusic', ok: 'Música favorita actualizada' })

// ───────────── Comando: .setbirthday ─────────────

const setBirthdayCmd: Plugin = {
  name: 'setbirthday',
  aliases: ['setbirth', 'setcumple'],
  description: 'Establece tu cumpleaños en el perfil',
  usage: '<DD/MM>',
  async run({ sender, args, usedPrefix: p, reply }) {
    const fecha = leerCumple(args[0])
    if (!fecha) {
      return reply([
        `⚙️ Uso: *${p}setbirthday <DD/MM>* o *${p}setbirthday <DD/MM/AA>*`,
        '',
        'Ejemplos:',
        `• *${p}setbirthday 13/11* (día/mes)`,
        `• *${p}setbirthday 13/11/26* (día/mes/año)`,
        `• *${p}setbirthday 13/11/2026*`
      ].join('\n'))
    }
    const guardado = guardarCumple(fecha)
    ;(await getProfile(sender)).birthday = guardado
    saveAccount(sender)
    await reply(`✅ Cumpleaños actualizado: *${textoCumple(guardado)}*`)
  }
}

// ───────────── Comando: .setgenero ─────────────

const setGeneroCmd: Plugin = {
  name: 'setgenero',
  aliases: ['setgender'],
  description: 'Establecer tu género en el perfil (hombre, mujer, gay o lesbiana)',
  usage: '<hombre|mujer|gay|lesbiana>',
  async run({ sender, text, usedPrefix: p, reply }) {
    const genero = normalizarGenero(text)
    if (!genero) {
      return reply([
        `⚙️ Uso: *${p}setgenero <opción>*`,
        '',
        'Opciones disponibles:',
        '• *hombre* (masculino)',
        '• *mujer* (femenino)',
        '• *gay*',
        '• *lesbiana*',
        '',
        `Ejemplo: *${p}setgenero mujer*`
      ].join('\n'))
    }
    ;(await getProfile(sender)).gender = genero
    saveAccount(sender)
    await reply(`✅ Género actualizado: *${GENEROS[genero].nombre}*`)
  }
}

// ───────────── Comando: .setpfp ─────────────

const MAX_SEGUNDOS = 30
const MAX_BYTES = 16 * 1024 * 1024

const setPfpCmd: Plugin = {
  name: 'setpfp',
  description: 'Cambia tu perfil con una foto, video o GIF',
  async run({ from, sender, msg, usedPrefix: p, reply }) {
    const ctx = getContext(msg)
    const directo = msg.message?.imageMessage || msg.message?.videoMessage
    const citado = ctx.quotedMessage?.imageMessage || ctx.quotedMessage?.videoMessage
    const media = directo || citado
    if (!media) return reply(`⚙️ Envía una foto, video o GIF con *${p}setpfp* como descripción, o responde a uno con *${p}setpfp*.`)

    const objetivo = directo ? msg : { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant }, message: ctx.quotedMessage }
    const esVideo = !!(msg.message?.videoMessage || ctx.quotedMessage?.videoMessage)
    const tipo = esVideo ? (media.gifPlayback ? 'gif' : 'video') : 'image'

    if (esVideo && Number(media.seconds) > MAX_SEGUNDOS) return reply(`❌ El video es muy largo. Máximo ${MAX_SEGUNDOS} segundos.`)

    try {
      const buffer = (await lib.downloadMediaMessage(objetivo, 'buffer', {})) as Buffer
      if (buffer.length > MAX_BYTES) return reply('❌ El archivo pesa más de 16MB.')
      await fs.promises.mkdir(PERFILES_DIR, { recursive: true })
      await fs.promises.writeFile(pfpPath(sender), buffer)
      await fs.promises.writeFile(`${pfpPath(sender)}.tipo`, tipo)
      await reply(`✅ Perfil actualizado (${tipo === 'image' ? 'foto' : tipo === 'gif' ? 'GIF' : 'video'}).`)
    } catch (e) {
      await reply(`❌ Error cambiando el perfil: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
}

// ───────────── Comandos: .marry y .divorciar ─────────────
// La propuesta vive 2 minutos en memoria; la otra persona la responde escribiendo AceptarMarry o RechazarMarry
// (sin prefijo, lo atrapa el before de .marry).

const PROPUESTA_MS = 2 * 60 * 1000
const RESPUESTA = /^[.!#]?(aceptarmarry|rechazarmarry|rechamarry|recharmarry)$/
const propuestas = new Map<string, { retador: string; destino: string; vence: number }>()

async function anunciarBoda(sock: Sock, chat: string, a: string, b: string, fecha: string) {
  let mentions = [a, b]
  if (chat.endsWith('@g.us')) {
    const meta = await getGroup(sock, chat).catch(() => null)
    if (meta) mentions = [...new Set([...meta.participants.map(x => x.id), a, b])]
  }
  const texto = card({
    emoji: '💍',
    title: 'NUEVA BODA!',
    story: `${tag(a)} y ${tag(b)} acaban de casarse.`,
    lines: [`📅 *Casad${await terminacionPareja(a, b)} desde* ›› ${fecha}`],
    tip: '¡Felicidades a la pareja! 🎉'
  })
  await sock.sendMessage(chat, { text: texto, mentions })
}

async function responderPropuesta({ sock, from, sender, msg }: Ctx, respuesta: string) {
  const clave = `${from}:${sender}`
  const propuesta = propuestas.get(clave)
  propuestas.delete(clave)
  if (!propuesta || propuesta.vence < Date.now()) return false

  const { retador, destino } = propuesta
  const enviar = (contenido: Record<string, any>) => sock.sendMessage(from, contenido, { quoted: msg })

  if (respuesta !== 'aceptarmarry') {
    await enviar({
      text: card({ emoji: '💔', title: 'PROPUESTA RECHAZADA', story: `${tag(destino)} rechazó la propuesta de matrimonio de ${tag(retador)}.` }),
      mentions: [retador, destino]
    })
    return true
  }

  const pRetador = await getProfile(retador)
  const pDestino = await getProfile(destino)
  if (pRetador.marriedTo || pDestino.marriedTo) {
    await enviar({ text: '❌ La boda se canceló porque alguno de los dos ya se casó con otra persona.' })
    return true
  }

  const hoy = fechaHoy()
  pRetador.marriedTo = destino
  pRetador.marriedSince = hoy
  pDestino.marriedTo = retador
  pDestino.marriedSince = hoy
  saveAccount(retador)
  saveAccount(destino)
  await anunciarBoda(sock, from, retador, destino, hoy)
  return true
}

const marryCmd: Plugin = {
  name: 'marry',
  aliases: ['casar'],
  description: 'Proponerle matrimonio a otro usuario',
  usage: '@usuario | responder',

  // "AceptarMarry" / "RechazarMarry" no llevan prefijo: se atrapan en cada mensaje
  async before(ctx) {
    const respuesta = ctx.body.trim().toLowerCase().match(RESPUESTA)?.[1]
    if (!respuesta || !propuestas.has(`${ctx.from}:${ctx.sender}`)) return
    return responderPropuesta(ctx, respuesta)
  },

  async run({ sender, from, msg, args, usedPrefix: p, reply }) {
    const destino = getTarget(msg, args)
    if (!destino) return reply(`⚙️ Uso: *${p}marry @usuario*\nEtiqueta a la persona o responde a uno de sus mensajes.`)
    if (destino === sender) return reply(`❌ No puedes casarte contigo mism${await terminacionDe(sender)}.`)
    if ((await getProfile(sender)).marriedTo) return reply(`❌ Ya estás casad${await terminacionDe(sender)}. Primero tienes que separarte con *${p}divorciar*.`)
    if ((await getProfile(destino)).marriedTo) return reply(`❌ Esa persona ya está casad${await terminacionDe(destino)} con alguien más.`)

    const clave = `${from}:${destino}`
    propuestas.set(clave, { retador: sender, destino, vence: Date.now() + PROPUESTA_MS })
    setTimeout(() => { if ((propuestas.get(clave)?.vence ?? Infinity) <= Date.now()) propuestas.delete(clave) }, PROPUESTA_MS + 1000).unref()

    await reply({
      text: card({
        emoji: '💍',
        title: 'PROPUESTA DE MATRIMONIO',
        story: `${tag(sender)} le propone matrimonio a ${tag(destino)}.`,
        tip: `${tag(destino)}, escribe *AceptarMarry* o *RechazarMarry* (tienes 2 minutos).`
      }),
      mentions: [sender, destino]
    })
  }
}

const divorciarCmd: Plugin = {
  name: 'divorciar',
  aliases: ['divorce'],
  description: 'Separarte de tu pareja actual',
  async run({ sender, reply }) {
    const exId = await getConyuge(sender)
    if (!exId) return reply(`❌ No estás casad${await terminacionDe(sender)} con nadie.`)

    const p = await getProfile(sender)
    const exPareja = await getProfile(exId)
    p.marriedTo = ''
    p.marriedSince = ''
    exPareja.marriedTo = ''
    exPareja.marriedSince = ''
    saveAccount(sender)
    saveAccount(exId)

    await reply('💔 Te has divorciado. Ya puedes volver a casarte con otra persona.')
  }
}

export default [
  setNameCmd,
  setBioCmd,
  setBirthdayCmd,
  setPasatiempoCmd,
  setGameCmd,
  setMusicaCmd,
  setGeneroCmd,
  setPfpCmd,
  marryCmd,
  divorciarCmd
] satisfies Plugin[]
