// .progreso: indicador de progreso editando un mensaje normal, con segundos reales. Solo owner.
import { log, errMsg } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'

const CUADROS = ['◐', '◓', '◑', '◒']
const CADA_MS = 2000

type Paso = [string, () => Promise<unknown>]

// true = estilo Meta IA (borra y reenvía, sin sombra gris) | false = edición clásica
const MODO_META = true

export async function conProgreso(sock: any, from: string, pasos: Paso[]) {
  const inicio = Date.now()
  const seg = () => Math.round((Date.now() - inicio) / 1000)
  let i = 0, cuadro = 0
  const texto = () => `${CUADROS[cuadro++ % 4]} _${pasos[i][0]}…_\nPaso ${i + 1}/${pasos.length} · ${seg()} s`

  let actual = await sock.sendMessage(from, { text: texto() })

  // Construye la key de edición/borrado reconociendo el mensaje como propio.
  const keyDe = (m: any) => ({
    remoteJid: from,
    fromMe: true,
    id: m.key.id,
    ...(m.key.participant ? { participant: m.key.participant } : {})
  })

  // Cola secuencial: nunca pisa el resultado final con una edición atrasada.
  let cola: Promise<unknown> = Promise.resolve()
  const pintar = (t: string, editando = true) =>
    (cola = cola
      .then(async () => {
        if (editando) {
          await sock.sendMessage(from, { text: t, edit: keyDe(actual) })
        } else {
          // Modo Meta: borra el anterior y manda uno nuevo limpio.
          const k = keyDe(actual)
          actual = await sock.sendMessage(from, { text: t })
          await sock.sendMessage(from, { delete: k }).catch(() => {})
        }
      })
      .catch(e => log.warn('[progreso]', errMsg(e))))

  const reloj = setInterval(() => pintar(texto(), !MODO_META), CADA_MS)

  try {
    for (i = 0; i < pasos.length; i++) await pasos[i][1]()
    clearInterval(reloj)
    await pintar(`✅ Listo en ${seg()} s`, !MODO_META)
  } catch (e) {
    clearInterval(reloj)
    await pintar(`❌ Falló a los ${seg()} s`, !MODO_META)
    throw e
  }
}

const esperar = (ms: number) => () => new Promise(r => setTimeout(r, ms))

export default {
  name: 'progreso', description: 'Prueba: indicador de progreso', owner: true,
  async run({ sock, from, reply }) {
    try {
      await conProgreso(sock, from, [
        ['Buscando', esperar(4000)],
        ['Descargando', esperar(6000)],
        ['Enviando', esperar(3000)]
      ])
    } catch (err) {
      await reply(`❌ ${errMsg(err)}`)
    }
  }
} satisfies Plugin
