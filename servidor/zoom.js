// La reunión de Zoom: en qué estado está la conexión, la lista de participantes y las dos formas de leerla:
//  - con una cuenta (credenciales): el motor, una ventana oculta del navegador (ver motor.js y public/motor.html).
//  - la reunión abierta en la app de Zoom de esta PC, sin credenciales (modo 'app', ver lector-zoom.js).
import { EventEmitter } from 'node:events';
import { registro } from './programa.js';
import { repartir, avisarPuente } from './cambios.js';
import { abierta, enviar, puentes } from './conexiones.js';
import { leerConfig, buscarCuenta, recordarReunion } from './cuentas.js';
import { pantalla, cambiarPerfil } from './pantalla.js';
import { avisarEnBandeja, abrirPanel } from './escritorio.js';
import { iniciarLector } from './lector-zoom.js';
import { vigilarLectura } from './aviso-lectura.js';
import { leerObjeto, sinControl, textoLimpio } from './util.js';

// ---- Estado de la conexión ----
// estado: 'desconectado' | 'esperando' | 'conectando' | 'conectado' | 'error'. cuenta = nombre de la congregación
const situacion = (estado, detalle = '', mas = {}) => ({ estado, detalle, reunion: '', cuenta: '', ...mas });
export let zoom = situacion('desconectado');
export let lista = { conectado: false, participantes: [] };
// Máximo de participantes a la vez en esta sesión y cuándo se llegó (ms). Queda a la vista hasta conectar otra, que empieza de cero
const SIN_PICO = { cuantos: 0, momento: 0 };
export let pico = SIN_PICO;
const NOMBRE_PANEL = 'Panel orador';
let deseado = null; // la reunión pedida por el anfitrión { reunion, clave, nombre, cuenta } (para reentrar si el motor se reinicia)
let motor = null;   // conexión con el motor
let lector = null;  // lectura de la reunión abierta (null = no se está usando)

export const delMotor = new EventEmitter(); // lo del video (ver video.js)
export const pedirAlMotor = obj => enviar(motor, obj);

export const motorListo = () => abierta(motor);
export const enCurso = () => ['conectado', 'conectando', 'esperando'].includes(zoom.estado);
export const hayReunion = () => enCurso() || !!deseado;
export const cuentaEnUso = () => deseado?.cuenta;
export function falloZoom(detalle) { zoom = situacion('error', detalle); }

// ---- Lista de participantes ----
// Solo se guardan campos conocidos, con tipo y largo controlados, y como mucho 2000 personas.
// Los nombres los escribe cada participante en Zoom: se recortan y se quitan caracteres de control
// (en las pantallas se muestran siempre como texto, nunca como HTML).
const MICS = ['sin', 'cerrado', 'abierto'];
const numero = (v, siNo = 0) => (Number.isFinite(Number(v)) ? Number(v) : siNo);
const limpiarParticipantes = l => (Array.isArray(l) ? l : []).slice(0, 2000).map(p => p || {}).map(p => ({
  id: numero(p.id),
  nombre: sinControl(p.nombre || '(sin nombre)').slice(0, 120),
  mano: !!p.mano,
  manoDesde: numero(p.manoDesde, null),
  reaccion: numero(p.reaccion),
  mic: MICS.includes(p.mic) ? p.mic : 'sin',
}));

// Ni el anfitrión de la reunión (es el salón) ni la conexión del propio programa son participantes: confunden en la
// lista y en la cuenta. Con la reunión abierta, al anfitrión lo saca el lector. La conexión propia la marca el motor
// (propio) y, si no la pudo reconocer, se la busca por el nombre con el que entró. En ese caso se saca una sola
// (la última en entrar): puede haber una persona con el mismo nombre. "Panel orador" es siempre un panel, aunque
// sea uno viejo que Zoom todavía no sacó.
const mismoNombre = (p, nombre) => String(p.nombre || '').trim().toLowerCase() === nombre.toLowerCase();
function soloParticipantes(l) {
  const todos = (Array.isArray(l) ? l : []).map(p => p || {});
  let propia = todos.find(p => p.propio === true);
  if (!propia && deseado) {
    propia = todos.filter(p => mismoNombre(p, deseado.nombre)).sort((a, b) => numero(b.id) - numero(a.id))[0];
  }
  return todos.filter(p => p !== propia && p.anfitrion !== true && !mismoNombre(p, NOMBRE_PANEL));
}

// El motor repite la lista cada 3 s por las dudas. Si no cambió no hace falta mandarla de nuevo a todas las
// pantallas; solo de vez en cuando, para que cada una vuelva a poner en hora su cronómetro.
const REPETIR_LISTA = 15000;
let listaEnviada = 0;
function ponerLista(conectado, participantes) {
  const nueva = { conectado: !!conectado, participantes: limpiarParticipantes(soloParticipantes(participantes)) };
  if (Date.now() - listaEnviada < REPETIR_LISTA && JSON.stringify(nueva) === JSON.stringify(lista)) return;
  lista = nueva;
  anotarPico();
  listaEnviada = Date.now();
  repartir();
}
function anotarPico() {
  const cuantos = lista.participantes.length;
  if (lista.conectado && cuantos > pico.cuantos) pico = { cuantos, momento: Date.now() };
}
function vaciarLista() { lista = { conectado: false, participantes: [] }; }

// ---- Órdenes del panel ----
export function ordenarZoom(m) {
  if (m.accion === 'conectar' && m.modo === 'app') usarReunionAbierta();
  else if (m.accion === 'conectar') conectarConCuenta(m);
  else if (m.accion === 'salir' && lector) dejarReunionAbierta();
  else if (m.accion === 'salir') salir();
}

// ---- Con una cuenta: el motor ----
function alMotor(orden) {
  if (motorListo()) enviar(motor, orden);
  else zoom = { ...zoom, estado: 'esperando', detalle: 'El motor de Zoom se está iniciando…' };
}
function conectarConCuenta(m) {
  if (lector) dejarReunionAbierta();
  const reunion = String(m.reunion || '').replace(/\D/g, '');
  if (!reunion) return;
  const config = leerConfig(), cuenta = buscarCuenta(config, String(m.cuenta || ''));
  if (!cuenta) return falloZoom('Elegí la cuenta de Zoom (congregación)');
  deseado = { reunion, clave: String(m.clave || '').slice(0, 64), nombre: textoLimpio(m.nombre, 60) || NOMBRE_PANEL, cuenta: cuenta.id };
  pico = SIN_PICO;
  recordarReunion(config, cuenta, deseado);
  cambiarPerfil(cuenta.id); // después de guardar: lee y escribe config.json por su cuenta
  zoom = situacion('conectando', '', { reunion, cuenta: cuenta.nombre });
  registro(`Conectar a la reunión ${reunion} (cuenta ${cuenta.nombre})`);
  alMotor({ tipo: 'zoom', accion: 'conectar', ...deseado });
}
function salir() {
  deseado = null;
  registro('Salir de la reunión');
  // Sin motor conectado no hay de qué salir: queda desconectado
  if (motorListo()) alMotor({ tipo: 'zoom', accion: 'salir' });
  else zoom = situacion('desconectado');
}

// El motor se conecta al programa (al abrirse, o al reabrirse si se había caído)
export function conectarMotor(ws) {
  if (motorListo()) motor.close(); // un solo motor
  motor = ws;
  registro('Motor de Zoom conectado');
  delMotor.emit('conectado');
  // Si había una reunión pedida (por ejemplo, el motor se reinició), volver a entrar
  if (deseado) alMotor({ tipo: 'zoom', accion: 'conectar', ...deseado });
  ws.on('message', msg => {
    const m = leerObjeto(msg);
    if (!m || lector) return; // con la reunión abierta, el motor no manda
    if (m.tipo === 'lista') ponerLista(m.conectado, m.participantes);
    if (m.tipo === 'zoomEstado') estadoDelMotor(m);
    if (m.tipo === 'video') delMotor.emit('video', m);
  });
  ws.on('close', () => {
    if (motor !== ws) return;
    motor = null;
    registro('Motor de Zoom desconectado');
    delMotor.emit('desconectado');
    if (lector) return;
    vaciarLista();
    zoom = { ...zoom, estado: deseado ? 'esperando' : 'desconectado', detalle: deseado ? 'Reiniciando el motor de Zoom…' : '' };
    repartir();
  });
  avisarPuente();
}
function estadoDelMotor(m) {
  zoom = situacion(String(m.estado), String(m.detalle || '').slice(0, 300), deseado ? { reunion: deseado.reunion, cuenta: zoom.cuenta } : {});
  registro(`Zoom: ${zoom.estado}${zoom.detalle ? ' (' + zoom.detalle + ')' : ''}`);
  // Error, o la reunión terminó / echaron al panel: no reintentar por cuenta propia
  if (zoom.estado === 'error' || (zoom.estado === 'desconectado' && zoom.detalle)) deseado = null;
  avisarPuente();
}

// ---- Reunión abierta (modo 'app', sin credenciales) ----
const TEXTO_APP = {
  sinZoom: 'Abrí la aplicación de Zoom y entrá a la reunión',
  sinReunion: 'Entrá a la reunión con la aplicación de Zoom de esta PC',
  flotante: 'Agrandá la ventana de la reunión de Zoom (achicada a la ventanita flotante no se puede leer)',
  sinPanel: 'En la reunión de Zoom, abrí "Participantes"',
  // Es lo esperable, no un problema: el panel lo dice sin alarmar
  compartiendo: 'Estás compartiendo la pantalla: Zoom esconde la lista, y vuelve sola al terminar',
  error: 'No se pudo leer la reunión abierta en Zoom',
};
const situacionApp = (estado, detalle, mas) => situacion(estado, detalle, { cuenta: 'Reunión abierta', modo: 'app', ...mas });
function usarReunionAbierta() {
  if (lector) return;
  if (deseado || ['conectado', 'conectando'].includes(zoom.estado)) alMotor({ tipo: 'zoom', accion: 'salir' });
  deseado = null;
  pico = SIN_PICO;
  cambiarPerfil('app');
  registro('Conectarse a la reunión abierta en la app de Zoom (sin credenciales)');
  zoom = situacionApp('esperando', 'Buscando la reunión abierta en Zoom…');
  vaciarLista();
  lector = iniciarLector({ registro, alLeer });
}
function alLeer({ estado, detalle, participantes }) {
  if (!lector) return;
  const seLee = estado === 'ok', antes = zoom;
  zoom = seLee ? situacionApp('conectado')
    : situacionApp('esperando', (TEXTO_APP[estado] || estado) + (estado === 'error' && detalle ? ` (${detalle})` : ''), { compartiendo: estado === 'compartiendo' });
  if (zoom.estado !== antes.estado || zoom.detalle !== antes.detalle) registro(`Reunión abierta: ${zoom.estado}${zoom.detalle ? ' (' + zoom.detalle + ')' : ''}`);
  aviso.lectura(estado);
  lista = { conectado: seLee, participantes: limpiarParticipantes(soloParticipantes(participantes)) };
  anotarPico();
  repartir();
}
function dejarReunionAbierta() {
  aviso.olvidar();
  lector.detener(); lector = null;
  registro('Desconectarse de la reunión abierta');
  zoom = situacion('desconectado');
  vaciarLista();
}

// Se dejó de leer la reunión: notificación de Windows y el panel al frente (restaurado o abierto).
// Mientras siga sin leerse, la notificación se repite cada minuto. Cuándo corresponde: ver aviso-lectura.js
const aviso = vigilarLectura({
  seMira: () => !pantalla.soloCrono,
  avisar() {
    registro('Aviso al anfitrión: se dejó de leer la reunión');
    avisarEnBandeja('alerta', `Dejó de leer la reunión: ${zoom.detalle}.`);
    if (!puentes.size) abrirPanel();
  },
  repetir: () => avisarEnBandeja('aviso', `Sigue sin leer la reunión: ${zoom.detalle}.`),
});
export const cambioLaVista = () => aviso.vista();

// ---- Cerrar y reabrir el programa ----
// Salir de la reunión y esperar la confirmación del motor (hasta 2,5 s): así Zoom no deja un "Panel orador" fantasma
export function salirAlCerrar() {
  if (lector) lector.detener();
  if (!motorListo() || zoom.estado === 'desconectado') return Promise.resolve();
  return new Promise(ok => {
    motor.on('message', msg => { if (leerObjeto(msg)?.estado === 'desconectado') ok(); });
    enviar(motor, { tipo: 'zoom', accion: 'salir' });
    setTimeout(ok, 2500);
  });
}
// Lo necesario para retomar la reunión si el programa se reabre después de un error (ver recuperar.js)
export const reunionEnCurso = () => ({ zoomDeseado: deseado, cuenta: zoom.cuenta, app: !!lector, pico });
export function retomarReunion({ zoomDeseado, cuenta, app, pico: maximo }) {
  if (app) usarReunionAbierta();
  pico = { cuantos: numero(maximo?.cuantos), momento: numero(maximo?.momento) };
  if (app) return;
  if (!zoomDeseado) return;
  // El motor entra solo a la reunión en cuanto se conecta (ver conectarMotor)
  deseado = zoomDeseado;
  zoom = situacion('esperando', 'Volviendo a entrar a la reunión…', { reunion: deseado.reunion, cuenta: cuenta || '' });
}
