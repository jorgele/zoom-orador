// Lo que se ve en la pantalla del orador además de los participantes: cronómetro, mensaje, tamaños,
// hora actual y si se ve solo el cronómetro. Es igual para todas las pantallas.
import { registro } from './programa.js';
import { leerConfig, guardarConfig, buscarCuenta } from './cuentas.js';

const MAX_MENSAJE = 128;
export const pantalla = {
  mensaje: null,      // { id, texto }
  escala: 1,          // tamaño de letra de la lista (0.5 a 3)
  escalaCrono: 1,     // tamaño del cronómetro (0.5 a 3)
  horaActual: false,  // mostrar la hora actual debajo del cronómetro
  // Dónde va el cronómetro: 'arriba' o 'abajo' de los participantes, o 'auto' (al costado en una pantalla
  // ancha, abajo en una vertical)
  posCrono: 'auto',
  // Solo cronómetro: se ven el cronómetro y los mensajes, sin los participantes. No toca la conexión con
  // Zoom (la lista vuelve en el acto) y sirve igual sin ninguna reunión. Es del momento, como el mensaje:
  // no se guarda en los ajustes; al abrir el programa se ven los participantes.
  soloCrono: false,
  // Video en vivo de la reunión (ver video.js): quien habla y la pantalla compartida. Se guarda, igual para todas las cuentas
  video: { persona: false, pantalla: false },
};

export function escribirMensaje(texto) {
  const t = String(texto || '').trim().slice(0, MAX_MENSAJE);
  pantalla.mensaje = t ? { id: Date.now(), texto: t } : null;
}
// Tamaño de letra (lista) o del cronómetro: lo cambian puente, asistentes y orador
export function cambiarEscala({ que, accion }) {
  const cual = que === 'crono' ? 'escalaCrono' : 'escala', actual = pantalla[cual];
  const nueva = accion === 'mas' ? actual + 0.1 : accion === 'menos' ? actual - 0.1 : accion === 'normal' ? 1 : actual;
  pantalla[cual] = Math.min(3, Math.max(0.5, Math.round(nueva * 10) / 10));
  guardarAjustes();
}
export function mostrarHoraActual(si) {
  pantalla.horaActual = si;
  guardarAjustes();
}
const POSICIONES = ['auto', 'arriba', 'abajo'];
const posicion = v => (POSICIONES.includes(v) ? v : 'auto');
export function ubicarCrono(donde) {
  if (!POSICIONES.includes(donde)) return false;
  pantalla.posCrono = donde;
  guardarAjustes();
  return true;
}
export function elegirVideo(que, si) {
  if (!Object.hasOwn(pantalla.video, que)) return false;
  pantalla.video = { ...pantalla.video, [que]: si };
  registro(`Video para el orador: ${Object.keys(pantalla.video).filter(q => pantalla.video[q]).join(' y ') || 'ninguno'}`);
  guardarConfig({ ...leerConfig(), video: pantalla.video });
  return true;
}
export function verSoloCrono(si) {
  pantalla.soloCrono = si;
  registro(si ? 'Pantalla del orador: solo cronómetro' : 'Pantalla del orador: participantes y cronómetro');
  if (si && !perfil) cambiarPerfil('crono'); // sin cuentas: los ajustes también se guardan
}

// ---- Cronómetro ----
// Modos:
//  - 'asc'  : cuenta hacia adelante.
//  - 'reg'  : cuenta regresiva desde `duracion`.
//  - 'hora' : cuenta regresiva hasta una hora del día (`hora` = "HH:MM").
// En los modos regresivos, al pasar de 0 sigue contando el tiempo excedido.
// objetivo: tiempo asignado opcional del modo Cronómetro (0 = sin objetivo); al pasarlo se ve como tiempo excedido
const MODOS = ['asc', 'reg', 'hora'];
export const crono = { modo: 'asc', duracion: 10 * 60000, hora: '', objetivo: 0, corriendo: false, desde: 0, acumulado: 0 }; // ms

const esHora = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '');
// Tiempo asignado en segundos (0 a 24 h); cualquier otra cosa = sin objetivo
const segundosObjetivo = v => { const n = Math.round(Number(v)); return n > 0 && n <= 24 * 3600 ? n : 0; };
const transcurrido = () => crono.acumulado + (crono.corriendo ? Date.now() - crono.desde : 0);
function ponerModo(modo, minutos) {
  if (MODOS.includes(modo)) crono.modo = modo;
  const min = Number(minutos);
  if (min > 0 && min <= 24 * 60) crono.duracion = Math.round(min * 60000);
}
// Próxima vez que el reloj de esta PC marque "HH:MM" (hoy; mañana si ya pasó hace más de 1 hora)
function proximaHora(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const f = new Date(); f.setHours(h, m, 0, 0);
  if (f.getTime() < Date.now() - 3600000) f.setDate(f.getDate() + 1);
  return f.getTime();
}

// Órdenes del cronómetro. Devuelve false si no hay nada para mostrar.
export function ordenarCrono(m) {
  switch (m.accion) {
    case 'configurar': // cambiar de modo o de valor lo deja detenido y en cero
      ponerModo(m.modo, m.minutos);
      if (esHora(m.hora)) crono.hora = m.hora;
      Object.assign(crono, { corriendo: false, acumulado: 0 });
      guardarAjustes();
      break;
    case 'iniciar':
      if (crono.corriendo) break;
      if (crono.modo === 'hora') { // la cuenta siempre termina a esa hora, aunque se haya pausado
        if (!crono.hora) return false;
        crono.duracion = proximaHora(crono.hora) - Date.now() + crono.acumulado;
      }
      Object.assign(crono, { corriendo: true, desde: Date.now() });
      break;
    case 'parar':
      Object.assign(crono, { acumulado: transcurrido(), corriendo: false });
      break;
    case 'reiniciar':
      Object.assign(crono, { acumulado: 0, corriendo: false });
      break;
    case 'objetivo': // el tiempo asignado se puede cambiar en cualquier momento, sin detenerlo
      crono.objetivo = segundosObjetivo(m.segundos) * 1000;
      guardarAjustes();
      break;
  }
  return true;
}
// Lo que reciben las pantallas. Se envía el tiempo transcurrido (no la hora), así no importa si el reloj
// del dispositivo del orador está desfasado: cada pantalla cuenta desde ahí.
export const cronoPublico = () => ({
  modo: crono.modo, hora: crono.hora, corriendo: crono.corriendo,
  transcurrido: transcurrido(), duracion: crono.duracion, objetivo: crono.objetivo,
  // Modo hora antes de iniciar: cuánto falta para esa hora (para mostrarlo en vivo)
  falta: crono.modo === 'hora' && crono.hora ? proximaHora(crono.hora) - Date.now() : null,
});

// ---- Ajustes guardados, uno por perfil ----
// Tamaños, hora actual, posición del cronómetro y su modo (con minutos, hora de fin, tiempo asignado) se guardan en
// config.json para cada "perfil": cada cuenta de Zoom (cuenta.ajustes) y la reunión abierta en la app
// de Zoom, que cuenta como una más (config.ajustesApp). Quien usa solo el cronómetro, sin haber conectado
// nunca Zoom, tiene los suyos (config.ajustesCrono). Sobreviven a reinicios y actualizaciones.
const PERFILES_PROPIOS = { app: 'ajustesApp', crono: 'ajustesCrono' }; // los que no son una cuenta → dónde se guardan
let perfil = '', espera = null;
// Dónde están los ajustes de un perfil: [objeto, clave]; sin objeto si esa cuenta no existe
const lugarDe = (config, p) => (PERFILES_PROPIOS[p] ? [config, PERFILES_PROPIOS[p]] : [buscarCuenta(config, p), 'ajustes']);

function guardarAjustes() {
  clearTimeout(espera);
  espera = setTimeout(guardarYa, 1000); // varios toques seguidos → una sola escritura
}
function guardarYa() {
  clearTimeout(espera); espera = null;
  const config = leerConfig(), [lugar, clave] = lugarDe(config, perfil);
  if (!lugar) return;
  lugar[clave] = {
    escala: pantalla.escala, escalaCrono: pantalla.escalaCrono, horaActual: pantalla.horaActual, posCrono: pantalla.posCrono,
    modo: crono.modo, hora: crono.hora, objetivo: Math.round(crono.objetivo / 1000),
    // en modo "hora de fin" la duración se calcula sola: se guardan los minutos de la regresiva
    minutos: crono.modo === 'reg' ? Math.round(crono.duracion / 60000) : (lugar[clave]?.minutos || 10),
  };
  config.ultimoPerfil = perfil;
  guardarConfig(config);
}
export function guardarPendientes() { if (espera) guardarYa(); }

function aplicarAjustes(a) {
  const tamaño = v => (Number(v) >= 0.5 && Number(v) <= 3 ? Math.round(Number(v) * 10) / 10 : 1);
  Object.assign(pantalla, { escala: tamaño(a.escala), escalaCrono: tamaño(a.escalaCrono), horaActual: a.horaActual === true, posCrono: posicion(a.posCrono) });
  // El cronómetro solo se cambia si está detenido y en cero (no se pisa uno en uso)
  if (crono.corriendo || crono.acumulado !== 0) return;
  ponerModo(a.modo, a.minutos);
  crono.hora = esHora(a.hora) ? a.hora : '';
  crono.objetivo = segundosObjetivo(a.objetivo) * 1000;
}
// Pasar a otro perfil: lo pendiente queda guardado en el anterior y se ponen los ajustes del nuevo
// (si el nuevo todavía no tiene, sigue con los actuales y desde ahí se guardan en él)
export function cambiarPerfil(nuevo) {
  if (nuevo === perfil) return;
  guardarPendientes();
  perfil = nuevo;
  const config = leerConfig(), [lugar, clave] = lugarDe(config, perfil);
  if (lugar && lugar[clave]) aplicarAjustes(lugar[clave]);
  if (config.ultimoPerfil !== perfil) { config.ultimoPerfil = perfil; guardarConfig(config); }
}
// Al arrancar se aplican los del último perfil usado
export function retomarPerfil() {
  const config = leerConfig(), { persona, pantalla: compartida } = config.video || {};
  pantalla.video = { persona: persona === true, pantalla: compartida === true };
  const ultimo = [config.ultimoPerfil, config.ultima].find(p => p && lugarDe(config, p)[0]);
  if (ultimo) cambiarPerfil(ultimo);
}
