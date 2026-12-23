 // .progreso: indicador de progreso estilo Meta (borra-y-reenvía, nuevos primero). Solo owner.
import { log, errMsg } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'

const CUADROS = ['◐', '◓', '◑', '◒']
const CADA_MS = 2000 // no bajar: en grupos el borrado desordenado hace saltar el contador

type Paso = [string, () => Promise<unknown>]

export async function conProgreso(sock: any, from: string, pasos: Paso[]) {
  const inicio = Date.now()
  const seg = () => Math.round((Date.now() - inicio) / 1000)
  let i = 0, cuadro = 0
  const texto = () => `${CUADROS[cuadro++ % 4]} _${pasos[i][0]}…_\nPaso ${i + 1}/${pasos.length} · ${seg()} s`

  // key siempre reconocible como propia; participant solo en grupos
  const keyDe = (m: any) => ({
    remoteJid: from,
    fromMe: true,
    id: m.key.id,
    ...(m.key.participant ? { participant: m.key.participant } : {})
  })

  let actual = await sock.sendMessage(from, { text: texto() })

  // Cola secuencial: nunca pisa el resultado final con una operación atrasada.
  let cola: Promise<unknown> = Promise.resolve()
  const pintar = (t: string, final = false) =>
    (cola = cola
      .then(async () => {
        const viejo = keyDe(actual)
        // 1) manda el nuevo, 2) solo si salió, borra el anterior -> sin hueco encima
        const nuevo = await sock.sendMessage(from, { text: t })
        actual = nuevo
        await sock.sendMessage(from, { delete: viejo }).catch(e => log.warn('[progreso]', errMsg(e)))
      })
      .catch(e => log.warn('[progreso]', errMsg(e))))

  const reloj = setInterval(() => pintar(texto()), CADA_MS)

  try {
    for (i = 0; i < pasos.length; i++) await pasos[i][1]()
    clearInterval(reloj)
    await pintar(`✅ Listo en ${seg()} s`, true)
  } catch (e) {
    clearInterval(reloj)
    await pintar(`❌ Falló a los ${seg()} s`, true)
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
