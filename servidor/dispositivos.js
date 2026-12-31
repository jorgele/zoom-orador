// Dispositivos de la red: cada uno nuevo hay que aprobarlo desde el puente. Dos roles:
//  - 'orador'    : solo ve la pantalla del orador.
//  - 'asistente' : además maneja el cronómetro y los mensajes (no puede conectar Zoom
//                  ni aprobar dispositivos).
// Todos entran por la misma dirección. El ANFITRIÓN decide el rol al aprobar cada
// dispositivo, y el dispositivo entra siempre en ese rol (lo controla el servidor).
// Cada navegador genera un identificador secreto y lo guarda. Aquí solo se guarda su
// huella (SHA-256) en dispositivos.json, nunca el identificador.
// Cómo se conectan: ver entrada.js.
import crypto from 'node:crypto';
import { enPrivado, registro } from './programa.js';
import { leerJSON, guardarJSON } from './archivos.js';
import { avisarPuente } from './cambios.js';
import { clientes, enviar } from './conexiones.js';
import { ahoraISO, textoLimpio } from './util.js';
import { bateriaDe } from './baterias.js';

const ROLES = ['orador', 'asistente'];
export const esRol = rol => ROLES.includes(rol);
export const nombreDisp = t => textoLimpio(t, 40); // nombre coloquial ("Tablet del orador")
export const huellaDe = id => crypto.createHash('sha256').update(id).digest('hex');
// Código de 4 cifras que se ve en ambas pantallas, para saber qué dispositivo se aprueba
export const codigoDe = h => String(parseInt(h.slice(0, 8), 16) % 10000).padStart(4, '0');
const idPublico = a => a.huella.slice(0, 16);
const conexionesDe = a => [...clientes].filter(w => w.huella === a.huella);
// Para el registro
export const quien = ws => `${ws.rol || 'dispositivo'} · código ${ws.huella ? codigoDe(ws.huella) : '?'} · ${ws.nombre || '?'} (${ws.ip || ws.ipRemota || '?'}:${ws.puerto || '?'})`;

// ---- Aprobados y anteriores (guardados) ----
const ARCHIVO = enPrivado('dispositivos.json');
const ARCHIVO_ANTERIORES = enPrivado('dispositivos-anteriores.json');
const MAX_ANTERIORES = 50;
// Los aprobados no son eternos: se recuerdan mientras no pasen DIAS_RECUERDO sin conectarse. Al volver
// antes entran solos; después tienen que pedir acceso de nuevo (con su nombre y su rol ya propuestos).
const DIAS_RECUERDO = 45;
// { huella, rol, nombre, equipo, ip, desde, visto }: visto = última vez que estuvo conectado
let aprobados = [];
// Los que estuvieron aprobados y se quitaron (u olvidaron): si vuelven a pedir acceso (el mismo navegador),
// su ficha viene con el nombre y el rol que tenían.
let anteriores = [];

const guardar = () => guardarJSON(ARCHIVO, aprobados, registro);
const leerLista = archivo => { const l = leerJSON(archivo, registro); return Array.isArray(l) ? l : []; };
export const buscarAprobado = huella => aprobados.find(a => a.huella === huella);
export const buscarAnterior = huella => anteriores.find(a => a.huella === huella);
export const hayAprobados = () => aprobados.length > 0;

export function cargarDispositivos() {
  const porHuella = new Map(); // un rol por dispositivo (si había repetidos, queda el último)
  // Versiones anteriores a la 1.3.0 guardaban en "nombre" el tipo de aparato (ej. "Android · Chrome")
  for (const a of leerLista(ARCHIVO)) porHuella.set(a.huella, { rol: 'orador', equipo: a.equipo || a.nombre, ...a });
  aprobados = [...porHuella.values()];
  anteriores = leerLista(ARCHIVO_ANTERIORES);
  // Versiones anteriores a la 1.10.0 no guardaban "visto": el plazo empieza a correr ahora
  const sinFecha = aprobados.filter(a => !Date.parse(a.visto));
  for (const a of sinFecha) a.visto = ahoraISO();
  if (sinFecha.length) guardar();
  olvidarViejos();
  setInterval(olvidarViejos, 3600000);
}
function recordarAnterior(a) {
  anteriores = [{ huella: a.huella, nombre: a.nombre, rol: a.rol, equipo: a.equipo, hasta: ahoraISO() },
    ...anteriores.filter(x => x.huella !== a.huella)].slice(0, MAX_ANTERIORES);
  guardarJSON(ARCHIVO_ANTERIORES, anteriores, registro);
}
export function marcarVisto(huella) {
  const a = buscarAprobado(huella);
  if (!a || Math.abs(Date.now() - Date.parse(a.visto)) < 3600000) return; // margen de una hora: no se escribe a cada rato
  a.visto = ahoraISO();
  guardar();
}
export function olvidarViejos() {
  const viejos = aprobados.filter(a => !conexionesDe(a).length && Date.now() - Date.parse(a.visto) > DIAS_RECUERDO * 86400000);
  if (!viejos.length) return;
  aprobados = aprobados.filter(a => !viejos.includes(a));
  guardar();
  for (const a of viejos) { recordarAnterior(a); registro(`Olvidado: ${a.nombre} (más de ${DIAS_RECUERDO} días sin conectarse)`); }
  avisarPuente();
}

// ---- Los que esperan aprobación ----
export const pendientes = new Map(); // clave → { ws, huella, nombre (propuesto), equipo, ip, codigo, anterior, admitir }
const rechazados = new Set();        // huellas rechazadas mientras el programa está abierto
export const fueRechazado = huella => rechazados.has(huella);

// ---- Órdenes del anfitrión ----
const conPendiente = {
  aceptar(p, m) {
    if (!esRol(m.rol)) return;
    pendientes.delete(m.clave);
    const nombre = nombreDisp(m.nombre) || p.nombre || p.equipo, ahora = ahoraISO();
    aprobados.push({ huella: p.huella, rol: m.rol, nombre, equipo: p.equipo, ip: p.ip, desde: ahora, visto: ahora });
    guardar();
    registro(`Aprobado como ${m.rol}: ${nombre} (${p.equipo}, ${p.ip})`);
    p.admitir(m.rol, nombre);
  },
  rechazar(p, m) {
    pendientes.delete(m.clave);
    rechazados.add(p.huella);
    registro(`Rechazado: ${p.nombre || p.equipo} (${p.ip})`);
    enviar(p.ws, { tipo: 'rechazado' });
    p.ws.close();
  },
};
const conAprobado = {
  quitar(a) {
    aprobados = aprobados.filter(x => x !== a);
    guardar();
    recordarAnterior(a);
    for (const w of conexionesDe(a)) { enviar(w, { tipo: 'revocado' }); w.close(); }
    registro(`Quitado: ${a.nombre}`);
  },
  renombrar(a, m) {
    const antes = a.nombre, nombre = nombreDisp(m.nombre);
    if (!nombre) return;
    a.nombre = nombre;
    guardar();
    // El dispositivo lo ve en el acto (y lo recuerda para proponerlo si alguna vez pide acceso de nuevo)
    for (const w of conexionesDe(a)) { w.nombre = nombre; enviar(w, { tipo: 'nombre', nombre }); }
    registro(`Renombrado: ${antes} → ${nombre}`);
  },
  cambiarRol(a, { rol }) {
    if (!esRol(rol) || a.rol === rol) return;
    a.rol = rol;
    guardar();
    // Sin cortar la conexión: el dispositivo cambia de vista en el acto
    for (const w of conexionesDe(a)) { w.rol = rol; enviar(w, { tipo: 'rol', rol }); }
    registro(`Rol cambiado a ${rol}: ${a.nombre}`);
  },
};
const accionDe = (acciones, nombre) => (Object.hasOwn(acciones, nombre) ? acciones[nombre] : null);
export function ordenarDispositivo(m) {
  const p = pendientes.get(m.clave), a = aprobados.find(x => idPublico(x) === m.id);
  if (p) accionDe(conPendiente, m.accion)?.(p, m);
  if (a) accionDe(conAprobado, m.accion)?.(a, m);
}
// Cualquier dispositivo aprobado puede cambiar su propio nombre (desde su ⚙ Ajustes). true si lo cambió
export function renombrarPropio(huella, m) {
  const a = buscarAprobado(huella), nombre = nombreDisp(m.nombre);
  if (!a || !nombre || nombre === a.nombre) return false;
  conAprobado.renombrar(a, m);
  return true;
}

// ---- Lo que ve el panel ----
export const dispositivosPublicos = () => ({
  pendientes: [...pendientes].map(([clave, p]) => ({ clave, nombre: p.nombre, equipo: p.equipo, ip: p.ip, codigo: p.codigo, anterior: p.anterior })),
  aprobados: aprobados.map(a => {
    const [ws] = conexionesDe(a).slice(-1); // la IP actual puede no ser la que tenía al aprobarlo
    return {
      id: idPublico(a), rol: a.rol, nombre: a.nombre, equipo: a.equipo, ip: ws?.ip || a.ip, desde: a.desde, conectado: !!ws,
      codigo: codigoDe(a.huella), visto: a.visto, bateria: ws ? bateriaDe(a.huella) : null,
    };
  }),
  diasRecuerdo: DIAS_RECUERDO,
});
