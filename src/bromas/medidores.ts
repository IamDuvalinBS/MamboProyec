// Medidores ("¿qué tan X es tu amigx?") y medidores de pareja ("¿qué tan Y son ustedes dos?").
// Para agregar uno nuevo basta una línea más en MEDIDORES o PAREJAS: el comando y el menú se crean solos.
import { number } from '../../core/utils.js'
import { barra, conGenero, enviarResultado, generoDe, generoPareja, mismaPersona, objetivoDe, personasDe, porcentaje, tramo } from './utilidades.js'
import type { Plugin } from '../../core/types.js'

interface Medidor { names: string[]; emoji: string; titulo: string; adj: string; description: string; frases: string[] }
interface Pareja { names: string[]; emoji: string; titulo: string; union: string; description: string; frases: string[] }

const MEDIDORES: Medidor[] = [
  {
    names: ['uwu', 'onichan'], emoji: '🥺', titulo: 'NIVEL DE ONICHAN', adj: 'onichan',
    description: 'Calcular el nivel de onichan de un usuario.',
    frases: ['Ni sabe qué es un uwu.', 'Se le escapa un uwu de vez en cuando.', 'Ya habla en diminutivos y ni cuenta se da.', 'Ya todo lo que escribe termina en uwu.']
  },
  {
    names: ['furro', 'furry'], emoji: '🐺', titulo: 'FURRÓMETRO', adj: 'furr{o}',
    description: 'Descubre qué tan furro es tu amigx.',
    frases: ['Ni una colita a la vista.', 'Medio se le queda viendo a los peluches grandes.', 'Ya anda viendo trajes de animales con demasiado interés.', 'Ya tiene hasta su especie favorita, no hay vuelta atrás.']
  },
  {
    names: ['tomboy'], emoji: '🛹', titulo: 'TOMBOY-METER', adj: 'tomboy',
    description: 'Descubre qué tan tomboy es tu amigx.',
    frases: ['Casi nada, va por otro estilo.', 'Ya se le nota un toquecito deportivo.', 'Gorra, tenis y pura actitud.', 'Tomboy de diploma y todo.']
  },
  {
    names: ['femboyx', 'femboy'], emoji: '🎀', titulo: 'FEMBOY-METER', adj: 'femboy',
    description: 'Descubre qué tan femboy es tu amigx.',
    frases: ['Casi nada, va por otro rollo.', 'Ya trae un toque bien suave.', 'Ya se le nota el estilo y la actitud.', 'Nivel máximo, hasta marca tendencia en el grupo.']
  },
  {
    names: ['migajero'], emoji: '🍞', titulo: 'MIGAJÓMETRO', adj: 'migajer{o}',
    description: 'Descubre qué tan migajero es tu amigx.',
    frases: ['Trae la dignidad intacta.', 'Se conforma con poquita atención y ya.', 'Vive de los buenos días que le mandan.', 'Le dejan un visto y lo celebra como si nada.']
  },
  {
    names: ['fiel'], emoji: '🐕', titulo: 'FIDELIDÓMETRO', adj: 'fiel',
    description: 'Descubre qué tan fiel es tu amigx.',
    frases: ['Ni el WiFi le confiaría.', 'Es fiel, pero nomás cuando le conviene.', 'Bastante leal, se le puede confiar.', 'Fiel como perrito: no se va ni con hambre.']
  },
  {
    names: ['infiel'], emoji: '🦊', titulo: 'INFIDELÓMETRO', adj: 'infiel',
    description: 'Descubre qué tan infiel es tu amigx.',
    frases: ['Cero sospechas, {un|una|unx} sant{o}.', 'Nomás le echa un ojito al celular ajeno.', 'Ya andan rumores en el grupo, ojo.', 'Dicen los chismes que ya ni se le puede voltear a ver.']
  },
  {
    names: ['cachudo'], emoji: '🦌', titulo: 'CACHUDÓMETRO', adj: 'cachud{o}',
    description: 'Descubre qué tan cachudo es tu amigx.',
    frases: ['Sin cuernos a la vista.', 'Ya le salió un bultito sospechoso en la frente.', 'Ya le crecieron, pero se hace como que no pasa nada.', 'Con esa cornamenta ya puede jalar el trineo de Santa.']
  },
  {
    names: ['toxicidad', 'toxico'], emoji: '☣️', titulo: 'TOXICÓMETRO', adj: 'tóxic{o}',
    description: 'Descubre qué tan tóxico es tu amigx.',
    frases: ['Gente sana y tranquila.', 'Se pone intenso de vez en cuando.', 'Mejor no discutas con esa persona en el chat.', 'Es radiactiv{o}: el grupo necesita vacaciones.']
  },
  {
    names: ['otaku'], emoji: '🍥', titulo: 'OTAKÓMETRO', adj: 'otaku',
    description: 'Descubre qué tan otaku es tu amigx.',
    frases: ['Ni se sabe los openings.', 'Ya vio algunos animes famosos.', 'Ya se sabe de memoria quién es el mejor personaje y lo defiende.', 'Ya tiene figuras en el librero y nadie las puede tocar.']
  },
  {
    names: ['idiota'], emoji: '🤪', titulo: 'IDIOTÓMETRO', adj: 'idiota',
    description: 'Descubre qué tan idiota es tu amigx.',
    frases: ['Hoy sí trae el cerebro prendido.', 'Se le olvida lo básico a veces.', 'Ya van varias ideas bien raras por hoy.', 'Trae el cerebro en modo avión desde ayer.']
  },
  {
    names: ['emo'], emoji: '🖤', titulo: 'EMÓMETRO', adj: 'emo',
    description: 'Descubre qué tan emo es tu amigx.',
    frases: ['Puros colores y buena vibra.', 'Escucha alguna rola triste de vez en cuando.', 'Fleco, delineador y playlist triste.', 'Ya hasta escribe poemas bajo la lluvia.']
  },
  {
    names: ['therian'], emoji: '🐾', titulo: 'THERIÁN-METER', adj: 'therian',
    description: 'Descubre qué tan therian es tu amigx.',
    frases: ['Cero señales de animal.', 'Tiene un poquito de instinto salvaje, nada más.', 'Ya se oyen unos gruñidos en el chat.', 'Ya casi ni se le entiende cuando ladra.']
  },
  {
    names: ['simp'], emoji: '💘', titulo: 'SIMPÓMETRO', adj: 'simp',
    description: 'Descubre qué tan simp es tu amigx.',
    frases: ['Trae el corazón de hielo.', 'Se le escapa algún emoji tierno.', 'Ya anda haciendo playlists dedicadas.', 'Le regalaría hasta su última moneda a su crush.']
  },
  {
    names: ['gamer'], emoji: '🎮', titulo: 'GAMER-METER', adj: 'gamer',
    description: 'Descubre qué tan gamer es tu amigx.',
    frases: ['Nomás juega el buscaminas.', 'Un par de partidas los fines de semana.', 'Ya tiene setup y teclado con luces.', 'Duerme abrazando el control.']
  },
  {
    names: ['pro'], emoji: '🏆', titulo: 'NIVEL PRO', adj: 'pro',
    description: 'Descubre qué tan pro es tu amigx.',
    frases: ['Apenas va leyendo el tutorial.', 'Se defiende, no hace el ridículo.', 'Se nota que sabe lo que hace.', 'Pro total: los demás nomás miran y aprenden.']
  },
  {
    names: ['noob'], emoji: '🐣', titulo: 'NOOBÓMETRO', adj: 'noob',
    description: 'Descubre qué tan noob es tu amigx.',
    frases: ['Sabe más que el que hizo el juego.', 'Se equivoca de vez en cuando.', 'Ya perdió contra un bot.', 'Se cayó solo del mapa en el primer minuto.']
  },
  {
    names: ['rizz'], emoji: '😎', titulo: 'RIZZÓMETRO', adj: 'rizz',
    description: 'Descubre qué tanto rizz tiene tu amigx.',
    frases: ['Hasta los bots lo dejan en visto.', 'Tiene su encanto, pero poquito.', 'Sabe sacarle una sonrisa a cualquiera.', 'Rizz infinito: hasta el cajero le sonríe.']
  },
  {
    names: ['aura'], emoji: '✨', titulo: 'AURÓMETRO', adj: 'aura',
    description: 'Descubre cuánta aura tiene tu amigx.',
    frases: ['Aura en negativo, necesita recargarse.', 'Aura normalita, nada del otro mundo.', 'Se nota que tiene presencia.', 'Aura legendaria: entra y todos se callan.']
  },
  {
    names: ['carisma'], emoji: '🌟', titulo: 'CARISMÓMETRO', adj: 'carismátic{o}',
    description: 'Descubre qué tan carismático es tu amigx.',
    frases: ['Todavía le faltan puntos de carisma.', 'Le cae bien a quien lo conoce.', 'Ya tiene a medio grupo de su lado.', 'Con una sonrisa convence hasta al cajero automático.']
  },
  {
    names: ['iq', 'coeficiente'], emoji: '🧠', titulo: 'COEFICIENTE', adj: 'inteligente',
    description: 'Descubre qué tan inteligente es tu amigx.',
    frases: ['Hoy el cerebro anda en pausa.', 'Cumple y ya, sin fuegos artificiales.', 'Mente afilada, razona bien.', 'Geni{o} total, hasta Einstein le pediría consejo.']
  },
  {
    names: ['suerte'], emoji: '🍀', titulo: 'SUERTÓMETRO', adj: 'suertud{o}',
    description: 'Descubre qué tanta suerte tiene tu amigx.',
    frases: ['Hoy mejor ni salgas de tu casa.', 'La suerte justa para sobrevivir.', 'Hoy sí le sonríe la fortuna.', 'Hoy se saca la lotería sin comprar boleto.']
  },
  {
    names: ['ligon', 'conquistador'], emoji: '💌', titulo: 'LIGÓMETRO', adj: 'lig{ón|ona|onx}',
    description: 'Descubre qué tan ligón es tu amigx.',
    frases: ['Ni un piropo le sale bien.', 'Tira un piropo y a veces funciona.', 'Sabe cuándo y cómo hablar.', 'Con una mirada ya ganó la plática.']
  },
  {
    names: ['celoso', 'celos'], emoji: '👀', titulo: 'CELÓMETRO', adj: 'celoso',
    description: 'Descubre qué tan celoso es tu amigx.',
    frases: ['Confía hasta en los desconocidos.', 'Se pone serio si tardan en contestar.', 'Revisa los likes con mucha atención.', 'Hasta de su propia sombra se pone celoso.']
  },
  {
    names: ['chismoso'], emoji: '🗣️', titulo: 'CHISMÓMETRO', adj: 'chismos{o}',
    description: 'Descubre qué tan chismoso es tu amigx.',
    frases: ['Ni se entera de lo que pasa.', 'Se entera de lo importante.', 'Siempre trae la primicia del grupo.', 'Tiene más fuentes que un noticiero.']
  },
  {
    names: ['mentiroso'], emoji: '🤥', titulo: 'MENTIRÓMETRO', adj: 'mentiros{o}',
    description: 'Descubre qué tan mentiroso es tu amigx.',
    frases: ['Dice la verdad aunque duela.', 'Le exagera un poquito a las historias.', 'Cuesta creerle lo que cuenta.', 'Su nariz ya cruzó la puerta.']
  },
  {
    names: ['dormilon', 'dormilón'], emoji: '😴', titulo: 'DORMILÓMETRO', adj: 'dormil{ón|ona|onx}',
    description: 'Descubre qué tan dormilón es tu amigx.',
    frases: ['Duerme lo justo, madrug{ador|adora|adorx}.', 'Se echa su siesta y ya.', 'La cama es su mejor amiga.', 'Se duerme hasta parado en la fila.']
  },
  {
    names: ['flojo', 'vago'], emoji: '🦥', titulo: 'FLOJÓMETRO', adj: 'floj{o}',
    description: 'Descubre qué tan flojo es tu amigx.',
    frases: ['Una máquina de productividad.', 'Se mueve cuando hace falta.', 'Todo lo deja para mañana, siempre.', 'Hasta parpadear le da flojera.']
  },
  {
    names: ['payaso'], emoji: '🤡', titulo: 'PAYASÓMETRO', adj: 'payas{o}',
    description: 'Descubre qué tan payaso es tu amigx.',
    frases: ['Una persona muy seria.', 'Hace reír de vez en cuando.', 'Siempre trae un chiste o una payasada lista.', 'Ya hasta trae nariz roja y zapatos enormes.']
  },
  {
    names: ['genio'], emoji: '💡', titulo: 'GENIÓMETRO', adj: 'genio',
    description: 'Descubre qué tan genio es tu amigx.',
    frases: ['Hoy no le llegan las ideas.', 'Tiene sus momentos de lucidez.', 'Ideas buenas y bien creativas.', 'Cada idea suya vale oro.']
  },
  {
    names: ['troll'], emoji: '🧌', titulo: 'TROLLÓMETRO', adj: 'troll',
    description: 'Descubre qué tan troll es tu amigx.',
    frases: ['Muy sincer{o} y direct{o}.', 'De vez en cuando suelta una broma pesada.', 'Siempre te arma una trampa.', '{El|La|Lx} mejor troll del grupo, nadie se salva.']
  },
  {
    names: ['miedoso', 'cobarde'], emoji: '😱', titulo: 'MIEDÓMETRO', adj: 'miedos{o}',
    description: 'Descubre qué tan miedoso es tu amigx.',
    frases: ['Ni un fantasma lo espanta.', 'Se asusta con las películas.', 'Duerme con la luz prendida.', 'Se espanta hasta de su propio reflejo.']
  },
  {
    names: ['valiente'], emoji: '🦁', titulo: 'VALENTÓMETRO', adj: 'valiente',
    description: 'Descubre qué tan valiente es tu amigx.',
    frases: ['Se esconde hasta de una mosca.', 'Es valiente, pero con cuidado.', 'Se avienta a casi todo.', 'Le haría frente a un dragón.']
  },
  {
    names: ['comelon', 'comelón'], emoji: '🍔', titulo: 'COMELÓMETRO', adj: 'comel{ón|ona|onx}',
    description: 'Descubre qué tan comelón es tu amigx.',
    frases: ['Con una galleta ya se llena.', 'Come normal, ni mucho ni poco.', 'Siempre pide postre.', 'Si hay buffet, el dueño llora.']
  },
  {
    names: ['grunon', 'gruñon'], emoji: '😤', titulo: 'GRUÑÓMETRO', adj: 'gruñ{ón|ona|onx}',
    description: 'Descubre qué tan gruñón es tu amigx.',
    frases: ['Siempre de buen humor.', 'Gruñe nomás en las mañanas.', 'Se queja de casi todo.', 'Hasta el café se enoja cuando lo ve llegar.']
  },
  {
    names: ['loco', 'locura'], emoji: '🌀', titulo: 'LOCÓMETRO', adj: 'loc{o}',
    description: 'Descubre qué tan loco es tu amigx.',
    frases: ['Muy tranquil{o}.', 'Un poquito de locura sana.', 'Hace cosas que nadie entiende.', 'Su cerebro funciona con el WiFi del vecino.']
  },
  {
    names: ['fantasma', 'ghost'], emoji: '👻', titulo: 'FANTASMÓMETRO', adj: 'fantasma',
    description: 'Descubre qué tan fantasma es tu amigx.',
    frases: ['Contesta al instante, siempre.', 'Contesta cuando puede.', 'Desaparece y regresa a los tres días.', 'Lo vieron por última vez en 2019.']
  },
  {
    names: ['sapo', 'soplon', 'soplón'], emoji: '🐸', titulo: 'SAPÓMETRO', adj: 'sap{o}',
    description: 'Descubre qué tan sapo es tu amigx.',
    frases: ['Guarda todos los secretos.', 'Cuenta algo, pero casi nada.', 'Se le escapan los secretos.', 'Cuenta lo que pasa antes de que pase.']
  },
  {
    names: ['amargado'], emoji: '🍋', titulo: 'AMARGÓMETRO', adj: 'amargad{o}',
    description: 'Descubre qué tan amargado es tu amigx.',
    frases: ['Dulce como el azúcar.', 'Un poquito de limón, nada más.', 'Todo le parece mal.', 'Ni el helado le levanta el ánimo.']
  },
  {
    names: ['guapo', 'guapura'], emoji: '💎', titulo: 'GUAPÓMETRO', adj: 'guap{o}',
    description: 'Descubre qué tan guapo es tu amigx.',
    frases: ['Su belleza está en la personalidad.', 'Se ve bien con buena luz.', 'Se ve increíble, se le nota la actitud.', 'Con ese estilo se paran los relojes.']
  },
  {
    names: ['romantico', 'romántico'], emoji: '🌹', titulo: 'ROMANTICÓMETRO', adj: 'romántic{o}',
    description: 'Descubre qué tan romántico es tu amigx.',
    frases: ['Su detalle es mandar un meme.', 'Algún detalle de vez en cuando.', 'Cartas, flores y buena música.', 'Escribe poemas hasta en la lista del súper.']
  },
  {
    names: ['tacano', 'tacaño'], emoji: '🪙', titulo: 'TACAÑÓMETRO', adj: 'tacañ{o}',
    description: 'Descubre qué tan tacaño es tu amigx.',
    frases: ['Generos{o} hasta con lo que no tiene.', 'Invita, pero cuenta las monedas.', 'Se hace el desentendido a la hora de pagar.', 'Guarda hasta las migajas del bolsillo.']
  },
  {
    names: ['intenso'], emoji: '🔥', titulo: 'INTENSÓMETRO', adj: 'intenso',
    description: 'Descubre qué tan intenso es tu amigx.',
    frases: ['Relajad{o} y fluyendo.', 'Un poquito intenso con algunos temas.', 'Manda audios de cinco minutos.', 'Ya escribió tres mensajes antes de que le contestes.']
  },
  {
    names: ['tardon', 'tardón', 'impuntual'], emoji: '⏰', titulo: 'TARDÓMETRO', adj: 'tard{ón|ona|onx}',
    description: 'Descubre qué tan tardón es tu amigx.',
    frases: ['Llega antes que los organizadores.', 'Llega justo a tiempo.', 'Siempre dice \'ya voy\' y ni ha salido de su casa.', 'Todavía va llegando a la fiesta de ayer.']
  },
  {
    names: ['fiestero'], emoji: '🪩', titulo: 'FIESTERÓMETRO', adj: 'fiester{o}',
    description: 'Descubre qué tan fiestero es tu amigx.',
    frases: ['Se queda en su casa con su cobija.', 'Sale de vez en cuando.', 'Aparece en cada reunión.', 'Se invita solito a todas las fiestas, hasta a las ajenas.']
  },
  {
    names: ['bromista'], emoji: '🃏', titulo: 'BROMISTÓMETRO', adj: 'bromista',
    description: 'Descubre qué tan bromista es tu amigx.',
    frases: ['Todo en serio, siempre.', 'Suelta un chiste de vez en cuando.', 'Tiene una broma para cada ocasión.', 'Hay que desconfiar de cada sonrisa suya.']
  },
  {
    names: ['nerd', 'geek'], emoji: '🤓', titulo: 'NERDÓMETRO', adj: 'nerd',
    description: 'Descubre qué tan nerd es tu amigx.',
    frases: ['Bien relajad{o} con los estudios.', 'Sabe algunos datos curiosos.', 'Corrige a todos con datos exactos.', 'Tiene un Excel hasta para sus pasatiempos.']
  },
  {
    names: ['dramatico', 'dramático'], emoji: '🎭', titulo: 'DRAMÓMETRO', adj: 'dramátic{o}',
    description: 'Descubre qué tan dramático es tu amigx.',
    frases: ['Nada l{o|a|e} altera.', 'Se queja un poquito de más.', 'Convierte todo en telenovela.', 'Un tropezón y ya hay funeral con música.']
  },
  {
    names: ['curioso'], emoji: '🔎', titulo: 'CURIÓMETRO', adj: 'curios{o}',
    description: 'Descubre qué tan curioso es tu amigx.',
    frases: ['No le interesa saber nada.', 'Pregunta lo justo.', 'Tiene mil preguntas por minuto.', 'Preguntaría por qué el cielo es azul, dos veces.']
  },
  {
    names: ['famoso', 'celebridad'], emoji: '📸', titulo: 'FAMÓMETRO', adj: 'famos{o}',
    description: 'Descubre qué tan famoso es tu amigx.',
    frases: ['Sus seguidores son su familia.', 'Ya tiene unos cuantos fans.', 'Ya lo reconocen en la colonia.', 'Firma autógrafos en servilletas.']
  }
]

const PAREJAS: Pareja[] = [
  {
    names: ['amistad', 'bff'], emoji: '🤝', titulo: 'AMISTÓMETRO', union: '🤝',
    description: 'Calcular qué tan buenos amigos son dos personas.',
    frases: ['Apenas se conocen, todo puede cambiar.', 'Buen{o} conocid{o}, todavía les falta confianza.', 'Una amistad bien fuerte y sincera.', 'Amig{o} de verdad, inseparables.']
  },
  {
    names: ['rivalidad', 'rivales'], emoji: '⚔️', titulo: 'RIVALIDAD', union: '⚔️',
    description: 'Calcular qué tan rivales son dos personas.',
    frases: ['Ni se voltean a ver, no hay pleito.', 'Pura competencia sana entre ustedes.', 'Rivalidad en serio, cada reto cuenta.', 'Rivales etern{o}, como en un anime de peleas.']
  },
  {
    names: ['duo', 'dueto'], emoji: '🎯', titulo: 'DÚO DINÁMICO', union: '🎯',
    description: 'Calcular qué tan buen dúo son dos personas.',
    frases: ['Mejor cada quien por su lado.', 'Funcionan, aunque a veces se estorban.', 'Se complementan bien.', 'Dúo legendario, imposibles de vencer.']
  },
  {
    names: ['telepatia', 'telepatía', 'conexion'], emoji: '🔮', titulo: 'TELEPATÍA', union: '🔮',
    description: 'Calcular la conexión mental entre dos personas.',
    frases: ['Cada quien piensa en un planeta distinto.', 'A veces dicen lo mismo al mismo tiempo.', 'Se terminan las frases.', 'Se leen la mente sin esforzarse.']
  },
  {
    names: ['hermanos', 'hermandad'], emoji: '🫂', titulo: 'HERMANDAD', union: '🫂',
    description: 'Calcular qué tan hermanos de alma son dos personas.',
    frases: ['Son como vecin{o} bien educad{o}.', 'Se llevan como prim{o} lejan{o}.', 'Herman{o} de otra madre, sin duda.', 'Herman{o} de alma, hasta comparten el mismo humor.']
  },
  {
    names: ['complices', 'cómplices', 'complicidad'], emoji: '🕶️', titulo: 'COMPLICIDAD', union: '🕶️',
    description: 'Calcular qué tan cómplices son dos personas.',
    frases: ['Un{o|a|x} hace la travesura y {el otro|la otra|lx otrx} ni se entera.', 'Se guardan algún secretito.', 'Planean travesuras en equipo.', 'Cómplices totales, nadie sabe qué se traen.']
  },
  {
    names: ['chismeamigos', 'chismecompi'], emoji: '☕', titulo: 'CHISMECOMPIS', union: '☕',
    description: 'Calcular qué tanto chisme comparten dos personas.',
    frases: ['Casi no se cuentan nada.', 'Se cuentan algo de vez en cuando.', 'Se llaman apenas pasa algo.', 'Tienen su propio noticiero secreto.']
  }
]

const crearMedidor = (def: Medidor): Plugin => ({
  name: def.names[0],
  aliases: def.names.slice(1),
  description: def.description,
  usage: '@mencion',
  async run(ctx) {
    const objetivo = objetivoDe(ctx.msg, ctx.sender)
    const pct = porcentaje()
    const t = await generoDe(ctx.sock, objetivo)
    const adj = conGenero(def.adj, t)
    const texto =
      `⧼${def.emoji}⧽ *${def.titulo}*\n\n` +
      `Persona analizada: @${number(objetivo)}\n\n` +
      `*${adj}* → ${barra(pct)}\n\n` +
      conGenero(tramo(pct, def.frases), t)
    return enviarResultado(ctx, def.names[0], { inicio: `*Midiendo el nivel de ${adj}...*`, mentions: [objetivo], texto })
  }
})

const crearPareja = (def: Pareja): Plugin => ({
  name: def.names[0],
  aliases: def.names.slice(1),
  description: def.description,
  usage: '@mencion @mencion',
  async run(ctx) {
    const personas = personasDe(ctx.msg)
    if (personas.length === 1) personas.unshift(ctx.sender)
    const pareja = personas.slice(0, 2)
    if (pareja.length < 2 || (await mismaPersona(ctx.sock, pareja[0], pareja[1]))) {
      return ctx.reply({ text: `⧼${def.emoji}⧽ *${def.titulo}*\n\nEtiqueta a dos personas (o a una, para medirte con ella).\n\n> Usa *${ctx.usedPrefix}${def.names[0]} @usuario @usuario*.` })
    }
    const pct = porcentaje()
    const t = await generoPareja(ctx.sock, pareja[0], pareja[1])
    const texto =
      `⧼${def.emoji}⧽ *${def.titulo}*\n\n` +
      `@${number(pareja[0])} ${def.union} @${number(pareja[1])}\n\n` +
      `${barra(pct)}\n\n` +
      conGenero(tramo(pct, def.frases), t)
    return enviarResultado(ctx, def.names[0], { inicio: '*Calculando entre esas dos personas...*', mentions: pareja, texto })
  }
})

export default [...MEDIDORES.map(crearMedidor), ...PAREJAS.map(crearPareja)] satisfies Plugin[]
