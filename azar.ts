// Bromas al azar: preguntas, retos, predicciones y juegos de grupo. Ninguna toca la base de datos.
import { number } from '../../core/utils.js'
import {
  azar, barra, bloque, conGenero, elegir, enviarConEdicion, enviarConGif, enviarResultado, enviarTexto, generoDe, generoPareja,
  mezclar, mismaPersona, objetivoDe, participantesDelGrupo, personasDe, porcentaje, sinMenciones, tramo
} from './utilidades.js'
import type { Ctx, Plugin } from '../../core/types.js'

const BOLA8 = [
  'Sí, sin ninguna duda.', 'Todo apunta a que sí.', 'Es lo más probable.', 'Claro que sí.',
  'Ahora mismo no se puede saber.', 'Vuelve a preguntar más tarde.', 'Mejor no te lo digo ahora.',
  'No cuentes con ello.', 'Mi respuesta es no.', 'Las señales dicen que no.', 'Ni de broma.', 'Muy dudoso.'
]

const VERDADES = [
  '¿Cuál fue la última mentira que dijiste?', '¿Qué canción escuchas a escondidas?', '¿Cuál es tu peor hábito?',
  '¿Qué es lo más vergonzoso que te pasó en clase o en el trabajo?',
  '¿A quién del grupo le responderías más rápido?', '¿Qué app usas más y no lo admites?',
  '¿Cuál fue tu peor corte de pelo?', '¿Qué es lo más raro que has comido?', '¿Cuál es tu mayor miedo tonto?',
  '¿Qué regalo recibiste que nunca usaste?', '¿Qué serie viste a escondidas?',
  '¿A quién del grupo le prestarías tu celular sin miedo?', '¿Cuál fue tu mayor torpeza en público?'
]

const RETOS = [
  'Manda un audio cantando tu canción favorita.',
  'Cambia tu foto de perfil por la que elija el grupo durante una hora.',
  'Escribe un mensaje solo con emojis y que el grupo lo adivine.', 'Imita a un animal en un audio de 10 segundos.',
  'Manda una foto de lo que tienes más cerca ahora mismo.', 'Habla con rimas durante los próximos 5 mensajes.',
  'Cuenta un chiste (aunque sea malo) al grupo.', 'Escribe un poema corto para la última persona que escribió.',
  'Di tres cosas buenas de cada persona que escribió hoy.', 'Manda un sticker que describa tu día.',
  'Escribe tu nombre con los pies o la mano que no usas (y manda la foto).',
  'Haz un discurso de 20 segundos sobre tu comida favorita.'
]

const PIROPOS = [
  'Si fueras una canción, serías la que no puedo dejar de repetir.', 'Tienes más estilo que un domingo sin tareas.',
  'Eres el WiFi de mi vida: contigo todo carga mejor.',
  'Si la amabilidad fuera un deporte, tendrías medalla de oro.', 'Hasta el café se alegra cuando llegas.',
  'Contigo hasta los lunes tienen gracia.', 'Eres de esas personas que mejoran cualquier grupo.',
  'Tu sonrisa necesita permiso de la NASA: ilumina demasiado.', 'Eres el sticker favorito de mi chat.',
  'Si fueras videojuego, serías el que nunca quiero terminar.'
]

const CHISTES = [
  '¿Qué le dice un cero a un ocho? Bonito cinturón.',
  '¿Por qué los pájaros no usan Facebook? Porque ya tienen Twitter.',
  '¿Cuál es el animal más antiguo? La cebra, porque está en blanco y negro.',
  '¿Qué hace una abeja en el gimnasio? ¡Zum-ba!', '¿Cómo se despiden los químicos? Ácido un placer.',
  '¿Qué le dijo un techo a otro? Techo de menos.', '¿Qué le dice una iguana a su hermana gemela? Iguanita.',
  '¿Por qué el libro de matemáticas estaba triste? Porque tenía muchos problemas.',
  '¿Cuál es el colmo de un electricista? Que su esposa se llame Luz y sus hijos le sigan la corriente.',
  '¿Qué le dice un semáforo a otro? No me mires, me estoy cambiando.',
  '¿Qué hace un perro con un taladro? ¡Taladrando!',
  '¿Qué le dice un gusano a otro? Voy a dar una vuelta a la manzana.'
]

const CONSEJOS = [
  'Si tienes sueño, duerme. El grupo puede esperar.', 'Nunca confíes en un enchufe que no tiene luz.',
  'Antes de responder enojado, cuenta hasta tres y manda un sticker.',
  'Bebe agua, que las ideas también se deshidratan.',
  'Si el WiFi falla, reinicia. Si falla otra vez, culpa al vecino.', 'Hoy es buen día para no discutir con nadie.',
  'Come algo antes de tomar decisiones importantes.', 'Si dudas entre dos opciones, escoge la que tenga snacks.'
]

const ROASTS = [
  'tiene el WiFi más lento del grupo: contesta y ya es mañana.',
  'pone alarma para despertarse y la apaga con maestría ninja.', 'dice \'ya voy\' desde hace tres horas.',
  'tiene más pestañas abiertas que amigos reales.', 'se pierde hasta en su propia casa si le cambian un mueble.',
  'pide ayuda con el celular y lo tiene en la mano.', 'dice \'no tengo hambre\' y se come el plato de todos.',
  'dejó el chat en visto tantas veces que ya tiene récord.', 'cuenta chistes tan malos que hasta el bot se sonroja.',
  'siempre dice \'esta vez sí\' y nunca es así.', 'se ríe de sus propios chistes antes de terminarlos.',
  'tiene la batería al 1% y aun así abre redes sociales.'
]

const HALAGOS = [
  'es de las mejores personas del grupo.', 'siempre sabe cómo sacar una sonrisa.', 'tiene una energía que contagia.',
  'es de esas personas que nunca falla cuando se le necesita.', 'tiene un humor que alegra el chat.',
  'es más valios{o} de lo que cree.', 'se merece un aplauso por existir hoy.'
]

const SUFIJOS = [
  '{el|la|lx} Valiente', '{el|la|lx} Misterios{o}', '{el|la|lx} Sabi{o}', '{el|la|lx} Veloz', '{el|la|lx} Tranquil{o}',
  '{el|la|lx} Imparable', '{el|la|lx} Legendari{o}', '{el|la|lx} Brillante', '{el|la|lx} Curios{o}',
  '{el|la|lx} Inquebrantable', '{el|la|lx} Soñador{|a|x}', '{el|la|lx} Ninja', '{el|la|lx} Mag{o}', '{el|la|lx} Chef',
  '{el|la|lx} Astronauta'
]

const PREFIJOS = [
  '{Capitán|Capitana|Capitanx}', '{Doctor|Doctora|Doctorx}', '{Señor|Señora|Señorx}', '{Don|Doña|Doñx}', '{Sir|Lady|Sir}', '{Lord|Lady|Lord}', 'Maestr{o}', 'Super', 'Mega', 'Mini'
]

const CHISTOSOS = [
  'Chispitas', 'Galletita', 'Bombón', 'Pixel', 'Turbo', 'Mango', 'Nugget', 'Pelusa', 'Ñoño', 'Chocolatito',
  'Panqueque', 'Fideo'
]

const PROFESIONES = [
  'astronauta que olvidó el casco', 'chef de microondas profesional', 'domador{|a|x} de pulpos',
  'detective de calcetines perdidos', 'mag{o} que solo sabe hacer desaparecer el WiFi',
  'pilot{o} de carritos de supermercado', 'youtuber de siestas', 'inventor{|a|x} de excusas', 'capit{án|ana|anx} de barco de papel',
  'ingenier{o} de memes', 'científic{o} loc{o} con licencia', 'DJ de ollas y sartenes', 'entrenador{|a|x} de gatos (sin éxito)',
  'bibliotecari{o} de chismes', 'guardi{án|ana|anx} oficial de las llaves perdidas'
]

const PODERES = [
  'Teletransportarse, pero solo a la cocina.', 'Hablar con los gatos (y que le respondan mal).',
  'Pausar el tiempo mientras duerme.', 'Volverse invisible cuando suena el despertador.',
  'Siempre encontrar el control remoto.', 'Leer la mente, pero solo cuando piensan en comida.',
  'Volar a un metro del suelo.', 'Hacer aparecer WiFi donde no hay.', 'Convertir cualquier cosa en pizza.',
  'Cargar el celular con la mirada.', 'Hacer que el semáforo siempre esté en verde.', 'Entender a los bebés.'
]

const DESTINOS = [
  'Dentro de un año será dueñ{o} de una tienda de galletas.', 'Este mes encontrará dinero olvidado en un bolsillo.',
  'Pronto vivirá una aventura con final inesperado.', 'Se hará famos{o} por un meme del que no sabe nada.',
  'Un día se despertará y todo irá bien (se nota que será un lunes).',
  'Viajará a un lugar que siempre quiso conocer.', 'Muy pronto recibirá una noticia que l{o|a|e} hará sonreír.',
  'Encontrará su canción favorita en la radio, justo a tiempo.'
]

const CUANDOS = [
  'mañana mismo', 'dentro de 3 días', 'la próxima semana', 'en un mes', 'en 6 meses', 'el año que viene',
  'cuando las vacas vuelen', 'nunca jamás', 'en 10 minutos', 'cuando el WiFi funcione bien',
  'cuando menos lo esperes', 'después de la siesta'
]

const MEDALLAS = [
  '🥇', '🥈', '🥉', '4️⃣', '5️⃣'
]

const ANIMALES = [
  { n: 'gato', d: 'independiente y con siete vidas de siesta.' },
  { n: 'perro', d: 'leal y siempre feliz de ver a todos.' },
  { n: 'búho', d: 'despierto a las 3 a. m. y con mucha sabiduría.' },
  { n: 'capibara', d: 'tranquilo, amigo de todos y sin estrés.' },
  { n: 'zorro', d: 'astuto y con mucha chispa.' },
  { n: 'panda', d: 'tierno y dormilón, con hambre constante.' },
  { n: 'delfín', d: 'simpático, listo y siempre sonriendo.' },
  { n: 'lobo', d: 'líder, protector y muy leal a su manada.' },
  { n: 'pingüino', d: 'elegante aunque camine raro.' },
  { n: 'mapache', d: 'curioso, ágil y fan de los tesoros ajenos.' },
  { n: 'tortuga', d: 'paciente: llega a todos lados, pero con calma.' },
  { n: 'león', d: 'con carisma de sobra y melena propia.' }
]

const SIN_LISTA = '❌ No se pudo leer la lista del grupo.'

const miembros = (ctx: Ctx) => participantesDelGrupo(ctx.sock, ctx.from).catch(() => [] as string[])

const comando = (names: string[], usage: string, description: string, run: Plugin['run'], extra: Partial<Plugin> = {}): Plugin => ({
  name: names[0],
  aliases: names.slice(1),
  usage,
  description,
  ...extra,
  run
})

export default [
  comando(['quien', 'quién', 'quienes', 'quiensera'], '<frase>', 'Elige a una persona del grupo al azar para tu pregunta.', async ctx => {
    const frase = sinMenciones(ctx.text).slice(0, 80)
    if (!frase) return ctx.reply({ text: bloque('¿QUIÉN?', '🎲', 'Escribe una frase para saber quién del grupo es.', `Usa *${ctx.usedPrefix}quien es el más dormilón*.`) })
    const lista = await miembros(ctx)
    if (!lista.length) return ctx.reply(SIN_LISTA)
    const elegido = elegir(lista)
    return enviarTexto(ctx, bloque('¿QUIÉN?', '🎲', `*${frase}*\n\nLa persona elegida es @${number(elegido)}`), [elegido])
  }, { group: true }),

  comando(['parejas', 'parejadelgrupo', 'matchgrupo'], '', 'Junta a dos personas del grupo al azar y mide su compatibilidad.', async ctx => {
    const lista = await miembros(ctx)
    if (lista.length < 2) return ctx.reply('❌ Hacen falta al menos dos personas en el grupo.')
    const pareja = mezclar(lista).slice(0, 2)
    const pct = porcentaje()
    const frases = ['Mejor que cada un{o|a|x} siga con su vida.', 'Podrían ser buen{o} conocid{o}.', 'Hay química, ¡quién sabe!', 'El grupo ya está organizando la fiesta.']
    const t = await generoPareja(ctx.sock, pareja[0], pareja[1])
    const texto = bloque('PAREJA DEL GRUPO', '💞', `@${number(pareja[0])} 💞 @${number(pareja[1])}\n\n${barra(pct)}\n\n${conGenero(tramo(pct, frases), t)}`)
    return enviarResultado(ctx, 'parejas', { inicio: '*Buscando una pareja al azar...*', mentions: pareja, texto })
  }, { group: true }),

  comando(['bola8', '8ball', 'bolamagica'], '<pregunta>', 'Hazle una pregunta a la bola mágica.', ctx => {
    const pregunta = ctx.text.slice(0, 120)
    if (!pregunta) return ctx.reply({ text: bloque('BOLA MÁGICA', '🎱', 'Hazle una pregunta a la bola.', `Usa *${ctx.usedPrefix}bola8 ¿Aprobaré el examen?*`) })
    return enviarTexto(ctx, bloque('BOLA MÁGICA', '🎱', `*${pregunta}*\n\n${elegir(BOLA8)}`))
  }),

  comando(['cuando', 'cuándo', 'cuandosera'], '<pregunta>', 'Predice cuándo va a pasar algo.', ctx => {
    const pregunta = ctx.text.slice(0, 100)
    if (!pregunta) return ctx.reply({ text: bloque('¿CUÁNDO?', '📅', 'Dime qué quieres saber.', `Usa *${ctx.usedPrefix}cuando me sale la lotería*.`) })
    return enviarTexto(ctx, bloque('¿CUÁNDO?', '📅', `*${pregunta}*\n\nPasará ${elegir(CUANDOS)}.`))
  }),

  comando(['porcentaje', 'probabilidad', 'porc'], '<frase>', 'Calcula qué tan probable es algo.', ctx => {
    const frase = ctx.text.slice(0, 100)
    if (!frase) return ctx.reply({ text: bloque('PROBABILIDAD', '📊', 'Escribe qué quieres calcular.', `Usa *${ctx.usedPrefix}porcentaje que mañana llueva*.`) })
    return enviarTexto(ctx, bloque('PROBABILIDAD', '📊', `*${frase}*\n\n${barra(porcentaje())}`))
  }),

  comando(['elegir', 'decidir', 'escoger'], 'opción1, opción2, opción3', 'Elige una opción entre las que escribas.', ctx => {
    const partes = ctx.text.split(/,|\s+o\s+|\|/i).map(s => s.trim()).filter(Boolean).slice(0, 15)
    if (partes.length < 2) return ctx.reply({ text: bloque('DECISIÓN', '🧭', 'Escribe al menos dos opciones separadas por comas.', `Usa *${ctx.usedPrefix}elegir pizza, tacos, sushi*.`) })
    return enviarTexto(ctx, bloque('DECISIÓN', '🧭', `Entre ${partes.length} opciones, elijo:\n\n✅ *${elegir(partes)}*`))
  }),

  comando(['caraocruz', 'flip', 'cara'], '', 'Lanza una moneda: cara o cruz.', ctx => {
    const sale = azar(2) ? '🪙 *CARA*' : '🪙 *CRUZ*'
    return enviarConEdicion(ctx, { inicio: '*Lanzando la moneda...*', texto: bloque('MONEDA', '🪙', `Cayó: ${sale}`), espera: 1200, etiqueta: 'caraocruz' })
  }),

  comando(['verdad', 'truth'], '[@mencion]', 'Una pregunta para jugar a verdad o reto.', ctx => {
    const quien = objetivoDe(ctx.msg, ctx.sender)
    return enviarConGif(ctx, 'verdad', { texto: bloque('VERDAD', '🕵️', `Para @${number(quien)}:\n\n${elegir(VERDADES)}`), mentions: [quien] })
  }),

  comando(['reto', 'dare'], '[@mencion]', 'Un reto divertido para jugar a verdad o reto.', ctx => {
    const quien = objetivoDe(ctx.msg, ctx.sender)
    return enviarTexto(ctx, bloque('RETO', '🎯', `Para @${number(quien)}:\n\n${elegir(RETOS)}`), [quien])
  }),

  comando(['piropo', 'piropos'], '[@mencion]', 'Un piropo sano para alguien del grupo.', ctx => {
    const quien = personasDe(ctx.msg)[0]
    const encabezado = quien ? `Para @${number(quien)}:\n\n` : ''
    return enviarConGif(ctx, 'piropo', { texto: bloque('PIROPO', '🌹', `${encabezado}${elegir(PIROPOS)}`), mentions: quien ? [quien] : [] })
  }),

  comando(['chiste', 'joke'], '', 'Cuenta un chiste (casi siempre malo).', ctx =>
    enviarConGif(ctx, 'chiste', { texto: bloque('CHISTE', '😂', elegir(CHISTES)) })),

  comando(['consejo', 'sabiduria', 'sabiduría'], '', 'Un consejo de vida muy dudoso.', ctx =>
    enviarTexto(ctx, bloque('CONSEJO', '📜', elegir(CONSEJOS)))),

  comando(['roast', 'quemar', 'tirarindirecta'], '@mencion', 'Una broma ligera y sin mala intención para tu amigx.', ctx => {
    const quien = objetivoDe(ctx.msg, ctx.sender)
    return enviarConGif(ctx, 'roast', { texto: bloque('ROAST SUAVE', '🔥', `@${number(quien)} ${elegir(ROASTS)}`), mentions: [quien] })
  }),

  comando(['halago'], '@mencion', 'Un halago sincero para tu amigx.', async ctx => {
    const quien = objetivoDe(ctx.msg, ctx.sender)
    const t = await generoDe(ctx.sock, quien)
    return enviarConGif(ctx, 'halago', { texto: bloque('HALAGO', '💖', `@${number(quien)} ${conGenero(elegir(HALAGOS), t)}`), mentions: [quien] })
  }),

  comando(['apodo', 'mote'], '@mencion', 'Le inventa un apodo gracioso a tu amigx.', async ctx => {
    const quien = objetivoDe(ctx.msg, ctx.sender)
    const t = await generoDe(ctx.sock, quien)
    const apodo = conGenero(azar(2) ? `${elegir(PREFIJOS)} ${elegir(CHISTOSOS)}` : `${elegir(CHISTOSOS)} ${elegir(SUFIJOS)}`, t)
    return enviarTexto(ctx, bloque('APODO', '🏷️', conGenero(`A partir de hoy, @${number(quien)} será conocid{o} como:\n\n*${apodo}*`, t)), [quien])
  }),

  comando(['profesion', 'profesión', 'trabajofuturo'], '@mencion', 'Descubre la profesión secreta de tu amigx.', async ctx => {
    const quien = objetivoDe(ctx.msg, ctx.sender)
    const t = await generoDe(ctx.sock, quien)
    return enviarTexto(ctx, bloque('PROFESIÓN SECRETA', '💼', `@${number(quien)} trabaja de *${conGenero(elegir(PROFESIONES), t)}*.`), [quien])
  }),

  comando(['animalespiritual', 'espiritu', 'espíritu', 'animal'], '@usuario', 'Descubre qué animal espiritual es tu amigx.', ctx => {
    const quien = objetivoDe(ctx.msg, ctx.sender)
    const a = elegir(ANIMALES)
    return enviarTexto(ctx, bloque('ANIMAL ESPIRITUAL', '🔮', `El animal espiritual de @${number(quien)} es el *${a.n}*: ${a.d}`), [quien])
  }),

  comando(['superpoder', 'poder'], '@mencion', 'Le da un superpoder inútil a tu amigx.', ctx => {
    const quien = objetivoDe(ctx.msg, ctx.sender)
    return enviarTexto(ctx, bloque('SUPERPODER', '⚡', `El superpoder de @${number(quien)} es:\n\n${elegir(PODERES)}`), [quien])
  }),

  comando(['destino', 'futuro'], '@mencion', 'Predice el futuro de tu amigx.', async ctx => {
    const quien = objetivoDe(ctx.msg, ctx.sender)
    const t = await generoDe(ctx.sock, quien)
    return enviarTexto(ctx, bloque('DESTINO', '🔮', `Para @${number(quien)}:\n\n${conGenero(elegir(DESTINOS), t)}`), [quien])
  }),

  comando(['vs', 'duelo', 'versus'], '@mencion @mencion', 'Enfrenta a dos personas y decide quién gana.', async ctx => {
    const personas = personasDe(ctx.msg)
    if (personas.length === 1) personas.unshift(ctx.sender)
    const par = personas.slice(0, 2)
    if (par.length < 2 || (await mismaPersona(ctx.sock, par[0], par[1]))) {
      return ctx.reply({ text: bloque('DUELO', '⚔️', 'Etiqueta a dos personas para enfrentarlas.', `Usa *${ctx.usedPrefix}vs @usuario @usuario*.`) })
    }
    const a = Math.round(Math.random() * 1000) / 10
    const b = Math.round((100 - a) * 10) / 10
    const ganador = a >= b ? par[0] : par[1]
    const texto = bloque('DUELO', '⚔️', `@${number(par[0])} *${a}%*  🆚  *${b}%* @${number(par[1])}\n\n🏆 Gana @${number(ganador)}`)
    return enviarResultado(ctx, 'vs', { inicio: '*Preparando el duelo...*', mentions: par, texto })
  }),

  comando(['podio', 'top3'], '<título>', 'Arma un podio de 3 personas al azar con tu título.', async ctx => {
    const titulo = sinMenciones(ctx.text).slice(0, 60)
    if (!titulo) return ctx.reply({ text: bloque('PODIO', '🏅', 'Indica el título del podio.', `Usa *${ctx.usedPrefix}podio Los más dormilones*.`) })
    const lista = await miembros(ctx)
    if (!lista.length) return ctx.reply(SIN_LISTA)
    const elegidos = mezclar(lista).slice(0, 3)
    const filas = elegidos.map((id, i) => `${MEDALLAS[i]} @${number(id)}`).join('\n')
    return enviarTexto(ctx, bloque(`PODIO • ${titulo.toUpperCase()}`, '🏅', filas), elegidos)
  }, { group: true })
] satisfies Plugin[]
