// .progreso: prueba del indicador de progreso (GenAIBotProgressStatusPrimitive), solo owner.
import crypto from 'node:crypto'
import { log, errMsg } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'

const PASOS = ['Buscando', 'Descargando', 'Procesando', 'Enviando']
const SEGUNDOS = 3

function tarjeta(titulo: string, activo: boolean, responseId: string) {
  const data = {
    response_id: responseId,
    sections: [{
      __typename: 'GenAIUnifiedResponseSection',
      view_model: {
        __typename: 'GenAISingleLayoutViewModel',
        primitive: { __typename: 'GenAIBotProgressStatusPrimitive', title: titulo, is_in_progress: activo }
      }
    }]
  }
  return {
    messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2, botMetadata: { botResponseId: responseId } },
    botForwardedMessage: { message: { richResponseMessage: {
      messageType: 1,
      submessages: [{ messageType: 2, messageText: titulo }],
      unifiedResponse: { data: Buffer.from(JSON.stringify(data)) },
      contextInfo: { forwardingScore: 1, isForwarded: true, forwardOrigin: 4 }
    } } }
  }
}

export default {
  name: 'progreso', description: 'Prueba: indicador de progreso', owner: true,
  async run({ sock, from, reply }) {
    const responseId = crypto.randomUUID()
    const texto = (i: number) => `${PASOS[i]} · paso ${i + 1}/${PASOS.length} · ETA ${(PASOS.length - i) * SEGUNDOS}s`
    try {
      const id: string = await sock.relayMessage(from, tarjeta(texto(0), true, responseId), {})
      const key = { remoteJid: from, fromMe: true, id }
      const editar = (titulo: string, activo: boolean) => sock.relayMessage(from, {
        protocolMessage: { key, type: 14, editedMessage: tarjeta(titulo, activo, responseId) }
      }, { additionalAttributes: { edit: '1' } })

      for (let i = 1; i <= PASOS.length; i++) {
        await new Promise(res => setTimeout(res, SEGUNDOS * 1000))
        await editar(i < PASOS.length ? texto(i) : '✅ Listo', i < PASOS.length)
      }
    } catch (err) {
      log.warn('[progreso]', errMsg(err))
      await reply(`❌ ${errMsg(err)}`)
    }
  }
} satisfies Plugin
