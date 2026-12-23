// .progreso: indicador de progreso editando en la misma burbuja (estilo Meta IA). Solo owner.
import { log, errMsg } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'

const CUADROS = ['◐', '◓', '◑', '◒']
const CADA_MS = 2000

type Paso = [string, () => Promise<unknown>]

export async function conProgreso(sock: any, from: string, pasos: Paso[]) {
  const inicio = Date.now()
  const seg = () => Math.round((Date.now() - inicio) / 1000)
  let i = 0, cuadro = 0
  const texto = () => `${CUADROS[cuadro++ % 4]} _${pasos[i][0]}…_\nPaso ${i + 1}/${pasos.length} · ${seg()} s`

  const { key } = await sock.sendMessage(from, { text: texto() })

  // key reconocible como propia: esto es lo que quita el "Reenviado" y el aviso de seguridad
  const editKey = {
    remoteJid: from,
    fromMe: true,
    id: key.id,
    ...(key.participant ? { participant: key.participant } : {})
  }

  // Cola secuencial: una edición atrasada nunca pisa el resultado final.
  let cola: Promise<unknown> = Promise.resolve()
  const editar = (t: string) =>
    (cola = cola
      .then(() => sock.sendMessage(from, { text: t, edit: editKey }))
      .catch(e => log.warn('[progreso]', errMsg(e))))

  const reloj = setInterval(() => editar(texto()), CADA_MS)

  try {
    for (i = 0; i < pasos.length; i++) await pasos[i][1]()
    clearInterval(reloj)
    await editar(`✅ Listo en ${seg()} s`)
  } catch (e) {
    clearInterval(reloj)
    await editar(`❌ Falló a los ${seg()} s`)
    throw e
  }
}

const esperar = (ms: number) => () => new Promise(r => setTimeout(r, ms))

export default {
  name: 'progreso', description: 'Prueba: indicador de progreso', owner: true,
  async run({ sock, from, reply }) {
    try {
      await conProgreso(sock, from, [
        ['Buscando información', esperar(4000)],
        ['Leyendo páginas', esperar(5000)],
        ['Mostrando qué mandar', esperar(3000)]
      ])
    } catch (err) {
      await reply(`❌ ${errMsg(err)}`)
    }
  }
} satisfies Plugin
