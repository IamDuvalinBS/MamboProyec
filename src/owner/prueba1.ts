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

const pregunta = {
  name: 'pregunta', description: 'Prueba: mensaje de pregunta', usage: '[jid] <texto>', owner: true,
  async run({ sock, from, text, reply, usedPrefix: p }) {
    const { jid, resto } = destino(text, from)
    if (!resto) return reply(`Usa: *${p}pregunta Como andan?*`)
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

export default [pregunta, cuestionario]
