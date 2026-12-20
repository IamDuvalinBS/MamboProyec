import { getAccount, saveAccount } from './database.js'
import type { Account } from './types.js'
import { card, waitText } from './style.js'
import { money } from './utils.js'

export const sinTildes = (s: string) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// ═══════════════ TIPOS ═══════════════
export interface Etapa { id: string; nombre: string; desde: number; escala: number; cabeza: number }
export interface Especie { nombre: string; emoji: string; rasgo: string; peso: number }
export interface Rasgo { juego?: number; diversion?: number; energia?: number; lluvia?: number; amaLluvia?: boolean; crecimiento?: number; hambre?: number }
export interface Rareza { nombre: string; emoji: string; crecimiento: number }
export interface NivelIncubadora { nivel: number; nombre: string; espacios: number; tiempo: number; mejora: number }
export interface HuevoDef { nombre: string; emoji: string; precio: number; horas: number; rarezas: Record<string, number> }
export interface Comida { nombre: string; emoji: string; precio: number; hambre: number; crecimiento: number }
export interface NivelCasa { nivel: number; nombre: string; comodidad: number; mejora: number }
export interface Accesorio { nombre: string; emoji: string; espacio: string; precio: number; lluvia: number }
export interface Habilidad { nombre: string; texto: string }
export interface NivelRama { items: Record<string, number>; monedas: number }
export interface Rama { nombre: string; emoji: string; efecto: string; valores: number[]; formato: (v: number) => string; niveles: NivelRama[] }
export interface Zona { id: string; nombre: string; emoji: string; lugar: string; lat: number; lon: number; nivel: number; minutos: number; dificultad: string; riesgo: number; pesos: Record<string, number>; favoritas: string[]; clima: string }
export interface ItemDef { id: string; nombre: string; emoji: string; rareza: string; precio: number; zona: string | null }

export interface Expedicion { zona: string; inicio: number; fin: number; minutos: number; prep: number }
export interface ResultadoBase { zona: string; minutos: number; botin: Record<string, number>; tiradas: number; duplicados: number; xp: number; valor: number; porcentaje: number; monedas: number; nivelAntes: number }
export interface Perdida { desde: number; vuelve: number; resultado: ResultadoBase }
export interface Mascota {
  id: number; nombre: string; especie: string; rareza: string; calidad?: string
  crec: number; xp: number; hambre: number; energia: number; diversion: number; limpieza: number
  dormido: boolean; ts: number; casa: number; equipo: Record<string, string>; nacio?: number
  prep?: { puntos: number; hasta: number }; expedicion?: Expedicion; perdida?: Perdida; ultimoJuego?: number
}
export interface HuevoIncubando { tipo: string; inicio: number; fin: number }
export interface EstadoPets {
  incubadora: { nivel: number; huevos: HuevoIncubando[] } | null
  huevos: Record<string, number>; comida: Record<string, number>; accesorios: Record<string, number>
  jabon: number; flauta: boolean; arbol: Record<string, number>; items: Record<string, number>
  mascotas: Mascota[]; proximoId: number
}

export interface Clima { disponible: boolean; llueve: boolean; ciudad: string; temperatura: number | null; precipitacionEn: (ts: number) => number }
export interface ClimaZona { disponible: boolean; tipo: string; temperatura: number | null; esDia: boolean; nubes: number }

export interface Fallo { ok: false; error?: string; espera?: number; falta?: number; coste?: CosteArbol }
export type Ok<T = object> = { ok: true } & T
export interface CosteArbol { nivel: number; items: Record<string, number>; monedas: number }
export interface ResultadoAplicado extends Omit<ResultadoBase, 'zona'> { perdida: false; ok: true; zona: Zona; notas: string[]; nivelDespues: number }
type TipoSinId = 'incubadora' | 'jabon' | 'flauta' | 'casa'
type TipoConId = 'huevo' | 'comida' | 'accesorio'
export type Articulo =
  | { [T in TipoSinId]: { tipo: T; numero: number | null } }[TipoSinId]
  | { [T in TipoConId]: { tipo: T; id: string; numero: number | null } }[TipoConId]
export type Rnd = () => number


// ═══════════════ DATOS ═══════════════
export const CIUDAD = { nombre: "Bogotá", lat: 4.711, lon: -74.0721, zona: "America/Bogota" };

export const MAX_MASCOTAS = 5;
export const MAX_NOMBRE = 16;
export const PASO_MS = 10 * 60 * 1000;
export const MAX_SIMULACION_MS = 7 * 24 * 60 * 60 * 1000;
export const ESPERA_JUGAR_MS = 10 * 60 * 1000;
export const LLUVIA_MINIMA_MM = 0.1;

export const ETAPAS: Etapa[] = [
  { id: "cria", nombre: "Cría", desde: 0, escala: 0.74, cabeza: 1.16 },
  { id: "joven", nombre: "Joven", desde: 120, escala: 0.88, cabeza: 1.08 },
  { id: "adulto", nombre: "Adulto", desde: 720, escala: 1, cabeza: 1 }
];

export const ESPECIES: Record<string, Especie> = {
  perro: { nombre: "Perrito", emoji: "🐶", rasgo: "Leal y juguetón: disfruta más cada juego", peso: 24 },
  gato: { nombre: "Gatito", emoji: "🐱", rasgo: "Independiente: se aburre más despacio", peso: 24 },
  zorro: { nombre: "Zorrito", emoji: "🦊", rasgo: "Ágil: gasta menos energía", peso: 18 },
  pinguino: { nombre: "Pingüinito", emoji: "🐧", rasgo: "Resistente: aguanta mejor el frío y la lluvia", peso: 14 },
  ajolote: { nombre: "Ajolote", emoji: "🦎", rasgo: "Acuático: la lluvia lo hace crecer más", peso: 14 },
  dragon: { nombre: "Dragoncito", emoji: "🐲", rasgo: "Poderoso: crece más rápido, pero come más", peso: 6 }
};

export const RASGOS: Record<string, Rasgo> = {
  perro: { juego: 1.3 },
  gato: { diversion: 0.75 },
  zorro: { energia: 0.8 },
  pinguino: { lluvia: 0.5 },
  ajolote: { amaLluvia: true },
  dragon: { crecimiento: 1.1, hambre: 1.15 }
};

export const RAREZAS: Record<string, Rareza> = {
  comun: { nombre: "Común", emoji: "⚪", crecimiento: 1 },
  poco_comun: { nombre: "Poco común", emoji: "🟢", crecimiento: 1.05 },
  raro: { nombre: "Raro", emoji: "🔵", crecimiento: 1.1 },
  epico: { nombre: "Épico", emoji: "🟣", crecimiento: 1.2 },
  legendario: { nombre: "Legendario", emoji: "🟡", crecimiento: 1.35 }
};

export const INCUBADORA: { precio: number; niveles: NivelIncubadora[] } = {
  precio: 40000,
  niveles: [
    { nivel: 1, nombre: "Incubadora básica", espacios: 1, tiempo: 1, mejora: 0 },
    { nivel: 2, nombre: "Incubadora mejorada", espacios: 2, tiempo: 0.75, mejora: 180000 },
    { nivel: 3, nombre: "Incubadora avanzada", espacios: 3, tiempo: 0.5, mejora: 600000 }
  ]
};

export const HUEVOS: Record<string, HuevoDef> = {
  comun: { nombre: "Huevo común", emoji: "🥚", precio: 25000, horas: 4, rarezas: { comun: 70, poco_comun: 30 } },
  raro: { nombre: "Huevo raro", emoji: "🪺", precio: 90000, horas: 6, rarezas: { poco_comun: 70, raro: 30 } },
  mistico: { nombre: "Huevo místico", emoji: "🔮", precio: 300000, horas: 8, rarezas: { raro: 75, epico: 25 } },
  legendario: { nombre: "Huevo legendario", emoji: "🌟", precio: 900000, horas: 10, rarezas: { epico: 80, legendario: 20 } }
};

export const COMIDAS: Record<string, Comida> = {
  basica: { nombre: "Croquetas básicas", emoji: "🍖", precio: 2500, hambre: 30, crecimiento: 2 },
  premium: { nombre: "Croquetas premium", emoji: "🥩", precio: 8000, hambre: 55, crecimiento: 6 },
  gourmet: { nombre: "Banquete gourmet", emoji: "🍗", precio: 22000, hambre: 100, crecimiento: 15 }
};

export const CASAS: { precio: number; niveles: NivelCasa[] } = {
  precio: 70000,
  niveles: [
    { nivel: 1, nombre: "Caseta de madera", comodidad: 0.05, mejora: 0 },
    { nivel: 2, nombre: "Casa de ladrillo", comodidad: 0.12, mejora: 260000 },
    { nivel: 3, nombre: "Mini mansión", comodidad: 0.22, mejora: 900000 }
  ]
};

export const ACCESORIOS: Record<string, Accesorio> = {
  gorrito: { nombre: "Gorrito de fiesta", emoji: "🎉", espacio: "cabeza", precio: 9000, lluvia: 0 },
  corona: { nombre: "Corona real", emoji: "👑", espacio: "cabeza", precio: 180000, lluvia: 0 },
  collar: { nombre: "Collar con placa", emoji: "📿", espacio: "cuello", precio: 12000, lluvia: 0 },
  bufanda: { nombre: "Bufanda rayada", emoji: "🧣", espacio: "cuello", precio: 22000, lluvia: 0.15 },
  gafas: { nombre: "Gafas de sol", emoji: "🕶️", espacio: "cara", precio: 16000, lluvia: 0 },
  impermeable: { nombre: "Impermeable amarillo", emoji: "🧥", espacio: "cuerpo", precio: 45000, lluvia: 0.7 }
};

export const ESPACIOS: string[] = ["cabeza", "cuello", "cara", "cuerpo"];

export const DECAIMIENTO = {
  despierto: { hambre: 6, energia: 4, diversion: 5, limpieza: 3 },
  dormido: { hambre: 2, energia: -12, diversion: 1, limpieza: 1 },
  lluviaSinRefugio: { energia: 3, diversion: 8 }
};

export const CRECIMIENTO_POR_HORA = 10;

export const JABON = { nombre: "Jabón de baño", emoji: "🧼", precio: 1500 };

export const BANO_DIVERSION: Record<string, number> = { perro: 10, gato: -10, zorro: 0, pinguino: 10, ajolote: 15, dragon: 5 };

export const NIVEL_HABILIDAD = 31;

export const BONOS_NIVEL = [
  { desde: 1, texto: "Nivel 1-5: sin bonificaciones" },
  { desde: 6, texto: "Nivel 6-10: bono de monedas (+5% del valor de cada expedición)" },
  { desde: 11, texto: "Nivel 11-20: mejora de recompensas (+10% de hallazgos)" },
  { desde: 21, texto: "Nivel 21-30: mejores recompensas (+10% de probabilidad de ítems raros o mejores)" },
  { desde: NIVEL_HABILIDAD, texto: "Nivel 31+: habilidad especial según la especie" }
];

export const HABILIDADES: Record<string, Habilidad> = {
  perro: { nombre: "Olfato", texto: "20% de probabilidad de duplicar cada hallazgo" },
  gato: { nombre: "Instinto cazador", texto: "+25% de probabilidad de ítems raros o mejores" },
  zorro: { nombre: "Astucia", texto: "25% de probabilidad de un hallazgo extra" },
  pinguino: { nombre: "Piel gruesa", texto: "+20% de hallazgos con frío o nieve" },
  ajolote: { nombre: "Regeneración", texto: "Recupera 25 de energía al volver de una expedición" },
  dragon: { nombre: "Tesoro del dragón", texto: "+15% extra de monedas por expedición" }
};

export const FLAUTA = { nombre: "Flauta mágica", emoji: "🎶", precio: 250000 };

export const PERDIDA_HORAS = 12;
export const PREP_HORAS_BASE = 3;
export const PREP_MAX = 8;
export const PREP_PUNTOS: Record<string, number> = { basica: 1, premium: 2, gourmet: 4 };
export const RIESGO_ESPECIE: Record<string, number> = { perro: 0.85, gato: 1.15, zorro: 0.75, pinguino: 1, ajolote: 1, dragon: 0.8 };

export const ARBOL: Record<string, Rama> = {
  bosque: {
    nombre: "Despensa del bosque", emoji: "🌳", efecto: "La comida recupera más hambre",
    valores: [0.1, 0.2, 0.3], formato: (v: number) => `+${Math.round(v * 100)}% de comida recuperada`,
    niveles: [
      { items: { rama_seca: 4, pina_seca: 4 }, monedas: 15000 },
      { items: { hongo_silvestre: 3, panal_miel: 2 }, monedas: 60000 },
      { items: { nido_antiguo: 1, panal_miel: 3 }, monedas: 200000 }
    ]
  },
  nieve: {
    nombre: "Conservas heladas", emoji: "🏔️", efecto: "La comida también da energía",
    valores: [5, 10, 15], formato: (v: number) => `+${v} de energía al alimentar`,
    niveles: [
      { items: { piedra_escarchada: 4, ramita_congelada: 4 }, monedas: 25000 },
      { items: { cristal_hielo: 3, copo_eterno: 2 }, monedas: 90000 },
      { items: { pico_escalador: 2, copo_eterno: 4 }, monedas: 300000 }
    ]
  },
  lago: {
    nombre: "Pesca fresca", emoji: "🏞️", efecto: "La comida hace crecer más",
    valores: [0.2, 0.4, 0.6], formato: (v: number) => `+${Math.round(v * 100)}% de crecimiento por comida`,
    niveles: [
      { items: { alga_brillante: 4, concha: 4 }, monedas: 30000 },
      { items: { caracola: 3, botella_mensaje: 2 }, monedas: 110000 },
      { items: { perla: 2, caracola: 3 }, monedas: 350000 }
    ]
  },
  encantado: {
    nombre: "Hongos mágicos", emoji: "🍄", efecto: "La comida también da diversión",
    valores: [5, 10, 15], formato: (v: number) => `+${v} de diversión al alimentar`,
    niveles: [
      { items: { luciernaga: 4, hoja_plateada: 2 }, monedas: 40000 },
      { items: { hongo_luminoso: 3, hoja_plateada: 3 }, monedas: 140000 },
      { items: { esencia_verde: 2, polvo_hada: 2 }, monedas: 450000 }
    ]
  },
  volcan: {
    nombre: "Brasas eternas", emoji: "🌋", efecto: "La preparación dura más tiempo",
    valores: [1, 2, 3], formato: (v: number) => `+${v} h de duración de la preparación`,
    niveles: [
      { items: { carbon_ardiente: 5, ceniza_volcanica: 4 }, monedas: 50000 },
      { items: { mineral_rojizo: 4, obsidiana: 1 }, monedas: 180000 },
      { items: { obsidiana: 4, mineral_rojizo: 6 }, monedas: 600000 }
    ]
  },
  islas: {
    nombre: "Ambrosía celestial", emoji: "☁️", efecto: "Menos riesgo de perderse",
    valores: [0.15, 0.3, 0.45], formato: (v: number) => `-${Math.round(v * 100)}% de riesgo de perderse`,
    niveles: [
      { items: { pluma_nube: 3, fragmento_celestial: 1 }, monedas: 100000 },
      { items: { pluma_nube: 5, rayo_cautivo: 2 }, monedas: 300000 },
      { items: { fragmento_celestial: 3, polvo_estelar: 1, rayo_cautivo: 2 }, monedas: 900000 }
    ]
  }
};


// ═══════════════ ZONAS E ÍTEMS ═══════════════
export const MAX_MINUTOS_EXPEDICION = 360;
export const PROB_BASURA = 0.15;
export const XP_POR_MINUTO = 0.4;
export const MAX_BOTIN = 14;

export const ORDEN_RAREZA: string[] = ["comun", "poco_comun", "raro", "epico", "legendario"];

export const ZONAS: Record<string, Zona> = {
  bosque: {
    id: "bosque", nombre: "Bosque tranquilo", emoji: "🌳", lugar: "Valle del Cocora, Colombia",
    lat: 4.6381, lon: -75.5712, nivel: 15, minutos: 10, dificultad: "Fácil",
    riesgo: 0.02,
    pesos: { comun: 70, poco_comun: 25, raro: 5 },
    favoritas: ["perro", "gato"], clima: "Ideal para comenzar a explorar."
  },
  nieve: {
    id: "nieve", nombre: "Montañas nevadas", emoji: "🏔️", lugar: "Longyearbyen, Svalbard (Noruega)",
    lat: 78.2232, lon: 15.6267, nivel: 18, minutos: 20, dificultad: "Fácil-media",
    riesgo: 0.05,
    pesos: { comun: 50, poco_comun: 38, raro: 11, epico: 1 },
    favoritas: ["pinguino"], clima: "Un lugar donde casi siempre hace frío y nieva."
  },
  lago: {
    id: "lago", nombre: "Lago cristalino", emoji: "🏞️", lugar: "Lago Titicaca, Perú",
    lat: -15.8402, lon: -70.0219, nivel: 21, minutos: 30, dificultad: "Media",
    riesgo: 0.07,
    pesos: { comun: 38, poco_comun: 42, raro: 17, epico: 3 },
    favoritas: ["ajolote"], clima: "El ajolote se mueve como pez en el agua."
  },
  encantado: {
    id: "encantado", nombre: "Bosque encantado", emoji: "🍄", lugar: "Monteverde, Costa Rica",
    lat: 10.3, lon: -84.8167, nivel: 25, minutos: 45, dificultad: "Media-alta",
    riesgo: 0.1,
    pesos: { comun: 25, poco_comun: 40, raro: 28, epico: 7 },
    favoritas: ["zorro"], clima: "Niebla, hongos brillantes y mucha magia."
  },
  volcan: {
    id: "volcan", nombre: "Valle volcánico", emoji: "🌋", lugar: "Volcán Kīlauea, Hawái",
    lat: 19.4194, lon: -155.2885, nivel: 30, minutos: 60, dificultad: "Alta",
    riesgo: 0.14,
    pesos: { comun: 15, poco_comun: 30, raro: 38, epico: 15, legendario: 2 },
    favoritas: ["dragon"], clima: "Calor, ceniza y minerales raros."
  },
  islas: {
    id: "islas", nombre: "Islas celestiales", emoji: "☁️", lugar: "Cima del Monte Fuji, Japón",
    lat: 35.3606, lon: 138.7274, nivel: 35, minutos: 90, dificultad: "Muy alta",
    riesgo: 0.18,
    pesos: { poco_comun: 20, raro: 38, epico: 35, legendario: 7 },
    favoritas: ["dragon", "zorro"], clima: "Por encima de las nubes, donde casi nadie llega."
  }
};

const item = (id: string, nombre: string, emoji: string, rareza: string, precio: number, zona: string | null = null): [string, ItemDef] => [id, { id, nombre, emoji, rareza, precio, zona }];

export const ITEMS: Record<string, ItemDef> = Object.fromEntries([
  item("bota_vieja", "Bota vieja", "🥾", "comun", 120),
  item("lata_oxidada", "Lata oxidada", "🥫", "comun", 80),
  item("lampara_vieja", "Lámpara vieja", "🪔", "comun", 700),
  item("llave_oxidada", "Llave oxidada", "🗝️", "poco_comun", 2200),
  item("moneda_antigua", "Moneda antigua", "🪙", "poco_comun", 3500),
  item("brujula_rota", "Brújula rota", "🧭", "raro", 14000),

  item("rama_seca", "Rama seca", "🪵", "comun", 300, "bosque"),
  item("pina_seca", "Piña seca", "🌰", "comun", 350, "bosque"),
  item("pluma_ave", "Pluma de ave", "🪶", "comun", 500, "bosque"),
  item("hongo_silvestre", "Hongo silvestre", "🍄", "poco_comun", 2000, "bosque"),
  item("panal_miel", "Panal de miel", "🍯", "poco_comun", 3500, "bosque"),
  item("nido_antiguo", "Nido antiguo", "🪹", "raro", 12000, "bosque"),

  item("ramita_congelada", "Ramita congelada", "🌲", "comun", 400, "nieve"),
  item("piedra_escarchada", "Piedra escarchada", "🪨", "comun", 600, "nieve"),
  item("cristal_hielo", "Cristal de hielo", "🧊", "poco_comun", 2500, "nieve"),
  item("copo_eterno", "Copo eterno", "❄️", "poco_comun", 3200, "nieve"),
  item("pico_escalador", "Pico de escalador", "⛏️", "raro", 11000, "nieve"),
  item("diamante_glaciar", "Diamante glaciar", "💎", "epico", 55000, "nieve"),

  item("alga_brillante", "Alga brillante", "🌱", "comun", 500, "lago"),
  item("concha", "Concha de lago", "🐚", "comun", 700, "lago"),
  item("caracola", "Caracola", "🐚", "poco_comun", 2500, "lago"),
  item("botella_mensaje", "Botella con mensaje", "🍾", "poco_comun", 3000, "lago"),
  item("perla", "Perla", "🦪", "raro", 15000, "lago"),
  item("perla_negra", "Perla negra", "🖤", "epico", 60000, "lago"),

  item("luciernaga", "Luciérnaga embotellada", "🫙", "comun", 1200, "encantado"),
  item("hoja_plateada", "Hoja plateada", "🍃", "poco_comun", 3000, "encantado"),
  item("hongo_luminoso", "Hongo luminoso", "🍄", "poco_comun", 4000, "encantado"),
  item("esencia_verde", "Esencia verde", "🧪", "raro", 14000, "encantado"),
  item("polvo_hada", "Polvo de hada", "✨", "raro", 18000, "encantado"),
  item("cristal_arcano", "Cristal arcano", "🔮", "epico", 70000, "encantado"),

  item("carbon_ardiente", "Carbón ardiente", "🔥", "comun", 500, "volcan"),
  item("ceniza_volcanica", "Ceniza volcánica", "🌫️", "comun", 700, "volcan"),
  item("mineral_rojizo", "Mineral rojizo", "🪨", "poco_comun", 3500, "volcan"),
  item("obsidiana", "Obsidiana", "⚫", "raro", 16000, "volcan"),
  item("gema_fuego", "Gema de fuego", "🧡", "epico", 80000, "volcan"),
  item("escama_dragon", "Escama de dragón", "🐉", "legendario", 320000, "volcan"),

  item("pluma_nube", "Pluma de nube", "☁️", "poco_comun", 5000, "islas"),
  item("fragmento_celestial", "Fragmento celestial", "🌠", "raro", 20000, "islas"),
  item("rayo_cautivo", "Rayo cautivo", "⚡", "raro", 22000, "islas"),
  item("polvo_estelar", "Polvo estelar", "🌟", "epico", 70000, "islas"),
  item("plumon_angel", "Plumón de ángel", "🪽", "epico", 90000, "islas"),
  item("corona_nubes", "Corona de nubes", "👑", "legendario", 400000, "islas")
]);


const PALABRAS_ZONA: Record<string, string[]> = {
  bosque: ["bosque", "tranquilo", "cocora"],
  nieve: ["nieve", "nevadas", "montanas", "montana", "frio", "hielo"],
  lago: ["lago", "cristalino", "titicaca"],
  encantado: ["encantado", "magico", "monteverde"],
  volcan: ["volcan", "volcanico", "valle", "lava"],
  islas: ["islas", "isla", "celestiales", "celestial", "cielo", "nubes"]
};

export function buscarZona(texto: string): Zona | null {
  const palabras = sinTildes(texto).split(/\s+/).filter(Boolean);
  if (palabras.includes("bosque") && palabras.includes("encantado")) return ZONAS.encantado;
  for (const [id, claves] of Object.entries(PALABRAS_ZONA)) {
    if (palabras.some((p) => claves.includes(p))) return ZONAS[id];
  }
  return null;
}

export function buscarItem(texto: string): { item: ItemDef | null; candidatos: ItemDef[] } {
  const t = sinTildes(texto).trim().replace(/\s+/g, "_");
  if (ITEMS[t]) return { item: ITEMS[t], candidatos: [ITEMS[t]] };
  const palabras = sinTildes(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return { item: null, candidatos: [] };
  const candidatos = Object.values(ITEMS).filter((i) => {
    const nombre = sinTildes(i.nombre);
    return palabras.every((p) => nombre.includes(p) || i.id.includes(p));
  });
  return { item: candidatos.length === 1 ? candidatos[0] : null, candidatos };
}


// ═══════════════ LÓGICA ═══════════════
const HORA_MS = 3600000;
const limitar = (n: number, min = 0, max = 100) => Math.min(max, Math.max(min, n));

const NOMBRES: Record<string, string[]> = {
  perro: ["Rocky", "Max", "Toby", "Coco", "Bruno", "Thor"],
  gato: ["Luna", "Michi", "Simba", "Nala", "Tigre", "Misifú"],
  zorro: ["Rufus", "Canela", "Fénix", "Kitsu", "Ember", "Brasa"],
  pinguino: ["Pingu", "Copo", "Frosty", "Hielo", "Polar", "Nieve"],
  ajolote: ["Xolo", "Xochi", "Coral", "Burbuja", "Lirio", "Nemo"],
  dragon: ["Drako", "Ignis", "Zafiro", "Esmeralda", "Ceniza", "Volcán"]
};

const MIGRACION_ESPECIE: Record<string, string> = { zorro_m: "zorro", zorro_h: "zorro" };
const MIGRACION_RAREZA: Record<string, string> = { comun: "comun", raro: "raro", epico: "epico" };

export function estadoInicial(): EstadoPets {
  return { incubadora: null, huevos: {}, comida: {}, accesorios: {}, jabon: 0, flauta: false, arbol: {}, items: {}, mascotas: [], proximoId: 1 };
}

export function normalizar(est: any): EstadoPets {
  const e = est && typeof est === "object" ? est : estadoInicial();
  if (!e.incubadora || typeof e.incubadora !== "object") e.incubadora = null;
  if (e.incubadora && !Array.isArray(e.incubadora.huevos)) e.incubadora.huevos = [];
  for (const campo of ["huevos", "comida", "accesorios"]) {
    if (!e[campo] || typeof e[campo] !== "object") e[campo] = {};
  }
  if (e.huevos.epico) {
    e.huevos.mistico = (Number(e.huevos.mistico) || 0) + Number(e.huevos.epico);
    delete e.huevos.epico;
  }
  if (e.incubadora) for (const h of e.incubadora.huevos) if (h.tipo === "epico") h.tipo = "mistico";
  for (const id of Object.keys(HUEVOS)) e.huevos[id] = Number(e.huevos[id]) || 0;
  for (const id of Object.keys(COMIDAS)) e.comida[id] = Number(e.comida[id]) || 0;
  for (const id of Object.keys(ACCESORIOS)) e.accesorios[id] = Number(e.accesorios[id]) || 0;
  e.jabon = Number(e.jabon) || 0;
  e.flauta = Boolean(e.flauta);
  if (!e.arbol || typeof e.arbol !== "object") e.arbol = {};
  for (const id of Object.keys(ARBOL)) e.arbol[id] = Math.min(3, Math.max(0, Number(e.arbol[id]) || 0));
  if (!e.items || typeof e.items !== "object") e.items = {};
  for (const id of Object.keys(e.items)) if (!(Number(e.items[id]) > 0)) delete e.items[id];
  if (!Array.isArray(e.mascotas)) e.mascotas = [];
  if (!Number.isInteger(e.proximoId) || e.proximoId < 1) {
    e.proximoId = e.mascotas.reduce((a: number, m: Mascota) => Math.max(a, m.id || 0), 0) + 1;
  }
  for (const m of e.mascotas) {
    if (MIGRACION_ESPECIE[m.especie]) m.especie = MIGRACION_ESPECIE[m.especie];
    if (!RAREZAS[m.rareza]) m.rareza = MIGRACION_RAREZA[m.calidad] || "comun";
    if (m.calidad === "epico") m.calidad = "mistico";
    if (!m.equipo || typeof m.equipo !== "object") m.equipo = {};
    m.casa = Number(m.casa) || 0;
    m.crec = Number(m.crec) || 0;
    m.xp = Number(m.xp) || 0;
    if (!Number.isFinite(m.limpieza)) m.limpieza = 80;
  }
  return e;
}

export function etapaDe(crec: number): Etapa {
  let actual = ETAPAS[0];
  for (const e of ETAPAS) if (crec >= e.desde) actual = e;
  return actual;
}

export function progresoEtapa(crec: number): { etapa: Etapa; siguiente: Etapa | null; fraccion: number; faltan: number } {
  const etapa = etapaDe(crec);
  const siguiente = ETAPAS[ETAPAS.indexOf(etapa) + 1] || null;
  if (!siguiente) return { etapa, siguiente: null, fraccion: 1, faltan: 0 };
  const fraccion = limitar((crec - etapa.desde) / (siguiente.desde - etapa.desde), 0, 1);
  return { etapa, siguiente, fraccion, faltan: Math.ceil(siguiente.desde - crec) };
}

export function proteccionLluvia(m: Mascota): number {
  let total = 0;
  for (const espacio of ESPACIOS) {
    const acc = ACCESORIOS[m.equipo?.[espacio]];
    if (acc) total += acc.lluvia;
  }
  return Math.min(0.9, total);
}

export const multiplicadorCrecimiento = (m: Mascota) => (RAREZAS[m.rareza]?.crecimiento || 1) * (RASGOS[m.especie]?.crecimiento || 1);

export const nivelDe = (m: Pick<Mascota, 'crec' | 'xp'>) => 1 + Math.floor(Math.sqrt(((m.crec || 0) + (m.xp || 0)) / 1.2));

export const xpParaNivel = (n: number) => Math.ceil(1.2 * (n - 1) ** 2);

export const explorando = (m: Mascota, ahora: number) => Boolean(m.expedicion && ahora < m.expedicion.fin);

export const prepActiva = (m: Mascota, ahora: number) => (m.prep && ahora < m.prep.hasta ? m.prep.puntos : 0);

export const nivelArbol = (est: EstadoPets, rama: string) => est.arbol?.[rama] || 0;

export const valorArbol = (est: EstadoPets, rama: string) => {
  const n = nivelArbol(est, rama);
  return n ? ARBOL[rama].valores[n - 1] : 0;
};

export const comodidadDe = (m: Mascota) => (m.casa ? CASAS.niveles[m.casa - 1]?.comodidad || 0 : 0);

export function actualizarMascota(m: Mascota, ahora: number, precipitacionEn: (ts: number) => number = () => 0): Mascota {
  if (m.perdida) {
    m.ts = Math.max(m.ts || 0, ahora);
    return m;
  }
  let t = Math.max(m.ts || ahora, ahora - MAX_SIMULACION_MS);
  const calidad = multiplicadorCrecimiento(m);
  const rasgo = RASGOS[m.especie] || {};
  const comodidad = comodidadDe(m);
  const proteccion = proteccionLluvia(m);

  while (t < ahora) {
    const dtMs = Math.min(PASO_MS, ahora - t);
    const dt = dtMs / HORA_MS;
    const medio = t + dtMs / 2;
    const enExpedicion = Boolean(m.expedicion && medio >= m.expedicion.inicio && medio < m.expedicion.fin);
    const llueve = !enExpedicion && precipitacionEn(medio) >= LLUVIA_MINIMA_MM;
    const sinRefugio = llueve && !m.casa;
    const exposicion = sinRefugio && !rasgo.amaLluvia ? (1 - proteccion) * (rasgo.lluvia ?? 1) : 0;
    const bonoLluvia = sinRefugio && rasgo.amaLluvia ? 1.15 : 1;

    if (m.dormido) {
      m.limpieza -= DECAIMIENTO.dormido.limpieza * dt;
      m.hambre -= DECAIMIENTO.dormido.hambre * dt * (rasgo.hambre ?? 1);
      m.diversion -= DECAIMIENTO.dormido.diversion * dt * (rasgo.diversion ?? 1);
      m.energia += -DECAIMIENTO.dormido.energia * dt * (1 + comodidad);
    } else {
      m.limpieza -= DECAIMIENTO.despierto.limpieza * dt * (enExpedicion ? 2.5 : 1);
      m.hambre -= DECAIMIENTO.despierto.hambre * dt * (rasgo.hambre ?? 1);
      m.diversion -= DECAIMIENTO.despierto.diversion * dt * (rasgo.diversion ?? 1) * (enExpedicion ? 0.3 : 1);
      m.energia -= DECAIMIENTO.despierto.energia * dt * (rasgo.energia ?? 1) * (enExpedicion ? 0.6 : 1);
    }
    if (exposicion > 0) {
      m.energia -= DECAIMIENTO.lluviaSinRefugio.energia * dt * exposicion;
      m.diversion -= DECAIMIENTO.lluviaSinRefugio.diversion * dt * exposicion;
    }

    m.hambre = limitar(m.hambre);
    m.diversion = limitar(m.diversion);
    m.energia = limitar(m.energia);
    m.limpieza = limitar(m.limpieza);
    if (enExpedicion) m.energia = Math.max(m.energia, 5);
    if (m.dormido && m.energia >= 100) m.dormido = false;
    else if (!m.dormido && m.energia <= 0) m.dormido = true;

    if (Math.min(m.hambre, m.diversion, m.energia) > 10) {
      const satisfaccion = (m.hambre * 0.35 + m.diversion * 0.25 + m.energia * 0.25 + m.limpieza * 0.15) / 100;
      const factor = (m.dormido ? 1.5 : 1) * (1 - 0.5 * exposicion) * (1 + comodidad) * calidad * bonoLluvia;
      m.crec += CRECIMIENTO_POR_HORA * satisfaccion * factor * dt;
    }
    t += dtMs;
  }
  m.ts = Math.max(m.ts || 0, ahora);
  return m;
}

export function felicidad(m: Mascota): number {
  return Math.round((m.hambre + m.diversion + m.energia + m.limpieza) / 4);
}

export function estadoActual(m: Mascota, llueveAhora: boolean): { clave: string; texto: string; emoji: string } {
  if (m.dormido) return { clave: "dormido", texto: "Durmiendo", emoji: "😴" };
  if (m.hambre <= 15) return { clave: "hambriento", texto: "Tiene mucha hambre", emoji: "🍽️" };
  if (m.energia <= 15) return { clave: "cansado", texto: "Está agotado", emoji: "🥱" };
  if (m.diversion <= 15) return { clave: "aburrido", texto: "Está aburrido", emoji: "😒" };
  if (m.limpieza <= 15) return { clave: "sucio", texto: "Necesita un baño", emoji: "🫧" };
  if (llueveAhora && !m.casa) {
    return proteccionLluvia(m) >= 0.5
      ? { clave: "impermeable", texto: "Protegido con su impermeable", emoji: "🧥" }
      : { clave: "mojado", texto: "Se está mojando", emoji: "🌧️" };
  }
  if (felicidad(m) >= 70) return { clave: "feliz", texto: "Está feliz", emoji: "😊" };
  return { clave: "tranquilo", texto: "Está tranquilo", emoji: "🙂" };
}

export function limpiarNombre(texto: unknown): string {
  return String(texto || "").replace(/[<>&"'`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, MAX_NOMBRE);
}

export function mascotaPorNumero(est: EstadoPets, numero: number | null | undefined): Mascota | null {
  if (!est.mascotas.length) return null;
  if (!numero) return est.mascotas.length === 1 ? est.mascotas[0] : null;
  return est.mascotas[numero - 1] || null;
}

export function alimentar(est: EstadoPets, m: Mascota, tipo: string | null, ahora = Date.now()): Fallo | Ok<{ comida: Comida; recuperado: number; energia: number; diversion: number; prep: number; horas: number }> {
  if (m.dormido) return { ok: false, error: `${m.nombre} está durmiendo. Despiértalo antes de alimentarlo.` };
  if (m.hambre >= 90) return { ok: false, error: `${m.nombre} no tiene hambre en este momento.` };
  let id: string | null | undefined = tipo;
  if (!id) id = Object.keys(COMIDAS).find((k) => est.comida[k] > 0);
  if (!id || !COMIDAS[id]) return { ok: false, error: "No tienes comida disponible. Puedes comprarla con *.petcomprar comida*." };
  if (est.comida[id] <= 0) return { ok: false, error: `No tienes ${COMIDAS[id].nombre.toLowerCase()}.` };
  const comida = COMIDAS[id];
  est.comida[id] -= 1;
  const antes = m.hambre;
  m.hambre = limitar(m.hambre + comida.hambre * (1 + valorArbol(est, "bosque")));
  m.crec += comida.crecimiento * multiplicadorCrecimiento(m) * (1 + valorArbol(est, "lago"));
  const energia = valorArbol(est, "nieve");
  const diversion = valorArbol(est, "encantado");
  if (energia) m.energia = limitar(m.energia + energia);
  if (diversion) m.diversion = limitar(m.diversion + diversion);
  const horas = PREP_HORAS_BASE + valorArbol(est, "volcan");
  m.prep = { puntos: Math.min(PREP_MAX, prepActiva(m, ahora) + PREP_PUNTOS[id]), hasta: ahora + horas * HORA_MS };
  return { ok: true, comida, recuperado: Math.round(m.hambre - antes), energia, diversion, prep: m.prep.puntos, horas };
}

export function jugar(m: Mascota, ahora: number): Fallo | Ok {
  if (m.dormido) return { ok: false, error: `${m.nombre} está durmiendo.` };
  if (m.energia < 15) return { ok: false, error: `${m.nombre} está demasiado cansado para jugar.` };
  if (m.hambre < 15) return { ok: false, error: `${m.nombre} tiene demasiada hambre para jugar.` };
  if (m.diversion >= 95) return { ok: false, error: `${m.nombre} ya se divirtió bastante por ahora.` };
  const restante = (m.ultimoJuego || 0) + ESPERA_JUGAR_MS - ahora;
  if (restante > 0) return { ok: false, espera: restante };
  m.ultimoJuego = ahora;
  m.diversion = limitar(m.diversion + 25 * (RASGOS[m.especie]?.juego ?? 1));
  m.energia = limitar(m.energia - 12);
  m.hambre = limitar(m.hambre - 8);
  m.crec += 3;
  return { ok: true };
}

export function banar(est: EstadoPets, m: Mascota): Fallo | Ok<{ cambio: number }> {
  if (m.dormido) return { ok: false, error: `${m.nombre} está durmiendo.` };
  if (m.limpieza >= 90) return { ok: false, error: `${m.nombre} ya está limpio.` };
  if (est.jabon <= 0) return { ok: false, error: `No tienes ${JABON.nombre.toLowerCase()}. Puedes comprarlo con *.petcomprar jabon*.` };
  est.jabon -= 1;
  m.limpieza = 100;
  const cambio = BANO_DIVERSION[m.especie] ?? 0;
  m.diversion = limitar(m.diversion + cambio);
  m.crec += 2;
  return { ok: true, cambio };
}

export function dormir(m: Mascota): Fallo | Ok {
  if (m.dormido) return { ok: false, error: `${m.nombre} ya está durmiendo.` };
  if (m.energia >= 95) return { ok: false, error: `${m.nombre} no tiene sueño en este momento.` };
  m.dormido = true;
  return { ok: true };
}

export function despertar(m: Mascota): Fallo | Ok<{ molesto: boolean }> {
  if (!m.dormido) return { ok: false, error: `${m.nombre} no está durmiendo.` };
  m.dormido = false;
  const molesto = m.energia < 60;
  if (molesto) m.diversion = limitar(m.diversion - 10);
  return { ok: true, molesto };
}

export function equipar(est: EstadoPets, m: Mascota, id: string): Fallo | Ok<{ acc: Accesorio; anterior: Accesorio | null }> {
  const acc = ACCESORIOS[id];
  if (!acc) return { ok: false, error: "Ese accesorio no existe." };
  if (m.equipo[acc.espacio] === id) return { ok: false, error: `${m.nombre} ya lleva puesto ese accesorio.` };
  if (est.accesorios[id] <= 0) return { ok: false, error: `No tienes *${acc.nombre}*. Puedes comprarlo con *.petcomprar*.` };
  const anterior = m.equipo[acc.espacio];
  if (anterior) est.accesorios[anterior] += 1;
  est.accesorios[id] -= 1;
  m.equipo[acc.espacio] = id;
  return { ok: true, acc, anterior: ACCESORIOS[anterior] || null };
}

export function quitar(est: EstadoPets, m: Mascota, objetivo: string): Fallo | Ok<{ acc: Accesorio }> {
  const clave = sinTildes(objetivo || "");
  const espacio = ESPACIOS.includes(clave)
    ? clave
    : ESPACIOS.find((e) => ACCESORIOS[m.equipo[e]] && coincideAccesorio(m.equipo[e], clave));
  if (!espacio || !m.equipo[espacio]) return { ok: false, error: `${m.nombre} no lleva puesto ese accesorio.` };
  const id = m.equipo[espacio];
  delete m.equipo[espacio];
  est.accesorios[id] += 1;
  return { ok: true, acc: ACCESORIOS[id] };
}

const PALABRAS_ACCESORIO: Record<string, string[]> = {
  gorrito: ["gorrito", "gorro", "fiesta"],
  corona: ["corona", "rey", "real"],
  collar: ["collar", "placa"],
  bufanda: ["bufanda", "rayada"],
  gafas: ["gafas", "lentes", "sol"],
  impermeable: ["impermeable", "lluvia", "capa"]
};

function coincideAccesorio(id: string, texto: string): boolean {
  return id === texto || (PALABRAS_ACCESORIO[id] || []).some((p) => texto.includes(p));
}

export function resolverArticulo(texto: string): Articulo | null {
  const t = sinTildes(texto);
  const numero = (t.match(/(\d+)\s*$/) || [])[1];
  const n = numero ? Math.min(99, Math.max(1, parseInt(numero, 10))) : null;
  if (/incubadora/.test(t)) return { tipo: "incubadora", numero: n };
  if (/huevo/.test(t)) {
    const id = Object.keys(HUEVOS).find((k) => t.includes(k)) || "comun";
    return { tipo: "huevo", id, numero: n };
  }
  if (/comida|croqueta|banquete/.test(t)) {
    const id = Object.keys(COMIDAS).find((k) => t.includes(k)) || "basica";
    return { tipo: "comida", id, numero: n };
  }
  if (/jabon/.test(t)) return { tipo: "jabon", numero: n };
  if (/flauta/.test(t)) return { tipo: "flauta", numero: n };
  if (/casa|caseta|mansion/.test(t)) return { tipo: "casa", numero: n };
  const accesorio = Object.keys(ACCESORIOS).find((id) => coincideAccesorio(id, t));
  if (accesorio) return { tipo: "accesorio", id: accesorio, numero: n };
  return null;
}

export function resolverAccesorio(texto: string): string | null {
  const t = sinTildes(texto);
  return Object.keys(ACCESORIOS).find((id) => coincideAccesorio(id, t)) || null;
}

export function precioDe(articulo: Articulo, cantidad = 1): number {
  if (articulo.tipo === "incubadora") return INCUBADORA.precio;
  if (articulo.tipo === "huevo") return HUEVOS[articulo.id].precio * cantidad;
  if (articulo.tipo === "comida") return COMIDAS[articulo.id].precio * cantidad;
  if (articulo.tipo === "jabon") return JABON.precio * cantidad;
  if (articulo.tipo === "flauta") return FLAUTA.precio;
  if (articulo.tipo === "casa") return CASAS.precio;
  if (articulo.tipo === "accesorio") return ACCESORIOS[articulo.id].precio * cantidad;
  return 0;
}

export function incubadoraNivel(est: EstadoPets): NivelIncubadora | null {
  return est.incubadora ? INCUBADORA.niveles[est.incubadora.nivel - 1] : null;
}

export function incubar(est: EstadoPets, tipo: string | null, ahora: number): Fallo | Ok<{ huevo: HuevoDef; duracion: number }> {
  const nivel = incubadoraNivel(est);
  if (!nivel) return { ok: false, error: "Aún no tienes una incubadora. Puedes comprarla con *.petcomprar incubadora*." };
  if (!est.incubadora) return { ok: false, error: "Aún no tienes una incubadora." };
  if (est.incubadora.huevos.length >= nivel.espacios) {
    return { ok: false, error: `Tu incubadora no tiene espacios libres (${est.incubadora.huevos.length}/${nivel.espacios}).` };
  }
  let id: string | null | undefined = tipo;
  if (!id) id = Object.keys(HUEVOS).find((k) => est.huevos[k] > 0);
  if (!id || !HUEVOS[id] || est.huevos[id] <= 0) {
    return { ok: false, error: "No tienes ese huevo. Puedes comprarlo con *.petcomprar huevo*." };
  }
  if (est.mascotas.length + est.incubadora.huevos.length >= MAX_MASCOTAS) {
    return { ok: false, error: `Solo puedes tener ${MAX_MASCOTAS} mascotas entre las que ya tienes y los huevos en incubación.` };
  }
  est.huevos[id] -= 1;
  const duracion = HUEVOS[id].horas * HORA_MS * nivel.tiempo;
  est.incubadora.huevos.push({ tipo: id, inicio: ahora, fin: ahora + duracion });
  return { ok: true, huevo: HUEVOS[id], duracion };
}

export function estadoIncubadora(est: EstadoPets, ahora: number): { nivel: NivelIncubadora; huevos: { tipo: string; restante: number; fraccion: number; listo: boolean }[] } | null {
  const nivel = incubadoraNivel(est);
  if (!nivel) return null;
  return {
    nivel,
    huevos: (est.incubadora?.huevos ?? []).map((h) => ({
      tipo: h.tipo,
      restante: Math.max(0, h.fin - ahora),
      fraccion: limitar((ahora - h.inicio) / Math.max(1, h.fin - h.inicio), 0, 1),
      listo: h.fin <= ahora
    }))
  };
}

function elegirPonderado(pesos: Record<string, number>, rnd: Rnd): string {
  const total = Object.values(pesos).reduce((a, b) => a + b, 0);
  let punto = rnd() * total;
  for (const [clave, peso] of Object.entries(pesos)) {
    punto -= peso;
    if (punto < 0) return clave;
  }
  return Object.keys(pesos)[0];
}

function pesosEspecie(rareza: string): Record<string, number> {
  const pesos: Record<string, number> = {};
  for (const [id, e] of Object.entries(ESPECIES)) pesos[id] = e.peso;
  if (rareza === "comun" || rareza === "poco_comun") delete pesos.dragon;
  else if (rareza === "epico" || rareza === "legendario") pesos.dragon *= 2;
  return pesos;
}

export function eclosionar(est: EstadoPets, ahora: number, rnd: Rnd = Math.random): { nuevas: Mascota[]; pendientes: number } {
  if (!est.incubadora) return { nuevas: [], pendientes: 0 };
  const listos = est.incubadora.huevos.filter((h) => h.fin <= ahora);
  const nuevas: Mascota[] = [];
  for (const huevo of listos) {
    const rareza = elegirPonderado(HUEVOS[huevo.tipo].rarezas, rnd);
    const especie = elegirPonderado(pesosEspecie(rareza), rnd);
    const nombres = NOMBRES[especie];
    const m: Mascota = {
      id: est.proximoId++,
      especie,
      nombre: nombres[Math.floor(rnd() * nombres.length)],
      rareza,
      calidad: huevo.tipo,
      crec: 0,
      xp: 0,
      hambre: 80,
      energia: 80,
      diversion: 80,
      limpieza: 80,
      dormido: false,
      ts: ahora,
      casa: 0,
      equipo: {},
      nacio: ahora
    };
    est.mascotas.push(m);
    nuevas.push(m);
    est.incubadora.huevos.splice(est.incubadora.huevos.indexOf(huevo), 1);
  }
  return { nuevas, pendientes: est.incubadora.huevos.length };
}


// ═══════════════ EXPEDICIONES ═══════════════
const PESOS_BASURA: Record<string, number> = { comun: 55, poco_comun: 35, raro: 10 };
const HORA_MIN = 60;

export function parsearTiempo(token: unknown): number | null {
  const m = String(token || "").toLowerCase().match(/^(\d+(?:[.,]\d+)?)(m|min|mins|h|hr|hrs)?$/);
  if (!m) return null;
  const n = parseFloat(m[1].replace(",", "."));
  const unidad = m[2] || "m";
  return Math.round(unidad.startsWith("h") ? n * HORA_MIN : n);
}

export function textoDuracion(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = Math.round(minutos % 60);
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function iniciarExpedicion(m: Mascota, zona: Zona, minutos: number, ahora: number): Fallo | Ok<{ fin: number; prep: number }> {
  const nivel = nivelDe(m);
  if (m.perdida) return { ok: false, error: `${m.nombre} está perdida. Llámala con *.petllamar*.` };
  if (m.expedicion) {
    return { ok: false, error: explorando(m, ahora) ? `${m.nombre} ya está investigando una zona.` : `${m.nombre} ya volvió de su expedición. Usa *.petreclamar* para recibir lo que encontró.` };
  }
  if (nivel < zona.nivel) return { ok: false, error: `${m.nombre} es nivel *${nivel}* y esta zona requiere nivel *${zona.nivel}*.` };
  if (m.dormido) return { ok: false, error: `${m.nombre} está durmiendo. Despiértalo antes de enviarlo a investigar.` };
  if (minutos < zona.minutos) return { ok: false, error: `El tiempo mínimo en *${zona.nombre}* es de ${textoDuracion(zona.minutos)}.` };
  if (minutos > MAX_MINUTOS_EXPEDICION) return { ok: false, error: `El tiempo máximo de una expedición es de ${textoDuracion(MAX_MINUTOS_EXPEDICION)}.` };
  if (m.energia < 25) return { ok: false, error: `${m.nombre} está muy cansado para investigar. Déjalo descansar.` };
  const hambreNecesaria = Math.ceil(15 + (minutos / 60) * 6 * (RASGOS[m.especie]?.hambre ?? 1));
  if (m.hambre < hambreNecesaria) {
    return { ok: false, error: `${m.nombre} necesita más comida para una expedición de ${textoDuracion(minutos)} (mínimo *${hambreNecesaria}* de comida, tiene *${Math.round(m.hambre)}*).` };
  }
  const prep = prepActiva(m, ahora);
  m.expedicion = { zona: zona.id, inicio: ahora, fin: ahora + minutos * 60000, minutos, prep };
  delete m.prep;
  return { ok: true, fin: m.expedicion.fin, prep };
}

export function favorableClima(especie: string, c: ClimaZona | null | undefined): boolean {
  if (!c) return false;
  if (especie === "pinguino") return c.tipo === "nieve" || (c.temperatura !== null && c.temperatura <= 3);
  if (especie === "ajolote") return c.tipo === "lluvia" || c.tipo === "tormenta";
  if (especie === "dragon") return c.temperatura !== null && c.temperatura >= 26;
  if (especie === "zorro") return c.tipo === "niebla";
  if (especie === "gato") return c.tipo === "nublado";
  if (especie === "perro") return c.tipo === "despejado" && c.esDia;
  return false;
}

function elegirPonderadoPares(pares: [string, number][], rnd: Rnd): string {
  const total = pares.reduce((a, [, p]) => a + p, 0);
  let punto = rnd() * total;
  for (const [valor, peso] of pares) {
    punto -= peso;
    if (punto < 0) return valor;
  }
  return pares[pares.length - 1][0];
}

function elegirItem(lista: ItemDef[], pesos: Record<string, number>, factorRaro: number, rnd: Rnd): ItemDef {
  const pares: [string, number][] = ORDEN_RAREZA
    .filter((r) => lista.some((i) => i.rareza === r) && (pesos[r] || 0) > 0)
    .map((r) => [r, pesos[r] * (ORDEN_RAREZA.indexOf(r) >= 2 ? factorRaro : 1)]);
  const rareza = elegirPonderadoPares(pares, rnd);
  const candidatos = lista.filter((i) => i.rareza === rareza);
  return candidatos[Math.floor(rnd() * candidatos.length)];
}

const tieneHabilidad = (m: Mascota, especie: string) => m.especie === especie && nivelDe(m) >= NIVEL_HABILIDAD;

export function cantidadBotin(zona: Zona, m: Mascota, minutos: number, clima: ClimaZona | null | undefined, rnd: Rnd = Math.random): number {
  const base = 2 * Math.pow(minutos / zona.minutos, 0.7);
  const favorable = favorableClima(m.especie, clima);
  const mult = (zona.favoritas.includes(m.especie) ? 1.25 : 1)
    * (favorable ? 1.1 : 1)
    * (nivelDe(m) >= 11 ? 1.1 : 1)
    * (tieneHabilidad(m, "pinguino") && favorable ? 1.2 : 1);
  const n = base * mult;
  let tiradas = Math.floor(n) + (rnd() < n % 1 ? 1 : 0);
  if (tieneHabilidad(m, "zorro") && rnd() < 0.25) tiradas += 1;
  return Math.max(1, Math.min(MAX_BOTIN, tiradas));
}

export function generarBotin(zona: Zona, m: Mascota, minutos: number, clima: ClimaZona | null | undefined, rnd: Rnd = Math.random): { botin: Record<string, number>; tiradas: number; duplicados: number } {
  const indicePet = Math.max(0, ORDEN_RAREZA.indexOf(m.rareza));
  const delaZona = Object.values(ITEMS).filter((i) => i.zona === zona.id);
  const universales = Object.values(ITEMS).filter((i) => !i.zona);
  const botin: Record<string, number> = {};
  const factorRaro = (1 + 0.05 * indicePet) * (nivelDe(m) >= 21 ? 1.1 : 1) * (tieneHabilidad(m, "gato") ? 1.25 : 1);
  const tiradas = cantidadBotin(zona, m, minutos, clima, rnd);
  let duplicados = 0;
  for (let i = 0; i < tiradas; i++) {
    const it = rnd() < PROB_BASURA ? elegirItem(universales, PESOS_BASURA, factorRaro, rnd) : elegirItem(delaZona, zona.pesos, factorRaro, rnd);
    let n = 1;
    if (tieneHabilidad(m, "perro") && rnd() < 0.2) {
      n = 2;
      duplicados += 1;
    }
    botin[it.id] = (botin[it.id] || 0) + n;
  }
  return { botin, tiradas, duplicados };
}

export function probPerdida(zona: Zona, m: Mascota, minutos: number, prep: number, est: EstadoPets): number {
  const tiempo = 1 + 0.15 * Math.min(5, Math.max(0, minutos / 60 - 1));
  const preparacion = 1 - Math.min(0.6, 0.08 * prep);
  const arbol = 1 - valorArbol(est, "islas");
  return Math.min(0.6, zona.riesgo * tiempo * preparacion * arbol * (RIESGO_ESPECIE[m.especie] ?? 1));
}

function calcularResultado(m: Mascota, ex: Expedicion, clima: ClimaZona | null | undefined, rnd: Rnd): ResultadoBase {
  const zona = ZONAS[ex.zona];
  const nivelAntes = nivelDe(m);
  const { botin, tiradas, duplicados } = generarBotin(zona, m, ex.minutos, clima, rnd);
  const xp = Math.round(ex.minutos * XP_POR_MINUTO * (zona.nivel / 15));
  const valor = Object.entries(botin).reduce((a, [id, n]) => a + ITEMS[id].precio * n, 0);
  const porcentaje = (nivelAntes >= 6 ? 0.05 : 0) + (tieneHabilidad(m, "dragon") ? 0.15 : 0);
  return { zona: ex.zona, minutos: ex.minutos, botin, tiradas, duplicados, xp, valor, porcentaje, monedas: Math.round(valor * porcentaje), nivelAntes };
}

function aplicarResultado(est: EstadoPets, m: Mascota, res: ResultadoBase): ResultadoAplicado {
  for (const [id, n] of Object.entries(res.botin)) est.items[id] = (est.items[id] || 0) + n;
  m.xp = (m.xp || 0) + res.xp;
  const notas: string[] = [];
  if (res.duplicados) notas.push(`🐾 *${HABILIDADES.perro.nombre.toUpperCase()}::* duplicó ${res.duplicados} hallazgo${res.duplicados > 1 ? "s" : ""}`);
  if (tieneHabilidad(m, "ajolote")) {
    m.energia = Math.min(100, m.energia + 25);
    notas.push(`🦎 *${HABILIDADES.ajolote.nombre.toUpperCase()}::* +25 de energía`);
  }
  return { ok: true, perdida: false, ...res, zona: ZONAS[res.zona], notas, nivelDespues: nivelDe(m) };
}

export function reclamarExpedicion(est: EstadoPets, m: Mascota, ahora: number, clima: ClimaZona | null | undefined, rnd: Rnd = Math.random): Fallo | Ok<{ perdida: true; zona: Zona; vuelve: number; probabilidad: number }> | ResultadoAplicado {
  const ex = m.expedicion;
  if (!ex) return { ok: false, error: `${m.nombre} no está en ninguna expedición.` };
  if (ahora < ex.fin) return { ok: false, espera: ex.fin - ahora };
  const zona = ZONAS[ex.zona];
  const resultado = calcularResultado(m, ex, clima, rnd);
  const probabilidad = probPerdida(zona, m, ex.minutos, ex.prep || 0, est);
  delete m.expedicion;
  if (rnd() < probabilidad) {
    m.perdida = { desde: ahora, vuelve: ahora + PERDIDA_HORAS * 3600000, resultado };
    return { ok: true, perdida: true, zona, vuelve: m.perdida.vuelve, probabilidad };
  }
  return aplicarResultado(est, m, resultado);
}

export function devolverPerdida(est: EstadoPets, m: Mascota, ahora: number): Fallo | (ResultadoAplicado & { conFlauta: boolean }) {
  if (!m.perdida) return { ok: false, error: `${m.nombre} no está perdida.` };
  const sola = ahora >= m.perdida.vuelve;
  if (!sola && !est.flauta) return { ok: false, espera: m.perdida.vuelve - ahora };
  const resultado = m.perdida.resultado;
  delete m.perdida;
  m.hambre = Math.min(m.hambre, 30);
  m.limpieza = Math.min(m.limpieza, 20);
  m.energia = Math.min(m.energia, 40);
  m.ts = ahora;
  return { ...aplicarResultado(est, m, resultado), conFlauta: !sola };
}

export function valorDe(id: string, cantidad = 1): number {
  return ITEMS[id].precio * cantidad;
}

export function vender(est: EstadoPets, id: string, cantidad: number | 'todo' | null): Fallo | Ok<{ cantidad: number; total: number; item: ItemDef }> {
  const tiene = est.items[id] || 0;
  if (tiene <= 0) return { ok: false, error: "No tienes ese ítem." };
  const n = cantidad === "todo" || !cantidad ? tiene : Math.min(tiene, cantidad);
  est.items[id] = tiene - n;
  if (est.items[id] <= 0) delete est.items[id];
  return { ok: true, cantidad: n, total: ITEMS[id].precio * n, item: ITEMS[id] };
}

export function venderTodo(est: EstadoPets): { total: number; cantidad: number } {
  let total = 0;
  let cantidad = 0;
  for (const [id, n] of Object.entries(est.items)) {
    total += ITEMS[id].precio * n;
    cantidad += n;
  }
  est.items = {};
  return { total, cantidad };
}

export function costeArbol(est: EstadoPets, rama: string): CosteArbol | null {
  const nivel = est.arbol[rama] || 0;
  const def = ARBOL[rama];
  if (nivel >= def.niveles.length) return null;
  return { nivel: nivel + 1, ...def.niveles[nivel] };
}

export function mejorarArbol(est: EstadoPets, rama: string, wallet: number): Fallo | Ok<{ coste: CosteArbol; nivel: number }> {
  const coste = costeArbol(est, rama);
  if (!coste) return { ok: false, error: "Esa rama ya está al nivel máximo." };
  const faltan = Object.entries(coste.items).filter(([id, n]) => (est.items[id] || 0) < n);
  if (faltan.length) {
    return { ok: false, error: `Te faltan materiales: ${faltan.map(([id, n]) => `${ITEMS[id].emoji} ${ITEMS[id].nombre} (${est.items[id] || 0}/${n})`).join(", ")}.` };
  }
  if (wallet < coste.monedas) return { ok: false, falta: coste.monedas, coste };
  for (const [id, n] of Object.entries(coste.items)) {
    est.items[id] -= n;
    if (est.items[id] <= 0) delete est.items[id];
  }
  est.arbol[rama] = coste.nivel;
  return { ok: true, coste, nivel: coste.nivel };
}


// ═══════════════ CLIMA ═══════════════
async function pedirJson(url: string, ms: number): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

const VIGENCIA_MS = 10 * 60 * 1000;
const CODIGOS_LLUVIA = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);

interface DatosClima { obtenido: number; horas: Map<number, number>; actualMm: number; codigo: number; temperatura: number | null }

let cache: DatosClima | null = null;
let pendiente: Promise<void> | null = null;

async function descargar(): Promise<DatosClima> {
  const url = "https://api.open-meteo.com/v1/forecast"
    + `?latitude=${CIUDAD.lat}&longitude=${CIUDAD.lon}`
    + "&current=precipitation,weather_code,temperature_2m"
    + "&hourly=precipitation&past_days=3&forecast_days=1"
    + "&timezone=GMT&timeformat=unixtime";
  const data = await pedirJson(url, 7000);
  const horas = new Map<number, number>();
  const tiempos = data?.hourly?.time || [];
  const lluvias = data?.hourly?.precipitation || [];
  tiempos.forEach((s: number, i: number) => horas.set(s * 1000, Number(lluvias[i]) || 0));
  const actual = data?.current || {};
  return {
    obtenido: Date.now(),
    horas,
    actualMm: Number(actual.precipitation) || 0,
    codigo: Number(actual.weather_code),
    temperatura: Number.isFinite(actual.temperature_2m) ? actual.temperature_2m : null
  };
}

export async function obtenerClima(): Promise<Clima> {
  if (cache && Date.now() - cache.obtenido < VIGENCIA_MS) return armar(cache, true);
  if (!pendiente) {
    pendiente = descargar()
      .then((c) => { cache = c; })
      .catch((e) => { console.log("[mascotas-clima] " + e.message); })
      .finally(() => { pendiente = null; });
  }
  await pendiente;
  return armar(cache, Boolean(cache));
}

function armar(datos: DatosClima | null, disponible: boolean): Clima {
  if (!datos) {
    return { disponible: false, llueve: false, ciudad: CIUDAD.nombre, temperatura: null, precipitacionEn: () => 0 };
  }
  const ahora = Date.now();
  const llueve = datos.actualMm >= LLUVIA_MINIMA_MM || CODIGOS_LLUVIA.has(datos.codigo);
  const precipitacionEn = (ts: number): number => {
    if (ts >= datos.obtenido - HORA_MS) return llueve ? Math.max(datos.actualMm, LLUVIA_MINIMA_MM) : 0;
    const hora = Math.ceil(ts / HORA_MS) * HORA_MS;
    return datos.horas.get(hora) || 0;
  };
  return {
    disponible: disponible && ahora - datos.obtenido < 6 * HORA_MS,
    llueve,
    ciudad: CIUDAD.nombre,
    temperatura: datos.temperatura,
    precipitacionEn
  };
}

const CODIGOS_NIEVE = new Set([71, 73, 75, 77, 85, 86]);
const CODIGOS_TORMENTA = new Set([95, 96, 99]);
const CODIGOS_NIEBLA = new Set([45, 48]);

type MapaClimaZonas = Record<string, ClimaZona>;
let cacheZonas: (MapaClimaZonas & { obtenido: number }) | null = null;
let pendienteZonas: Promise<void> | null = null;

function clasificar(c: any): ClimaZona {
  const codigo = Number(c.weather_code);
  const precipitacion = Number(c.precipitation) || 0;
  let tipo = "despejado";
  if ((Number(c.snowfall) || 0) > 0 || CODIGOS_NIEVE.has(codigo)) tipo = "nieve";
  else if (CODIGOS_TORMENTA.has(codigo)) tipo = "tormenta";
  else if (precipitacion >= LLUVIA_MINIMA_MM || CODIGOS_LLUVIA.has(codigo)) tipo = "lluvia";
  else if (CODIGOS_NIEBLA.has(codigo)) tipo = "niebla";
  else if ((Number(c.cloud_cover) || 0) >= 70 || codigo === 3) tipo = "nublado";
  return {
    disponible: true,
    tipo,
    temperatura: Number.isFinite(c.temperature_2m) ? c.temperature_2m : null,
    esDia: c.is_day !== 0,
    nubes: Number(c.cloud_cover) || 0
  };
}

const SIN_DATOS: ClimaZona = { disponible: false, tipo: "despejado", temperatura: null, esDia: true, nubes: 0 };

async function descargarZonas(zonas: Zona[]): Promise<MapaClimaZonas & { obtenido: number }> {
  const url = "https://api.open-meteo.com/v1/forecast"
    + `?latitude=${zonas.map((z: Zona) => z.lat).join(",")}&longitude=${zonas.map((z: Zona) => z.lon).join(",")}`
    + "&current=temperature_2m,precipitation,snowfall,weather_code,cloud_cover,is_day&timezone=GMT";
  const data = await pedirJson(url, 8000);
  const lista = Array.isArray(data) ? data : [data];
  const salida = { obtenido: Date.now() } as MapaClimaZonas & { obtenido: number };
  zonas.forEach((z: Zona, i: number) => {
    if (lista[i]?.current) salida[z.id] = clasificar(lista[i].current);
  });
  return salida;
}

export async function obtenerClimaZonas(zonas: Record<string, Zona>): Promise<Record<string, ClimaZona>> {
  const lista = Object.values(zonas);
  if (!cacheZonas || Date.now() - cacheZonas.obtenido >= VIGENCIA_MS) {
    if (!pendienteZonas) {
      pendienteZonas = descargarZonas(lista)
        .then((c) => { cacheZonas = c; })
        .catch((e) => { console.log("[mascotas-clima] zonas: " + e.message); })
        .finally(() => { pendienteZonas = null; });
    }
    await pendienteZonas;
  }
  const salida: Record<string, ClimaZona> = {};
  for (const z of lista) salida[z.id] = cacheZonas?.[z.id] && Date.now() - cacheZonas.obtenido < 6 * HORA_MS ? cacheZonas[z.id] : SIN_DATOS;
  return salida;
}


// ═══════════════ ARTE (SVG MASCOTAS) ═══════════════
type Paleta = Record<string, string>;
const PALETAS: Record<string, Paleta> = {
  perro: { pelaje: "#d99a5b", oscuro: "#8d5a2f", claro: "#f8e6c8", nariz: "#2b1d1a" },
  gato: { pelaje: "#aab2c2", oscuro: "#6c7587", claro: "#f0f2f7", nariz: "#f08ca0" },
  zorro: { pelaje: "#ee8426", oscuro: "#3a2318", claro: "#fff2df", nariz: "#241613" },
  pinguino: { pelaje: "#2e3a52", oscuro: "#1c2436", claro: "#f6f8fc", nariz: "#f2a23a" },
  ajolote: { pelaje: "#f8b3cb", oscuro: "#e0789f", claro: "#ffe6ef", nariz: "#c95b80" },
  dragon: { pelaje: "#5fc99c", oscuro: "#2e8c6c", claro: "#ffe9a6", nariz: "#2e6f58", hocico: "#a9ebcb" }
};

const OJO_Y: Record<string, number> = { perro: 3, gato: 3, zorro: 1, pinguino: 2, ajolote: 4, dragon: 3 };
const sepOjo = (especie: string) => (especie === "perro" ? 17 : especie === "ajolote" ? 21 : 18);

const espejo = (contenido: string) => `<g>${contenido}</g><g transform="scale(-1 1)">${contenido}</g>`;
const espejoCuerpo = (contenido: string) => `<g>${contenido}</g><g transform="translate(200 0) scale(-1 1)">${contenido}</g>`;

function orejas(especie: string, p: Paleta): string {
  if (especie === "perro") {
    return espejo(`<path d="M-30 -22C-54 -28 -60 8 -47 26C-38 30 -30 14 -27 -6Z" fill="${p.oscuro}"/>`);
  }
  if (especie === "gato") {
    return espejo(
      `<path d="M-40 -8L-35 -52L-8 -32Z" fill="${p.pelaje}" stroke="${p.oscuro}" stroke-width="2" stroke-linejoin="round"/>`
      + `<path d="M-34 -16L-32 -40L-17 -29Z" fill="#f6b4c2"/>`
    );
  }
  if (especie === "zorro") {
    return espejo(
      `<path d="M-41 -6L-39 -58L-7 -30Z" fill="${p.pelaje}" stroke="${p.oscuro}" stroke-width="2" stroke-linejoin="round"/>`
      + `<path d="M-39 -58L-39.5 -45L-26 -46.5Z" fill="${p.oscuro}"/>`
      + `<path d="M-35 -13L-34 -41L-16 -28Z" fill="${p.claro}"/>`
    );
  }
  if (especie === "ajolote") {
    return espejo(
      `<g stroke="#ff6b8f" stroke-width="5" stroke-linecap="round" fill="none"><path d="M-42 -6Q-58 -12 -62 -26"/><path d="M-45 6Q-64 4 -70 -6"/><path d="M-42 18Q-60 22 -66 12"/></g>`
      + `<g fill="#ff6b8f"><circle cx="-62" cy="-26" r="4.2"/><circle cx="-70" cy="-6" r="4.2"/><circle cx="-66" cy="12" r="4.2"/></g>`
    );
  }
  if (especie === "dragon") {
    return espejo(
      `<path d="M-42 -2L-64 -12L-48 14Z" fill="${p.oscuro}"/>`
      + `<path d="M-24 -30Q-36 -52 -22 -64Q-18 -46 -10 -34Z" fill="#f2d27a" stroke="#c9a845" stroke-width="1.5" stroke-linejoin="round"/>`
    );
  }
  return "";
}

function colas(especie: string, p: Paleta, uid: string): string {
  if (especie === "perro") {
    return `<g><animateTransform attributeName="transform" type="rotate" values="-10 136 152;12 136 152;-10 136 152" dur="0.9s" repeatCount="indefinite"/>`
      + `<path d="M136 152C170 148 176 116 162 98" fill="none" stroke="${p.pelaje}" stroke-width="13" stroke-linecap="round"/>`
      + `<circle cx="162" cy="98" r="6.5" fill="${p.claro}"/></g>`;
  }
  if (especie === "gato") {
    return `<g><animateTransform attributeName="transform" type="rotate" values="-6 136 160;8 136 160;-6 136 160" dur="2.4s" repeatCount="indefinite"/>`
      + `<path d="M136 162C178 166 182 122 160 110" fill="none" stroke="${p.pelaje}" stroke-width="11" stroke-linecap="round"/>`
      + `<path d="M136 162C178 166 182 122 160 110" fill="none" stroke="${p.oscuro}" stroke-width="11" stroke-dasharray="4 11" opacity=".55"/></g>`;
  }
  if (especie === "zorro") {
    return `<g><animateTransform attributeName="transform" type="rotate" values="-5 134 156;7 134 156;-5 134 156" dur="2.2s" repeatCount="indefinite"/>`
      + `<clipPath id="pt${uid}"><rect x="150" y="60" width="60" height="64"/></clipPath>`
      + `<path d="M132 158C168 170 196 136 178 90C176 112 154 126 130 138Z" fill="${p.pelaje}" stroke="${p.oscuro}" stroke-width="1.5" stroke-linejoin="round"/>`
      + `<path d="M132 158C168 170 196 136 178 90C176 112 154 126 130 138Z" fill="${p.claro}" clip-path="url(#pt${uid})"/></g>`;
  }
  if (especie === "pinguino") {
    return `<path d="M130 166Q150 166 154 178Q136 180 128 172Z" fill="${p.oscuro}"/>`;
  }
  if (especie === "ajolote") {
    return `<g><animateTransform attributeName="transform" type="rotate" values="-7 134 164;9 134 164;-7 134 164" dur="1.8s" repeatCount="indefinite"/>`
      + `<path d="M132 158Q178 140 190 172Q160 188 130 174Z" fill="${p.pelaje}" stroke="${p.oscuro}" stroke-width="1.5" stroke-linejoin="round"/>`
      + `<path d="M142 160Q172 156 184 172" fill="none" stroke="${p.oscuro}" stroke-width="2" opacity=".55"/></g>`;
  }
  const alas = `<path d="M74 118Q30 80 20 108Q34 108 36 122Q46 116 52 130Q62 122 74 130Z" fill="#3fae84" stroke="${p.oscuro}" stroke-width="2" stroke-linejoin="round"/>`
    + `<path d="M38 112L52 126M30 112L42 124" stroke="${p.oscuro}" stroke-width="1.5" opacity=".6"/>`;
  return `<g><animateTransform attributeName="transform" type="rotate" values="-2 100 124;3 100 124;-2 100 124" dur="2s" repeatCount="indefinite"/>${espejoCuerpo(alas)}</g>`
    + `<g><animateTransform attributeName="transform" type="rotate" values="-6 136 160;8 136 160;-6 136 160" dur="2.2s" repeatCount="indefinite"/>`
    + `<path d="M136 162C178 170 192 132 172 112" fill="none" stroke="${p.pelaje}" stroke-width="12" stroke-linecap="round"/>`
    + `<path d="M170 98L184 116L164 120Z" fill="${p.oscuro}" stroke="${p.oscuro}" stroke-width="2" stroke-linejoin="round"/></g>`;
}

function cabezaBase(especie: string, p: Paleta): string {
  const ojo = OJO_Y[especie];
  if (especie === "perro") {
    return `<ellipse rx="44" ry="37" fill="${p.pelaje}"/>`
      + `<ellipse cx="-19" cy="${ojo - 2}" rx="15" ry="16" fill="${p.oscuro}"/>`
      + `<path d="M0 -37Q-7 -22 0 -10Q7 -22 0 -37Z" fill="${p.claro}"/>`
      + `<ellipse cy="17" rx="19" ry="14" fill="${p.claro}"/>`;
  }
  if (especie === "gato") {
    return `<ellipse rx="44" ry="37" fill="${p.pelaje}"/>`
      + `<g stroke="${p.oscuro}" stroke-width="3" stroke-linecap="round" fill="none"><path d="M0 -36V-24"/><path d="M-10 -35L-8 -25"/><path d="M10 -35L8 -25"/></g>`
      + `<ellipse cy="18" rx="17" ry="12" fill="${p.claro}"/>`;
  }
  if (especie === "zorro") {
    return `<ellipse rx="43" ry="35" fill="${p.pelaje}"/>`
      + `<path d="M-44 6L-52 12L-42 14L-47 24L-34 24Q-24 36 0 38Q24 36 34 24L47 24L42 14L52 12L44 6Q34 2 20 10Q0 4 -20 10Q-34 2 -44 6Z" fill="${p.claro}"/>`;
  }
  if (especie === "pinguino") {
    return `<ellipse rx="42" ry="36" fill="${p.pelaje}"/>`
      + `<path d="M-31 4Q-35 -14 -17 -10Q0 -3 0 -3Q0 -3 17 -10Q35 -14 31 4Q29 25 0 31Q-29 25 -31 4Z" fill="${p.claro}"/>`;
  }
  if (especie === "ajolote") {
    return `<ellipse rx="46" ry="36" fill="${p.pelaje}"/>`
      + `<ellipse cy="17" rx="26" ry="15" fill="${p.claro}"/>`
      + `<g fill="${p.oscuro}" opacity=".35"><circle cx="-30" cy="-12" r="3"/><circle cx="30" cy="-12" r="3"/><circle cx="-22" cy="-24" r="2.2"/><circle cx="22" cy="-24" r="2.2"/><circle cx="0" cy="-26" r="2.4"/></g>`;
  }
  return `<ellipse rx="43" ry="36" fill="${p.pelaje}"/>`
    + `<path d="M-14 -34L-8 -50L-2 -35L4 -52L10 -35L16 -48L18 -33Z" fill="${p.oscuro}" stroke="${p.oscuro}" stroke-width="1.5" stroke-linejoin="round"/>`
    + `<ellipse cy="18" rx="22" ry="14" fill="${p.hocico}"/>`;
}

function rostro(especie: string, p: Paleta, animo: string, dormido: boolean, mojado: boolean): string {
  const ojo = OJO_Y[especie];
  const sep = sepOjo(especie);
  let ojos;
  if (dormido) {
    ojos = `<g stroke="#2a1c1a" stroke-width="3" stroke-linecap="round" fill="none"><path d="M${-sep - 6} ${ojo + 1}Q${-sep} ${ojo + 7} ${-sep + 6} ${ojo + 1}"/><path d="M${sep - 6} ${ojo + 1}Q${sep} ${ojo + 7} ${sep + 6} ${ojo + 1}"/></g>`;
  } else {
    const felino = (x: number, iris: string) => `<ellipse cx="${x}" cy="${ojo}" rx="8.2" ry="10" fill="${iris}"/><ellipse cx="${x}" cy="${ojo}" rx="3.6" ry="8.4" fill="#2a1c1a"/><circle cx="${x - 2.6}" cy="${ojo - 3.6}" r="3.4" fill="#fff"/><circle cx="${x + 2.6}" cy="${ojo + 3.4}" r="1.5" fill="#fff"/>`;
    const comun = (x: number, rx = 8, ry = 9.8) => `<ellipse cx="${x}" cy="${ojo}" rx="${rx}" ry="${ry}" fill="#2a1c1a"/><ellipse cx="${x}" cy="${ojo + 3}" rx="${rx - 1.6}" ry="${ry - 4.6}" fill="#6b3f8f" opacity=".55"/><circle cx="${x - 2.4}" cy="${ojo - 3.6}" r="3.6" fill="#fff"/><circle cx="${x + 2.8}" cy="${ojo + 3.4}" r="1.7" fill="#fff"/><circle cx="${x + 3.4}" cy="${ojo - 4}" r=".9" fill="#fff"/>`;
    const unOjo = (x: number) => {
      if (especie === "ajolote") return comun(x, 7, 8.4);
      return comun(x);
    };
    ojos = unOjo(-sep) + unOjo(sep);
    if (animo === "triste" || animo === "asustado") {
      ojos += `<g stroke="${especie === "pinguino" ? "#8793ad" : p.oscuro}" stroke-width="2.4" stroke-linecap="round"><path d="M${-sep - 7} ${ojo - 11}L${-sep + 5} ${ojo - 14}"/><path d="M${sep + 7} ${ojo - 11}L${sep - 5} ${ojo - 14}"/></g>`;
    }
  }
  const op = animo === "feliz" || dormido ? 0.8 : 0.55;
  const rubor = `<ellipse cx="${-sep - 9}" cy="${ojo + 13}" rx="7.5" ry="4.4" fill="#ff7fa8" opacity="${op}"/><ellipse cx="${sep + 9}" cy="${ojo + 13}" rx="7.5" ry="4.4" fill="#ff7fa8" opacity="${op}"/>`;

  const ny = especie === "perro" ? 10 : especie === "gato" ? 11 : 12;
  const my = ny + 3;
  let boca = "";
  if (especie === "perro") boca = `<ellipse cy="${ny}" rx="6.5" ry="4.8" fill="${p.nariz}"/><circle cx="-2" cy="${ny - 1.6}" r="1.4" fill="#fff" opacity=".7"/>`;
  else if (especie === "gato") boca = `<path d="M-4.5 ${ny - 2}H4.5L0 ${ny + 3.5}Z" fill="${p.nariz}"/>`;
  else if (especie === "zorro") boca = `<ellipse cy="${ny}" rx="5" ry="3.8" fill="${p.nariz}"/><circle cx="-1.6" cy="${ny - 1.2}" r="1.1" fill="#fff" opacity=".7"/>`;
  else if (especie === "dragon") boca = `<circle cx="-5" cy="${ny}" r="1.8" fill="${p.nariz}"/><circle cx="5" cy="${ny}" r="1.8" fill="${p.nariz}"/>`;

  let trazo = "";
  if (especie === "pinguino") {
    boca = `<path d="M-9 9Q0 3 9 9Q5 22 0 22Q-5 22 -9 9Z" fill="${p.nariz}" stroke="#c97a1a" stroke-width="1.2" stroke-linejoin="round"/><path d="M-6 13Q0 15 6 13" stroke="#c97a1a" stroke-width="1.4" fill="none"/>`;
  } else if (especie === "ajolote") {
    const curva = dormido ? "M-12 17Q0 23 12 17" : animo === "feliz" ? "M-15 14Q0 28 15 14" : animo === "triste" ? "M-12 23Q0 13 12 23" : animo === "asustado" ? "M-8 21Q-4 16 0 21Q4 16 8 21" : "M-12 17Q0 23 12 17";
    boca = `<circle cx="-4" cy="10" r="1.2" fill="${p.nariz}"/><circle cx="4" cy="10" r="1.2" fill="${p.nariz}"/>`;
    trazo = `<path d="${curva}" stroke="${p.nariz}" stroke-width="2.5" fill="none" stroke-linecap="round"/>`;
  } else if (dormido) {
    trazo = `<path d="M0 ${my}V${my + 3}M-5 ${my + 5}Q0 ${my + 8} 5 ${my + 5}" stroke="#4a2e24" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  } else if (animo === "feliz") {
    trazo = `<path d="M0 ${my}V${my + 3}M-10 ${my + 4}Q0 ${my + 14} 10 ${my + 4}Z" stroke="#4a2e24" stroke-width="2" fill="#7a2b34" stroke-linejoin="round" stroke-linecap="round"/>`
      + `<path d="M-5 ${my + 9}Q0 ${my + 16} 5 ${my + 9}Z" fill="#f4788d"/>`;
  } else if (animo === "asustado") {
    trazo = `<path d="M0 ${my}V${my + 3}" stroke="#4a2e24" stroke-width="2" fill="none" stroke-linecap="round"/><ellipse cy="${my + 8}" rx="3.4" ry="4.4" fill="#7a2b34" stroke="#4a2e24" stroke-width="1.6"/>`;
  } else if (animo === "triste") {
    trazo = `<path d="M0 ${my}V${my + 3}M-6 ${my + 8}Q0 ${my + 3} 6 ${my + 8}" stroke="#4a2e24" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  } else {
    trazo = `<path d="M0 ${my}V${my + 3}M-6 ${my + 4}Q-3 ${my + 8} 0 ${my + 3}Q3 ${my + 8} 6 ${my + 4}" stroke="#4a2e24" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  }

  let bigotes = "";
  if (especie === "gato") {
    bigotes = `<g stroke="${p.oscuro}" stroke-width="1.6" stroke-linecap="round" opacity=".8"><path d="M-17 ${ny + 4}L-40 ${ny}"/><path d="M-17 ${ny + 8}L-40 ${ny + 10}"/><path d="M17 ${ny + 4}L40 ${ny}"/><path d="M17 ${ny + 8}L40 ${ny + 10}"/></g>`;
  }
  const gotas = mojado
    ? `<path d="M-30 -30Q-33 -24 -30 -21Q-27 -24 -30 -30Z" fill="#5ab3ff"/><path d="M24 -34Q21 -28 24 -25Q27 -28 24 -34Z" fill="#5ab3ff"/><path d="M36 -12Q33 -6 36 -3Q39 -6 36 -12Z" fill="#5ab3ff"/>`
    : "";
  const sudor = animo === "asustado" && !dormido
    ? `<path class="sudor" d="M37 -16Q31 -6 37 -1Q43 -6 37 -16Z" fill="#8fd3ff" stroke="#4aa3e0" stroke-width="1.2"/><circle cx="35" cy="-6" r="1.5" fill="#fff" opacity=".9"/>`
    : "";
  return rubor + ojos + boca + trazo + bigotes + gotas + sudor;
}

const sombreroNavidad = (rojo: string, rojoOscuro: string, pompon: string) =>
  `<path d="M-25 -30C-25 -50 -6 -72 16 -69C34 -66 44 -52 42 -38C36 -50 28 -54 20 -50C26 -44 28 -36 26 -30Z" fill="${rojo}" stroke="${rojoOscuro}" stroke-width="1.8" stroke-linejoin="round"/>`
  + `<ellipse cx="0" cy="-30" rx="28" ry="7" fill="#fff" stroke="#dfe3ee" stroke-width="1.5"/>`
  + `<g fill="#f1f3fa"><circle cx="-18" cy="-30" r="3"/><circle cx="-6" cy="-27" r="3"/><circle cx="8" cy="-27" r="3"/><circle cx="19" cy="-30" r="3"/></g>`
  + `<circle cx="42" cy="-36" r="7.5" fill="${pompon}" stroke="#dfe3ee" stroke-width="1.5"/>`;

function accesoriosCabeza(equipo: Record<string, string>, especie: string, genero?: string, dormido = false): string {
  const ojo = OJO_Y[especie];
  const sep = sepOjo(especie);
  const traje = equipo.traje;
  let s = "";
  if (traje === "santa") {
    s += `<g transform="rotate(6 0 -30)">${sombreroNavidad("#e0394f", "#a82636", "#fff")}</g>`;
  }
  if (traje === "grinch") {
    s += `<g transform="rotate(-10 0 -30) scale(-1 1)">${sombreroNavidad("#c4252f", "#8c1a22", "#fff")}</g>`
      + `<g stroke="#245a24" stroke-width="5.5" stroke-linecap="round"><path d="M${-sep - 11} ${ojo - 18}L${-sep + 9} ${ojo - 9}"/><path d="M${sep + 11} ${ojo - 18}L${sep - 9} ${ojo - 9}"/></g>`;
  }
  if (traje === "renos") {
    s += espejo(`<g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#6d4120" stroke-width="6.4"><path d="M-14 -33Q-24 -48 -21 -66"/><path d="M-20 -50Q-32 -52 -38 -62"/><path d="M-21 -63Q-28 -68 -27 -78"/></g>`
      + `<g stroke="#b9803f" stroke-width="3"><path d="M-14 -33Q-24 -48 -21 -66"/><path d="M-20 -50Q-32 -52 -38 -62"/><path d="M-21 -63Q-28 -68 -27 -78"/></g></g>`)
      + `<g transform="translate(0 -33)"><path d="M0 0C-8 -10 -22 -4 -10 4Z" fill="#e0394f" stroke="#a82636" stroke-width="1.2"/><path d="M0 0C8 -10 22 -4 10 4Z" fill="#e0394f" stroke="#a82636" stroke-width="1.2"/><circle cy="1" r="3.2" fill="#ff6b7d" stroke="#a82636" stroke-width="1"/></g>`;
  }
  if (genero && !traje && !equipo.cabeza) {
    if (genero === "mujer") {
      s += `<g transform="translate(-30 -27) rotate(-24)" fill="#ff7eb6" stroke="#d94c8a" stroke-width="1.6" stroke-linejoin="round"><path d="M0 0C-17 -15 -22 8 -5 7Z"/><path d="M0 0C17 -15 22 8 5 7Z"/><circle cy="2" r="3.8" fill="#ff9ccb"/></g>`;
    } else if (genero === "hombre") {
      s += `<path d="M-3 -35Q-10 -50 3 -51Q-1 -46 6 -40" fill="none" stroke="#ffffff" stroke-width="5.6" stroke-linecap="round" opacity=".55"/>`
        + `<path d="M-3 -35Q-10 -50 3 -51Q-1 -46 6 -40" fill="none" stroke="#3a2a26" stroke-width="3.2" stroke-linecap="round"/>`;
    } else {
      s += `<g transform="translate(-29 -27) rotate(-18)"><path d="M0 -9L2.6 -3L9 -2.6L4 1.6L5.6 8L0 4.4L-5.6 8L-4 1.6L-9 -2.6L-2.6 -3Z" fill="#5ec2f2" stroke="#2f8fc4" stroke-width="1.4" stroke-linejoin="round"/></g>`;
    }
  }
  if (genero === "mujer" && !dormido) {
    s += `<g stroke="#2a1c1a" stroke-width="2.3" stroke-linecap="round"><path d="M${-sep - 7} ${ojo - 6}L${-sep - 14} ${ojo - 10}"/><path d="M${-sep - 8} ${ojo - 1}L${-sep - 16} ${ojo - 3}"/><path d="M${sep + 7} ${ojo - 6}L${sep + 14} ${ojo - 10}"/><path d="M${sep + 8} ${ojo - 1}L${sep + 16} ${ojo - 3}"/></g>`;
  }
  if (equipo.cabeza === "gorrito" && !traje) {
    s += `<g transform="rotate(12 0 -34)"><path d="M-15 -31L0 -68L15 -31Z" fill="#ff5d8f" stroke="#c63a68" stroke-width="1.5" stroke-linejoin="round"/>`
      + `<circle cx="-4" cy="-48" r="2.4" fill="#fff"/><circle cx="5" cy="-40" r="2.4" fill="#ffe14d"/><circle cx="-1" cy="-58" r="2" fill="#6ee7ff"/>`
      + `<circle cx="0" cy="-69" r="5" fill="#ffe14d"/><ellipse cy="-31" rx="17" ry="4" fill="#ffd0e0"/></g>`;
  }
  if (equipo.cabeza === "corona" && !traje) {
    s += `<g><path d="M-19 -30L-21 -54L-10 -43L0 -58L10 -43L21 -54L19 -30Z" fill="#ffd23f" stroke="#c9962b" stroke-width="2" stroke-linejoin="round"/>`
      + `<rect x="-19" y="-34" width="38" height="6" rx="2" fill="#f0b91f" stroke="#c9962b" stroke-width="1.5"/>`
      + `<circle cx="0" cy="-37" r="2.6" fill="#e0394f"/><circle cx="-11" cy="-37" r="2" fill="#3b82f6"/><circle cx="11" cy="-37" r="2" fill="#3b82f6"/>`
      + `<circle cx="-21" cy="-54" r="2.4" fill="#ffd23f" stroke="#c9962b"/><circle cx="21" cy="-54" r="2.4" fill="#ffd23f" stroke="#c9962b"/><circle cx="0" cy="-58" r="2.4" fill="#ffd23f" stroke="#c9962b"/></g>`;
  }
  if (equipo.cara === "gafas") {
    s += `<g><rect x="${-sep - 12}" y="${ojo - 9}" width="24" height="17" rx="7" fill="#17171c" stroke="#3a3a46" stroke-width="1.5"/>`
      + `<rect x="${sep - 12}" y="${ojo - 9}" width="24" height="17" rx="7" fill="#17171c" stroke="#3a3a46" stroke-width="1.5"/>`
      + `<path d="M${-sep + 12} ${ojo - 3}Q0 ${ojo - 6} ${sep - 12} ${ojo - 3}" stroke="#3a3a46" stroke-width="2.4" fill="none"/>`
      + `<path d="M${-sep - 8} ${ojo - 5}L${-sep - 2} ${ojo - 5}M${sep - 8} ${ojo - 5}L${sep - 2} ${ojo - 5}" stroke="#8ab4ff" stroke-width="2" stroke-linecap="round" opacity=".8"/></g>`;
  }
  return s;
}

function accesoriosCuello(equipo: Record<string, string>, y: number, genero?: string): string {
  let s = "";
  const traje = equipo.traje;
  if (traje === "santa") {
    s += `<path d="M-32 ${y - 3}Q0 ${y + 13} 32 ${y - 3}" fill="none" stroke="#f1f3fa" stroke-width="12" stroke-linecap="round"/>`
      + `<g fill="#fff" stroke="#dfe3ee" stroke-width="1"><circle cx="-26" cy="${y - 1}" r="5"/><circle cx="-14" cy="${y + 5}" r="5.4"/><circle cx="0" cy="${y + 8}" r="5.6"/><circle cx="14" cy="${y + 5}" r="5.4"/><circle cx="26" cy="${y - 1}" r="5"/></g>`;
  } else if (traje === "grinch") {
    s += `<path d="M-33 ${y - 3}Q0 ${y + 14} 33 ${y - 3}" fill="none" stroke="#6fcf5b" stroke-width="13" stroke-linecap="round"/>`
      + `<path d="M-33 ${y - 3}Q0 ${y + 14} 33 ${y - 3}" fill="none" stroke="#3e9a3a" stroke-width="13" stroke-dasharray="2 6" opacity=".55"/>`
      + `<g fill="#6fcf5b" stroke="#3e9a3a" stroke-width="1"><circle cx="-24" cy="${y + 4}" r="4.6"/><circle cx="-8" cy="${y + 11}" r="4.8"/><circle cx="8" cy="${y + 11}" r="4.8"/><circle cx="24" cy="${y + 4}" r="4.6"/></g>`;
  } else if (traje === "renos") {
    s += `<path d="M-30 ${y - 3}Q0 ${y + 13} 30 ${y - 3}" fill="none" stroke="#6d4120" stroke-width="6.5" stroke-linecap="round"/>`
      + `<path d="M-24 ${y}Q0 ${y + 10} 24 ${y}" fill="none" stroke="#e0394f" stroke-width="2" stroke-dasharray="3 5"/>`
      + [-12, 0, 12].map((bx, i) => `<g transform="translate(${bx} ${y + 8 + (i === 1 ? 4 : 0)})"><circle r="5.2" fill="#ffd23f" stroke="#c9962b" stroke-width="1.4"/><path d="M-4.4 0H4.4" stroke="#c9962b" stroke-width="1.2"/><circle cx="-1.6" cy="-1.8" r="1.2" fill="#fff" opacity=".9"/></g>`).join("")
      + `<path d="M16 ${y + 2}Q24 ${y - 4} 26 ${y + 4}Q24 ${y + 8} 16 ${y + 2}Z" fill="#2f8f4e" stroke="#1f6a38" stroke-width="1.2"/><circle cx="21" cy="${y + 3}" r="1.8" fill="#e0394f"/><circle cx="24" cy="${y + 1}" r="1.5" fill="#e0394f"/>`;
  }
  if (!equipo.cuello && !traje && genero === "hombre") {
    s += `<path d="M-31 ${y - 4}Q0 ${y + 8} 31 ${y - 4}L4 ${y + 26}Q0 ${y + 30} -4 ${y + 26}Z" fill="#e0394f" stroke="#a82636" stroke-width="1.6" stroke-linejoin="round"/>`
      + `<g fill="#fff" opacity=".9"><circle cx="-18" cy="${y}" r="1.8"/><circle cx="-8" cy="${y + 6}" r="1.8"/><circle cx="8" cy="${y + 6}" r="1.8"/><circle cx="18" cy="${y}" r="1.8"/><circle cx="0" cy="${y + 14}" r="1.8"/><circle cx="0" cy="${y + 3}" r="1.5"/></g>`;
  } else if (!equipo.cuello && !traje && genero === "mujer") {
    s += `<path d="M-27 ${y - 2}Q0 ${y + 12} 27 ${y - 2}" fill="none" stroke="#ff5fae" stroke-width="6" stroke-linecap="round"/>`
      + `<path d="M-20 ${y + 1}Q0 ${y + 10} 20 ${y + 1}" fill="none" stroke="#fff" stroke-width="1.6" stroke-dasharray="1 5" stroke-linecap="round" opacity=".8"/>`
      + `<path d="M0 ${y + 14}C-9 ${y + 6} -4 ${y + 2} 0 ${y + 7}C4 ${y + 2} 9 ${y + 6} 0 ${y + 14}Z" fill="#ff3d94" stroke="#c42072" stroke-width="1.3" stroke-linejoin="round"/>`;
  } else if (!equipo.cuello && !traje && genero === "neutro") {
    s += `<path d="M-27 ${y - 2}Q0 ${y + 12} 27 ${y - 2}" fill="none" stroke="#5ec2f2" stroke-width="6" stroke-linecap="round"/>`
      + `<path d="M-20 ${y + 1}Q0 ${y + 10} 20 ${y + 1}" fill="none" stroke="#fff" stroke-width="1.6" stroke-dasharray="1 5" stroke-linecap="round" opacity=".8"/>`
      + `<g transform="translate(0 ${y + 10})"><path d="M0 -6L1.8 -2L6 -1.8L2.7 1L3.8 5.4L0 3L-3.8 5.4L-2.7 1L-6 -1.8L-1.8 -2Z" fill="#ffd23f" stroke="#c9962b" stroke-width="1.2" stroke-linejoin="round"/></g>`;
  } else if (!equipo.cuello && !traje && !genero) {
    s += `<path d="M-27 ${y - 2}Q0 ${y + 12} 27 ${y - 2}" fill="none" stroke="#ff5fae" stroke-width="6" stroke-linecap="round"/>`
      + `<path d="M-20 ${y + 1}Q0 ${y + 10} 20 ${y + 1}" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-dasharray="1 5" stroke-linecap="round" opacity=".8"/>`
      + `<circle cx="0" cy="${y + 8.5}" r="5.2" fill="#ffd23f" stroke="#c9962b" stroke-width="1.5"/><path d="M-3.4 ${y + 8.5}h6.8M0 ${y + 8.5}v3" stroke="#c9962b" stroke-width="1.2"/><circle cx="-1.6" cy="${y + 6.6}" r="1.2" fill="#fff" opacity=".9"/>`;
  }
  if (equipo.cuello === "collar" && !traje) {
    s += `<path d="M-30 ${y - 3}Q0 ${y + 13} 30 ${y - 3}" fill="none" stroke="#d93b4b" stroke-width="6" stroke-linecap="round"/>`
      + `<circle cx="0" cy="${y + 8}" r="5" fill="#ffd23f" stroke="#c9962b" stroke-width="1.5"/>`;
  }
  if (equipo.cuello === "bufanda" && !traje) {
    s += `<path d="M-34 ${y - 4}Q0 ${y + 14} 34 ${y - 4}" fill="none" stroke="#e64a5c" stroke-width="13" stroke-linecap="round"/>`
      + `<path d="M-34 ${y - 4}Q0 ${y + 14} 34 ${y - 4}" fill="none" stroke="#fff" stroke-width="13" stroke-dasharray="5 11" opacity=".85"/>`
      + `<path d="M18 ${y + 6}L28 ${y + 34}L14 ${y + 37}L8 ${y + 10}Z" fill="#e64a5c" stroke="#b83446" stroke-width="1.5" stroke-linejoin="round"/>`
      + `<path d="M12 ${y + 26}L25 ${y + 23}" stroke="#fff" stroke-width="3"/>`;
  }
  return s;
}

function cuerpo(especie: string, p: Paleta, equipo: Record<string, string>): string {
  let s;
  if (especie === "pinguino") {
    s = `<ellipse cx="100" cy="141" rx="40" ry="38" fill="${p.pelaje}"/>`
      + `<ellipse cx="100" cy="149" rx="28" ry="30" fill="${p.claro}"/>`
      + espejoCuerpo(`<path d="M64 124Q44 140 52 166Q67 158 70 134Z" fill="${p.oscuro}"/>`);
  } else if (especie === "ajolote") {
    s = `<ellipse cx="100" cy="143" rx="38" ry="35" fill="${p.pelaje}"/>`
      + `<ellipse cx="100" cy="151" rx="25" ry="25" fill="${p.claro}"/>`
      + `<g fill="${p.oscuro}" opacity=".3"><circle cx="76" cy="132" r="3"/><circle cx="124" cy="132" r="3"/><circle cx="82" cy="144" r="2.4"/><circle cx="118" cy="144" r="2.4"/></g>`;
  } else {
    s = `<ellipse cx="66" cy="152" rx="17" ry="21" fill="${p.pelaje}"/><ellipse cx="134" cy="152" rx="17" ry="21" fill="${p.pelaje}"/>`
      + `<ellipse cx="100" cy="140" rx="39" ry="37" fill="${p.pelaje}"/>`
      + `<ellipse cx="100" cy="150" rx="24" ry="26" fill="${p.claro}"/>`;
  }
  if (especie === "gato") {
    s += `<g stroke="${p.oscuro}" stroke-width="3" stroke-linecap="round" opacity=".55"><path d="M64 140L72 142"/><path d="M62 150L71 150"/><path d="M136 140L128 142"/><path d="M138 150L129 150"/></g>`;
  }
  if (especie === "dragon") {
    s += `<g stroke="#e0bb55" stroke-width="2.5" stroke-linecap="round" fill="none" opacity=".8"><path d="M86 140Q100 144 114 140"/><path d="M84 152Q100 157 116 152"/><path d="M86 164Q100 168 114 164"/></g>`;
  }
  if (equipo.traje === "santa") {
    s += `<path d="M62 124Q100 108 138 124L146 170Q100 184 54 170Z" fill="#e0394f" stroke="#a82636" stroke-width="2" stroke-linejoin="round"/>`
      + `<path d="M100 116V180" stroke="#fff" stroke-width="7"/><path d="M54 170Q100 184 146 170" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/>`
      + `<path d="M59 149Q100 160 141 149" fill="none" stroke="#2a1f1c" stroke-width="8"/><rect x="90" y="150" width="20" height="14" rx="3" fill="#ffd23f" stroke="#c9962b" stroke-width="2"/><rect x="96" y="154" width="8" height="6" rx="1.5" fill="#2a1f1c"/>`;
  }
  if (equipo.traje === "grinch") {
    s += `<path d="M62 124Q100 108 138 124L146 170Q100 184 54 170Z" fill="#6fcf5b" stroke="#3e9a3a" stroke-width="2" stroke-linejoin="round"/>`
      + `<path d="M54 170Q100 184 146 170" fill="none" stroke="#3e9a3a" stroke-width="7" stroke-dasharray="3 5"/>`
      + `<g stroke="#3e9a3a" stroke-width="2" stroke-linecap="round" opacity=".7"><path d="M72 136l4 6M84 132l4 7M116 132l-4 7M128 136l-4 6M76 156l4 6M120 156l4 6"/></g>`
      + `<path d="M100 164C91 155 94 148 100 153C106 148 109 155 100 164Z" fill="#e0394f" stroke="#a82636" stroke-width="1.5" stroke-linejoin="round"/>`;
  }
  if (equipo.cuerpo === "impermeable") {
    s += `<path d="M62 124Q100 108 138 124L146 170Q100 184 54 170Z" fill="#ffd23f" stroke="#d7a912" stroke-width="2" stroke-linejoin="round"/>`
      + `<path d="M100 114V178" stroke="#d7a912" stroke-width="2"/><circle cx="94" cy="140" r="3" fill="#d7a912"/><circle cx="94" cy="158" r="3" fill="#d7a912"/>`
      + `<path d="M66 128Q100 116 134 128" fill="none" stroke="#fff3a8" stroke-width="3" stroke-linecap="round" opacity=".7"/>`;
  }
  if (especie === "pinguino") {
    s += `<ellipse cx="82" cy="177" rx="14" ry="6" fill="${p.nariz}"/><ellipse cx="118" cy="177" rx="14" ry="6" fill="${p.nariz}"/>`;
  } else if (especie === "ajolote") {
    s += `<ellipse cx="78" cy="175" rx="14" ry="7.5" fill="${p.pelaje}" stroke="${p.oscuro}" stroke-width="1"/><ellipse cx="122" cy="175" rx="14" ry="7.5" fill="${p.pelaje}" stroke="${p.oscuro}" stroke-width="1"/>`
      + `<g fill="${p.oscuro}" opacity=".6"><circle cx="72" cy="178" r="1.6"/><circle cx="78" cy="179" r="1.6"/><circle cx="84" cy="178" r="1.6"/><circle cx="116" cy="178" r="1.6"/><circle cx="122" cy="179" r="1.6"/><circle cx="128" cy="178" r="1.6"/></g>`;
  } else {
    s += `<ellipse cx="82" cy="174" rx="13" ry="8" fill="${p.claro}" stroke="${p.pelaje}" stroke-width="1"/><ellipse cx="118" cy="174" rx="13" ry="8" fill="${p.claro}" stroke="${p.pelaje}" stroke-width="1"/>`
      + `<ellipse cx="62" cy="174" rx="13" ry="7" fill="${p.pelaje}"/><ellipse cx="138" cy="174" rx="13" ry="7" fill="${p.pelaje}"/>`;
  }
  return s;
}

const LUPA = `<g><animateTransform attributeName="transform" type="rotate" values="-14 130 162;14 130 162;-14 130 162" dur="1.4s" repeatCount="indefinite"/>`
  + `<line x1="132" y1="164" x2="152" y2="142" stroke="#7a5a3a" stroke-width="5" stroke-linecap="round"/>`
  + `<circle cx="158" cy="132" r="14" fill="#cfeaff" fill-opacity=".55" stroke="#5b6a7e" stroke-width="4"/>`
  + `<path d="M150 127Q153 122 160 122" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".9"/></g>`;

export interface OpcionesSvgMascota { especie: string; etapa?: string; dormido?: boolean; animo?: string; mojado?: boolean; equipo?: Record<string, string>; uid?: string; x?: number; y?: number; k?: number; buscando?: boolean; genero?: "hombre" | "mujer" | "neutro" }

const chibi = (c: string) => `<g transform="translate(100 176) scale(.86) translate(-100 -176)">${c}</g>`;

export function svgMascota({ especie, etapa = "adulto", dormido = false, animo = "normal", mojado = false, equipo = {}, uid = "a", x = 100, y = 180, k = 1, buscando = false, genero }: OpcionesSvgMascota): string {
  const p = PALETAS[especie];
  const e = ETAPAS.find((t) => t.id === etapa) || ETAPAS[2];
  const ch = e.cabeza;
  const cuelloY = 98 + 33 * ch * 1.12;
  const cabeza = cabezaBase(especie, p);
  const cara = rostro(especie, p, animo, dormido, mojado);
  const zzz = dormido
    ? `<g class="zz" fill="#6b7fd6" font-weight="800" font-family="system-ui,sans-serif"><text x="150" y="60" font-size="20">Z</text><text x="166" y="42" font-size="15">z</text><text x="178" y="28" font-size="11">z</text></g>`
    : "";
  return `<g class="pt" transform="translate(${x} ${y}) scale(${(k * e.escala).toFixed(3)}) translate(-100 -180)">`
    + `<ellipse cx="100" cy="179" rx="56" ry="8" fill="#000" opacity=".16"/>`
    + chibi(colas(especie, p, uid))
    + `<g>${dormido ? `<animateTransform attributeName="transform" type="translate" values="0 0;0 1.6;0 0" dur="3.2s" repeatCount="indefinite"/>` : ""}`
    + chibi(cuerpo(especie, p, equipo))
    + `<g transform="translate(100 98) scale(${(ch * 1.12).toFixed(3)})"><g>`
    + (dormido
      ? `<animateTransform attributeName="transform" type="translate" values="0 0;0 2;0 0" dur="3.2s" repeatCount="indefinite"/>`
      : buscando
        ? `<animateTransform attributeName="transform" type="translate" values="0 0;0 5;0 0" dur="0.9s" repeatCount="indefinite"/>`
        : `<animateTransform attributeName="transform" type="translate" values="0 0;0 -1.6;0 0" dur="2.6s" repeatCount="indefinite"/>`)
    + orejas(especie, p) + cabeza + cara + accesoriosCabeza(equipo, especie, genero, dormido) + `</g></g>`
    + `<g transform="translate(100 0)">${accesoriosCuello(equipo, cuelloY, genero)}</g>`
    + `</g>` + zzz + (buscando ? LUPA : "") + `</g>`;
}

const ESTILO_CASA = [
  { pared: "#c88f52", techo: "#8a4b2a", linea: "#a8733a" },
  { pared: "#c9573f", techo: "#4b4b5c", linea: "#a8432f" },
  { pared: "#f3ead6", techo: "#2f6fb8", linea: "#d9ccb0" }
];

export function svgCasa(nivel: number, { x = 0, y = 0, k = 1 }: { x?: number; y?: number; k?: number } = {}): string {
  const c = ESTILO_CASA[nivel - 1] || ESTILO_CASA[0];
  let s = `<g transform="translate(${x} ${y}) scale(${k})">`
    + `<ellipse cx="65" cy="2" rx="78" ry="7" fill="#000" opacity=".14"/>`;
  if (nivel >= 2) s += `<rect x="92" y="-96" width="16" height="40" fill="#8f3a2b"/><rect x="89" y="-100" width="22" height="7" fill="#6d2b20"/>`;
  s += `<rect x="0" y="-62" width="130" height="62" fill="${c.pared}" stroke="${c.linea}" stroke-width="2"/>`;
  if (nivel === 1) {
    for (let i = 1; i < 5; i++) s += `<path d="M${i * 26} -62V0" stroke="${c.linea}" stroke-width="1.5"/>`;
  } else if (nivel === 2) {
    for (let r = 0; r < 5; r++) {
      s += `<path d="M0 ${-62 + r * 12.4}H130" stroke="${c.linea}" stroke-width="1.2"/>`;
      for (let b = 0; b < 7; b++) s += `<path d="M${(b * 20 + (r % 2) * 10)} ${-62 + r * 12.4}v12.4" stroke="${c.linea}" stroke-width="1.2"/>`;
    }
  } else {
    s += `<rect x="6" y="-52" width="22" height="22" rx="3" fill="#a9d8ff" stroke="#b79a52" stroke-width="2"/><path d="M17 -52V-30M6 -41H28" stroke="#b79a52" stroke-width="2"/>`
      + `<rect x="102" y="-52" width="22" height="22" rx="3" fill="#a9d8ff" stroke="#b79a52" stroke-width="2"/><path d="M113 -52V-30M102 -41H124" stroke="#b79a52" stroke-width="2"/>`
      + `<path d="M0 -62H130" stroke="#d6b44f" stroke-width="3"/>`;
  }
  s += `<path d="M-12 -60L65 -112L142 -60Z" fill="${c.techo}" stroke="#00000033" stroke-width="2" stroke-linejoin="round"/>`;
  if (nivel === 3) s += `<path d="M65 -112V-132" stroke="#8a8a8a" stroke-width="2"/><path d="M65 -132L83 -126L65 -120Z" fill="#e0394f"/>`;
  s += `<path d="M43 0V-34A22 22 0 0 1 87 -34V0Z" fill="#2a1f1c"/>`
    + `<path d="M43 0V-34A22 22 0 0 1 87 -34V0" fill="none" stroke="${nivel === 3 ? "#d6b44f" : c.linea}" stroke-width="4"/>`;
  if (nivel === 3) s += `<g><circle cx="10" cy="-6" r="5" fill="#ff6b9d"/><circle cx="22" cy="-3" r="4" fill="#ffd23f"/><circle cx="120" cy="-5" r="5" fill="#ff6b9d"/><circle cx="108" cy="-3" r="4" fill="#fff"/></g>`;
  return s + `</g>`;
}

export function svgPuertaClip(uid: string, nivel: number, { x, y, k }: { x: number; y: number; k: number }): string {
  return `<clipPath id="pu${uid}"><path transform="translate(${x} ${y}) scale(${k})" d="M43 0V-34A22 22 0 0 1 87 -34V0Z"/></clipPath>`;
}

function gotasLluvia() {
  let s = `<g class="lluvia" stroke="#e8f4ff" stroke-width="1.6" stroke-linecap="round" opacity=".85">`;
  for (let i = 0; i < 26; i++) {
    const x = (i * 37) % 330;
    const demora = ((i * 0.23) % 1.1).toFixed(2);
    s += `<line x1="${x}" y1="-14" x2="${x - 4}" y2="-2" style="animation-delay:-${demora}s"/>`;
  }
  return s + `</g>`;
}

export interface OpcionesSvgEscena { especie: string; etapa: string; dormido: boolean; animo: string; mojado: boolean; equipo: Record<string, string>; casa: number; llueve: boolean; noche: boolean; uid: string }

export function svgEscena({ especie, etapa, dormido, animo, mojado, equipo, casa, llueve, noche, uid }: OpcionesSvgEscena): string {
  const cieloA = llueve ? "#7c8ca2" : noche ? "#1b2447" : "#9fdcff";
  const cieloB = llueve ? "#b3bfce" : noche ? "#3b4a86" : "#eaf8ff";
  const suelo = llueve ? "#4f9a58" : noche ? "#2b5a49" : "#7bcf68";
  const e = ETAPAS.find((t) => t.id === etapa) || ETAPAS[2];
  let s = `<svg viewBox="0 0 320 230" xmlns="http://www.w3.org/2000/svg" class="escena" role="img">`
    + `<defs><linearGradient id="cl${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${cieloA}"/><stop offset="1" stop-color="${cieloB}"/></linearGradient></defs>`
    + `<rect width="320" height="230" fill="url(#cl${uid})"/>`;
  if (noche && !llueve) {
    s += `<circle cx="268" cy="38" r="15" fill="#fff6cf"/><circle cx="274" cy="34" r="13" fill="#2a3566"/>`
      + `<g fill="#fff" opacity=".85"><circle cx="40" cy="28" r="1.6"/><circle cx="96" cy="50" r="1.2"/><circle cx="150" cy="22" r="1.5"/><circle cx="210" cy="56" r="1.2"/><circle cx="300" cy="90" r="1.4"/><circle cx="20" cy="84" r="1.2"/></g>`;
  } else if (!llueve) {
    s += `<circle cx="276" cy="40" r="19" fill="#ffe27a"/><circle cx="276" cy="40" r="26" fill="#ffe27a" opacity=".3"/>`;
  }
  const nube = llueve ? "#5d6b80" : noche ? "#46508a" : "#fff";
  s += `<g fill="${nube}" opacity="${llueve ? 0.95 : 0.9}"><ellipse cx="70" cy="42" rx="34" ry="13"/><ellipse cx="92" cy="34" rx="22" ry="12"/><ellipse cx="190" cy="30" rx="30" ry="11"/><ellipse cx="208" cy="23" rx="19" ry="10"/>`
    + (llueve ? `<ellipse cx="270" cy="52" rx="36" ry="13"/><ellipse cx="250" cy="44" rx="22" ry="11"/>` : "")
    + `</g>`
    + `<rect y="190" width="320" height="40" fill="${suelo}"/><path d="M0 190Q40 182 80 190T160 190T240 190T320 190V196H0Z" fill="${suelo}"/>`;
  if (llueve) s += `<ellipse cx="260" cy="212" rx="30" ry="5" fill="#8fc9ff" opacity=".55"/><ellipse cx="60" cy="220" rx="22" ry="4" fill="#8fc9ff" opacity=".5"/>`;

  const protegido = llueve && casa > 0;
  const conCasa = casa > 0;
  const casaK = 1.18;
  const casaX = 20;
  const casaY = 196;
  const puertaX = casaX + 43 * casaK;
  if (conCasa) s += svgCasa(casa, { x: casaX, y: casaY, k: casaK });
  if (protegido) {
    s += `<defs>${svgPuertaClip(uid, casa, { x: casaX, y: casaY, k: casaK })}</defs>`
      + `<g clip-path="url(#pu${uid})"><rect x="${puertaX}" y="${casaY - 70}" width="${44 * casaK}" height="${70}" fill="#3a2b27"/>`
      + svgMascota({ especie, etapa, dormido, animo, mojado: false, equipo, uid, x: casaX + 65 * casaK, y: casaY - 2, k: 0.36 / e.escala })
      + `</g>`
      + `<path d="M${casaX + 43 * casaK} ${casaY}V${casaY - 34 * casaK}A${22 * casaK} ${22 * casaK} 0 0 1 ${casaX + 87 * casaK} ${casaY - 34 * casaK}V${casaY}" fill="none" stroke="#00000044" stroke-width="3"/>`;
  } else {
    const px = conCasa ? 244 : 160;
    s += svgMascota({ especie, etapa, dormido, animo, mojado, equipo, uid, x: px, y: 196, k: conCasa ? 0.86 : 1.02 });
  }
  if (llueve) s += gotasLluvia();
  return s + `</svg>`;
}


// ═══════════════ ARTE (SVG ZONAS) ═══════════════
const CIELOS: Record<string, [string, string]> = {
  bosque: ["#8fd3ff", "#e9f9ff"],
  nieve: ["#a9c9ea", "#f3f8ff"],
  lago: ["#7cc4f5", "#e6f6ff"],
  encantado: ["#3a3585", "#8a62c9"],
  volcan: ["#5c2424", "#ff9c5a"],
  islas: ["#7bc7ff", "#fff0c4"]
};

const NOCHE: Record<string, number> = { bosque: 0.45, nieve: 0.42, lago: 0.45, encantado: 0.28, volcan: 0.22, islas: 0.4 };

const aleatorio = (i: number, a = 7) => ((i * 9301 + a * 49297) % 233280) / 233280;

function fondoBosque() {
  let s = `<path d="M0 150Q60 120 120 145T240 138T320 148V200H0Z" fill="#7cc079"/>`;
  for (const [x, h] of [[26, 1], [78, 0.8], [246, 0.9], [298, 1.1]]) {
    s += `<rect x="${x - 4}" y="${150 - 8 * h}" width="8" height="${52 + 8 * h}" fill="#7a5233"/>`
      + `<circle cx="${x}" cy="${132 - 10 * h}" r="${26 * h}" fill="#3f9b4e"/><circle cx="${x - 15 * h}" cy="${144 - 10 * h}" r="${18 * h}" fill="#4cae5a"/><circle cx="${x + 15 * h}" cy="${144 - 10 * h}" r="${18 * h}" fill="#4cae5a"/>`;
  }
  s += `<rect y="190" width="320" height="40" fill="#6cc266"/><path d="M0 190Q80 182 160 190T320 190V196H0Z" fill="#6cc266"/>`;
  for (let i = 0; i < 16; i++) {
    const x = 8 + aleatorio(i) * 300;
    const y = 200 + aleatorio(i, 3) * 26;
    s += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="2.6" fill="${["#ff7aa8", "#ffe14d", "#fff"][i % 3]}"/>`;
  }
  s += `<g><rect x="44" y="198" width="3" height="8" fill="#f6e7c8"/><ellipse cx="45.5" cy="198" rx="7" ry="4.5" fill="#e0533f"/><circle cx="43" cy="197" r="1.2" fill="#fff"/><circle cx="48" cy="198.5" r="1.2" fill="#fff"/></g>`;
  return s;
}

function fondoNieve() {
  let s = `<path d="M-10 190L60 82L110 152L160 62L230 162L270 102L330 190Z" fill="#8fa9c9"/><path d="M60 82L112 152L90 190L30 190Z" fill="#7a95b8" opacity=".5"/>`
    + `<path d="M60 82L45 110L58 102L66 112L78 106Z" fill="#fff"/><path d="M160 62L140 98L154 90L162 102L174 92L184 100Z" fill="#fff"/><path d="M270 102L255 127L266 121L272 130L283 122Z" fill="#fff"/>`;
  for (const [x, h] of [[26, 1], [292, 1.15], [250, 0.8]]) {
    s += `<rect x="${x - 3}" y="${186 - 6 * h}" width="6" height="12" fill="#6b4a30"/>`
      + `<path d="M${x} ${178 - 40 * h}L${x - 17 * h} ${186 - 6 * h}H${x + 17 * h}Z" fill="#2f7d52"/><path d="M${x} ${160 - 44 * h}L${x - 14 * h} ${176 - 30 * h}H${x + 14 * h}Z" fill="#35905c"/>`
      + `<path d="M${x} ${160 - 44 * h}L${x - 7 * h} ${168 - 36 * h}H${x + 7 * h}Z" fill="#fff"/>`;
  }
  s += `<rect y="190" width="320" height="40" fill="#f4f9ff"/><path d="M0 190Q80 180 160 190T320 190V196H0Z" fill="#f4f9ff"/><ellipse cx="70" cy="214" rx="46" ry="6" fill="#cfe0f5"/><ellipse cx="250" cy="220" rx="52" ry="6" fill="#cfe0f5"/>`;
  return s;
}

function fondoLago(uid: string): string {
  let s = `<defs><linearGradient id="lg${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6bd0f5"/><stop offset="1" stop-color="#2f8fd1"/></linearGradient></defs>`
    + `<path d="M0 142L50 100L100 136L150 96L210 140L270 106L320 136V160H0Z" fill="#7da7c9" opacity=".85"/>`
    + `<rect y="138" width="320" height="56" fill="url(#lg${uid})"/>`
    + `<g fill="none" stroke="#fff" stroke-width="1.6" opacity=".5"><ellipse cx="80" cy="160" rx="24" ry="3.6"/><ellipse cx="230" cy="172" rx="30" ry="4"/><ellipse cx="160" cy="150" rx="16" ry="2.6"/></g>`
    + `<g><ellipse cx="44" cy="178" rx="13" ry="4.5" fill="#4aa857"/><circle cx="46" cy="176" r="3.4" fill="#ff8fb7"/><ellipse cx="274" cy="166" rx="12" ry="4" fill="#4aa857"/><circle cx="272" cy="164.5" r="3" fill="#fff"/></g>`
    + `<path d="M0 192Q80 184 160 192T320 190V230H0Z" fill="#dcc88f"/><path d="M0 200Q80 196 160 202T320 200V230H0Z" fill="#cdb67a" opacity=".6"/>`;
  for (const x of [20, 30, 290, 300]) s += `<path d="M${x} 196Q${x - 3} 176 ${x - 6} 164M${x} 196Q${x} 174 ${x + 1} 162M${x} 196Q${x + 4} 178 ${x + 8} 168" stroke="#5aa04a" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
  return s;
}

function fondoEncantado() {
  let s = "";
  for (const [x, h] of [[30, 1], [282, 1.1], [150, 0.7]]) {
    s += `<path d="M${x - 12} 200Q${x - 20} ${130 - 20 * h} ${x - 6} ${70 - 10 * h}Q${x + 2} ${130 - 20 * h} ${x + 14} 200Z" fill="#1a1740"/>`
      + `<circle cx="${x}" cy="${74 - 10 * h}" r="${34 * h}" fill="#2a2370"/><circle cx="${x - 22 * h}" cy="${92 - 10 * h}" r="${22 * h}" fill="#332a85"/><circle cx="${x + 22 * h}" cy="${92 - 10 * h}" r="${22 * h}" fill="#332a85"/>`;
  }
  s += `<rect y="190" width="320" height="40" fill="#2d5a5a"/><path d="M0 190Q80 182 160 190T320 190V196H0Z" fill="#2d5a5a"/>`;
  for (const [x, y, r, c] of [[70, 204, 9, "#3ee6d0"], [118, 214, 6, "#ff7ad9"], [214, 206, 8, "#7ad0ff"], [262, 214, 10, "#3ee6d0"], [188, 222, 5, "#ff7ad9"]] as [number, number, number, string][]) {
    s += `<circle cx="${x}" cy="${y - 4}" r="${r + 6}" fill="${c}" opacity=".16"/><rect x="${x - 1.6}" y="${y - 2}" width="3.2" height="${r * 0.9}" fill="#e9e3ff"/><ellipse cx="${x}" cy="${y - 2}" rx="${r}" ry="${r * 0.62}" fill="${c}"/>`
      + `<circle cx="${x - r * 0.3}" cy="${y - 3.6}" r="1.4" fill="#fff" opacity=".8"/>`;
  }
  for (let i = 0; i < 9; i++) {
    const x = 20 + aleatorio(i, 11) * 280;
    const y = 90 + aleatorio(i, 5) * 100;
    s += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="2.2" fill="#fff59a"><animate attributeName="opacity" values=".15;1;.15" dur="${(2 + aleatorio(i) * 2).toFixed(1)}s" begin="-${(aleatorio(i, 2) * 3).toFixed(1)}s" repeatCount="indefinite"/></circle>`;
  }
  return s;
}

function fondoVolcan() {
  let s = `<path d="M50 200L146 72L174 72L270 200Z" fill="#3b2a2a"/><path d="M146 72L120 200H50Z" fill="#2c1f1f" opacity=".6"/>`
    + `<path d="M146 72Q160 60 174 72Q160 82 146 72Z" fill="#ff7a2f"/>`
    + `<path d="M156 76Q148 112 138 150M164 76Q174 114 184 156" stroke="#ff7a2f" stroke-width="4.5" fill="none" stroke-linecap="round"/><path d="M156 76Q148 112 138 150M164 76Q174 114 184 156" stroke="#ffd27a" stroke-width="1.6" fill="none" stroke-linecap="round"/>`
    + `<g fill="#6b5a5a" opacity=".7"><circle cx="156" cy="56" r="11"><animate attributeName="cy" values="60;30" dur="4s" repeatCount="indefinite"/><animate attributeName="opacity" values=".7;0" dur="4s" repeatCount="indefinite"/></circle><circle cx="168" cy="52" r="9"><animate attributeName="cy" values="56;24" dur="5s" begin="-2s" repeatCount="indefinite"/><animate attributeName="opacity" values=".7;0" dur="5s" begin="-2s" repeatCount="indefinite"/></circle></g>`
    + `<ellipse cx="30" cy="196" rx="30" ry="14" fill="#2a1d1a"/><ellipse cx="300" cy="198" rx="34" ry="16" fill="#2a1d1a"/>`
    + `<rect y="190" width="320" height="40" fill="#3a2622"/><path d="M0 190Q80 182 160 190T320 190V196H0Z" fill="#3a2622"/>`
    + `<g stroke="#ff7a2f" stroke-width="2.6" fill="none" stroke-linecap="round"><path d="M20 206L60 212L84 206L120 218"><animate attributeName="opacity" values=".6;1;.6" dur="2.4s" repeatCount="indefinite"/></path><path d="M210 210L250 204L284 214L310 208"><animate attributeName="opacity" values="1;.55;1" dur="2.8s" repeatCount="indefinite"/></path></g>`;
  return s;
}

function fondoIslas() {
  let s = `<defs><linearGradient id="rbw" x1="0" x2="1"><stop offset="0" stop-color="#ff8a8a"/><stop offset=".33" stop-color="#ffe27a"/><stop offset=".66" stop-color="#7affb0"/><stop offset="1" stop-color="#7ab4ff"/></linearGradient></defs>`
    + `<path d="M10 200Q160 10 310 200" stroke="url(#rbw)" stroke-width="9" fill="none" opacity=".3"/>`;
  for (const [x, y, k] of [[56, 108, 1], [262, 84, 0.72]]) {
    s += `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-40 6Q0 -6 40 6L26 32Q0 50 -26 32Z" fill="#8a6a4a"/><ellipse cx="0" cy="4" rx="40" ry="10" fill="#6fcf6a"/><circle cx="-14" cy="-6" r="7" fill="#4cae5a"/><rect x="-15" y="-2" width="2" height="6" fill="#6b4a30"/>`
      + `<animateTransform attributeName="transform" type="translate" values="${x} ${y};${x} ${y - 5};${x} ${y}" dur="${k === 1 ? 5 : 6.5}s" repeatCount="indefinite"/></g>`;
  }
  s += `<g fill="#fff" opacity=".95"><ellipse cx="40" cy="214" rx="56" ry="20"/><ellipse cx="110" cy="222" rx="60" ry="18"/><ellipse cx="190" cy="216" rx="56" ry="20"/><ellipse cx="270" cy="220" rx="62" ry="20"/></g>`
    + `<path d="M20 192Q90 182 160 190T300 190V206Q230 220 160 216T20 208Z" fill="#7bd36f"/><path d="M20 206Q90 220 160 216T300 206V214Q230 226 160 222T20 214Z" fill="#a98c6a"/>`;
  return s;
}

const FONDOS: Record<string, (uid: string) => string> = { bosque: fondoBosque, nieve: fondoNieve, lago: fondoLago, encantado: fondoEncantado, volcan: fondoVolcan, islas: fondoIslas };

function lluvia(intensa: boolean): string {
  let s = `<g stroke="#e8f4ff" stroke-width="1.6" stroke-linecap="round" opacity=".85">`;
  const n = intensa ? 38 : 26;
  for (let i = 0; i < n; i++) {
    const x = (i * 331) % 340;
    s += `<line x1="${x}" y1="0" x2="${x - 4}" y2="12"><animateTransform attributeName="transform" type="translate" values="0 -20;-14 250" dur="${(intensa ? 0.6 : 0.85).toFixed(2)}s" begin="-${((i * 0.17) % 0.85).toFixed(2)}s" repeatCount="indefinite"/></line>`;
  }
  return s + `</g>`;
}

function nieve() {
  let s = `<g fill="#fff" opacity=".95">`;
  for (let i = 0; i < 34; i++) {
    const x = (i * 97) % 330;
    const r = 1.4 + (i % 3) * 0.7;
    s += `<circle cx="${x}" cy="0" r="${r}"><animateTransform attributeName="transform" type="translate" values="0 -10;${(i % 2 ? 14 : -14)} 245" dur="${(3.2 + (i % 5) * 0.5).toFixed(1)}s" begin="-${((i * 0.43) % 4).toFixed(1)}s" repeatCount="indefinite"/></circle>`;
  }
  return s + `</g>`;
}

function niebla() {
  return `<defs><filter id="nb" x="-10%" y="-50%" width="120%" height="200%"><feGaussianBlur stdDeviation="7"/></filter></defs><g fill="#fff" filter="url(#nb)"><rect x="-40" y="120" width="400" height="26" rx="13" opacity=".28"><animateTransform attributeName="transform" type="translate" values="-18 0;18 0;-18 0" dur="9s" repeatCount="indefinite"/></rect>`
    + `<rect x="-40" y="160" width="400" height="30" rx="15" opacity=".3"><animateTransform attributeName="transform" type="translate" values="16 0;-16 0;16 0" dur="11s" repeatCount="indefinite"/></rect>`
    + `<rect x="-40" y="196" width="400" height="26" rx="13" opacity=".22"><animateTransform attributeName="transform" type="translate" values="-12 0;12 0;-12 0" dur="8s" repeatCount="indefinite"/></rect></g>`;
}

function relampago() {
  return `<path d="M200 0L176 70H196L180 130L222 54H202L220 0Z" fill="#fff7b0" opacity="0"><animate attributeName="opacity" values="0;0;0.9;0;0;0.7;0;0;0" dur="5s" repeatCount="indefinite"/></path>`;
}

function cielo(zona: string, clima: ClimaZona, uid: string): string {
  const [a, b] = CIELOS[zona];
  let s = `<defs><linearGradient id="cz${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="320" height="230" fill="url(#cz${uid})"/>`;
  const despejado = clima.tipo === "despejado";
  if (!clima.esDia) {
    s += `<g fill="#fff" opacity=".85"><circle cx="30" cy="30" r="1.5"/><circle cx="82" cy="52" r="1.2"/><circle cx="140" cy="22" r="1.6"/><circle cx="214" cy="46" r="1.2"/><circle cx="300" cy="80" r="1.4"/><circle cx="262" cy="24" r="1.3"/></g>`;
    if (despejado || clima.tipo === "nublado") s += `<circle cx="272" cy="40" r="14" fill="#fff6cf"/><circle cx="278" cy="36" r="12" fill="${a}"/>`;
  } else if (despejado && zona !== "encantado") {
    s += `<circle cx="276" cy="40" r="18" fill="#ffe27a"/><circle cx="276" cy="40" r="25" fill="#ffe27a" opacity=".3"/>`;
  }
  if (clima.tipo !== "despejado" || zona === "islas") {
    const color = ["lluvia", "tormenta"].includes(clima.tipo) ? "#5d6b80" : "#fff";
    s += `<g fill="${color}" opacity=".92"><ellipse cx="70" cy="44" rx="34" ry="13"/><ellipse cx="92" cy="36" rx="22" ry="12"/><ellipse cx="200" cy="30" rx="30" ry="11"/><ellipse cx="218" cy="23" rx="19" ry="10"/></g>`;
  }
  return s;
}

export interface OpcionesSvgZona { zona: string; clima?: ClimaZona | null; especie?: string; etapa?: string; dormido?: boolean; animo?: string; equipo?: Record<string, string>; uid?: string; buscando?: boolean; conMascota?: boolean }

export function svgEscenaZona({ zona, clima, especie = "perro", etapa = "adulto", dormido = false, animo = "normal", equipo = {}, uid = "z", buscando = true, conMascota = true }: OpcionesSvgZona): string {
  const c: ClimaZona = clima || { disponible: false, tipo: "despejado", temperatura: null, esDia: true, nubes: 0 };
  let s = `<svg viewBox="0 0 320 230" xmlns="http://www.w3.org/2000/svg" class="escena" role="img">`
    + cielo(zona, c, uid) + FONDOS[zona](uid);
  const tinte = ({ nublado: 0.18, lluvia: 0.3, tormenta: 0.42, niebla: 0.16 } as Record<string, number>)[c.tipo];
  if (tinte) s += `<rect width="320" height="230" fill="#5d6b80" opacity="${tinte}"/>`;
  if (!c.esDia) s += `<rect width="320" height="230" fill="#0b1038" opacity="${NOCHE[zona]}"/>`;
  if (conMascota) {
    s += svgMascota({ especie, etapa, dormido, animo, equipo, uid, x: 160, y: 200, k: 0.9, buscando });
  }
  if (c.tipo === "lluvia") s += lluvia(false);
  if (c.tipo === "tormenta") s += lluvia(true) + relampago();
  if (c.tipo === "nieve") s += nieve();
  if (c.tipo === "niebla") s += niebla();
  if (!c.esDia) s += `<rect width="320" height="230" fill="#0b1038" opacity=".1"/>`;
  return s + `</svg>`;
}


// ═══════════════ HTML (MISPETS, ZONAS, ÁRBOL) ═══════════════
const esc = (t: unknown): string => String(t ?? "").replace(/[&<>"']/g, (c: string) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);

function duracion(ms: number): string {
  const m = Math.ceil(ms / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

function barra(icono: string, titulo: string, valor: number, clase: string): string {
  const v = Math.round(valor);
  return `<div class="mp-n"><span class="mp-ni">${icono}</span><span class="mp-nt">${titulo}</span><div class="mp-bar ${clase}${v <= 25 ? " low" : ""}"><i style="width:${v}%"></i></div><b>${v}<em>/100</em></b></div>`;
}

function animoDe(m: Mascota, estado: { clave: string }): string {
  if (m.dormido) return "normal";
  if (["hambriento", "cansado", "aburrido", "mojado", "sucio"].includes(estado.clave)) return "triste";
  return estado.clave === "feliz" ? "feliz" : "normal";
}

const NOMBRE_CLIMA: Record<string, (c: ClimaZona) => string> = {
  despejado: (c) => (c.esDia ? "☀️ Despejado" : "🌙 Despejado"),
  nublado: () => "☁️ Nublado",
  lluvia: () => "🌧️ Lloviendo",
  tormenta: () => "⛈️ Tormenta",
  nieve: () => "❄️ Nevando",
  niebla: () => "🌫️ Niebla"
};

function textoClimaZona(c: ClimaZona | null | undefined): string {
  if (!c || !c.disponible) return "🌤️ Clima no disponible";
  return `${NOMBRE_CLIMA[c.tipo](c)}${c.temperatura !== null ? ` · ${Math.round(c.temperatura)}°` : ""}${c.esDia ? "" : " · noche"}`;
}

interface CtxHtml { ahora: number; llueve: boolean; noche: boolean; climaZonas: Record<string, ClimaZona> | null; flauta: boolean; est: EstadoPets; nombre: string; cartera: number | null; huevos: number }

const FRASE_ESTADO: Record<string, (n: string) => string> = {
  dormido: (n) => `${n} está durmiendo. Shhh... 💤`,
  hambriento: (n) => `${n} tiene mucha hambre. ¡Dale de comer!`,
  cansado: (n) => `${n} está agotado y necesita dormir.`,
  aburrido: (n) => `${n} está aburrido. ¡Quiere jugar!`,
  sucio: (n) => `${n} está sucio. ¡Hora del baño!`,
  mojado: (n) => `${n} se está mojando con la lluvia.`,
  impermeable: (n) => `${n} está protegido con su impermeable. 😎`,
  feliz: (n) => `${n} está muy feliz contigo. ¡Quiere jugar!`,
  tranquilo: (n) => `${n} está tranquilo, aquí contigo.`
};
const ETIQUETA_ESTADO: Record<string, string> = {
  dormido: "Durmiendo", hambriento: "Hambriento", cansado: "Agotado", aburrido: "Aburrido", sucio: "Sucio",
  mojado: "Mojado", impermeable: "Protegido", feliz: "Feliz", tranquilo: "Tranquilo", explorando: "Explorando", perdida: "Perdida", listo: "De vuelta"
};

const compacto = (n: number | null): string => (n === null ? "—" : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : Math.round(n).toLocaleString("en-US"));

/** Cabecita de la mascota recortada para avatares y miniaturas. */
function svgCabecita(m: Mascota, uid: string): string {
  const e = ETAPAS.find((t) => t.id === etapaDe(m.crec).id) || ETAPAS[2];
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">${svgMascota({
    especie: m.especie, etapa: e.id, dormido: m.dormido, animo: felicidad(m) >= 70 ? "feliz" : "normal", equipo: m.equipo, uid, x: 50, y: 106, k: 0.58 / e.escala
  })}</svg>`;
}

/** Habitación acogedora donde descansa la mascota (de noche, de día o con lluvia en la ventana). */
function svgHabitacion({ especie, etapa, dormido, animo, mojado, equipo, noche, llueve, hambre, uid }: { especie: string; etapa: string; dormido: boolean; animo: string; mojado: boolean; equipo: Record<string, string>; noche: boolean; llueve: boolean; hambre: number; uid: string }): string {
  const cieloA = llueve ? "#6c7a96" : noche ? "#150f3d" : "#8fd3ff";
  const cieloB = llueve ? "#a6b2c8" : noche ? "#3d2c86" : "#eaf8ff";
  const yHilo = (x: number) => 9 + 13 * Math.sin((x / 320) * Math.PI * 3);
  const colores = ["#ff7fc2", "#ffd35a", "#7fe3ff", "#c79bff"];
  const luces = `<path d="${Array.from({ length: 33 }, (_, i) => `${i ? "L" : "M"}${i * 10} ${yHilo(i * 10).toFixed(1)}`).join("")}" fill="none" stroke="#7d5ad0" stroke-width="1.6"/>`
    + Array.from({ length: 10 }, (_, i) => { const x = 14 + i * 32; const y = yHilo(x); return `<g class="mp-tw" style="animation-delay:-${(i * 0.37).toFixed(2)}s"><circle cx="${x}" cy="${(y + 6).toFixed(1)}" r="9" fill="${colores[i % 4]}" opacity=".22"/><circle cx="${x}" cy="${(y + 5).toFixed(1)}" r="4" fill="${colores[i % 4]}"/></g>`; }).join("");
  const brillo = (x: number, y: number, r: number, d: number, c = "#fff") => `<path class="mp-tw" style="animation-delay:-${d}s" d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z" fill="${c}"/>`;
  let s = `<svg viewBox="0 0 320 254" xmlns="http://www.w3.org/2000/svg" class="mp-svg" role="img">`
    + `<defs><linearGradient id="pa${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a1a5e"/><stop offset="1" stop-color="#4b2f8e"/></linearGradient>`
    + `<linearGradient id="vn${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${cieloA}"/><stop offset="1" stop-color="${cieloB}"/></linearGradient>`
    + `<radialGradient id="lz${uid}" cx=".5" cy=".55" r=".6"><stop offset="0" stop-color="#ffb3e6" stop-opacity=".45"/><stop offset="1" stop-color="#ffb3e6" stop-opacity="0"/></radialGradient></defs>`
    + `<rect width="320" height="254" fill="url(#pa${uid})"/>`
    + `<g fill="#ffffff" opacity=".07"><circle cx="30" cy="30" r="2"/><circle cx="290" cy="20" r="2"/><circle cx="270" cy="95" r="1.6"/></g>`
    + luces
    // ventana
    + `<rect x="92" y="14" width="124" height="102" rx="16" fill="#6f4cc0"/><rect x="99" y="21" width="110" height="88" rx="11" fill="url(#vn${uid})"/>`;
  if (noche && !llueve) {
    s += `<circle cx="150" cy="54" r="17" fill="#ffd98a"/><circle cx="158" cy="48" r="15" fill="#1d1450"/>`
      + `<g fill="#fff" class="mp-tw"><circle cx="118" cy="38" r="1.6"/><circle cx="184" cy="40" r="1.4"/><circle cx="196" cy="72" r="1.6"/><circle cx="120" cy="86" r="1.3"/></g>`
      + `<path d="M178 52l2.2 5 5 2.2-5 2.2-2.2 5-2.2-5-5-2.2 5-2.2z" fill="#ffd98a"/>`;
  } else if (!llueve) {
    s += `<circle cx="178" cy="48" r="15" fill="#ffe27a"/><circle cx="178" cy="48" r="22" fill="#ffe27a" opacity=".3"/><g fill="#fff" opacity=".95"><ellipse cx="128" cy="70" rx="20" ry="8"/><ellipse cx="142" cy="64" rx="13" ry="8"/></g>`;
  } else {
    s += `<g fill="#5d6b80"><ellipse cx="130" cy="44" rx="24" ry="10"/><ellipse cx="170" cy="38" rx="28" ry="11"/></g>`
      + `<g class="lluvia" stroke="#e8f4ff" stroke-width="1.6" stroke-linecap="round" opacity=".85">`
      + Array.from({ length: 12 }, (_, i) => `<line x1="${102 + i * 9}" y1="22" x2="${98 + i * 9}" y2="32" style="animation-delay:-${((i * 0.27) % 1).toFixed(2)}s"/>`).join("")
      + `</g>`;
  }
  s += `<path d="M154 21V109M99 65H209" stroke="#6f4cc0" stroke-width="5"/><rect x="86" y="112" width="136" height="9" rx="4.5" fill="#7d5ad0"/>`
    // piso
    + `<rect y="170" width="320" height="84" fill="#35206b"/><path d="M0 170H320" stroke="#7d5ad0" stroke-width="3"/>`
    + `<g stroke="#4a2f8f" stroke-width="2" opacity=".7"><path d="M60 170L30 254M160 170V254M260 170L290 254"/></g>`
    // planta
    + `<g><path d="M30 178h32l-4 34H34z" fill="#a8613f"/><rect x="27" y="173" width="38" height="8" rx="4" fill="#c27a52"/>`
    + `<path d="M46 174Q30 150 24 124Q42 132 46 174Z" fill="#3fa76f"/><path d="M46 174Q50 140 66 118Q66 146 46 174Z" fill="#52c488"/><path d="M46 174Q40 146 44 112Q58 140 46 174Z" fill="#2f8f5b"/></g>`
    // poste rascador
    + `<g><rect x="244" y="196" width="46" height="12" rx="6" fill="#6a45b8"/><rect x="260" y="104" width="14" height="96" fill="#8a64d8"/>`
    + `<path d="M260 118h14M260 136h14M260 154h14M260 172h14M260 190h14" stroke="#6a45b8" stroke-width="3"/>`
    + `<rect x="236" y="98" width="62" height="14" rx="7" fill="#7a55c8"/><path d="M276 112V138" stroke="#e8c97a" stroke-width="2"/><circle cx="276" cy="143" r="7" fill="#ff7fc2"/></g>`
    // plato
    + `<g><ellipse cx="62" cy="206" rx="26" ry="7" fill="#6a45b8"/><path d="M36 200H88Q86 214 62 214Q38 214 36 200Z" fill="#8a64d8"/>`
    + (hambre > 25 ? `<ellipse cx="62" cy="200" rx="22" ry="5" fill="#8a5a3a"/><g fill="#b87c52"><circle cx="52" cy="198" r="3"/><circle cx="62" cy="196" r="3"/><circle cx="72" cy="198" r="3"/></g>` : `<ellipse cx="62" cy="200" rx="22" ry="5" fill="#4b2f8e"/>`)
    + `<g fill="#e9defd" opacity=".85"><ellipse cx="62" cy="207" rx="4" ry="3.2"/><circle cx="54" cy="203" r="1.6"/><circle cx="60" cy="201" r="1.6"/><circle cx="66" cy="201" r="1.6"/><circle cx="71" cy="203" r="1.6"/></g></g>`
    // cojín y bola de estambre
    + `<ellipse cx="160" cy="196" rx="74" ry="17" fill="#5b3aa5"/><ellipse cx="160" cy="188" rx="70" ry="15" fill="#8d68e6"/><ellipse cx="160" cy="185" rx="56" ry="9" fill="#a688f2" opacity=".75"/>`
    + `<ellipse cx="160" cy="182" rx="95" ry="36" fill="url(#lz${uid})"/>`
    + `<g><circle cx="262" cy="206" r="12" fill="#8a64d8"/><path d="M252 202Q262 196 272 204M251 208Q262 214 273 208M256 197Q268 200 270 212" stroke="#c9b0ff" stroke-width="2" fill="none"/><path d="M270 212Q284 214 292 208" stroke="#c9b0ff" stroke-width="2" fill="none"/></g>`
    + svgMascota({ especie, etapa, dormido, animo, mojado, equipo, uid, x: 160, y: 196, k: 0.98 });
  // corazoncitos / estrellitas alrededor cuando está contenta
  if (animo === "feliz" && !dormido) {
    s += `<g class="mp-fl"><path d="M96 112c-4-6-14-2-9 6 3 4 9 8 9 8s6-4 9-8c5-8-5-12-9-6z" fill="#ff7fb8"/><path d="M226 130c-3-5-11-2-7 5 2 3 7 6 7 6s5-3 7-6c4-7-4-10-7-5z" fill="#ff7fb8" opacity=".85"/></g>`;
  }
  s += brillo(112, 140, 7, 0.2, "#ffd9f3") + brillo(214, 150, 6, 1.1, "#d9e6ff") + brillo(70, 100, 5, 0.7) + brillo(250, 84, 6, 1.6, "#ffe9a8") + brillo(188, 128, 4, 0.4);
  return s + `</svg>`;
}

function tarjetaMascota(m: Mascota, i: number, ctx: CtxHtml): string {
  const ex = m.expedicion;
  const activa = Boolean(ex && ctx.ahora < ex.fin);
  const zonaEx = ex ? ZONAS[ex.zona] : null;
  const zonaPerdida = m.perdida ? ZONAS[m.perdida.resultado.zona] : null;
  const base = estadoActual(m, ctx.llueve);
  const clave = zonaPerdida ? "perdida" : activa ? "explorando" : ex ? "listo" : base.clave;
  const etapa = etapaDe(m.crec);
  const esp = ESPECIES[m.especie];
  const rareza = RAREZAS[m.rareza] || RAREZAS.comun;
  const casa = m.casa ? CASAS.niveles[m.casa - 1] : null;
  const climaEx = activa ? ctx.climaZonas?.[ex!.zona] : null;
  const n = esc(m.nombre);
  const num = i + 1;

  // escena
  const escena = zonaPerdida
    ? svgEscenaZona({ zona: zonaPerdida.id, clima: ctx.climaZonas?.[zonaPerdida.id], uid: `p${m.id}`, conMascota: false })
      .replace("</svg>", `<text x="160" y="150" text-anchor="middle" font-size="70" opacity=".9">❓</text></svg>`)
    : activa
      ? svgEscenaZona({ zona: ex!.zona, clima: climaEx, especie: m.especie, etapa: etapa.id, animo: "normal", equipo: m.equipo, uid: `p${m.id}` })
      : svgHabitacion({
        especie: m.especie, etapa: etapa.id, dormido: m.dormido, animo: animoDe(m, base),
        mojado: base.clave === "mojado", equipo: m.equipo, noche: ctx.noche, llueve: ctx.llueve, hambre: m.hambre, uid: `p${m.id}`
      });
  const lugar = zonaPerdida ? "🌫️ Perdida" : activa ? "🔍 Explorando" : casa ? "🏠 En casa" : "🏚️ Sin casa";

  // estado (tarjeta de la derecha)
  let textoEstado: string;
  if (zonaPerdida) {
    textoEstado = `${n} se perdió volviendo de ${zonaPerdida.emoji} ${esc(zonaPerdida.nombre)}. Vuelve sola en ${duracion(Math.max(0, (m.perdida?.vuelve ?? 0) - ctx.ahora))}${ctx.flauta ? " o llámala con .petllamar 🎶" : ""}.`;
  } else if (activa) {
    const pct = Math.round(Math.min(1, (ctx.ahora - ex!.inicio) / (ex!.fin - ex!.inicio)) * 100);
    textoEstado = `${n} investiga ${zonaEx!.emoji} ${esc(zonaEx!.nombre)}. Vuelve en ${duracion(ex!.fin - ctx.ahora)}.<div class="mp-bar xp"><i style="width:${pct}%"></i></div>`;
  } else if (ex) {
    textoEstado = `¡${n} volvió de ${zonaEx!.emoji} ${esc(zonaEx!.nombre)}! Usa <b>.petreclamar</b> para ver lo que encontró.`;
  } else {
    textoEstado = esc((FRASE_ESTADO[base.clave] || FRASE_ESTADO.tranquilo)(m.nombre));
  }

  // nivel / XP
  const nv = nivelDe(m);
  const total = Math.floor((m.crec || 0) + (m.xp || 0));
  const piso = xpParaNivel(nv);
  const techo = xpParaNivel(nv + 1);
  const pctXp = Math.max(0, Math.min(100, Math.round(((total - piso) / Math.max(1, techo - piso)) * 100)));

  const prendas = ESPACIOS.map((e) => ACCESORIOS[m.equipo[e]]).filter(Boolean).map((a) => `${a.emoji} ${a.nombre}`).join(", ") || "Sin accesorios";
  const hab = HABILIDADES[m.especie];
  const prep = prepActiva(m, ctx.ahora);
  const infoPata = `${esp.emoji} ${esp.nombre} · ${etapa.nombre} · ${rareza.emoji} ${rareza.nombre}\n✨ ${esp.rasgo}\n⭐ ${hab.nombre}: ${hab.texto} ${nv >= NIVEL_HABILIDAD ? "(activa)" : `(Nv ${NIVEL_HABILIDAD})`}\n${casa ? `🏠 ${casa.nombre}` : "🏚️ Sin casa"}${prep ? ` · 🛡️ Preparado ×${prep}` : ""}`;
  const prog = progresoEtapa(m.crec);
  const crec = prog.siguiente ? `🌱 Hacia ${prog.siguiente.nombre}: ${Math.round(prog.fraccion * 100)}%` : "🌱 Crecimiento completo";

  const totalMascotas = ctx.est.mascotas.length;
  return `<section class="mp-pet" data-estado="${clave}" hidden>
<div class="mp-card mp-top"><div class="mp-av">${svgCabecita(m, `a${m.id}`)}</div><div class="mp-tx"><div class="t"><b>${esc(ctx.nombre)}</b><span class="mp-star"><em>${nv}</em></span></div><div class="mp-bar xp"><i style="width:${pctXp}%"></i></div><small>Nivel ${nv} · XP ${total} / ${techo}</small></div></div>
<div class="mp-r3"><div class="mp-card mp-st"><span class="ic">🐾</span><div><small>Mascotas</small><b>${totalMascotas} / ${MAX_MASCOTAS}</b></div></div>
<div class="mp-card mp-st"><span class="ic">🪙</span><div><small>Cartera</small><b class="${compacto(ctx.cartera).length > 7 ? "sm" : ""}">${compacto(ctx.cartera)}</b></div></div>
<div class="mp-card mp-st"><span class="ic">🥚</span><div><small>Huevos</small><b>${ctx.huevos}</b></div></div></div>
<div class="mp-scene r${m.rareza}"><div class="mp-esc">${escena}<div class="mp-bub"></div></div>
<div class="mp-lugar"><span>${lugar.split(" ")[0]}</span>${lugar.split(" ").slice(1).join(" ")}</div>
<div class="mp-side"><button data-t="${esc(`${m.nombre} · Ánimo ${felicidad(m)}%\n${crec}`)}">❤️</button><button data-t="${esc(`Accesorios de ${m.nombre}:\n${prendas}\n(.petequipar ${num} <accesorio>)`)}">👕</button><button data-t="${esc(infoPata)}">🐾</button></div>
<div class="mp-plate"><b>${n} <i data-t="${esc(`Cambia el nombre con:\n.petnombre ${num} <nombre>`)}">✏️</i></b><span>${esp.emoji} ${esp.nombre} · ${ETIQUETA_ESTADO[clave]}</span></div></div>
<div class="mp-r2 mp-info"><div class="mp-card mp-needs">${barra("🍖", "Hambre", m.hambre, "ham")}${barra("🎾", "Diversión", m.diversion, "div")}${barra("🫧", "Limpieza", m.limpieza, "lim")}${barra(m.dormido ? "😴" : "⚡", "Energía", m.energia, "ene")}</div>
<div class="mp-card mp-estado"><div class="h">💗 <b>Estado</b></div><p>${textoEstado}</p><small>Ánimo ${felicidad(m)}% · ${rareza.emoji} ${rareza.nombre}</small></div></div>
</section>`;
}

function tiendaOtras(est: EstadoPets, ctx: CtxHtml): string {
  const otras = est.mascotas.map((m, i) => `<button class="mp-tile" data-i="${i}"><div class="mp-av">${svgCabecita(m, `t${m.id}`)}</div><b>${esc(m.nombre)}</b><small>Nv. ${nivelDe(m)}</small><i class="${felicidad(m) >= 60 ? "ok" : ""}">♥</i></button>`);
  const nuevo = est.mascotas.length < MAX_MASCOTAS
    ? `<button class="mp-tile nuevo" data-t="${esc("¿Quieres otra mascota?\nCompra un huevo con .pettienda")}"><div class="mp-av">🥚</div><b>Nueva</b><small>${est.mascotas.length}/${MAX_MASCOTAS}</small></button>`
    : "";
  return est.mascotas.length ? `<div class="mp-card mp-otras"><div class="h">🐾 <b>Mis otras mascotas</b></div><div class="mp-fila">${otras.join("")}${nuevo}</div></div>` : "";
}

function bloqueIncubadora(est: EstadoPets, ahora: number): string {
  const inc = estadoIncubadora(est, ahora);
  if (!inc) return `<div class="mp-card mp-vacio">🔥 Aún no tienes incubadora.<br><small>Cómprala con .petcomprar incubadora</small></div>`;
  const filas = inc.huevos.map((h) => {
    const dato = HUEVOS[h.tipo];
    return `<div class="mp-egg"><span>${dato.emoji} ${dato.nombre}</span><div class="mp-bar xp"><i style="width:${Math.round(h.fraccion * 100)}%"></i></div><b>${h.listo ? "¡Listo!" : duracion(h.restante)}</b></div>`;
  }).join("");
  const libres = inc.nivel.espacios - inc.huevos.length;
  return `<div class="mp-card"><div class="h">🔥 <b>${esc(inc.nivel.nombre)}</b> · nivel ${inc.nivel.nivel}</div>${filas}${libres > 0 ? `<small class="mp-libre">${libres} espacio${libres > 1 ? "s" : ""} libre${libres > 1 ? "s" : ""} · .petincubar</small>` : ""}${inc.huevos.some((h) => h.listo) ? `<small class="mp-libre">¡Hay huevos listos! Usa .petnacer</small>` : ""}</div>`;
}

function bloqueInventario(est: EstadoPets): string {
  const chip = (e: string, c: number | string) => `<span class="mp-chip">${e} ${c}</span>`;
  const huevos = Object.entries(HUEVOS).filter(([k]) => est.huevos[k] > 0).map(([k, h]) => chip(h.emoji, est.huevos[k]));
  const comida = Object.entries(COMIDAS).filter(([k]) => est.comida[k] > 0).map(([k, c]) => chip(c.emoji, est.comida[k]));
  const prendas = Object.entries(ACCESORIOS).filter(([k]) => est.accesorios[k] > 0).map(([k, a]) => chip(a.emoji, est.accesorios[k]));
  const extra = [...(est.jabon > 0 ? [chip(JABON.emoji, est.jabon)] : []), ...(est.flauta ? [`<span class="mp-chip">${FLAUTA.emoji} Flauta mágica</span>`] : [])];
  const botin = Object.entries(est.items || {}).filter(([k, c]) => c > 0 && ITEMS[k]).map(([k, c]) => chip(ITEMS[k].emoji, c));
  const seccion = (titulo: string, lista: string[]) => (lista.length ? `<div class="mp-card"><div class="h"><b>${titulo}</b></div><div class="mp-chips">${lista.join("")}</div></div>` : "");
  const todo = seccion("🥚 Huevos", huevos) + seccion("🍖 Comida y cuidados", [...comida, ...extra]) + seccion("🎀 Accesorios", prendas) + seccion("🧭 Botín de expediciones", botin);
  return todo || `<div class="mp-card mp-vacio">🎒 Tu mochila está vacía.</div>`;
}

function bloqueTienda(): string {
  const fila = (e: string, t: string, p: number, x = "") => `<div class="mp-row"><span>${e} ${esc(t)}${x ? `<small>${x}</small>` : ""}</span><b>${compacto(p)}</b></div>`;
  const huevos = Object.values(HUEVOS).map((h) => fila(h.emoji, h.nombre, h.precio, `${h.horas} h`));
  const comida = [...Object.values(COMIDAS).map((c) => fila(c.emoji, c.nombre, c.precio, `+${c.hambre} hambre`)), fila(JABON.emoji, JABON.nombre, JABON.precio)];
  const acc = Object.values(ACCESORIOS).map((a) => fila(a.emoji, a.nombre, a.precio));
  const casas = [fila("🔥", "Incubadora", INCUBADORA.precio), fila("🏠", "Casa", CASAS.precio)];
  const sec = (t: string, l: string[]) => `<div class="mp-card"><div class="h"><b>${t}</b></div>${l.join("")}</div>`;
  return sec("🥚 Huevos", huevos) + sec("🍖 Comida y cuidados", comida) + sec("🎀 Accesorios", acc) + sec("🏡 Hogar", casas)
    + `<div class="mp-pista">Compra con <b>.petcomprar &lt;artículo&gt;</b> · precios en ${esc(money(0).replace(/^[\d.,]+\s*/, ""))}</div>`;
}

const CSS = String.raw`*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
html,body{background:#fff1dc;overflow-x:hidden;overscroll-behavior:none}
body{color:#3b2a1d;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:13px;padding:10px;width:100%}
button{font:inherit;border:0;cursor:pointer}
small{color:#8a735d;font-size:11px}
.top{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px 8px;margin-bottom:8px}
.top b{flex:1 1 130px;min-width:0;font-size:16px;overflow-wrap:anywhere}
.clima{flex:none;font-size:11px;font-weight:700;background:#fff;border-radius:20px;padding:4px 9px;box-shadow:0 1px 4px rgba(90,60,20,.18)}
.tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}
.tab{background:#fff;border:2px solid #f0c48a;color:#6a4a2b;border-radius:20px;padding:4px 11px;font-size:12px;font-weight:700}
.tab.on{background:#f08a24;border-color:#f08a24;color:#fff}
.pet{background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 4px 14px rgba(90,60,20,.18);margin-bottom:10px;padding-bottom:12px}
.pet[hidden]{display:none}
.escwrap{position:relative;line-height:0;cursor:pointer;touch-action:manipulation}
.escena{display:block;width:100%;height:auto}
.bub{position:absolute;left:50%;top:8px;transform:translateX(-50%) scale(.85);max-width:80%;background:#fff;color:#3b2a1d;font-size:12px;font-weight:700;line-height:1.3;padding:5px 10px;border-radius:12px;opacity:0;transition:all .2s;box-shadow:0 2px 6px rgba(0,0,0,.2)}
.bub.on{opacity:1;transform:translateX(-50%)}
.fl{position:absolute;bottom:30%;font-size:20px;line-height:1;pointer-events:none;animation:sube 1.2s ease-out forwards}
@keyframes sube{from{opacity:1;transform:translateY(0)}to{opacity:0;transform:translateY(-70px)}}
.lluvia line{animation:caer .8s linear infinite}
@keyframes caer{from{transform:translate(0,0)}to{transform:translate(-14px,250px)}}
.zz text{animation:zf 2.4s ease-in-out infinite}
@keyframes zf{0%,100%{opacity:.35}50%{opacity:1}}
.fila{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px 4px}
.nom{min-width:0}.nom b{display:block;font-size:17px;line-height:1.15;overflow-wrap:anywhere}
.ins{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end}
.pill{font-size:11px;font-weight:800;color:#fff;padding:3px 9px;border-radius:20px;background:#8d6e4f}
.pill.ecria{background:#4fb3e8}.pill.ejoven{background:#8e6bd6}.pill.eadulto{background:#e0803a}
.pill.cal{background:#fff0d6;color:#8a5a1d}
.pill.rpoco_comun{background:#dff5e3;color:#25703a}.pill.rraro{background:#dcebff;color:#245a9c}.pill.repico{background:#ead9ff;color:#6a3fb0}.pill.rlegendario{background:#ffe9a8;color:#8a6200}
.rasgo{margin:2px 12px 6px;font-size:11.5px;color:#8a735d}
.pill.nv{background:#2f6fb8}
.exp{margin:2px 12px 8px;padding:8px 10px;border-radius:12px;background:#e8f4ff;color:#2f5f8f;font-size:12px}
.exp.listo{background:#e4f7e8;color:#25703a;line-height:1.5}
.exp.perdida{background:#fff0d9;color:#8a5a1d;line-height:1.5}
.chip.prep{background:#e4f7e8;color:#25703a}
.rama{background:#fff;border-radius:16px;padding:10px 12px;margin-bottom:8px;box-shadow:0 2px 8px rgba(90,60,20,.14)}
.rama .rh{display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:800}
.rama .ef{margin:4px 0;font-size:12px;color:#6a4a2b}
.rama .mats{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}
.arbolsvg{display:block;width:100%;height:auto;background:#fff;border-radius:18px;box-shadow:0 3px 10px rgba(90,60,20,.16);margin-bottom:10px}
.exp small{display:block;margin-top:5px;color:#4a7aa8}
.zc{background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 3px 10px rgba(90,60,20,.16);margin-bottom:10px;padding-bottom:10px}
.zc .nombre{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 12px 0}
.zc .nombre b{font-size:15px;overflow-wrap:anywhere}
.zc .lug{margin:2px 12px 6px;font-size:11.5px;color:#8a735d}
.zc .datos{display:flex;flex-wrap:wrap;gap:5px;margin:0 12px 6px}
.zc .loot{margin:6px 12px 0;font-size:16px;letter-spacing:2px;line-height:1.5}
.zc .nota{margin:6px 12px 0;font-size:11.5px;color:#6a4a2b}
.ok{background:#e4f7e8!important;color:#25703a!important}
.no{background:#fde8e6!important;color:#a3352c!important}
.est{display:flex;justify-content:space-between;gap:8px;margin:4px 12px 8px;padding:6px 10px;border-radius:12px;background:#fff4e2;font-weight:800}
.est span{font-weight:600;color:#8a735d}
.crec{margin:0 12px 6px}
.ct{display:flex;justify-content:space-between;gap:6px;font-size:11.5px;color:#6a4a2b;margin-bottom:4px}
.bar{flex:1;min-width:0;height:9px;border-radius:6px;background:#f3e4cd;overflow:hidden}
.bar i{display:block;height:100%;border-radius:6px}
.bar.g i{background:linear-gradient(90deg,#7ad06a,#35b86a)}
.nec{display:grid;grid-template-columns:20px 58px minmax(0,1fr) 26px;align-items:center;gap:6px;margin:6px 12px}
.nec .nt{color:#6a4a2b;font-size:12px}.nec b{text-align:right;font-size:12px}
.chips{display:flex;flex-wrap:wrap;gap:5px;margin:8px 12px 0}
.chip{font-size:11.5px;font-weight:700;background:#fff4e2;color:#6a4a2b;border-radius:20px;padding:3px 9px}
.chip.casa{background:#e8f4ff;color:#2f5f8f}.chip.vacio{opacity:.65;font-weight:600}
.cmds{margin:10px 12px 0;padding:8px 10px;border-radius:12px;background:#fff4e2;font-size:11.5px;line-height:1.6;color:#6a4a2b}
.caja{background:#fff;border-radius:16px;padding:10px 12px;margin-bottom:10px;box-shadow:0 2px 8px rgba(90,60,20,.14)}
.ct2{font-weight:800;margin-bottom:6px}
.caja .chips{margin:0}
.egg{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) auto;align-items:center;gap:8px;margin-top:6px;font-size:12px}
.egg b{font-size:11.5px;text-align:right}
.libre{margin-top:6px;font-size:11.5px;color:#8a735d}
.vacioPets{background:#fff;border-radius:20px;padding:18px 14px;text-align:center;box-shadow:0 4px 14px rgba(90,60,20,.18);margin-bottom:10px;line-height:1.5}
.pie{text-align:center;color:#a0876d;font-size:11px;margin-top:4px}`;

const CSS_MP = String.raw`*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
html,body{background:#160c33;overflow-x:hidden;overscroll-behavior:none}
body{color:#f4ecff;font-family:ui-rounded,"Nunito","Quicksand","Segoe UI",system-ui,sans-serif;font-size:13px;padding:8px 8px 84px;width:100%;background:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2790%27 height=%2790%27%3E%3Cg fill=%27%23ffffff%27 fill-opacity=%27.05%27%3E%3Ccircle cx=%2720%27 cy=%2730%27 r=%277%27/%3E%3Ccircle cx=%277%27 cy=%2716%27 r=%273.4%27/%3E%3Ccircle cx=%2716%27 cy=%2712%27 r=%273.4%27/%3E%3Ccircle cx=%2728%27 cy=%2716%27 r=%273.4%27/%3E%3Ccircle cx=%2762%27 cy=%2772%27 r=%277%27/%3E%3Ccircle cx=%2749%27 cy=%2758%27 r=%273.4%27/%3E%3Ccircle cx=%2758%27 cy=%2754%27 r=%273.4%27/%3E%3Ccircle cx=%2770%27 cy=%2758%27 r=%273.4%27/%3E%3C/g%3E%3C/svg%3E"),radial-gradient(circle at 20% 0,#3a1f7a 0,transparent 55%),radial-gradient(circle at 90% 40%,#2a1566 0,transparent 50%),#160c33}
button{font:inherit;color:inherit;border:0;cursor:pointer;background:none}
small{color:#bba6ee;font-size:10.5px;font-weight:600}
b{font-weight:800}
.mp-logo{display:flex;justify-content:center;align-items:center;gap:8px;margin:2px auto 10px;padding:8px 18px 6px;width:max-content;max-width:100%;border:2px solid #8b5cf6;border-radius:26px 26px 14px 14px;background:linear-gradient(#2c1768,#1d0f4a);box-shadow:0 0 18px #8b5cf655,inset 0 0 14px #8b5cf633}
.mp-logo .p{font-size:20px;filter:drop-shadow(0 0 6px #ff7fd1)}
.mp-logo .tx{line-height:.9;text-align:center}
.mp-logo .a{display:block;font-size:19px;font-weight:900;color:#fff;transform:rotate(-4deg);-webkit-text-stroke:1px #5b2fb8;text-shadow:0 2px 0 #5b2fb8}
.mp-logo .b{display:block;font-size:30px;font-weight:900;letter-spacing:1px;background:linear-gradient(#ff9ee0,#c86bff);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:1.2px #fff;filter:drop-shadow(0 2px 0 #5b2fb8)}
.mp-view{display:none}.mp-view.on{display:block}
.mp-pet[hidden]{display:none}
.mp-card{background:linear-gradient(#251356,#1d0f48);border:2px solid #7c4fe0;border-radius:16px;padding:8px 10px;box-shadow:inset 0 0 12px #8b5cf633,0 2px 8px #0006;min-width:0}
.mp-card .h{margin-bottom:6px;font-size:13px}
.mp-r2{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:8px;margin-bottom:8px}
.mp-r3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:8px}
.mp-perfil{display:flex;align-items:center;gap:8px}
.mp-top{display:flex;align-items:center;gap:10px;padding:8px 10px;margin-bottom:8px}
.mp-tx{flex:1;min-width:0}
.mp-tx .t{display:flex;justify-content:space-between;align-items:center;gap:6px}
.mp-tx .t b{font-size:17px;overflow-wrap:anywhere;line-height:1.1}
.mp-tx .mp-bar{height:10px;margin:5px 0 3px}
.mp-perfil{padding:7px 10px}
.mp-perfil b{flex:1;min-width:0;font-size:17px;overflow-wrap:anywhere;line-height:1.1}
.mp-av{width:56px;height:56px;flex:none;border-radius:12px;overflow:hidden;background:linear-gradient(#f3d5ff,#c9a7ff);border:2px solid #d9bfff;display:flex;align-items:center;justify-content:center;font-size:26px}
.mp-av svg{display:block;width:100%;height:100%}
.mp-lvl .t{display:flex;justify-content:space-between;align-items:center}
.mp-lvl .t b{font-size:16px;color:#d9c3ff}
.mp-star{width:34px;height:34px;display:flex;align-items:center;justify-content:center;background:linear-gradient(#ff9ee0,#a85cff);clip-path:polygon(50% 0,62% 34%,98% 36%,70% 58%,80% 94%,50% 73%,20% 94%,30% 58%,2% 36%,38% 34%);margin:-3px 0}
.mp-star em{font-style:normal;font-weight:900;font-size:13px;color:#fff;text-shadow:0 1px 2px #0008;margin-top:2px}
.mp-bar{height:9px;border-radius:6px;background:#0d0628;border:1px solid #3a2380;overflow:hidden;margin:4px 0 3px;min-width:0}
.mp-bar i{display:block;height:100%;border-radius:6px}
.mp-bar.xp i{background:linear-gradient(90deg,#ff9ee0,#b46bff)}
.mp-bar.ham i{background:linear-gradient(#a6ee7a,#4cc46a)}.mp-bar.div i{background:linear-gradient(#ff9ee0,#ff4fb0)}
.mp-bar.lim i{background:linear-gradient(#8fd0ff,#3d8bff)}.mp-bar.ene i{background:linear-gradient(#ffe27a,#ffb020)}
.mp-bar.low i{background:linear-gradient(#ff8a8a,#e5334b)}
.mp-st{display:flex;align-items:center;justify-content:center;gap:6px;padding:6px 6px}
.mp-st .ic{font-size:24px;flex:none;filter:drop-shadow(0 0 6px #ff7fd1aa)}
.mp-st small{display:block;font-size:10px;white-space:nowrap}.mp-st b{display:block;font-size:16px;color:#ffd98a;line-height:1.1}
.mp-st b.sm{font-size:13px}
.mp-scene{position:relative;border:3px solid #ff7fd1;border-radius:18px;overflow:hidden;margin-bottom:8px;box-shadow:0 0 16px #ff7fd155,inset 0 0 14px #0007;background:#2a1a5e}
.mp-scene.rpoco_comun{border-color:#6fe0a0}.mp-scene.rraro{border-color:#6fb4ff}.mp-scene.repico{border-color:#c07bff}.mp-scene.rlegendario{border-color:#ffd35a;box-shadow:0 0 18px #ffd35a66,inset 0 0 14px #0007}
.mp-esc{position:relative;line-height:0;cursor:pointer;touch-action:manipulation}
.mp-svg,.mp-esc svg{display:block;width:100%;height:auto}
.mp-esc svg .zz text{animation:zf 2.4s ease-in-out infinite}
.pt{filter:drop-shadow(1.6px 0 0 #4a2a86) drop-shadow(-1.6px 0 0 #4a2a86) drop-shadow(0 1.6px 0 #4a2a86) drop-shadow(0 -1.6px 0 #4a2a86) drop-shadow(0 3px 4px #0006)}
.mp-av .pt{filter:drop-shadow(1px 0 0 #4a2a86) drop-shadow(-1px 0 0 #4a2a86) drop-shadow(0 1px 0 #4a2a86) drop-shadow(0 -1px 0 #4a2a86)}
.mp-bub{position:absolute;left:50%;top:34px;transform:translateX(-50%) scale(.85);max-width:70%;background:#fff;color:#3b2a1d;font-size:12px;font-weight:800;line-height:1.3;padding:5px 10px;border-radius:12px;opacity:0;transition:all .2s;box-shadow:0 2px 6px #0006;pointer-events:none}
.mp-bub.on{opacity:1;transform:translateX(-50%)}
.mp-fl{position:absolute;bottom:34%;font-size:20px;line-height:1;pointer-events:none;animation:sube 1.2s ease-out forwards}
@keyframes sube{from{opacity:1;transform:translateY(0)}to{opacity:0;transform:translateY(-70px)}}
@keyframes zf{0%,100%{opacity:.35}50%{opacity:1}}
@keyframes caer{from{transform:translate(0,0)}to{transform:translate(-14px,150px)}}
@keyframes tw{0%,100%{opacity:.3}50%{opacity:1}}
@keyframes lat{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
.lluvia line{animation:caer .8s linear infinite}
.mp-tw{animation:tw 2.2s ease-in-out infinite}
g.mp-fl{position:static;animation:lat 2.4s ease-in-out infinite;pointer-events:none}
.mp-lugar{position:absolute;left:8px;top:8px;display:flex;align-items:center;gap:5px;padding:4px 9px 4px 5px;border-radius:12px;background:#1d0f48dd;border:2px solid #8b5cf6;font-weight:800;font-size:11px}
.mp-lugar span{font-size:16px}
.mp-side{position:absolute;right:8px;top:8px;display:flex;flex-direction:column;gap:6px}
.mp-side button{width:34px;height:34px;border-radius:50%;background:#1d0f48ee;border:2px solid #ff7fd1;font-size:16px;line-height:1;box-shadow:0 0 8px #ff7fd155}
.mp-plate{position:absolute;left:50%;bottom:6px;transform:translateX(-50%);min-width:56%;max-width:86%;text-align:center;padding:5px 14px 6px;border-radius:14px;background:linear-gradient(#2c1768f2,#1d0f48f2);border:2px solid #c9b0ff;box-shadow:0 2px 8px #0008}
.mp-plate b{display:block;font-size:17px;line-height:1.1;overflow-wrap:anywhere}
.mp-plate i{font-style:normal;font-size:13px;cursor:pointer}
.mp-plate span{display:block;font-size:11.5px;color:#d9c8ff;font-weight:700}
.mp-info{align-items:stretch}
.mp-n{display:grid;grid-template-columns:18px 56px minmax(0,1fr) 40px;align-items:center;gap:4px;margin:5px 0;font-size:12px}
.mp-n .mp-nt{font-weight:700;white-space:nowrap}.mp-n b{text-align:right;font-size:11px;color:#e6dcff;white-space:nowrap}.mp-n b em{font-style:normal;font-size:9px;color:#bba6ee}
.mp-n .mp-bar{margin:0}
.mp-estado .h{color:#ff9ee0}
.mp-estado p{font-size:12.5px;line-height:1.35;font-weight:700;color:#efe6ff;overflow-wrap:anywhere}
.mp-estado small{display:block;margin-top:5px}
.mp-acts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin-bottom:8px}
.mp-ac{display:flex;flex-direction:column;align-items:center;gap:2px;padding:7px 2px 6px;border-radius:14px;border:2px solid #ffffff55;font-weight:800;font-size:12px;color:#fff;text-shadow:0 1px 2px #0006;box-shadow:0 3px 0 #0005,inset 0 2px 0 #ffffff44}
.mp-ac span{font-size:20px;line-height:1.1}
.mp-ac.a1{background:linear-gradient(#b57dff,#7b44e0)}.mp-ac.a2{background:linear-gradient(#ff8fd0,#e8479f)}
.mp-ac.a3{background:linear-gradient(#8fb6ff,#5a6ff0)}.mp-ac.a4{background:linear-gradient(#ffd35a,#f5a30f);color:#4a2b00;text-shadow:none}
.mp-ac::after{content:"";position:absolute;left:10%;right:10%;top:3px;height:36%;border-radius:10px;background:linear-gradient(#ffffff77,#ffffff00);pointer-events:none}
.mp-ac{position:relative;overflow:hidden}
.mp-ac.dis{filter:grayscale(.7) brightness(.8)}
.mp-ac:active,.mp-tile:active,.mp-side button:active{transform:scale(.95)}
.mp-fila{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}
.mp-tile{position:relative;display:flex;flex-direction:column;align-items:center;gap:1px;padding:6px 2px 5px;border-radius:13px;background:#160c38;border:2px solid #6a42cc}
.mp-tile[hidden]{display:none}
.mp-tile .mp-av{width:40px;height:40px;border-radius:50%;font-size:22px}
.mp-tile b{font-size:11.5px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mp-tile small{font-size:10px}
.mp-tile i{position:absolute;right:4px;top:3px;font-style:normal;font-size:13px;color:#7d6aa8}.mp-tile i.ok{color:#ff6fc0}
.mp-tile.nuevo{border-style:dashed;opacity:.85}
.mp-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 0;border-top:1px solid #3a2380;font-size:12.5px}
.mp-row:first-of-type{border-top:0}
.mp-row small{display:block}
.mp-row b{color:#ffd98a;flex:none}
.mp-chips{display:flex;flex-wrap:wrap;gap:6px}
.mp-chip{background:#160c38;border:2px solid #6a42cc;border-radius:20px;padding:3px 10px;font-weight:800;font-size:12px}
.mp-egg{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) auto;align-items:center;gap:8px;margin-top:6px;font-size:12px}
.mp-egg b{font-size:11.5px;text-align:right}
.mp-libre{display:block;margin-top:6px}
.mp-vacio{text-align:center;line-height:1.5;padding:16px 10px}
.mp-pista{text-align:center;color:#bba6ee;font-size:11.5px;margin:4px 0 8px;line-height:1.5}
.mp-card+.mp-card{margin-top:8px}
.mp-nav{position:fixed;left:8px;right:8px;bottom:8px;z-index:5;display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:5px;border-radius:22px;background:linear-gradient(#2c1768,#1a0d44);border:2px solid #8b5cf6;box-shadow:0 0 18px #8b5cf666,0 4px 12px #000a}
.mp-nav button{display:flex;flex-direction:column;align-items:center;gap:1px;padding:5px 0 4px;border-radius:16px;font-size:10.5px;font-weight:800;color:#bba6ee}
.mp-nav button span{font-size:19px;line-height:1.1;filter:grayscale(.6)}
.mp-nav button.on{background:#ffffff14;color:#fff}.mp-nav button.on span{filter:none}
.mp-toast{position:fixed;left:50%;bottom:78px;transform:translateX(-50%) translateY(10px);z-index:9;max-width:92%;width:max-content;white-space:pre-line;text-align:center;font-weight:700;font-size:12px;line-height:1.45;padding:9px 14px;border-radius:14px;background:#fff;color:#2b1659;box-shadow:0 4px 16px #000a;opacity:0;pointer-events:none;transition:all .2s}
.mp-toast.on{opacity:1;transform:translateX(-50%)}
.mp-pie{text-align:center;color:#8f7bc4;font-size:11px;margin:10px 0 0}`;

const SCRIPT_MP = String.raw`(function(){
var d=document;function $(s){return [].slice.call(d.querySelectorAll(s))}
var pets=$('.mp-pet'),tiles=$('.mp-tile[data-i]'),views=$('.mp-view'),navs=$('.mp-nav button'),tt=d.querySelector('.mp-toast'),tm;
var F={dormido:['Zzz...','💤 Cinco minutos más...'],hambriento:['¡Tengo mucha hambre!','🍖 ¿Hay comida?'],cansado:['Necesito dormir...','🥱 Estoy agotado'],aburrido:['¿Jugamos?','🎾 Estoy aburrido'],sucio:['Necesito un baño 🫧','Estoy lleno de lodo'],mojado:['Brrr, qué frío','🌧️ Me estoy mojando'],impermeable:['Mi impermeable funciona 😎'],feliz:['¡Qué buen día!','💛 ¡Te quiero!','¡Sigamos jugando!'],tranquilo:['Todo está tranquilo','🙂 Aquí estoy'],explorando:['¡Voy a encontrar algo!','🔍 Hmm, huele raro por aquí'],listo:['¡Ya volví! 🎒'],perdida:['¿Dónde estoy...? 🌫️']};
function toast(t){tt.textContent=t;tt.classList.add('on');clearTimeout(tm);tm=setTimeout(function(){tt.classList.remove('on')},2800)}
function ir(i){pets.forEach(function(p,j){p.hidden=j!==i});tiles.forEach(function(t){t.hidden=+t.getAttribute('data-i')===i})}
function ver(id){tt.classList.remove('on');views.forEach(function(v){v.classList.toggle('on',v.id===id)});navs.forEach(function(b){b.classList.toggle('on',b.getAttribute('data-v')===id)});window.scrollTo(0,0)}
tiles.forEach(function(t){t.onclick=function(){ir(+t.getAttribute('data-i'));window.scrollTo(0,0)}});
navs.forEach(function(b){b.onclick=function(){ver(b.getAttribute('data-v'))}});
d.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('[data-t]');if(t)toast(t.getAttribute('data-t'))});
pets.forEach(function(p){var w=p.querySelector('.mp-esc'),b=p.querySelector('.mp-bub'),tb;
w.onclick=function(e){var l=F[p.getAttribute('data-estado')]||F.tranquilo;b.textContent=l[Math.floor(Math.random()*l.length)];b.classList.add('on');clearTimeout(tb);tb=setTimeout(function(){b.classList.remove('on')},2200);
var r=w.getBoundingClientRect(),h=d.createElement('span');h.className='mp-fl';h.textContent=['💛','✨','💖','🐾'][Math.floor(Math.random()*4)];h.style.left=Math.max(5,Math.min(r.width-25,(e.clientX-r.left)-10))+'px';w.appendChild(h);setTimeout(function(){h.remove()},1200)}});
ir(Math.min(pets.length-1,Math.max(0,__INICIAL__)));ver('v-inicio')})();`;

export function htmlMascotas({ nombre, est, ahora, clima, noche, inicial = 0, firma, climaZonas = null, cartera = null }: { nombre: string; est: EstadoPets; ahora: number; clima: Clima; noche: boolean; inicial?: number; firma: string; climaZonas?: Record<string, ClimaZona> | null; cartera?: number | null }): string {
  const huevos = Object.values(est.huevos).reduce((a, n) => a + (n > 0 ? n : 0), 0) + (est.incubadora?.huevos.length || 0);
  const ctx: CtxHtml = { llueve: clima.llueve, noche, ahora, climaZonas, flauta: est.flauta, est, nombre, cartera, huevos };
  const tarjetas = est.mascotas.map((m, i) => tarjetaMascota(m, i, ctx)).join("");
  const vacio = est.mascotas.length
    ? ""
    : `<div class="mp-card mp-vacio">🥚 Aún no tienes mascotas.<br>Compra un huevo, ponlo en la incubadora y espera a que nazca.<br><small>Usa .pettienda para ver los precios.</small></div>`;
  const textoClima = !clima.disponible
    ? `🌤️ ${esc(clima.ciudad)}`
    : `${clima.llueve ? "🌧️ Lloviendo" : noche ? "🌙 Despejado" : "☀️ Despejado"} · ${esc(clima.ciudad)}${clima.temperatura !== null ? ` · ${Math.round(clima.temperatura)}°` : ""}`;
  const nav = (id: string, icono: string, texto: string) => `<button data-v="${id}"><span>${icono}</span>${texto}</button>`;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${CSS_MP}</style></head><body>
<div class="mp-logo"><span class="p">🐾</span><div class="tx"><span class="a">Mundo</span><span class="b">PETS</span></div><span class="p">🐾</span></div>
<main class="mp-view" id="v-inicio">${tarjetas}${vacio}${tiendaOtras(est, ctx)}<div class="mp-pie">${textoClima}</div></main>
<main class="mp-view" id="v-tienda">${bloqueTienda()}</main>
<main class="mp-view" id="v-mochila">${bloqueInventario(est)}</main>
<main class="mp-view" id="v-incub">${bloqueIncubadora(est, ahora)}</main>
<div class="mp-pie">${esc(firma)}</div>
<nav class="mp-nav">${nav("v-inicio", "🏠", "Inicio")}${nav("v-tienda", "🛍️", "Tienda")}${nav("v-mochila", "🎒", "Mochila")}${nav("v-incub", "🥚", "Incubadora")}</nav>
<div class="mp-toast"></div>
<script>${SCRIPT_MP.replace("__INICIAL__", String(inicial | 0))}</script></body></html>`;
}

export function htmlZonas({ nombre, est, ahora, climaZonas, firma }: { nombre: string; est: EstadoPets; ahora: number; climaZonas: Record<string, ClimaZona>; firma: string }): string {
  const tarjetas = Object.values(ZONAS).map((z) => {
    const c = climaZonas?.[z.id];
    const escena = svgEscenaZona({ zona: z.id, clima: c, uid: `zz${z.id}`, conMascota: false });
    const aptas = est.mascotas.filter((m) => nivelDe(m) >= z.nivel).map((m) => m.nombre);
    const loot = Object.values(ITEMS).filter((i) => i.zona === z.id)
      .sort((a, b) => ORDEN_RAREZA.indexOf(a.rareza) - ORDEN_RAREZA.indexOf(b.rareza)).map((i) => i.emoji).join(" ");
    const fav = z.favoritas.map((f) => ESPECIES[f].emoji + " " + ESPECIES[f].nombre).join(" · ");
    return `<section class="zc">${escena}
<div class="nombre"><b>${z.emoji} ${esc(z.nombre)}</b><span class="clima">${esc(textoClimaZona(c))}</span></div>
<div class="lug">📍 ${esc(z.lugar)}</div>
<div class="datos"><span class="chip">🎚️ Nivel ${z.nivel}</span><span class="chip">⏱️ Desde ${z.minutos} min</span><span class="chip">⚔️ ${esc(z.dificultad)}</span></div>
<div class="loot">${loot}</div>
<div class="nota">⭐ Ventaja: ${esc(fav)}</div>
<div class="datos"><span class="chip ${aptas.length ? "ok" : "no"}">${aptas.length ? `Pueden ir: ${esc(aptas.join(", "))}` : "Ninguna de tus mascotas tiene el nivel"}</span></div>
</section>`;
  }).join("");
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${CSS}</style></head><body>
<div class="top"><b>🗺️ Zonas de ${esc(nombre)}</b><span class="clima">Clima real en vivo</span></div>
${tarjetas}
<div class="caja"><div class="ct2">🔍 Cómo investigar</div><div class="nota">Usa <b>.petinvestigar &lt;zona&gt; [tiempo] [mascota]</b>. Mientras más tiempo busque, más ítems encontrará. Ejemplo: <b>.petinvestigar bosque 2h 1</b></div></div>
<div class="pie">${esc(firma)}</div></body></html>`;
}

const COLORES_NIVEL = ["#d9d9d9", "#cd8f5a", "#c3cad6", "#ffd34d"];

function svgArbol(est: EstadoPets): string {
  const nodos = { bosque: [62, 52], nieve: [160, 34], lago: [258, 52], encantado: [62, 142], volcan: [160, 126], islas: [258, 142] };
  let s = `<svg viewBox="0 0 320 250" xmlns="http://www.w3.org/2000/svg" class="arbolsvg" role="img">`
    + `<defs><linearGradient id="fa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9f9ff"/><stop offset="1" stop-color="#fff4dd"/></linearGradient></defs>`
    + `<rect width="320" height="250" fill="url(#fa)"/>`
    + `<ellipse cx="160" cy="100" rx="150" ry="92" fill="#a9dd95" opacity=".8"/><ellipse cx="160" cy="110" rx="122" ry="72" fill="#8fd27f" opacity=".7"/>`
    + `<path d="M150 246L154 190Q158 176 160 160Q162 176 166 190L170 246Z" fill="#8a5a36"/>`
    + `<g stroke="#8a5a36" stroke-width="5" fill="none" stroke-linecap="round">`;
  for (const [x, y] of Object.values(nodos)) s += `<path d="M160 180Q${(160 + x) / 2} ${(180 + y) / 2 + 10} ${x} ${y + 20}"/>`;
  s += `</g>`;
  for (const [id, [x, y]] of Object.entries(nodos)) {
    const n = est.arbol[id];
    s += `<g><circle cx="${x}" cy="${y}" r="26" fill="${COLORES_NIVEL[n]}" stroke="#00000033" stroke-width="2"/>`
      + (n ? `<circle cx="${x}" cy="${y}" r="31" fill="none" stroke="${COLORES_NIVEL[n]}" stroke-width="2" opacity=".6"><animate attributeName="r" values="29;34;29" dur="3s" repeatCount="indefinite"/></circle>` : "")
      + `<text x="${x}" y="${y + 8}" text-anchor="middle" font-size="24" opacity="${n ? 1 : 0.5}">${ARBOL[id].emoji}</text>`
      + `<text x="${x}" y="${y + 43}" text-anchor="middle" font-size="11" font-weight="800" fill="#4a3320" font-family="system-ui,sans-serif">${"●".repeat(n)}${"○".repeat(3 - n)}</text></g>`;
  }
  return s + `</svg>`;
}

export function htmlArbol({ nombre, est, firma }: { nombre: string; est: EstadoPets; firma: string }): string {
  const ramas = Object.entries(ARBOL).map(([id, r]) => {
    const n = est.arbol[id];
    const coste = n < 3 ? r.niveles[n] : null;
    const mats = coste
      ? Object.entries(coste.items).map(([item, cant]) => {
        const tiene = est.items[item] || 0;
        return `<span class="chip ${tiene >= cant ? "ok" : "no"}">${ITEMS[item].emoji} ${esc(ITEMS[item].nombre)} ${tiene}/${cant}</span>`;
      }).join("") + `<span class="chip">💸 ${coste.monedas.toLocaleString("es-CO")} ¥</span>`
      : `<span class="chip ok">✅ Nivel máximo</span>`;
    return `<div class="rama"><div class="rh"><span>${r.emoji} ${esc(r.nombre)}</span><span>Nv ${n}/3</span></div>
<div class="ef">${n ? `✨ ${esc(r.formato(r.valores[n - 1]))}` : esc(r.efecto)}${n < 3 ? `<br><small>Siguiente: ${esc(r.formato(r.valores[n]))}</small>` : ""}</div>
<div class="mats">${mats}</div>${coste ? `<div class="ef"><small>Mejórala con <b>.petarbolmejorar ${id}</b></small></div>` : ""}</div>`;
  }).join("");
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${CSS}</style></head><body>
<div class="top"><b>🌳 Árbol de comida de ${esc(nombre)}</b></div>
${svgArbol(est)}${ramas}
<div class="caja"><div class="ct2">🍖 Cómo funciona</div><div class="ef">Los materiales salen de las expediciones. Cada rama mejora la comida de forma permanente. Alimentar a una mascota también la <b>prepara</b>: reduce el riesgo de perderse al investigar.</div></div>
<div class="pie">${esc(firma)}</div></body></html>`;
}


// ═══════════════ HTML (PET MANIA) ═══════════════
const wrap = (g: string) => `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;

const PAGE = String.raw`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>🐾 Pet Mania</title>
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}
body{margin:0;padding:8px;background:#0f1424;color:#eef1ff;font-family:system-ui,sans-serif}
.app{max-width:440px;margin:0 auto}
.hd{display:flex;justify-content:space-between;align-items:center;padding:4px 2px 8px}
.ti{font-weight:900;font-size:17px;letter-spacing:2px}
.arco{background:linear-gradient(90deg,#ff3df2,#22f5ff,#ffe14d,#7dff7a,#ff3df2);background-size:300% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:m 3s linear infinite}
@keyframes m{to{background-position:300% 0}}
.res{font-size:12px;font-weight:800;background:#1c2340;border-radius:14px;padding:4px 10px;white-space:nowrap}
.tabs{display:flex;gap:6px;margin-bottom:8px}
.tabs button{flex:1;border:0;border-radius:12px;padding:9px 2px;font:800 12px system-ui;color:#aab3d6;background:#1c2340}
.tabs button.on{color:#fff;background:linear-gradient(180deg,#7c5cff,#5436d6);box-shadow:0 3px 0 #2f1f8f}
.hid{display:none!important}
.escena{position:relative;aspect-ratio:4/5;border-radius:16px;overflow:hidden;border:2px solid #2a3560}
.bg{position:absolute;inset:0;width:100%;height:100%}
.nube{animation:nb 40s linear infinite}
.nube2{animation:nb 62s linear infinite}
@keyframes nb{from{transform:translateX(-80px)}to{transform:translateX(380px)}}
.pt{position:absolute;width:30%;transition:left 4s ease-in-out,bottom 4s ease-in-out;cursor:pointer}
.pt .ar{animation:hop 2.4s ease-in-out infinite}
.pt:nth-child(2n) .ar{animation-delay:.8s}.pt:nth-child(3n) .ar{animation-delay:1.4s}
@keyframes hop{50%{transform:translateY(-6%)}}
.ar svg,.un svg{width:100%;display:block;overflow:visible}
.nm{text-align:center;font:800 9px system-ui;color:#fff;text-shadow:0 1px 2px #000;margin-top:-4px;white-space:nowrap}
.bb{display:none;position:absolute;top:-10px;left:50%;transform:translateX(-50%);background:#fff7d6;color:#9a5b00;border:2px solid #ffc933;border-radius:14px;padding:1px 7px;font:900 11px system-ui;white-space:nowrap;animation:bob 1.1s ease-in-out infinite;z-index:3}
.bb.on{display:block}
@keyframes bob{50%{margin-top:-5px}}
.fl{position:absolute;pointer-events:none;font:900 15px system-ui;color:#fff;text-shadow:0 2px 3px #000,0 0 6px #000;animation:up 1s ease-out forwards;z-index:9;white-space:nowrap}
@keyframes up{from{opacity:1;transform:translateY(0)}to{opacity:0;transform:translateY(-38px)}}
.hint{text-align:center;font-size:11px;color:#8a94be;margin:8px 0 2px}
.card{background:#1a2142;border:2px solid #2a3560;border-radius:16px;padding:14px;text-align:center}
.card h3{margin:0 0 6px;font-size:16px}
.card p{margin:4px 0;font-size:12px;color:#aab3d6}
.big{border:0;border-radius:14px;padding:12px 22px;margin-top:10px;font:900 14px system-ui;color:#fff;background:linear-gradient(180deg,#ff7a3d,#e0401a);box-shadow:0 4px 0 #8f2a10;letter-spacing:1px}
.big:active,.ac:active,.up:active{transform:translateY(2px);box-shadow:none}
.wv{display:flex;justify-content:space-between;font:800 12px system-ui;margin-bottom:6px}
.arena{position:relative;aspect-ratio:16/11;border-radius:16px;overflow:hidden;border:2px solid #3a2455}
.side{position:absolute;bottom:4%;width:38%}
.side.L{left:3%}.side.R{right:3%}
.tag{background:#000a;border-radius:10px;padding:3px 6px;margin-bottom:2px;font:800 9px system-ui}
.hp{height:7px;background:#2b1d3c;border-radius:5px;overflow:hidden;margin-top:2px}
.hp i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#5fe36a,#c9f04d);transition:width .3s}
.hp i.mid{background:linear-gradient(90deg,#ffd23d,#ffb02e)}.hp i.low{background:linear-gradient(90deg,#ff5b5b,#e02a4a)}
.atkL{animation:lL .3s}.atkR{animation:lR .3s}
@keyframes lL{50%{transform:translateX(55%)}}@keyframes lR{50%{transform:translateX(-55%)}}
.hurt{animation:hu .35s}
@keyframes hu{25%{transform:translateX(-5px);filter:brightness(2.2) saturate(2)}60%{transform:translateX(5px)}}
.ember{position:absolute;bottom:0;width:4px;height:4px;border-radius:50%;background:#ffb347;opacity:.8;animation:em 4s linear infinite}
@keyframes em{from{transform:translateY(0);opacity:.9}to{transform:translateY(-120px);opacity:0}}
.log{min-height:30px;text-align:center;font:700 12px system-ui;color:#ffe9a8;padding:7px 4px}
.acts{display:flex;gap:6px}
.ac{flex:1;border:0;border-radius:12px;padding:11px 2px;font:900 12px system-ui;color:#fff;background:linear-gradient(180deg,#5b8cff,#3a5fd6);box-shadow:0 3px 0 #213a96}
.ac.h{background:linear-gradient(180deg,#c35bff,#8a2fd6);box-shadow:0 3px 0 #561c8f}
.ac.d{background:linear-gradient(180deg,#3fc9a0,#1f9a78);box-shadow:0 3px 0 #11634d}
.ac:disabled{filter:grayscale(1) brightness(.6)}
.en2{display:flex;justify-content:center;gap:6px;margin:8px 0}
.en2 b{width:22px;height:8px;border-radius:5px;background:#2a3560}.en2 b.on{background:linear-gradient(90deg,#c35bff,#ff3df2);box-shadow:0 0 8px #ff3df2}
.team{display:flex;gap:6px;justify-content:center}
.th{width:48px;border-radius:12px;background:#1c2340;border:2px solid #2a3560;padding:3px 2px;text-align:center;font-size:18px}
.th.cur{border-color:#ffd23d}.th.ko{opacity:.35}
.th .hp{margin:2px 3px 0}
.row{display:flex;align-items:center;justify-content:space-between;gap:6px;background:#1a2142;border:2px solid #2a3560;border-radius:14px;padding:8px 10px;margin-bottom:6px}
.row b{font-size:13px}.row small{display:block;color:#9aa4cc;font-size:10px;margin-top:2px}
.up{border:0;border-radius:11px;padding:9px 11px;font:900 11px system-ui;color:#3a2600;background:linear-gradient(180deg,#ffd84d,#f5a623);box-shadow:0 3px 0 #a56a0a;white-space:nowrap}
.up:disabled{filter:grayscale(1) brightness(.6)}
.pie{text-align:center;font-size:10px;color:#6b749b;padding:12px 0 2px}
</style></head><body><div class="app">
<div class="hd"><span class="ti"><span class="arco">PET MANIA</span></span><span class="res"><span id="oro">0</span>💰 <span id="gem">0</span>💎</span></div>
<div class="tabs"><button class="on" data-t="isla">🏝️ Isla</button><button data-t="lucha">⚔️ Batalla</button><button data-t="mejora">⬆️ Entrenar</button></div>

<section id="isla"><div class="escena">
<svg class="bg" viewBox="0 0 320 400" preserveAspectRatio="none"><defs>
<linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3fa9f5"/><stop offset=".6" stop-color="#bfe8ff"/></linearGradient>
<linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6fd36a"/><stop offset="1" stop-color="#3a9a47"/></linearGradient>
<linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4cc8e8"/><stop offset="1" stop-color="#2c7fc0"/></linearGradient>
<radialGradient id="sol"><stop offset="0" stop-color="#fff6b0"/><stop offset="1" stop-color="#ffd23d" stop-opacity="0"/></radialGradient></defs>
<rect width="320" height="400" fill="url(#sk)"/>
<circle cx="250" cy="70" r="60" fill="url(#sol)"/><circle cx="250" cy="70" r="22" fill="#fff3a0"/>
<g class="nube" fill="#fff" opacity=".9"><ellipse cx="60" cy="60" rx="30" ry="10"/><ellipse cx="82" cy="52" rx="20" ry="9"/></g>
<g class="nube2" fill="#fff" opacity=".8"><ellipse cx="140" cy="105" rx="26" ry="8"/><ellipse cx="158" cy="98" rx="16" ry="7"/></g>
<path d="M0 205L45 150 85 195 140 135 200 200 255 160 320 205V250H0Z" fill="#7f9cc4"/>
<path d="M0 235L60 205 140 235 220 200 320 232V270H0Z" fill="#5faa5b"/>
<rect y="215" width="320" height="26" fill="url(#sea)" opacity=".9"/>
<path d="M0 262Q80 238 170 258T320 250V400H0Z" fill="url(#g1)"/>
<path d="M0 330Q110 305 220 330T320 322V400H0Z" fill="#3f9f4a"/>
<g fill="#ff8fb3"><circle cx="40" cy="350" r="3"/><circle cx="270" cy="372" r="3"/><circle cx="150" cy="385" r="3"/></g>
<g fill="#fff6a0"><circle cx="90" cy="340" r="2.5"/><circle cx="210" cy="360" r="2.5"/></g>
<g><rect x="262" y="262" width="6" height="40" fill="#8a5a2b"/><path d="M265 262q-30-6-40 10q20-8 40 0Zq30-8 44 8q-24-6-44-8Zq-6-26 6-34q8 18-6 34Z" fill="#2e9a4a"/></g>
</svg>
<div id="pets"></div></div>
<div class="hint">Toca a tus mascotas para recoger 💰 · entrena y lucha para ser el mejor</div></section>

<section id="lucha" class="hid">
<div id="intro" class="card"><h3>⚔️ Arena de Mascotas</h3>
<p>Pelea por oleadas con tu equipo. Cada especie tiene un elemento: <b>🔥 fuego › ❄️ hielo › 🌪️ viento › 🌍 tierra › 💧 agua › 🔥</b> y <b>⚡ rayo</b> vence a agua y viento (pero la tierra lo vence).</p>
<p>Cada 5 oleadas aparece un jefe con 💎.</p><p id="best"></p>
<button class="big" id="go">⚔️ ¡A LA BATALLA!</button></div>
<div id="bt" class="hid"><div class="wv"><span id="wv"></span><span id="wg"></span></div>
<div class="arena" id="ar">
<svg class="bg" viewBox="0 0 320 220" preserveAspectRatio="none"><defs>
<linearGradient id="ds" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a1157"/><stop offset=".7" stop-color="#d4506b"/><stop offset="1" stop-color="#ffb347"/></linearGradient>
<linearGradient id="lv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd23d"/><stop offset="1" stop-color="#ff4a1c"/></linearGradient></defs>
<rect width="320" height="220" fill="url(#ds)"/><circle cx="70" cy="48" r="20" fill="#ffe9c2" opacity=".9"/>
<g fill="#fff" opacity=".8"><circle cx="200" cy="30" r="1.2"/><circle cx="260" cy="55" r="1.4"/><circle cx="130" cy="22" r="1"/><circle cx="300" cy="20" r="1.2"/></g>
<path d="M120 150L165 70 205 150Z" fill="#2c1630"/><path d="M158 82L165 70 172 82Q165 92 158 82Z" fill="url(#lv)"/><path d="M165 92Q163 120 158 150" stroke="url(#lv)" stroke-width="3" fill="none"/>
<path d="M0 150L50 120 100 150 220 140 280 112 320 145V220H0Z" fill="#3b1d3e"/>
<path d="M0 168Q90 158 170 170T320 164V220H0Z" fill="#2a1630"/>
<path d="M20 190q40-6 70 2t90-4 120 4" stroke="url(#lv)" stroke-width="2" fill="none" opacity=".9"/></svg>
<span class="ember" style="left:12%;animation-delay:0s"></span><span class="ember" style="left:38%;animation-delay:1.3s"></span><span class="ember" style="left:63%;animation-delay:2.4s"></span><span class="ember" style="left:86%;animation-delay:.7s"></span>
<div class="side L"><div class="tag"><span id="pn"></span><div class="hp"><i id="ph"></i></div></div><div class="un" id="pl"></div></div>
<div class="side R"><div class="tag"><span id="en"></span><div class="hp"><i id="eh"></i></div></div><div class="un" id="ee"></div></div></div>
<div class="log" id="lg"></div>
<div class="acts"><button class="ac" id="bA">⚔️ Atacar</button><button class="ac h" id="bH">✨ Habilidad</button><button class="ac d" id="bD">🛡️ Defender</button></div>
<div class="en2" id="eg"><b></b><b></b><b></b></div>
<div class="team" id="tm"></div></div>
<div id="fin" class="card hid"></div></section>

<section id="mejora" class="hid"><div id="lst"></div><div class="hint">Sube el nivel de tus mascotas con 💰 para que peleen y generen más.</div></section>
<div class="pie">Powered by __FIRMA__</div></div>
<script>
(function(){
var D=__DATA__;
var $=function(i){return document.getElementById(i)};
var KEY="pet_mania_v1",mem=null;
var EL={tierra:"🌍",viento:"🌪️",fuego:"🔥",hielo:"❄️",agua:"💧",rayo:"⚡"};
var ADV={fuego:["hielo"],hielo:["viento"],viento:["tierra"],tierra:["agua","rayo"],agua:["fuego"],rayo:["agua","viento"]};
var B={perro:[100,14,8,"tierra"],gato:[80,17,6,"viento"],zorro:[85,16,7,"fuego"],pinguino:[110,12,10,"hielo"],ajolote:[95,13,9,"agua"],dragon:[90,18,8,"rayo"]};
var RM={comun:1,poco_comun:1.08,raro:1.18,epico:1.32,legendario:1.5},EM={cria:.7,joven:.85,adulto:1};
function ld(){try{var s=localStorage.getItem(KEY);if(s)return JSON.parse(s)}catch(e){}return mem}
var S=ld()||{};S.oro=S.oro||0;S.gem=S.gem||0;S.best=S.best||0;S.bono=S.bono||{};S.t0=S.t0||{};
function sv(){mem=S;try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}}
function hud(){$("oro").textContent=Math.floor(S.oro);$("gem").textContent=S.gem}
function lvl(p){return p.lv+(S.bono[p.id]||0)}
function st(p){var b=B[p.e],m=(1+.12*(lvl(p)-1))*(RM[p.r]||1)*(EM[p.et]||1);return{hp:Math.round(b[0]*m),atk:Math.round(b[1]*m),def:Math.round(b[2]*m),el:b[3]}}
function emult(a,d){if(ADV[a]&&ADV[a].indexOf(d)>-1)return 1.5;if(ADV[d]&&ADV[d].indexOf(a)>-1)return .7;return 1}
function dmg(atk,def,a,d,k){return Math.max(1,Math.round((atk*k-def*.4)*emult(a,d)*(.9+Math.random()*.2)))}
function rate(p){return(3+lvl(p)*1.6)*(RM[p.r]||1)}
function acc(p){var t=S.t0[p.id];if(!t){t=S.t0[p.id]=Date.now()}return Math.floor(Math.min(480,(Date.now()-t)/60000)*rate(p))}
function fl(par,txt,x,y,col){var s=document.createElement("span");s.className="fl";s.textContent=txt;s.style.left=x;s.style.top=y;if(col)s.style.color=col;par.appendChild(s);setTimeout(function(){if(s.parentNode)s.parentNode.removeChild(s)},1000)}
function mark(id,cls){var e=$(id);e.classList.remove(cls);void e.offsetWidth;e.classList.add(cls);setTimeout(function(){e.classList.remove(cls)},400)}
if(!D.pets.length){document.querySelector(".app").innerHTML='<div class="card" style="margin-top:20px"><h3>🥚 Aún no tienes mascotas</h3><p>Compra un huevo, ponlo en la incubadora y vuelve cuando nazca.</p><p>Usa .pettienda para ver los precios.</p></div>';return}

/* ISLA */
function buildIsla(){var h="";D.pets.forEach(function(p,i){h+='<div class="pt" id="pt'+i+'" style="left:'+(6+i*16)+'%;bottom:'+(4+(i%3)*10)+'%"><div class="bb" id="bb'+i+'"></div><div class="ar">'+p.a+'</div><div class="nm">'+p.n+' · Nv '+lvl(p)+'</div></div>'});$("pets").innerHTML=h;
D.pets.forEach(function(p,i){$("pt"+i).onclick=function(){var a=acc(p),el=$("pt"+i);if(a<1){fl($("pets"),"💛",(el.offsetLeft+el.offsetWidth/3)+"px",(el.offsetTop)+"px");return}S.oro+=a;S.t0[p.id]=Date.now();sv();hud();fl($("pets"),"+"+a+" 💰",el.offsetLeft+"px",el.offsetTop+"px","#ffe14d");bub()}})}
function bub(){D.pets.forEach(function(p,i){var a=acc(p),b=$("bb"+i);if(!b)return;b.textContent="💰"+a;b.classList.toggle("on",a>=15)})}
function wander(){D.pets.forEach(function(p,i){var e=$("pt"+i);if(!e)return;e.style.left=(3+Math.random()*64)+"%";e.style.bottom=(3+Math.random()*30)+"%"})}

/* BATALLA */
var W=null;
function log(t){$("lg").textContent=t}
function hpc(el,v,m){var r=Math.max(0,v/m);el.style.width=(r*100)+"%";el.className=r<.25?"low":r<.55?"mid":""}
function spawn(){var ks=Object.keys(B),e=ks[Math.floor(Math.random()*ks.length)],b=B[e],n=W.wave,m=1+.14*(n-1),boss=n%5===0;
W.en={e:e,el:b[3],boss:boss,max:Math.round(b[0]*m*(boss?1.8:1)*1.1),atk:Math.round(b[1]*m*(boss?1.25:1)),def:Math.round(b[2]*m)};W.en.hp=W.en.max;
$("ee").innerHTML=D.en[e];log(boss?"👑 ¡Jefe! Un "+D.sp[e].n+" gigante te bloquea el paso":"¡Aparece un "+D.sp[e].n+" salvaje!")}
function build(){var p=D.pets[W.cur];$("pl").innerHTML=p.b;upd()}
function upd(){var p=D.pets[W.cur],s=st(p),e=W.en;
$("pn").textContent=EL[s.el]+" "+p.n+" Nv"+lvl(p)+" · "+Math.round(W.hp[p.id])+"/"+s.hp;hpc($("ph"),W.hp[p.id],s.hp);
$("en").textContent=EL[e.el]+" "+D.sp[e.e].n+(e.boss?" 👑":"")+" · "+Math.round(e.hp)+"/"+e.max;hpc($("eh"),e.hp,e.max);
$("wv").textContent="🌊 Oleada "+W.wave;$("wg").textContent="Botín: +"+W.gold+" 💰";
var bs=$("eg").children;for(var i=0;i<3;i++)bs[i].className=i<W.energy?"on":"";
$("bA").disabled=$("bH").disabled=$("bD").disabled=W.busy;if(W.energy<3)$("bH").disabled=true;
var h="";D.pets.forEach(function(q,i){var m=st(q).hp,v=W.hp[q.id];h+='<div class="th'+(i===W.cur?" cur":"")+(v<=0?" ko":"")+'" data-i="'+i+'">'+D.sp[q.e].em+'<div class="hp"><i class="'+(v/m<.25?"low":v/m<.55?"mid":"")+'" style="width:'+Math.max(0,v/m*100)+'%"></i></div></div>'});$("tm").innerHTML=h;
Array.prototype.forEach.call($("tm").children,function(t){t.onclick=function(){swap(+t.getAttribute("data-i"))}})}
function startRun(){W={wave:1,cur:0,hp:{},energy:0,guard:false,busy:false,gold:0};D.pets.forEach(function(p){W.hp[p.id]=st(p).hp});
$("intro").classList.add("hid");$("fin").classList.add("hid");$("bt").classList.remove("hid");spawn();build()}
function hit(side,d,mu){var ar=$("ar"),x=side==="pl"?"20%":"62%";mark(side==="pl"?"pl":"ee","hurt");fl(ar,"-"+d+(mu>1?" ¡Súper!":mu<1?" débil":""),x,"28%",mu>1?"#ffd23d":mu<1?"#9fb0ff":"#fff")}
function act(k){if(!W||W.busy)return;var p=D.pets[W.cur],s=st(p),e=W.en;if(k==="hab"&&W.energy<3)return;W.busy=true;
if(k==="def"){W.guard=true;W.energy=Math.min(3,W.energy+1);log("🛡️ "+p.n+" se cubre del golpe");upd();setTimeout(enemyTurn,700);return}
var mult=k==="hab"?2.2:1;if(k==="hab")W.energy=0;else W.energy=Math.min(3,W.energy+1);
var d=dmg(s.atk,e.def,s.el,e.el,mult),mu=emult(s.el,e.el);mark("pl","atkL");log((k==="hab"?"✨ ":"⚔️ ")+p.n+(k==="hab"?" usa su poder "+EL[s.el]:" ataca"));upd();
setTimeout(function(){e.hp=Math.max(0,e.hp-d);hit("en",d,mu);upd();if(e.hp<=0){setTimeout(win,500);return}setTimeout(enemyTurn,750)},280)}
function enemyTurn(){if(!W)return;var p=D.pets[W.cur],s=st(p),e=W.en,k=W.guard?.35:1;W.guard=false;
var d=Math.max(1,Math.round(dmg(e.atk,s.def,e.el,s.el,1)*k)),mu=emult(e.el,s.el);mark("ee","atkR");log("💢 "+D.sp[e.e].n+" contraataca");
setTimeout(function(){W.hp[p.id]=Math.max(0,W.hp[p.id]-d);hit("pl",d,mu);
if(W.hp[p.id]<=0){var nx=-1;for(var i=0;i<D.pets.length;i++)if(W.hp[D.pets[i].id]>0){nx=i;break}
if(nx<0){upd();setTimeout(lose,700);return}W.cur=nx;log("💀 "+p.n+" cayó. Entra "+D.pets[nx].n);build()}else upd();W.busy=false;upd()},280)}
function swap(i){if(!W||W.busy||i===W.cur||W.hp[D.pets[i].id]<=0)return;W.busy=true;W.cur=i;log("🔄 Entra "+D.pets[i].n);build();setTimeout(enemyTurn,700)}
function win(){var e=W.en,g=Math.round((12+W.wave*9)*(e.boss?3:1));S.oro+=g;W.gold+=g;var tx="🏆 ¡Ganaste! +"+g+" 💰";if(e.boss){var gm=1+Math.floor(W.wave/10);S.gem+=gm;tx+=" +"+gm+" 💎"}
if(W.wave>S.best)S.best=W.wave;D.pets.forEach(function(p){if(W.hp[p.id]>0)W.hp[p.id]=Math.min(st(p).hp,W.hp[p.id]+st(p).hp*.25)});
W.wave++;W.en.hp=0;sv();hud();log(tx);upd();setTimeout(function(){if(!W)return;spawn();W.busy=false;upd()},1200)}
function lose(){var w=W.wave,g=W.gold;W=null;sv();$("bt").classList.add("hid");var f=$("fin");f.classList.remove("hid");
f.innerHTML='<h3>💀 Tu equipo cayó</h3><p>Llegaste a la oleada <b>'+w+'</b></p><p>Botín ganado: <b>+'+g+' 💰</b></p><p>Récord: oleada '+S.best+'</p><button class="big" id="re">↻ Otra vez</button>';$("re").onclick=startRun;showBest()}
function showBest(){$("best").textContent=S.best?"🏅 Tu récord: oleada "+S.best:""}
$("go").onclick=startRun;$("bA").onclick=function(){act("atk")};$("bH").onclick=function(){act("hab")};$("bD").onclick=function(){act("def")};

/* ENTRENAR */
function cost(p){return Math.round(60*Math.pow(lvl(p),1.35))}
function buildMejora(){var h="";D.pets.forEach(function(p,i){var s=st(p),c=cost(p);h+='<div class="row"><div><b>'+D.sp[p.e].em+" "+p.n+" · Nv "+lvl(p)+'</b><small>'+EL[s.el]+" ❤️"+s.hp+" ⚔️"+s.atk+" 🛡️"+s.def+" · 💰"+rate(p).toFixed(1)+"/min</small></div><button class=\"up\" data-i=\""+i+"\""+(S.oro<c?" disabled":"")+">⬆️ "+c+" 💰</button></div>"});
$("lst").innerHTML=h;Array.prototype.forEach.call(document.querySelectorAll(".up"),function(b){b.onclick=function(){var p=D.pets[+b.getAttribute("data-i")],c=cost(p);if(S.oro<c)return;S.oro-=c;S.bono[p.id]=(S.bono[p.id]||0)+1;sv();hud();buildMejora();buildIsla();bub()}})}

/* TABS */
Array.prototype.forEach.call(document.querySelectorAll(".tabs button"),function(b){b.onclick=function(){var t=b.getAttribute("data-t");
Array.prototype.forEach.call(document.querySelectorAll(".tabs button"),function(x){x.classList.toggle("on",x===b)});
["isla","lucha","mejora"].forEach(function(s){$(s).classList.toggle("hid",s!==t)});
if(t==="mejora")buildMejora();if(t==="lucha"&&!W)showBest()}});
hud();buildIsla();bub();showBest();setInterval(bub,4000);setInterval(wander,4500);setTimeout(wander,300);
})();
</script></body></html>`;

export function htmlMania({ nombre, est, firma }: { nombre: string; est: EstadoPets; firma: string }): string {
  const vivas = est.mascotas.filter((m) => !m.perdida).slice(0, 5);
  const pets = vivas.map((m, i) => {
    const etapa = etapaDe(m.crec).id;
    const base = { especie: m.especie, etapa, equipo: m.equipo || {}, x: 100, y: 178, k: 1 };
    return {
      id: m.id,
      n: esc(m.nombre),
      e: m.especie,
      r: m.rareza,
      lv: nivelDe(m),
      et: etapa,
      a: wrap(svgMascota({ ...base, uid: "i" + i })),
      b: wrap(svgMascota({ ...base, uid: "b" + i }))
    };
  });
  const en: Record<string, string> = {};
  const sp: Record<string, { n: string; em: string }> = {};
  for (const [id, e] of Object.entries(ESPECIES)) {
    en[id] = wrap(svgMascota({ especie: id, etapa: "adulto", uid: "e" + id, x: 100, y: 178, k: 1 }));
    sp[id] = { n: e.nombre, em: e.emoji };
  }
  const datos = JSON.stringify({ pets, en, sp }).replace(/</g, "\\u003c");
  return PAGE.replace("__FIRMA__", () => esc(firma)).replace("__DATA__", () => datos);
}


// ═══════════════ FUNCIONES PARA LOS COMANDOS ═══════════════
export const monto = money
export const textoEspera = waitText

export function tarjeta({ emoji, titulo, subtitulo, relato, lineas = [], tip }: { emoji: string; titulo: string; subtitulo?: string; relato?: string; lineas?: string[]; tip?: string | string[] }) {
  return card({ emoji, title: titulo, subtitle: subtitulo, story: relato, lines: lineas, tip })
}


export async function cargarMascotas(sender: string): Promise<{ cuenta: Account; est: EstadoPets; clima: Clima; ahora: number }> {
  const cuenta = await getAccount(sender)
  const est = normalizar(cuenta.mascotas)
  const clima = await obtenerClima()
  const ahora = Date.now()
  for (const m of est.mascotas) actualizarMascota(m, ahora, clima.precipitacionEn)
  return { cuenta, est, clima, ahora }
}

export function guardarMascotas(sender: string, cuenta: Account, est: EstadoPets) {
  cuenta.mascotas = est
  saveAccount(sender)
}

export function esDeNoche(ahora = Date.now()) {
  const hora = Number(new Intl.DateTimeFormat('en-US', { timeZone: CIUDAD.zona, hour: 'numeric', hour12: false }).format(ahora)) % 24
  return hora >= 18 || hora < 6
}

export function elegirMascota(est: EstadoPets, args: string[]): { error: string; m?: undefined; resto: string[] } | { m: Mascota; error?: undefined; resto: string[] } {
  const numero = parseInt(args.find(p => /^#?\d+$/.test(p))?.replace('#', '') as string, 10) || null
  const resto = args.filter(p => !/^#?\d+$/.test(p))
  if (!est.mascotas.length) return { error: 'Aún no tienes mascotas. Compra una incubadora y un huevo con *.pettienda*.', resto }
  const m = mascotaPorNumero(est, numero)
  if (!m) {
    return {
      error: numero
        ? `No tienes una mascota con el número *${numero}*. Usa *.mispets* para ver tu lista.`
        : 'Tienes varias mascotas. Indica el número, por ejemplo: *.petjugar 2*.',
      resto
    }
  }
  return { m, resto }
}

export const textoError = (e: unknown): string => (e instanceof Error ? e.stack || e.message : String(e))
