// La batería de los dispositivos conectados: la informa cada página (orador o asistente) al entrar y cada vez
// que cambia, y la ve solo el panel. La tablet del orador no está a la vista durante la reunión.
// Chrome, Edge y Samsung Internet la informan; Firefox y los iPhone y iPad no lo permiten.

const HORA = 3600000;
const POCA = 20;               // % desde el que se marca en rojo…
const POCO_TIEMPO = 60;        // …o si, al ritmo actual, le quedan menos de estos minutos
const MIN_MEDIDO = 5 * 60000;  // con menos tiempo medido no se calcula el ritmo
// huella → { nivel, cargando, bajadas: [{ nivel, momento }] }. bajadas: cada vez que bajó desde que está sin cargar.
// La primera lectura no cuenta: no se sabe cuánto hacía que marcaba ese número.
const baterias = new Map();

// Devuelve qué cambió: 'carga' (se enchufó, se desenchufó o es la primera vez), 'nivel', o '' si nada
export function anotarBateria(huella, { nivel, cargando }, momento = Date.now()) {
  if (!Number.isInteger(nivel) || nivel < 0 || nivel > 100 || typeof cargando !== 'boolean') return '';
  const antes = baterias.get(huella);
  if (antes && antes.nivel === nivel && antes.cargando === cargando) return '';
  const sigueBajando = antes && !cargando && !antes.cargando && nivel < antes.nivel;
  const bajadas = sigueBajando ? [...antes.bajadas, { nivel, momento }].slice(-100) : [];
  baterias.set(huella, { nivel, cargando, bajadas });
  return !antes || antes.cargando !== cargando ? 'carga' : 'nivel';
}

// Lo que ve el panel: nivel, si carga, cuánto baja por hora, cuántos minutos le quedan así y si hay que
// prestarle atención. porHora y minutos: null si todavía no se puede calcular. null: el dispositivo no la informa.
export function bateriaDe(huella) {
  const b = baterias.get(huella);
  if (!b) return null;
  const { nivel, cargando, bajadas } = b, ultima = bajadas.at(-1);
  const primera = ultima && bajadas.find(x => ultima.momento - x.momento <= HORA); // solo la última hora: el ritmo cambia
  let porHora = null, minutos = null;
  if (ultima && ultima.momento - primera.momento >= MIN_MEDIDO) {
    const ritmo = (primera.nivel - ultima.nivel) / ((ultima.momento - primera.momento) / HORA);
    porHora = Math.round(ritmo);
    minutos = Math.round(nivel / ritmo * 60);
  }
  return { nivel, cargando, porHora, minutos, poca: !cargando && (nivel <= POCA || (minutos !== null && minutos < POCO_TIEMPO)) };
}
