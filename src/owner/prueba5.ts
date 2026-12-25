import { downloadMediaMessage } from '../../core/baileys.js'
import type { Plugin } from '../../core/types.js'
import { enviarRespuestaRica } from './codigo.js'

const TABLA = String.raw`| Nombre | Código |
| --- | --- |
| Subrayar | ++Hola++ |
| Negrita y amarillo | **==Hola==** |
| Tamaños | $\tiny{\text{Hola}}$ $\small{\text{Hola}}$ $\large{\text{Hola}}$ $\Huge{\text{Hola}}$ |
| Fracción con texto | $\frac{\text{Ho}}{\text{la}}$ |
| Citado | > 𝗛𝗼𝗹𝗮 |
| Tabla | \| Hola \| Bro \| |
| Hola² | $\text{Hola}^{2}$ |
| Letras pequeñas | $\tiny{\text{Hola}}$ $\small{\text{Hola}}$ |
| Citado doble | >> Hola |
| Llave arriba | $\overbrace{\text{Hola}}^{\text{Bro}}$ |
| Llave abajo | $\underbrace{\text{Hola}}_{\text{Bro}}$ |
| Multiplicación | $$D \times U \times V \times A$$ |
| División en casita | $$\begin{array}{r} 25 \\ 4 \overline{)100} \end{array}$$ |
| Fracciones | $$\frac{1}{2} \quad \dfrac{3}{4} \quad \tfrac{5}{6}$$ |
| Fracción loca | $$\frac{\text{DUVA}}{\sqrt{100}} = \text{bro}$$ |
| Sumatoria e integral | $$\sum_{i=1}^{10} i = 55 \quad \int_0^1 x^2 \, dx = \frac{1}{3}$$ |
| Matriz | $$\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}$$ |
| Letras de mate | $$\mathbb{R} \quad \mathcal{DUVA}$$ |
| Tabla de multiplicación | \| × \| 1 \| 2 \| 3 \| |`

const prueba5 = {
  name: 'prueba5',
  description: 'Probar una lista de formatos por partes',
  owner: true,
  async run({ sock, msg, from, body, usedPrefix, command, reply }) {
    // Toma el texto del mensaje (o .txt) al que respondes; si no, lo escrito tras el comando
    const citado: any = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
    const doc = citado?.documentMessage ?? citado?.documentWithCaptionMessage?.message?.documentMessage
    let texto = ''

    if (doc) {
      const buffer = await downloadMediaMessage({ key: msg.key, message: { documentMessage: doc } } as any, 'buffer', {})
      texto = (buffer as Buffer).toString('utf8')
    } else {
      texto = citado?.conversation || citado?.extendedTextMessage?.text ||
        body.slice(usedPrefix.length + command.length).trim()
    }

    if (texto.toLowerCase() === 'tabla') texto = TABLA

    if (!texto) return reply(`Responde a tu lista (texto o .txt) con *${usedPrefix}prueba5*`)

    // Un mensaje por cada sección "=== NOMBRE ==="
    const partes = texto.replace(/\r/g, '').split(/^(?==== )/m).map(s => s.trim()).filter(Boolean)

    for (const [i, parte] of partes.entries()) {
      const ok = await enviarRespuestaRica(sock, from, [{ messageType: 2, messageText: parte }])
      if (!ok) await reply(`❌ Falló la parte ${i + 1}: ${parte.split('\n')[0]}`)
      await new Promise(r => setTimeout(r, 1500))
    }
  }
} satisfies Plugin

export default prueba5
