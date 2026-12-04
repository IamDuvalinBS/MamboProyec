import { card, waitText } from '../../core/style.js'
import { money, rand } from '../../core/utils.js'
import { addCoins, getAccount, useCooldown } from '../../core/database.js'
import { addXp } from '../../core/profile.js'
import type { Plugin, Sock } from '../../core/types.js'
import { avisoNivel } from './oficios.js'

// ═════════ Código compartido (c-calculos-banco) ═════════
// Banco de problemas del comando .calculo (501 problemas). Cada uno: [enunciado, respuesta entera].
// Las respuestas se calcularon por código y se cruzaron con sympy. Niveles: medio, difícil e imposible.
export type Nivel = 'medio' | 'dificil' | 'imposible'
export type Problema = readonly [texto: string, respuesta: string]

export const PROBLEMAS: Record<Nivel, readonly Problema[]> = {
  medio: [
    ["¿Cuánto es 53 × 38?", "2014"],
    ["¿Cuánto es 75 × 59?", "4425"],
    ["¿Cuánto es 41 × 42?", "1722"],
    ["¿Cuánto es 54 × 31?", "1674"],
    ["¿Cuánto es 77 × 43?", "3311"],
    ["¿Cuánto es 52 × 31?", "1612"],
    ["¿Cuánto es 77 × 46?", "3542"],
    ["¿Cuánto es 75 × 43?", "3225"],
    ["¿Cuánto es 45 × 36?", "1620"],
    ["¿Cuánto es 83 × 25?", "2075"],
    ["¿Cuánto es 91 × 26?", "2366"],
    ["¿Cuánto es 42 × 35?", "1470"],
    ["¿Cuál es el 45% de 200?", "90"],
    ["¿Cuál es el 45% de 1520?", "684"],
    ["¿Cuál es el 22% de 2400?", "528"],
    ["¿Cuál es el 32% de 1300?", "416"],
    ["¿Cuál es el 45% de 2460?", "1107"],
    ["¿Cuál es el 45% de 1180?", "531"],
    ["¿Cuál es el 72% de 1300?", "936"],
    ["¿Cuál es el 35% de 1520?", "532"],
    ["Calcula (13 + 26) × 12 − 98.", "370"],
    ["Calcula (27 + 41) × 11 − 70.", "678"],
    ["Calcula (37 + 42) × 10 − 24.", "766"],
    ["Calcula (43 + 49) × 8 − 98.", "638"],
    ["Calcula (16 + 37) × 4 − 69.", "143"],
    ["Calcula (33 + 31) × 4 − 33.", "223"],
    ["Calcula (31 + 24) × 7 − 10.", "375"],
    ["Calcula 29 × 23 − 22 × 26.", "95"],
    ["Calcula 34 × 20 − 21 × 11.", "449"],
    ["Calcula 26 × 32 − 28 × 15.", "412"],
    ["Calcula 24 × 35 − 30 × 29.", "-30"],
    ["Calcula 33 × 28 − 15 × 27.", "519"],
    ["¿Cuánto es √8100?", "90"],
    ["¿Cuánto es √7056?", "84"],
    ["¿Cuánto es √6889?", "83"],
    ["¿Cuánto es √5625?", "75"],
    ["¿Cuánto es √5329?", "73"],
    ["¿Cuánto es √5041?", "71"],
    ["¿Cuánto es √3025?", "55"],
    ["¿Cuánto es ∛13824?", "24"],
    ["¿Cuánto es ∛5832?", "18"],
    ["¿Cuánto es ∛1728?", "12"],
    ["¿Cuánto es ∛12167?", "23"],
    ["¿Cuánto es 5⁶?", "15625"],
    ["¿Cuánto es 4⁷?", "16384"],
    ["¿Cuánto es 14³?", "2744"],
    ["¿Cuánto es 8⁴?", "4096"],
    ["¿Cuánto es 13³?", "2197"],
    ["¿Cuánto es 2¹⁵?", "32768"],
    ["¿Cuánto es 12³?", "1728"],
    ["¿Cuánto es 25³?", "15625"],
    ["¿Cuánto es 7⁵?", "16807"],
    ["Si 12x − 24 = 3x + 39, ¿cuánto vale x?", "7"],
    ["Si 9x − 23 = 1x + 97, ¿cuánto vale x?", "15"],
    ["Si 12x − 27 = 1x − 38, ¿cuánto vale x?", "-1"],
    ["Si 9x − 25 = 1x − 89, ¿cuánto vale x?", "-8"],
    ["Si 5x − 4 = 2x − 13, ¿cuánto vale x?", "-3"],
    ["Si 8x − 28 = 4x − 60, ¿cuánto vale x?", "-8"],
    ["Si 8x − 23 = 2x − 35, ¿cuánto vale x?", "-2"],
    ["Si 7x − 12 = 3x + 20, ¿cuánto vale x?", "8"],
    ["¿Cuál es el mínimo común múltiplo de 8, 12 y 18?", "72"],
    ["¿Cuál es el mínimo común múltiplo de 5, 12 y 14?", "420"],
    ["¿Cuál es el mínimo común múltiplo de 8, 12 y 24?", "24"],
    ["¿Cuál es el mínimo común múltiplo de 5, 12 y 24?", "120"],
    ["¿Cuál es el mínimo común múltiplo de 9, 12 y 21?", "252"],
    ["¿Cuál es el máximo común divisor de 117 y 108?", "9"],
    ["¿Cuál es el máximo común divisor de 91 y 78?", "13"],
    ["¿Cuál es el máximo común divisor de 112 y 96?", "16"],
    ["¿Cuál es el máximo común divisor de 54 y 90?", "18"],
    ["¿Cuál es el máximo común divisor de 198 y 242?", "22"],
    ["¿Cuánto vale 1 + 2 + 3 + … + 145?", "10585"],
    ["¿Cuánto vale 1 + 2 + 3 + … + 115?", "6670"],
    ["¿Cuánto vale 1 + 2 + 3 + … + 150?", "11325"],
    ["¿Cuánto suman los primeros 79 números pares positivos?", "6320"],
    ["¿Cuánto suman los primeros 24 números pares positivos?", "600"],
    ["¿Cuánto suman los primeros 55 números impares positivos?", "3025"],
    ["¿Cuánto suman los primeros 71 números impares positivos?", "5041"],
    ["¿Cuántos divisores positivos tiene el número 60?", "12"],
    ["¿Cuántos divisores positivos tiene el número 84?", "12"],
    ["¿Cuántos divisores positivos tiene el número 90?", "12"],
    ["¿Cuántos divisores positivos tiene el número 96?", "12"],
    ["¿Cuántos divisores positivos tiene el número 120?", "16"],
    ["¿Cuántos divisores positivos tiene el número 180?", "18"],
    ["¿Cuántos divisores positivos tiene el número 210?", "16"],
    ["¿Cuántos divisores positivos tiene el número 240?", "20"],
    ["¿Cuántos divisores positivos tiene el número 360?", "24"],
    ["¿Cuánto es 7!?", "5040"],
    ["¿Cuánto es 8!?", "40320"],
    ["¿Cuánto es 6! + 5!?", "840"],
    ["¿Cuánto es 8! ÷ 6!?", "56"],
    ["¿Cuánto es 10! ÷ 8!?", "90"],
    ["¿Cuánto es 9! ÷ (7! × 2!)?", "36"],
    ["¿Cuál es el resto de dividir 7959 entre 18?", "3"],
    ["¿Cuál es el resto de dividir 2995 entre 8?", "3"],
    ["¿Cuál es el resto de dividir 7102 entre 9?", "1"],
    ["¿Cuál es el resto de dividir 3041 entre 15?", "11"],
    ["¿Cuál es el resto de dividir 8487 entre 9?", "0"],
    ["¿Cuál es el resto de dividir 1264 entre 14?", "4"],
    ["¿Cuál es el resto de dividir 7069 entre 10?", "9"],
    ["Convierte 10110110 (base 2) a base 10.", "182"],
    ["Convierte 10010101 (base 2) a base 10.", "149"],
    ["Convierte 10011001 (base 2) a base 10.", "153"],
    ["Convierte 101110 (base 2) a base 10.", "46"],
    ["Convierte 11001000 (base 2) a base 10.", "200"],
    ["Convierte 10000000 (base 2) a base 10.", "128"],
    ["Convierte 71 (base 16) a base 10.", "113"],
    ["Convierte 42 (base 16) a base 10.", "66"],
    ["Convierte 7A (base 16) a base 10.", "122"],
    ["Convierte 44 (base 16) a base 10.", "68"],
    ["Un triángulo rectángulo tiene catetos de 48 cm y 140 cm. ¿Cuánto mide su hipotenusa en cm?", "148"],
    ["Un triángulo rectángulo tiene catetos de 48 cm y 90 cm. ¿Cuánto mide su hipotenusa en cm?", "102"],
    ["Un triángulo rectángulo tiene catetos de 18 cm y 80 cm. ¿Cuánto mide su hipotenusa en cm?", "82"],
    ["Un triángulo rectángulo tiene catetos de 12 cm y 16 cm. ¿Cuánto mide su hipotenusa en cm?", "20"],
    ["¿Cuál es el área en cm² de un triángulo rectángulo con catetos de 26 cm y 39 cm?", "507"],
    ["¿Cuál es el área en cm² de un triángulo rectángulo con catetos de 23 cm y 38 cm?", "437"],
    ["¿Cuál es el área en cm² de un triángulo rectángulo con catetos de 20 cm y 30 cm?", "300"],
    ["¿Cuál es el área en cm² de un trapecio con bases de 14 cm y 30 cm y altura de 10 cm?", "220"],
    ["¿Cuál es el área en cm² de un trapecio con bases de 11 cm y 14 cm y altura de 18 cm?", "225"],
    ["¿Cuál es el área en cm² de un trapecio con bases de 22 cm y 15 cm y altura de 4 cm?", "74"],
    ["El promedio de 6 números es 24. Si 5 de ellos suman 132, ¿cuál es el número restante?", "12"],
    ["El promedio de 5 números es 55. Si 4 de ellos suman 202, ¿cuál es el número restante?", "73"],
    ["El promedio de 8 números es 36. Si 7 de ellos suman 218, ¿cuál es el número restante?", "70"],
    ["El promedio de 6 números es 31. Si 5 de ellos suman 136, ¿cuál es el número restante?", "50"],
    ["El promedio de 7 números es 39. Si 6 de ellos suman 260, ¿cuál es el número restante?", "13"],
    ["Ana tiene el triple de la edad de Luis. Dentro de 5 años, la suma de sus edades será 86. ¿Cuántos años tiene Ana hoy?", "57"],
    ["Ana tiene el triple de la edad de Luis. Dentro de 3 años, la suma de sus edades será 42. ¿Cuántos años tiene Ana hoy?", "27"],
    ["Ana tiene el triple de la edad de Luis. Dentro de 2 años, la suma de sus edades será 72. ¿Cuántos años tiene Ana hoy?", "51"],
    ["Ana tiene el triple de la edad de Luis. Dentro de 3 años, la suma de sus edades será 58. ¿Cuántos años tiene Ana hoy?", "39"],
    ["Ana tiene el triple de la edad de Luis. Dentro de 5 años, la suma de sus edades será 38. ¿Cuántos años tiene Ana hoy?", "21"],
    ["¿Cuántos segundos hay en 1 horas y 53 minutos?", "6780"],
    ["¿Cuántos segundos hay en 3 horas y 49 minutos?", "13740"],
    ["¿Cuántos segundos hay en 2 horas y 35 minutos?", "9300"],
    ["¿Qué número sigue en la secuencia 19, 27, 35, 43, 51, …?", "59"],
    ["¿Qué número sigue en la secuencia 13, 19, 25, 31, 37, …?", "43"],
    ["¿Qué número sigue en la secuencia 8, 12, 16, 20, 24, …?", "28"],
    ["¿Qué número sigue en la secuencia 15, 22, 29, 36, 43, …?", "50"],
    ["¿Qué número sigue en la secuencia 5, 10, 17, 26, 37, …?", "50"],
    ["¿Qué número sigue en la secuencia 4, 9, 16, 25, 36, …?", "49"],
    ["¿Qué número sigue en la secuencia 7, 12, 19, 28, 39, …?", "52"],
    ["¿Qué número sigue en la secuencia 1, 6, 13, 22, 33, …?", "46"],
    ["¿Qué número sigue en la secuencia 5, 10, 20, 40, …?", "80"],
    ["¿Qué número sigue en la secuencia 4, 12, 36, 108, …?", "324"],
    ["¿Qué número sigue en la secuencia 5, 20, 80, 320, …?", "1280"],
    ["Un auto viaja a 63 km/h durante 5 horas y luego a 44 km/h durante 1 horas. ¿Cuántos kilómetros recorre en total?", "359"],
    ["Un auto viaja a 42 km/h durante 6 horas y luego a 91 km/h durante 3 horas. ¿Cuántos kilómetros recorre en total?", "525"],
    ["Un auto viaja a 61 km/h durante 4 horas y luego a 45 km/h durante 4 horas. ¿Cuántos kilómetros recorre en total?", "424"],
    ["Un auto viaja a 109 km/h durante 2 horas y luego a 73 km/h durante 1 horas. ¿Cuántos kilómetros recorre en total?", "291"],
    ["¿Cuántos números primos hay entre 1 y 30?", "10"],
    ["¿Cuántos números primos hay entre 1 y 50?", "15"],
    ["¿Cuántos números primos hay entre 1 y 100?", "25"]
  ],
  dificil: [
    ["Si r₁ y r₂ son las raíces de x² − x − 20 = 0, ¿cuánto vale (r₁ − r₂)²?", "81"],
    ["Si r₁ y r₂ son las raíces de x² − 4x − 60 = 0, ¿cuánto vale r₁² + r₂²?", "136"],
    ["Si r₁ y r₂ son las raíces de x² − 13x + 12 = 0, ¿cuánto vale (r₁ − r₂)²?", "121"],
    ["Si r₁ y r₂ son las raíces de x² − 9x + 20 = 0, ¿cuánto vale (r₁ − r₂)²?", "1"],
    ["Si r₁ y r₂ son las raíces de x² − 3x − 28 = 0, ¿cuánto vale r₁² + r₂²?", "65"],
    ["Si r₁ y r₂ son las raíces de x² + x − 72 = 0, ¿cuánto vale r₁² + r₂²?", "145"],
    ["Si r₁ y r₂ son las raíces de x² − 3x − 18 = 0, ¿cuánto vale r₁³ + r₂³?", "189"],
    ["Si r₁ y r₂ son las raíces de x² + 4x − 5 = 0, ¿cuánto vale r₁³ + r₂³?", "-124"],
    ["Si r₁ y r₂ son las raíces de x² − 23x + 132 = 0, ¿cuánto vale r₁³ + r₂³?", "3059"],
    ["Si r₁ y r₂ son las raíces de x² + 12x + 32 = 0, ¿cuánto vale r₁³ + r₂³?", "-576"],
    ["Si r₁ y r₂ son las raíces de x² − 4x + 3 = 0, ¿cuánto vale r₁³ + r₂³?", "28"],
    ["Si r₁ y r₂ son las raíces de x² + 13x + 36 = 0, ¿cuánto vale r₁³ + r₂³?", "-793"],
    ["¿De cuántas formas se pueden elegir 6 personas de un grupo de 18?", "18564"],
    ["¿De cuántas formas se pueden elegir 4 personas de un grupo de 10?", "210"],
    ["¿De cuántas formas se pueden elegir 6 personas de un grupo de 10?", "210"],
    ["¿De cuántas formas se pueden elegir 7 personas de un grupo de 13?", "1716"],
    ["¿De cuántas formas se pueden elegir 3 personas de un grupo de 10?", "120"],
    ["¿De cuántas formas se pueden elegir 5 personas de un grupo de 11?", "462"],
    ["¿De cuántas formas se pueden elegir 5 personas de un grupo de 17?", "6188"],
    ["¿De cuántas formas se pueden elegir 7 personas de un grupo de 11?", "330"],
    ["¿De cuántas formas se pueden ordenar 4 personas elegidas entre 14 para una fila (importa el orden)?", "24024"],
    ["¿De cuántas formas se pueden ordenar 3 personas elegidas entre 12 para una fila (importa el orden)?", "1320"],
    ["¿De cuántas formas se pueden ordenar 4 personas elegidas entre 12 para una fila (importa el orden)?", "11880"],
    ["¿De cuántas formas se pueden ordenar 3 personas elegidas entre 8 para una fila (importa el orden)?", "336"],
    ["¿De cuántas formas se pueden ordenar 4 personas elegidas entre 9 para una fila (importa el orden)?", "3024"],
    ["¿Cuántas ordenaciones distintas se pueden hacer con todas las letras de la palabra ESTADISTICA?", "2494800"],
    ["¿Cuántas ordenaciones distintas se pueden hacer con todas las letras de la palabra MATEMATICAS?", "1663200"],
    ["¿Cuántas ordenaciones distintas se pueden hacer con todas las letras de la palabra ALGEBRA?", "2520"],
    ["¿Cuántas ordenaciones distintas se pueden hacer con todas las letras de la palabra PARALELOGRAMO?", "129729600"],
    ["¿Cuántas ordenaciones distintas se pueden hacer con todas las letras de la palabra MISSISSIPPI?", "34650"],
    ["¿Cuántas ordenaciones distintas se pueden hacer con todas las letras de la palabra BANANA?", "60"],
    ["¿Cuántas ordenaciones distintas se pueden hacer con todas las letras de la palabra ABRACADABRA?", "83160"],
    ["¿Cuántas ordenaciones distintas se pueden hacer con todas las letras de la palabra TRIANGULO?", "362880"],
    ["¿Cuál es el resto de dividir 10¹⁰⁴³ entre 17?", "14"],
    ["¿Cuál es el resto de dividir 12⁵⁰⁵ entre 13?", "12"],
    ["¿Cuál es el resto de dividir 4¹⁰⁰⁸ entre 23?", "8"],
    ["¿Cuál es el resto de dividir 8⁵⁹⁸ entre 13?", "12"],
    ["¿Cuál es el resto de dividir 9¹⁷⁰⁴ entre 13?", "1"],
    ["¿Cuál es el resto de dividir 12⁸⁹ entre 19?", "8"],
    ["¿Cuál es el resto de dividir 9⁶⁶⁹ entre 23?", "2"],
    ["¿Cuál es el resto de dividir 5¹⁴⁷¹ entre 7?", "5"],
    ["¿Cuál es el resto de dividir 9¹⁴⁸⁷ entre 19?", "5"],
    ["¿Cuál es el resto de dividir 10¹²⁸⁷ entre 11?", "10"],
    ["¿Cuál es la última cifra de 13¹⁰⁵⁰?", "9"],
    ["¿Cuál es la última cifra de 17¹⁴⁶?", "9"],
    ["¿Cuál es la última cifra de 7⁶⁵⁹?", "3"],
    ["¿Cuál es la última cifra de 2¹⁴³³?", "2"],
    ["¿Cuál es la última cifra de 8¹²⁵³?", "8"],
    ["Si f(x) = 4x³ + 3x² + 6x + 1, ¿cuánto vale f′(3)?", "132"],
    ["Si f(x) = 2x³ − 6x² + 2x − 5, ¿cuánto vale f′(3)?", "20"],
    ["Si f(x) = x³ − 5x² − 7x, ¿cuánto vale f′(3)?", "-10"],
    ["Si f(x) = x³ − 4x − 9, ¿cuánto vale f′(3)?", "23"],
    ["Si f(x) = 5x³ + x − 1, ¿cuánto vale f′(5)?", "376"],
    ["Si f(x) = 6x³ + 5x − 4, ¿cuánto vale f′(6)?", "653"],
    ["Si f(x) = 6x³ − 6x² + x − 6, ¿cuánto vale f′(2)?", "49"],
    ["Si f(x) = 2x³ + 2x² + 7x + 1, ¿cuánto vale f′(6)?", "247"],
    ["Si f(x) = x⁴ − 3x², ¿cuánto vale f′(1)?", "-2"],
    ["Si f(x) = x⁴ − 2x², ¿cuánto vale f′(2)?", "24"],
    ["Calcula la integral definida de 0 a 4 de (6x² − 4x + 1) dx.", "100"],
    ["Calcula la integral definida de 0 a 3 de (6x² − 4x + 7) dx.", "57"],
    ["Calcula la integral definida de 1 a 3 de (9x² + 2x + 1) dx.", "88"],
    ["Calcula la integral definida de 1 a 5 de (3x² − 2x) dx.", "100"],
    ["Calcula la integral definida de 0 a 3 de (9x² − 4x + 6) dx.", "81"],
    ["Calcula la integral definida de 0 a 3 de (3x² − 4x + 1) dx.", "12"],
    ["Calcula la integral definida de 2 a 4 de (9x² − 4x − 5) dx.", "134"],
    ["Calcula la integral definida de 2 a 6 de (9x² + 2x + 9) dx.", "692"],
    ["¿Cuánto vale el límite de (x² − 36) ÷ (x − 6) cuando x tiende a 6?", "12"],
    ["¿Cuánto vale el límite de (x³ − 64) ÷ (x − 4) cuando x tiende a 4?", "48"],
    ["¿Cuánto vale el límite de (x² − 9) ÷ (x − 3) cuando x tiende a 3?", "6"],
    ["¿Cuánto vale el límite de (x² − 225) ÷ (x − 15) cuando x tiende a 15?", "30"],
    ["¿Cuánto vale el límite de (8x² + 3x + 5) ÷ (4x² + 6) cuando x tiende a infinito?", "2"],
    ["¿Cuánto vale el límite de (x³ − 343) ÷ (x − 7) cuando x tiende a 7?", "147"],
    ["¿Cuánto vale el límite de (x³ − 729) ÷ (x − 9) cuando x tiende a 9?", "243"],
    ["¿Cuánto vale el límite de (x³ − 27) ÷ (x − 3) cuando x tiende a 3?", "27"],
    ["¿Cuánto vale log₅(78125)?", "7"],
    ["¿Cuánto vale log₂(64)?", "6"],
    ["¿Cuánto vale log₇(282475249)?", "10"],
    ["¿Cuánto vale log₃(243) + log₇(2401)?", "9"],
    ["¿Cuánto vale log₅(3125) + log₇(2401)?", "9"],
    ["¿Cuánto vale log₃(81)?", "4"],
    ["¿Cuánto vale log₇(2401)?", "4"],
    ["¿Cuánto vale log₆(362797056)?", "11"],
    ["¿Cuánto suman los primeros 7 términos de la progresión 7, 21, 63, …?", "7651"],
    ["¿Cuánto suman los primeros 7 términos de la progresión 4, 12, 36, …?", "4372"],
    ["¿Cuánto suman los primeros 9 términos de la progresión 5, 15, 45, …?", "49205"],
    ["¿Cuánto suman los primeros 7 términos de la progresión 5, 10, 20, …?", "635"],
    ["¿Cuánto suman los primeros 9 términos de la progresión 5, 10, 20, …?", "2555"],
    ["¿Cuánto suman los primeros 8 términos de la progresión 5, 10, 20, …?", "1275"],
    ["¿Cuánto suman los primeros 35 términos de la progresión 8, 15, 22, …?", "4445"],
    ["¿Cuánto suman los primeros 36 términos de la progresión 6, 14, 22, …?", "5256"],
    ["¿Cuánto suman los primeros 37 términos de la progresión 3, 9, 15, …?", "4107"],
    ["¿Cuánto suman los primeros 26 términos de la progresión 10, 17, 24, …?", "2535"],
    ["Resuelve el sistema −x − 4y = -31  y  2x − 6y = -36. ¿Cuánto vale x · y?", "21"],
    ["Resuelve el sistema x + 5y = -3  y  2x + 2y = 18. ¿Cuánto vale x + y?", "9"],
    ["Resuelve el sistema −3x − 3y = -51  y  6x − 5y = -30. ¿Cuánto vale x + y?", "17"],
    ["Resuelve el sistema 4x + 5y = -1  y  4x − 4y = 44. ¿Cuánto vale x · y?", "-30"],
    ["Resuelve el sistema x + 2y = -5  y  4x − 3y = 2. ¿Cuánto vale x · y?", "2"],
    ["Resuelve el sistema −x + 5y = 13  y  −6x − 6y = -30. ¿Cuánto vale x · y?", "6"],
    ["Resuelve el sistema 5x + 6y = -23  y  2x − 7y = -28. ¿Cuánto vale x · y?", "-14"],
    ["Resuelve el sistema 2x + 5y = 29  y  6x + 3y = 75. ¿Cuánto vale x · y?", "12"],
    ["¿Cuánto vale el determinante de la matriz 3×3 con filas −1 3 4  |  0 3 7  |  0 −1 1?", "-10"],
    ["¿Cuánto vale el determinante de la matriz 3×3 con filas 7 −1 −5  |  1 −5 −4  |  1 4 8?", "-201"],
    ["¿Cuánto vale el determinante de la matriz 3×3 con filas 8 −3 1  |  0 1 1  |  8 6 9?", "-8"],
    ["¿Cuánto vale el determinante de la matriz 3×3 con filas 4 1 0  |  1 −4 1  |  −1 −5 −3?", "70"],
    ["¿Cuánto vale el determinante de la matriz 3×3 con filas 9 7 −2  |  −1 3 9  |  −1 9 −1?", "-814"],
    ["¿Cuánto vale el determinante de la matriz 3×3 con filas −1 0 0  |  0 5 6  |  −1 2 7?", "-23"],
    ["¿Con cuántos ceros termina 50! (factorial de 50)?", "12"],
    ["¿Con cuántos ceros termina 75! (factorial de 75)?", "18"],
    ["¿Con cuántos ceros termina 100! (factorial de 100)?", "24"],
    ["¿Con cuántos ceros termina 125! (factorial de 125)?", "31"],
    ["¿Con cuántos ceros termina 150! (factorial de 150)?", "37"],
    ["¿Con cuántos ceros termina 200! (factorial de 200)?", "49"],
    ["¿Con cuántos ceros termina 250! (factorial de 250)?", "62"],
    ["¿Con cuántos ceros termina 300! (factorial de 300)?", "74"],
    ["¿Cuántas diagonales tiene un polígono convexo de 27 lados?", "324"],
    ["¿Cuántas diagonales tiene un polígono convexo de 28 lados?", "350"],
    ["¿Cuántas diagonales tiene un polígono convexo de 22 lados?", "209"],
    ["¿Cuántas diagonales tiene un polígono convexo de 24 lados?", "252"],
    ["¿Cuántos grados suman los ángulos interiores de un polígono convexo de 12 lados?", "1800"],
    ["¿Cuántos grados suman los ángulos interiores de un polígono convexo de 14 lados?", "2160"],
    ["En una reunión de 25 personas todos se saludan de mano exactamente una vez. ¿Cuántos saludos hubo?", "300"],
    ["En una reunión de 35 personas todos se saludan de mano exactamente una vez. ¿Cuántos saludos hubo?", "595"],
    ["Si F₁ = 1, F₂ = 1 y cada término es la suma de los dos anteriores, ¿cuánto vale F₂₇?", "196418"],
    ["Si F₁ = 1, F₂ = 1 y cada término es la suma de los dos anteriores, ¿cuánto vale F₂₀?", "6765"],
    ["Si F₁ = 1, F₂ = 1 y cada término es la suma de los dos anteriores, ¿cuánto vale F₂₁?", "10946"],
    ["Si F₁ = 1, F₂ = 1 y cada término es la suma de los dos anteriores, ¿cuánto vale F₂₃?", "28657"],
    ["Si F₁ = 1, F₂ = 1 y cada término es la suma de los dos anteriores, ¿cuánto vale F₂₆?", "121393"],
    ["¿Cuánto vale 1² + 2² + 3² + … + 40²?", "22140"],
    ["¿Cuánto vale 1² + 2² + 3² + … + 32²?", "11440"],
    ["¿Cuánto vale 1² + 2² + 3² + … + 31²?", "10416"],
    ["¿Cuánto vale 1³ + 2³ + 3³ + … + 23³?", "76176"],
    ["¿Cuánto vale 1³ + 2³ + 3³ + … + 11³?", "4356"],
    ["¿Cuánto vale la suma de (2k + 1) para k desde 1 hasta 56?", "3248"],
    ["¿Cuánto vale la suma de (2k + 1) para k desde 1 hasta 37?", "1443"],
    ["¿De cuántas formas se pueden repartir 10 caramelos idénticos entre 3 niños si algunos pueden quedarse sin ninguno?", "66"],
    ["¿De cuántas formas se pueden repartir 9 caramelos idénticos entre 4 niños si algunos pueden quedarse sin ninguno?", "220"],
    ["¿De cuántas formas se pueden repartir 8 caramelos idénticos entre 4 niños si algunos pueden quedarse sin ninguno?", "165"],
    ["¿De cuántas formas se pueden repartir 9 caramelos idénticos entre 3 niños si algunos pueden quedarse sin ninguno?", "55"],
    ["¿De cuántas formas se pueden repartir 11 caramelos idénticos entre 4 niños si algunos pueden quedarse sin ninguno?", "364"],
    ["Se lanzan tres dados distintos. ¿De cuántos resultados ordenados la suma es 9?", "25"],
    ["Se lanzan tres dados distintos. ¿De cuántos resultados ordenados la suma es 10?", "27"],
    ["Se lanzan tres dados distintos. ¿De cuántos resultados ordenados la suma es 11?", "27"],
    ["Se lanzan tres dados distintos. ¿De cuántos resultados ordenados la suma es 12?", "25"],
    ["Se lanzan tres dados distintos. ¿De cuántos resultados ordenados la suma es 13?", "21"],
    ["¿Cuál es el coeficiente de x³ en el desarrollo de (x + 2)¹⁰?", "15360"],
    ["¿Cuál es el coeficiente de x² en el desarrollo de (x + 3)¹²?", "3897234"],
    ["¿Cuál es el coeficiente de x⁵ en el desarrollo de (x + 2)¹²?", "101376"],
    ["¿Cuál es el coeficiente de x⁵ en el desarrollo de (x + 2)⁶?", "12"],
    ["¿Cuál es el coeficiente de x² en el desarrollo de (x + 2)⁷?", "672"],
    ["¿Cuál es el coeficiente de x⁵ en el desarrollo de (x + 4)⁶?", "24"],
    ["¿Cuánto suman todos los divisores positivos de 120?", "360"],
    ["¿Cuánto suman todos los divisores positivos de 180?", "546"],
    ["¿Cuánto suman todos los divisores positivos de 240?", "744"],
    ["¿Cuánto suman todos los divisores positivos de 360?", "1170"],
    ["¿Cuánto suman todos los divisores positivos de 420?", "1344"],
    ["¿Cuánto suman todos los divisores positivos de 504?", "1560"],
    ["¿Cuánto suman todos los divisores positivos de 600?", "1860"],
    ["¿Cuánto suman todos los divisores positivos de 720?", "2418"],
    ["Convierte 1000101111 (base 2) a base 10.", "559"],
    ["Convierte 1011000011 (base 2) a base 10.", "707"],
    ["Convierte 110101000 (base 2) a base 10.", "424"],
    ["Si x + 1/x = 3, ¿cuánto vale x² + 1/x²?", "7"],
    ["Si x + 1/x = 4, ¿cuánto vale x² + 1/x²?", "14"],
    ["Si x + 1/x = 5, ¿cuánto vale x² + 1/x²?", "23"],
    ["Si x + 1/x = 6, ¿cuánto vale x² + 1/x²?", "34"],
    ["Si x + 1/x = 7, ¿cuánto vale x² + 1/x²?", "47"],
    ["Si x + 1/x = 8, ¿cuánto vale x² + 1/x²?", "62"],
    ["Si x + 1/x = 9, ¿cuánto vale x² + 1/x²?", "79"],
    ["Si x + 1/x = 3, ¿cuánto vale x³ + 1/x³?", "18"],
    ["Si x + 1/x = 4, ¿cuánto vale x³ + 1/x³?", "52"],
    ["Si x + 1/x = 5, ¿cuánto vale x³ + 1/x³?", "110"],
    ["Si x + 1/x = 6, ¿cuánto vale x³ + 1/x³?", "198"]
  ],
  imposible: [
    ["¿Cuántos números primos hay menores o iguales que 200?", "46"],
    ["¿Cuántos números primos hay menores o iguales que 300?", "62"],
    ["¿Cuántos números primos hay menores o iguales que 400?", "78"],
    ["¿Cuántos números primos hay menores o iguales que 500?", "95"],
    ["¿Cuántos números primos hay menores o iguales que 600?", "109"],
    ["¿Cuántos números primos hay menores o iguales que 800?", "139"],
    ["¿Cuántos números primos hay menores o iguales que 1000?", "168"],
    ["¿Cuántos números primos hay menores o iguales que 1500?", "239"],
    ["¿Cuántos números primos hay menores o iguales que 2000?", "303"],
    ["¿Cuántos números primos hay menores o iguales que 3000?", "430"],
    ["¿Cuántos números primos hay menores o iguales que 5000?", "669"],
    ["¿Cuántos números primos hay menores o iguales que 10000?", "1229"],
    ["¿Qué número primo ocupa la posición 50 (el 1.º es el 2, el 2.º es el 3…)?", "229"],
    ["¿Qué número primo ocupa la posición 75 (el 1.º es el 2, el 2.º es el 3…)?", "379"],
    ["¿Qué número primo ocupa la posición 100 (el 1.º es el 2, el 2.º es el 3…)?", "541"],
    ["¿Qué número primo ocupa la posición 150 (el 1.º es el 2, el 2.º es el 3…)?", "863"],
    ["¿Qué número primo ocupa la posición 200 (el 1.º es el 2, el 2.º es el 3…)?", "1223"],
    ["¿Qué número primo ocupa la posición 250 (el 1.º es el 2, el 2.º es el 3…)?", "1583"],
    ["¿Qué número primo ocupa la posición 300 (el 1.º es el 2, el 2.º es el 3…)?", "1987"],
    ["¿Qué número primo ocupa la posición 500 (el 1.º es el 2, el 2.º es el 3…)?", "3571"],
    ["¿Qué número primo ocupa la posición 1000 (el 1.º es el 2, el 2.º es el 3…)?", "7919"],
    ["¿Qué número primo ocupa la posición 2000 (el 1.º es el 2, el 2.º es el 3…)?", "17389"],
    ["¿Cuántos enteros positivos menores o iguales que 2520 son coprimos con 2520?", "576"],
    ["¿Cuántos enteros positivos menores o iguales que 3600 son coprimos con 3600?", "960"],
    ["¿Cuántos enteros positivos menores o iguales que 5040 son coprimos con 5040?", "1152"],
    ["¿Cuántos enteros positivos menores o iguales que 6300 son coprimos con 6300?", "1440"],
    ["¿Cuántos enteros positivos menores o iguales que 7560 son coprimos con 7560?", "1728"],
    ["¿Cuántos enteros positivos menores o iguales que 10010 son coprimos con 10010?", "2880"],
    ["¿Cuántos enteros positivos menores o iguales que 30030 son coprimos con 30030?", "5760"],
    ["¿Cuántos enteros positivos menores o iguales que 4620 son coprimos con 4620?", "960"],
    ["¿Cuántos enteros positivos menores o iguales que 9240 son coprimos con 9240?", "1920"],
    ["¿Cuántos enteros positivos menores o iguales que 1001 son coprimos con 1001?", "720"],
    ["¿Cuántos enteros positivos menores o iguales que 2310 son coprimos con 2310?", "480"],
    ["¿Cuántos enteros positivos menores o iguales que 8820 son coprimos con 8820?", "2016"],
    ["¿Cuál es el resto de dividir 9¹⁸²⁵ entre 997?", "554"],
    ["¿Cuál es el resto de dividir 17⁷²⁷ entre 360?", "233"],
    ["¿Cuál es el resto de dividir 23¹⁸⁵⁶ entre 360?", "241"],
    ["¿Cuál es el resto de dividir 21¹⁴⁷⁸ entre 360?", "81"],
    ["¿Cuál es el resto de dividir 21⁹⁴⁴ entre 1000?", "281"],
    ["¿Cuál es el resto de dividir 3⁶⁷⁹ entre 100?", "67"],
    ["¿Cuál es el resto de dividir 7¹⁴⁷⁶ entre 360?", "1"],
    ["¿Cuál es el resto de dividir 17¹²⁰⁹ entre 1001?", "90"],
    ["¿Cuál es el resto de dividir 23¹⁶⁰⁵ entre 997?", "796"],
    ["¿Cuál es la suma de las cifras de 2¹⁰⁰?", "115"],
    ["¿Cuál es la suma de las cifras de 2¹⁵⁰?", "235"],
    ["¿Cuál es la suma de las cifras de 2²⁰⁰?", "256"],
    ["¿Cuál es la suma de las cifras de 2²⁵⁰?", "286"],
    ["¿Cuál es la suma de las cifras de 2³⁰⁰?", "424"],
    ["¿Cuál es la suma de las cifras de 2⁴⁰⁰?", "547"],
    ["¿Cuál es la suma de las cifras de 2⁵⁰⁰?", "679"],
    ["¿Cuál es la suma de las cifras de 2¹⁰⁰⁰?", "1366"],
    ["¿Cuál es la suma de las cifras de 30!?", "117"],
    ["¿Cuál es la suma de las cifras de 40!?", "189"],
    ["¿Cuál es la suma de las cifras de 50!?", "216"],
    ["¿Cuál es la suma de las cifras de 60!?", "288"],
    ["¿Cuál es la suma de las cifras de 75!?", "432"],
    ["¿Cuál es la suma de las cifras de 100!?", "648"],
    ["¿Cuál es la suma de las cifras de 3¹⁰⁰?", "153"],
    ["¿Cuál es la suma de las cifras de 3²⁰⁰?", "468"],
    ["¿Cuánto suman todos los múltiplos de 3 o de 5 menores que 1000?", "233168"],
    ["¿Cuánto suman todos los múltiplos de 3 o de 5 menores que 2000?", "931668"],
    ["¿Cuánto suman todos los múltiplos de 3 o de 5 menores que 5000?", "5829168"],
    ["¿Cuánto suman todos los múltiplos de 3 o de 5 menores que 10000?", "23331668"],
    ["¿Cuánto suman todos los múltiplos de 3 o de 5 menores que 100000?", "2333316668"],
    ["¿Cuánto suman todos los números primos menores que 100?", "1060"],
    ["¿Cuánto suman todos los números primos menores que 500?", "21536"],
    ["¿Cuánto suman todos los números primos menores que 1000?", "76127"],
    ["¿Cuánto suman todos los números primos menores que 2000?", "277050"],
    ["¿Cuánto suman todos los números primos menores que 5000?", "1548136"],
    ["¿Cuánto suman todos los números primos menores que 10000?", "5736396"],
    ["¿Cuánto suman todos los números primos menores que 100000?", "454396537"],
    ["¿Cuál es el mayor factor primo de 13195?", "29"],
    ["¿Cuál es el mayor factor primo de 600851475143?", "6857"],
    ["¿Cuál es el mayor factor primo de 8051?", "97"],
    ["¿Cuál es el mayor factor primo de 1234567891011?", "630803"],
    ["¿Cuál es el mayor factor primo de 99999999977?", "99999999977"],
    ["¿Cuál es el mayor factor primo de 7777777777?", "9091"],
    ["¿Cuál es el mayor factor primo de 123456789012?", "10288065751"],
    ["En una cuadrícula de 8 × 8 cuadros, ¿cuántos caminos hay de la esquina superior izquierda a la inferior derecha moviéndose solo a la derecha y hacia abajo por las líneas?", "12870"],
    ["En una cuadrícula de 10 × 10 cuadros, ¿cuántos caminos hay de la esquina superior izquierda a la inferior derecha moviéndose solo a la derecha y hacia abajo por las líneas?", "184756"],
    ["En una cuadrícula de 12 × 12 cuadros, ¿cuántos caminos hay de la esquina superior izquierda a la inferior derecha moviéndose solo a la derecha y hacia abajo por las líneas?", "2704156"],
    ["En una cuadrícula de 14 × 14 cuadros, ¿cuántos caminos hay de la esquina superior izquierda a la inferior derecha moviéndose solo a la derecha y hacia abajo por las líneas?", "40116600"],
    ["En una cuadrícula de 16 × 16 cuadros, ¿cuántos caminos hay de la esquina superior izquierda a la inferior derecha moviéndose solo a la derecha y hacia abajo por las líneas?", "601080390"],
    ["En una cuadrícula de 18 × 18 cuadros, ¿cuántos caminos hay de la esquina superior izquierda a la inferior derecha moviéndose solo a la derecha y hacia abajo por las líneas?", "9075135300"],
    ["En una cuadrícula de 20 × 20 cuadros, ¿cuántos caminos hay de la esquina superior izquierda a la inferior derecha moviéndose solo a la derecha y hacia abajo por las líneas?", "137846528820"],
    ["Si la sucesión de Fibonacci empieza 1, 2, 3, 5, 8, …, ¿cuánto suman sus términos pares menores que 100?", "44"],
    ["Si la sucesión de Fibonacci empieza 1, 2, 3, 5, 8, …, ¿cuánto suman sus términos pares menores que 4000000?", "4613732"],
    ["Si la sucesión de Fibonacci empieza 1, 2, 3, 5, 8, …, ¿cuánto suman sus términos pares menores que 1000000?", "1089154"],
    ["Si la sucesión de Fibonacci empieza 1, 2, 3, 5, 8, …, ¿cuánto suman sus términos pares menores que 1000000000?", "350704366"],
    ["¿Cuánto es (1 + 2 + … + 50)² − (1² + 2² + … + 50²)?", "1582700"],
    ["¿Cuánto es (1 + 2 + … + 100)² − (1² + 2² + … + 100²)?", "25164150"],
    ["¿Cuánto es (1 + 2 + … + 200)² − (1² + 2² + … + 200²)?", "401323300"],
    ["¿Cuántas cifras tiene 2¹⁰⁰?", "31"],
    ["¿Cuántas cifras tiene 2⁵⁰⁰?", "151"],
    ["¿Cuántas cifras tiene 2¹⁰⁰⁰?", "302"],
    ["¿Cuántas cifras tiene 2²⁰²⁶?", "610"],
    ["¿Cuántas cifras tiene 2⁵⁰⁰⁰?", "1506"],
    ["¿Cuántas cifras tiene 50!?", "65"],
    ["¿Cuántas cifras tiene 100!?", "158"],
    ["¿Cuántas cifras tiene 200!?", "375"],
    ["¿Cuántas cifras tiene 500!?", "1135"],
    ["¿Cuántas cifras tiene 1000!?", "2568"],
    ["¿Con cuántos ceros termina 1000!?", "249"],
    ["¿Con cuántos ceros termina 2026!?", "505"],
    ["¿Con cuántos ceros termina 3000!?", "748"],
    ["¿Con cuántos ceros termina 10000!?", "2499"],
    ["¿Con cuántos ceros termina 12345!?", "3082"],
    ["¿Cuántos enteros de 1 a 1000 son divisibles por 3, por 5 o por 7?", "543"],
    ["¿Cuántos enteros de 1 a 2026 son divisibles por 3, por 5 o por 7?", "1100"],
    ["¿Cuántos enteros de 1 a 5000 son divisibles por 3, por 5 o por 7?", "2714"],
    ["¿Cuántos enteros de 1 a 10000 son divisibles por 3, por 5 o por 7?", "5429"],
    ["¿Cuántos enteros de 1 a 100000 son divisibles por 3, por 5 o por 7?", "54286"],
    ["¿Cuántos enteros de 1 a 1000 no son divisibles por 2, por 3 ni por 5?", "266"],
    ["¿Cuántos enteros de 1 a 2026 no son divisibles por 2, por 3 ni por 5?", "540"],
    ["¿Cuántos enteros de 1 a 10000 no son divisibles por 2, por 3 ni por 5?", "2666"],
    ["¿Cuántos pares ordenados (a, b) con 1 ≤ a, b ≤ 30 cumplen que mcd(a, b) = 1?", "555"],
    ["¿Cuántos pares ordenados (a, b) con 1 ≤ a, b ≤ 50 cumplen que mcd(a, b) = 1?", "1547"],
    ["¿Cuántos pares ordenados (a, b) con 1 ≤ a, b ≤ 100 cumplen que mcd(a, b) = 1?", "6087"],
    ["6 personas dejan su sombrero y cada una toma uno al azar. ¿De cuántas formas ninguna recupera el suyo?", "265"],
    ["7 personas dejan su sombrero y cada una toma uno al azar. ¿De cuántas formas ninguna recupera el suyo?", "1854"],
    ["8 personas dejan su sombrero y cada una toma uno al azar. ¿De cuántas formas ninguna recupera el suyo?", "14833"],
    ["9 personas dejan su sombrero y cada una toma uno al azar. ¿De cuántas formas ninguna recupera el suyo?", "133496"],
    ["10 personas dejan su sombrero y cada una toma uno al azar. ¿De cuántas formas ninguna recupera el suyo?", "1334961"],
    ["¿De cuántas formas se pueden colocar 8 pares de paréntesis de modo que queden bien balanceados?", "1430"],
    ["¿De cuántas formas se pueden colocar 10 pares de paréntesis de modo que queden bien balanceados?", "16796"],
    ["¿De cuántas formas se pueden colocar 12 pares de paréntesis de modo que queden bien balanceados?", "208012"],
    ["¿De cuántas formas se pueden colocar 14 pares de paréntesis de modo que queden bien balanceados?", "2674440"],
    ["¿De cuántas formas se puede escribir 15 como suma de enteros positivos si el orden no importa?", "176"],
    ["¿De cuántas formas se puede escribir 20 como suma de enteros positivos si el orden no importa?", "627"],
    ["¿De cuántas formas se puede escribir 25 como suma de enteros positivos si el orden no importa?", "1958"],
    ["¿De cuántas formas se puede escribir 30 como suma de enteros positivos si el orden no importa?", "5604"],
    ["¿De cuántas formas se puede escribir 40 como suma de enteros positivos si el orden no importa?", "37338"],
    ["¿De cuántas formas se pueden colocar 6 reinas en un tablero de 6 × 6 sin que se ataquen entre sí?", "4"],
    ["¿De cuántas formas se pueden colocar 7 reinas en un tablero de 7 × 7 sin que se ataquen entre sí?", "40"],
    ["¿De cuántas formas se pueden colocar 8 reinas en un tablero de 8 × 8 sin que se ataquen entre sí?", "92"],
    ["¿De cuántas formas se pueden colocar 9 reinas en un tablero de 9 × 9 sin que se ataquen entre sí?", "352"],
    ["¿De cuántas formas se pueden colocar 8 torres en un tablero de ajedrez sin que se ataquen entre sí?", "40320"],
    ["Con la regla de Collatz (si es par ÷ 2, si es impar × 3 + 1), ¿cuántos pasos necesita 27 para llegar a 1?", "111"],
    ["Con la regla de Collatz (si es par ÷ 2, si es impar × 3 + 1), ¿cuántos pasos necesita 97 para llegar a 1?", "118"],
    ["Con la regla de Collatz (si es par ÷ 2, si es impar × 3 + 1), ¿cuántos pasos necesita 871 para llegar a 1?", "178"],
    ["Con la regla de Collatz (si es par ÷ 2, si es impar × 3 + 1), ¿cuántos pasos necesita 6171 para llegar a 1?", "261"],
    ["Con la regla de Collatz (si es par ÷ 2, si es impar × 3 + 1), ¿cuántos pasos necesita 12345 para llegar a 1?", "50"],
    ["Con la regla de Collatz (si es par ÷ 2, si es impar × 3 + 1), ¿cuántos pasos necesita 54321 para llegar a 1?", "39"],
    ["Con la regla de Collatz (si es par ÷ 2, si es impar × 3 + 1), ¿cuántos pasos necesita 77031 para llegar a 1?", "350"],
    ["¿Qué número menor que 1000 necesita más pasos para llegar a 1 con la regla de Collatz?", "871"],
    ["¿Qué número menor que 10000 necesita más pasos para llegar a 1 con la regla de Collatz?", "6171"],
    ["¿Qué número menor que 100000 necesita más pasos para llegar a 1 con la regla de Collatz?", "77031"],
    ["Si x + 1/x = 3, ¿cuánto vale x⁵ + 1/x⁵?", "123"],
    ["Si x + 1/x = 3, ¿cuánto vale x⁷ + 1/x⁷?", "843"],
    ["Si x + 1/x = 3, ¿cuánto vale x⁹ + 1/x⁹?", "5778"],
    ["Si x + 1/x = 4, ¿cuánto vale x⁵ + 1/x⁵?", "724"],
    ["Si x + 1/x = 4, ¿cuánto vale x⁷ + 1/x⁷?", "10084"],
    ["Si x + 1/x = 4, ¿cuánto vale x⁹ + 1/x⁹?", "140452"],
    ["Si x + 1/x = 5, ¿cuánto vale x⁵ + 1/x⁵?", "2525"],
    ["Si x + 1/x = 5, ¿cuánto vale x⁷ + 1/x⁷?", "57965"],
    ["Si x + 1/x = 5, ¿cuánto vale x⁹ + 1/x⁹?", "1330670"],
    ["¿Cuánto vale 1·1! + 2·2! + 3·3! + … + 12·12!?", "6227020799"],
    ["¿Cuánto vale 1·1! + 2·2! + 3·3! + … + 13·13!?", "87178291199"],
    ["¿Cuánto vale 1·1! + 2·2! + 3·3! + … + 14·14!?", "1307674367999"],
    ["¿Cuánto vale 1·1! + 2·2! + 3·3! + … + 15·15!?", "20922789887999"],
    ["¿Cuál es el resto de dividir 1²⁰²⁰ + 2²⁰²⁰ + … + 10²⁰²⁰ entre 11?", "10"],
    ["¿Cuál es el resto de dividir 1²⁰²⁴ + 2²⁰²⁴ + … + 12²⁰²⁴ entre 13?", "0"],
    ["¿Cuál es el resto de dividir 1²⁰²⁶ + 2²⁰²⁶ + … + 6²⁰²⁶ entre 7?", "0"],
    ["¿Cuál es el resto de dividir 1⁶⁴ + 2⁶⁴ + … + 16⁶⁴ entre 17?", "16"],
    ["¿Cuál es el resto de dividir 1²⁰²⁶ + 2²⁰²⁶ + … + 10²⁰²⁶ entre 11?", "0"],
    ["¿Cuál es el resto de dividir 1¹⁰⁰ + 2¹⁰⁰ + … + 12¹⁰⁰ entre 13?", "0"],
    ["¿Cuál es el resto de dividir 1! + 2! + 3! + … + 100! entre 100?", "13"],
    ["¿Cuál es el resto de dividir 1! + 2! + 3! + … + 50! entre 100?", "13"],
    ["¿Cuál es el resto de dividir 1! + 2! + 3! + … + 30! entre 100?", "13"],
    ["¿Cuál es el menor número positivo divisible entre todos los enteros del 1 al 20?", "232792560"],
    ["¿Cuál es el menor número positivo divisible entre todos los enteros del 1 al 30?", "2329089562800"],
    ["¿Cuál es el menor número positivo divisible entre todos los enteros del 1 al 40?", "5342931457063200"],
    ["¿Cuál es el menor número positivo divisible entre todos los enteros del 1 al 50?", "3099044504245996706400"],
    ["El número triangular es la suma 1 + 2 + … + k. ¿Cuál es el primer número triangular con más de 100 divisores?", "73920"],
    ["El número triangular es la suma 1 + 2 + … + k. ¿Cuál es el primer número triangular con más de 200 divisores?", "2031120"],
    ["El número triangular es la suma 1 + 2 + … + k. ¿Cuál es el primer número triangular con más de 500 divisores?", "76576500"],
    ["Existe un único trío de enteros positivos a < b < c con a² + b² = c² y a + b + c = 1000. ¿Cuánto vale a × b × c?", "31875000"],
    ["Dos números distintos son amigables si la suma de los divisores propios de cada uno es el otro. ¿Cuánto suman todos los números amigables menores que 10000?", "31626"],
    ["En la sucesión de Fibonacci (1, 1, 2, 3, 5…), ¿en qué posición aparece por primera vez un término con 100 cifras?", "476"]
  ]
}

// ───────────── Ajustes ─────────────
const ESPERA_MS = 17 * 60_000 // cooldown de quien inicia el reto
const MAX_INTENTOS = 3 // intentos por persona en cada reto
const NIVELES: Record<Nivel, { emoji: string; etiqueta: string; segundos: number; premio: [number, number]; xp: [number, number]; peso: number }> = {
  medio: { emoji: '🧮', etiqueta: 'MEDIO', segundos: 20, premio: [5000, 9000], xp: [15, 25], peso: 45 },
  dificil: { emoji: '🔥', etiqueta: 'DIFÍCIL', segundos: 30, premio: [10000, 16000], xp: [30, 45], peso: 35 },
  imposible: { emoji: '💀', etiqueta: 'IMPOSIBLE', segundos: 30, premio: [20000, 32000], xp: [60, 90], peso: 20 }
}

interface Reto {
  respuesta: string
  premio: number
  xp: number
  expira: number
  intentos: Map<string, number>
  timer: NodeJS.Timeout
}

// Un reto activo por chat; cualquiera del chat puede ganarlo con ".calculo <resultado>".
const retos = new Map<string, Reto>()
// Quien inicia también puede responder escribiendo solo el número (hasta que expire el reto).
const esperas = new Map<string, number>()
const recientes: string[] = []

const retoActivo = (from: string) => {
  const r = retos.get(from)
  return r && Date.now() < r.expira ? r : undefined
}

function elegirProblema() {
  let tiro = Math.random() * Object.values(NIVELES).reduce((a, n) => a + n.peso, 0)
  let nivel: Nivel = 'medio'
  for (const [clave, n] of Object.entries(NIVELES) as [Nivel, (typeof NIVELES)[Nivel]][]) {
    if ((tiro -= n.peso) < 0) { nivel = clave; break }
  }
  const lista = PROBLEMAS[nivel]
  let problema = lista[rand(0, lista.length - 1)]
  for (let i = 0; i < 10 && recientes.includes(problema[0]); i++) problema = lista[rand(0, lista.length - 1)]
  recientes.push(problema[0])
  if (recientes.length > 80) recientes.shift()
  return { nivel, texto: problema[0], respuesta: problema[1] }
}

// Convierte lo que escribe la persona a un entero en texto ("1.234", "1,234", "−57", "57.0"…). null si no es un número.
function leerNumero(texto: string): string | null {
  let t = texto.trim().replace(/\s+/g, '').replace(/[−–—]/g, '-')
  if (!/^[-+]?[\d.,]+$/.test(t)) return null
  if (/^[-+]?\d{1,3}([.,]\d{3})+$/.test(t)) t = t.replace(/[.,]/g, '')
  else t = t.replace(',', '.')
  if (!/^[-+]?\d+(\.\d+)?$/.test(t)) return null
  t = t.replace(/^\+/, '').replace(/\.0+$/, '')
  return t.replace(/^(-?)0+(?=\d)/, '$1')
}

type Respuesta = 'nada' | 'invalida' | 'correcta' | 'incorrecta' | 'agotado'

async function responder(from: string, sender: string, texto: string, reply: (t: string) => Promise<unknown>): Promise<Respuesta> {
  const reto = retoActivo(from)
  if (!reto) return 'nada'
  const valor = leerNumero(texto)
  if (valor === null) return 'invalida'

  const usados = reto.intentos.get(sender) || 0
  if (usados >= MAX_INTENTOS) {
    await reply(card({ emoji: '🚫', title: 'SIN INTENTOS', story: `Ya usaste tus ${MAX_INTENTOS} intentos en este reto. Deja que otros lo intenten.` }))
    return 'agotado'
  }

  if (valor === reto.respuesta) {
    clearTimeout(reto.timer)
    retos.delete(from)
    await addCoins(sender, reto.premio)
    const { leveledUp, newLevel } = await addXp(sender, reto.xp)
    await reply(card({
      emoji: '✅',
      title: '¡CÁLCULO CORRECTO!',
      story: '¡Has resuelto el problema con éxito!',
      lines: [`🪙 *Recompensa* ›› +${money(reto.premio)}`, `✨ *Experiencia* ›› +${reto.xp} XP`, `🧠 *Respuesta* ›› ${reto.respuesta}`]
    }))
    if (leveledUp) await reply(avisoNivel(newLevel))
    return 'correcta'
  }

  reto.intentos.set(sender, usados + 1)
  const quedan = MAX_INTENTOS - usados - 1
  await reply(card({
    emoji: '❌',
    title: 'RESULTADO INCORRECTO',
    story: quedan > 0 ? `Ese no es el resultado. Te quedan ${quedan} intento${quedan === 1 ? '' : 's'}.` : 'Ese no es el resultado y ya no te quedan intentos.'
  }))
  return 'incorrecta'
}

export default {
  name: 'calculo',
  aliases: ['cálculo'],
  description: 'Reto de matemáticas: el primero en acertar gana',
  usage: '[resultado]',

  // Respuesta escrita sin comando de quien inició el reto
  async before({ cmd, from, sender, body, reply }) {
    const clave = `${from}:${sender}`
    const vence = esperas.get(clave)
    if (cmd || !vence) return
    if (Date.now() > vence) return void esperas.delete(clave)
    const r = await responder(from, sender, body, reply)
    if (r === 'correcta' || r === 'incorrecta' || r === 'agotado') {
      esperas.delete(clave)
      return true
    }
  },

  async run({ sock, from, sender, reply, text: arg }) {
    // ── Responder ──
    if (arg) {
      if (!retoActivo(from)) {
        return reply(card({ emoji: '🧮', title: 'SIN RETO ACTIVO', story: 'No hay ningún reto en este chat. Escribe *.calculo* para iniciar uno.' }))
      }
      if ((await responder(from, sender, arg, reply)) === 'invalida') return reply('🧮 Responde solo con un número. Ejemplo: *.calculo 57*')
      return
    }

    // ── Iniciar ──
    const activo = retoActivo(from)
    if (activo) {
      const seg = Math.max(1, Math.ceil((activo.expira - Date.now()) / 1000))
      return reply(card({ emoji: '⏱️', title: 'RETO EN CURSO', story: `Ya hay un problema activo en este chat. Quedan *${seg} s*. Responde con *.calculo <resultado>*.` }))
    }

    const restante = useCooldown(sender, await getAccount(sender), 'calculo', ESPERA_MS)
    if (restante > 0) return reply(waitText(restante))

    const { nivel, texto, respuesta } = elegirProblema()
    const N = NIVELES[nivel]
    const premio = rand(...N.premio)
    const reto: Reto = {
      respuesta, premio, xp: rand(...N.xp),
      expira: Date.now() + N.segundos * 1000,
      intentos: new Map(),
      timer: setTimeout(() => agotado(sock, from, reto), N.segundos * 1000 + 300)
    }
    retos.set(from, reto)
    esperas.set(`${from}:${sender}`, Date.now() + N.segundos * 1000 + 1000)

    await reply(card({
      emoji: N.emoji,
      title: `RETO MATEMÁTICO // ${N.etiqueta}`,
      subtitle: 'Resuelve el siguiente problema:',
      story: texto,
      lines: [`🪙 *Premio* ›› ${money(premio)}`, `⏱️ *Tiempo* ›› ${N.segundos} segundos`],
      tip: ['Responde con *.calculo <resultado>*. El primero en acertar gana.', `Tienes ${MAX_INTENTOS} intentos.`]
    }))
  }
} satisfies Plugin

async function agotado(sock: Sock, from: string, reto: Reto) {
  if (retos.get(from) !== reto) return
  retos.delete(from)
  try {
    await sock.sendMessage(from, { text: card({ emoji: '⏰', title: '¡TIEMPO AGOTADO!', story: `Nadie resolvió el problema a tiempo. La respuesta correcta era *${reto.respuesta}*.` }) })
  } catch {}
}
