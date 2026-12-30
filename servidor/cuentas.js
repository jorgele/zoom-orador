// Cuentas de Zoom (una por congregación), guardadas en privado/config.json:
//   { cuentas: [{ id, nombre, sdkKey, sdkSecret, reunion, clave, nombreReunion, reuniones: [{ reunion, clave }], ajustes }],
//     ultima: id, ultimoPerfil, ajustesApp, ajustesCrono, recorridoVisto, novedadVista }
// reunion/clave/nombreReunion = los datos de la última reunión de esa cuenta (para no reescribirlos).
// ajustes: ver pantalla.js.
import crypto from 'node:crypto';
import { enPrivado, registro } from './programa.js';
import { leerJSON, guardarJSON } from './archivos.js';
import { textoLimpio } from './util.js';

const ARCHIVO = enPrivado('config.json');
const MAX_CUENTAS = 30;
const MAX_REUNIONES = 12;
const NO_GUARDADO = { error: 'No se pudo guardar: otro programa está usando el archivo. Probá de nuevo en un momento.', codigo: 500 };
const idNuevo = () => crypto.randomBytes(6).toString('hex');
const credencialesOk = c => Boolean(c && c.sdkKey && c.sdkSecret);

export function leerConfig() {
  let c = leerJSON(ARCHIVO, registro) || {}; // {}: sin configurar
  if (!Array.isArray(c.cuentas)) {
    // Las versiones anteriores guardaban una sola cuenta ({ sdkKey, sdkSecret }): se convierte sola
    const vieja = credencialesOk(c) ? [{ id: idNuevo(), nombre: 'Cuenta principal', sdkKey: c.sdkKey, sdkSecret: c.sdkSecret }] : [];
    c = { cuentas: vieja, ultima: vieja[0] ? vieja[0].id : '' };
    if (vieja.length) guardarConfig(c);
  }
  c.cuentas = c.cuentas.filter(credencialesOk);
  return c;
}
export const guardarConfig = c => guardarJSON(ARCHIVO, c, registro); // true si quedó guardado
export const buscarCuenta = (config, id) => config.cuentas.find(x => x.id === id);

const reunionesDe = cuenta => (Array.isArray(cuenta.reuniones) ? cuenta.reuniones : []).filter(Boolean);
// Lo que ve el puente de cada cuenta: nunca el Client Secret
export function cuentaPublica(x) {
  const reuniones = reunionesDe(x);
  if (!reuniones.length && x.reunion) reuniones.push({ reunion: x.reunion, clave: x.clave });
  return {
    id: x.id, nombre: x.nombre, clientId: '…' + String(x.sdkKey).slice(-4),
    reunion: x.reunion || '', clave: x.clave || '', nombreReunion: x.nombreReunion || '',
    reuniones: reuniones.map(r => ({ reunion: String(r.reunion || ''), clave: String(r.clave || '') })),
  };
}

// Recordar la cuenta elegida y los datos de su reunión para la próxima vez. Las reuniones usadas con
// esa cuenta (número + código) quedan guardadas, la más reciente primero: suelen repetirse.
export function recordarReunion(config, cuenta, { reunion, clave, nombre }) {
  Object.assign(cuenta, { reunion, clave, nombreReunion: nombre,
    reuniones: [{ reunion, clave }, ...reunionesDe(cuenta).filter(x => x.reunion !== reunion)].slice(0, MAX_REUNIONES) });
  config.ultima = cuenta.id;
  guardarConfig(config);
}

// ---- Agregar, modificar o borrar: devuelven { ok } o { error } (el texto para mostrar) ----
export function borrarCuenta(id, enUso) {
  if (id === enUso) return { error: 'Esa cuenta se está usando en la reunión actual' };
  const config = leerConfig();
  config.cuentas = config.cuentas.filter(x => x.id !== id);
  if (config.ultima === id) config.ultima = config.cuentas[0] ? config.cuentas[0].id : '';
  if (!guardarConfig(config)) return NO_GUARDADO;
  registro('Cuenta de Zoom borrada');
  return { ok: true };
}
export function guardarCuenta(datos) {
  const config = leerConfig(), id = String(datos.id || '');
  const nombre = textoLimpio(datos.nombre, 60);
  const sdkKey = textoLimpio(datos.sdkKey, 200), sdkSecret = textoLimpio(datos.sdkSecret, 200);
  if (!nombre) return { error: 'Falta el nombre' };
  if (config.cuentas.some(x => x.id !== id && x.nombre.toLowerCase() === nombre.toLowerCase())) return { error: 'Ya hay una cuenta con ese nombre' };
  const existente = id && buscarCuenta(config, id);
  if (existente) {
    // Al modificar, las credenciales vacías quedan como estaban
    existente.nombre = nombre;
    if (sdkKey) existente.sdkKey = sdkKey;
    if (sdkSecret) existente.sdkSecret = sdkSecret;
  } else {
    if (!sdkKey || !sdkSecret) return { error: 'Faltan el Client ID o el Client Secret' };
    if (config.cuentas.length >= MAX_CUENTAS) return { error: 'Demasiadas cuentas' };
    const nueva = { id: idNuevo(), nombre, sdkKey, sdkSecret };
    config.cuentas.push(nueva);
    if (!config.ultima) config.ultima = nueva.id;
  }
  if (!guardarConfig(config)) return NO_GUARDADO;
  registro(`Cuenta de Zoom ${existente ? 'modificada' : 'agregada'}: ${nombre}`);
  return { ok: true };
}

// Firma JWT que pide Zoom para entrar a una reunión (rol 0 = participante)
export function firmar(numeroReunion, { sdkKey, sdkSecret }) {
  const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000) - 30;
  const exp = iat + 2 * 60 * 60;
  const datos = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
    appKey: sdkKey, sdkKey, mn: String(numeroReunion), role: 0,
    iat, exp, tokenExp: exp, video_webrtc_mode: 1,
  })}`;
  const firma = crypto.createHmac('sha256', sdkSecret).update(datos).digest('base64url');
  return `${datos}.${firma}`;
}
