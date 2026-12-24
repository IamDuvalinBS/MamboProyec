// .pregunta y .cuestionario: pruebas solo para el owner.
// Van al chat donde se escriben, o a otro si el texto empieza con su ID (123@newsletter).
import crypto from 'node:crypto'
import { log, errMsg } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'

function destino(text: string, from: string) {
  const m = String(text || '').trim().match(/^(\S+@(?:newsletter|g\.us|s\.whatsapp\.net))\s*([\s\S]*)$/)
  return m ? { jid: m[1], resto: m[2].trim() } : { jid: from, resto: String(text || '').trim() }
}

async function enviar(sock: any, jid: string, mensaje: any, reply: (c: any) => Promise<unknown>) {
  try {
    // Baileys marca el cuestionario (V5) como texto: hay que indicar que es encuesta, también en canales.
    const opciones = mensaje.pollCreationMessageV5
      ? { additionalAttributes: { type: 'poll' }, additionalNodes: [{ tag: 'meta', attrs: { polltype: 'creation' } }] }
      : {}
    await sock.relayMessage(jid, mensaje, opciones)
    await reply(`📤 Enviado a ${jid}. Revisa si se ve bien.`)
  } catch (err) {
    log.warn('[pruebacanal]', errMsg(err))
    await reply(`❌ ${errMsg(err)}`)
  }
}

// Fuera de canales se imita con botones. Se guarda en memoria: se borra al reiniciar.
type Item = { titulo: string; correcta?: number; opciones?: string[]; chat: string; votos: Map<string, string> }
const items = new Map<string, Item>()
const nuevoId = () => crypto.randomBytes(3).toString('hex')

const pregunta = {
  name: 'pregunta', description: 'Prueba: mensaje de pregunta', usage: '[jid] <texto>', owner: true,
  async run({ sock, from, text, reply, usedPrefix: p }) {
    const { jid, resto } = destino(text, from)
    if (!resto) return reply(`Usa: *${p}pregunta Como andan?*`)
    if (!jid.endsWith('@newsletter')) {
      const id = nuevoId()
      items.set(id, { titulo: resto, chat: jid, votos: new Map() })
      return sock.sendMixedButtons(jid, `❓ *${resto}*`, [
        { name: 'quick_reply', params: { display_text: 'Responder', id: `${p}responder ${id}` } }
      ], { footer: `Pregunta ${id}` })
    }
    await enviar(sock, jid, {
      messageContextInfo: { messageSecret: crypto.randomBytes(32) },
      questionMessage: { message: { extendedTextMessage: { text: resto, contextInfo: { isQuestion: true } } } }
    }, reply)
  }
} satisfies Plugin

const cuestionario = {
  name: 'cuestionario', description: 'Prueba: cuestionario', usage: '[jid] pregunta | opción | *correcta', owner: true,
  async run({ sock, from, text, reply, usedPrefix: p }) {
    const { jid, resto } = destino(text, from)
    const [titulo, ...crudas] = resto.split('|').map(x => x.trim()).filter(Boolean)
    const marcada = crudas.find(o => o.startsWith('*'))
    if (!titulo || crudas.length < 2 || !marcada) {
      return reply(`Usa: *${p}cuestionario Cuanto es 2+2? | 3 | *4 | 5*\nEl asterisco marca la correcta.`)
    }
    const limpia = (o: string) => o.replace(/^\*/, '').trim()
    if (!jid.endsWith('@newsletter')) {
      const id = nuevoId()
      const opciones = crudas.map(limpia)
      items.set(id, { titulo, opciones, correcta: crudas.indexOf(marcada), chat: jid, votos: new Map() })
      return sock.sendMixedButtons(jid, `🏆 *${titulo}*`, opciones.map((o, i) => (
        { name: 'quick_reply', params: { display_text: o, id: `${p}qelegir ${id} ${i}` } }
      )), { footer: 'Solo puedes responder una vez' })
    }
    await enviar(sock, jid, {
      messageContextInfo: { messageSecret: crypto.randomBytes(32) },
      pollCreationMessageV5: {
        name: titulo,
        options: crudas.map(o => ({ optionName: limpia(o) })),
        selectableOptionsCount: 1,
        pollType: 1,
        correctAnswer: { optionName: limpia(marcada) }
      }
    }, reply)
  }
} satisfies Plugin

const responder = {
  name: 'responder', description: 'Botón Responder', usage: '<id>',
  async run({ text, reply, usedPrefix: p }) {
    const id = String(text || '').trim()
    if (!items.has(id)) return reply('Esa pregunta ya no está activa.')
    await reply(`✍️ Escribe: *${p}r ${id} tu respuesta*`)
  }
} satisfies Plugin

const r = {
  name: 'r', description: 'Contestar una pregunta', usage: '<id> <respuesta>',
  async run({ from, sender, text, reply }) {
    const [id, ...resto] = String(text || '').trim().split(/\s+/)
    const item = items.get(id)
    if (!item || item.opciones || item.chat !== from || !resto.length) return reply('No encontré esa pregunta o falta la respuesta.')
    item.votos.set(sender, resto.join(' '))
    await reply('✅ Respuesta guardada.')
  }
} satisfies Plugin

const qelegir = {
  name: 'qelegir', description: 'Botón del cuestionario', usage: '<id> <n>',
  async run({ from, sender, text, reply }) {
    const [id, n] = String(text || '').trim().split(/\s+/)
    const item = items.get(id)
    const opcion = item?.opciones?.[Number(n)]
    if (!item || !opcion || item.chat !== from) return reply('Ese cuestionario ya no está activo.')
    if (item.votos.has(sender)) return reply('Ya respondiste este cuestionario.')
    item.votos.set(sender, opcion)
    await reply(Number(n) === item.correcta ? '✅ ¡Correcto!' : `❌ Incorrecto. Era: ${item.opciones![item.correcta!]}`)
  }
} satisfies Plugin

const respuestas = {
  name: 'respuestas', description: 'Ver respuestas', owner: true,
  async run({ reply }) {
    const lineas = [...items.values()].map(i =>
      `*${i.titulo}*\n` + ([...i.votos].map(([u, v]) => `• ${u.split('@')[0]}: ${v}`).join('\n') || 'Sin respuestas'))
    await reply(lineas.join('\n\n') || 'No hay preguntas activas.')
  }
} satisfies Plugin

export default [pregunta, cuestionario, responder, r, qelegir, respuestas]
