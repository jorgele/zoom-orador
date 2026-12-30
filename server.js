// Servidor local: firma el acceso a Zoom, sirve las páginas y reparte la lista
// de participantes desde el "puente" (esta PC) hacia las pantallas del orador.
// Funciona igual con `npm start` o empaquetado como ZoomOrador.exe.
//
// Dos servidores:
//  - HTTP  en 127.0.0.1:3000 → solo esta PC (puente). El tráfico nunca sale de la PC.
//  - HTTPS en la red:3443    → pantalla del orador, cifrada con un certificado propio.
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exec, execFile, spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { crearAutoridad, crearCertServidor } from './certificados.js';
import { buscarVersion, instalar, reiniciar, crearAccesos, esMasNueva } from './actualizar.js';
import { crearIcono, iniciarBandeja, abrirVentana } from './bandeja.js';
import { iniciarLector } from './lector-zoom.js';
import { leerJSON, guardarJSON } from './archivos.js';

// Versión del programa: la pone build.mjs (desde package.json) al empaquetar.
// Con "npm start" no hay versión: no se buscan actualizaciones ni se crean accesos directos.
// eslint-disable-next-line no-undef
const VERSION_APP = typeof __VERSION_APP__ !== 'undefined' ? __VERSION_APP__ : 'desarrollo';
const EMPAQUETADO = VERSION_APP !== 'desarrollo';
// Si se abrió desde PowerShell 7, Windows PowerShell (que usa el programa) no encontraría sus módulos
delete process.env.PSModulePath;

// Dentro del .exe (empaquetado como CommonJS) existe `require` y el módulo node:sea
let sea = null;
try { sea = typeof require === 'function' ? require('node:sea') : null; if (sea && !sea.isSea()) sea = null; } catch { sea = null; }

// Carpeta de trabajo: la del programa empaquetado (app.cjs), o la del proyecto con npm start
const CARPETA = sea ? path.dirname(process.execPath)
  : (typeof __dirname !== 'undefined' ? __dirname : process.cwd());
// Todo lo privado (credenciales, certificado, dispositivos, registro y perfil del motor) va en la
// subcarpeta "privado": para compartir el programa sin tus datos, alcanza con borrar esa carpeta.
const PRIVADO = path.join(CARPETA, 'privado');
fs.mkdirSync(PRIVADO, { recursive: true });
// Versiones anteriores guardaban estos archivos junto al programa: se mudan solos a "privado"
for (const f of ['config.json', 'certificado.json', 'dispositivos.json', 'registro.txt']) {
  const viejo = path.join(CARPETA, f), nuevo = path.join(PRIVADO, f);
  try { if (fs.existsSync(viejo) && !fs.existsSync(nuevo)) fs.renameSync(viejo, nuevo); } catch { /* se deja como está */ }
}
// Registro en la ventana del programa y en registro.txt: quién se conecta y qué hace (ayuda a
// diagnosticar). Al arrancar, el de la vez anterior queda en registro-anterior.txt; si el programa se
// reabrió solo por un error, se sigue escribiendo en el mismo, así el error no se pierde.
const ARCHIVO_REGISTRO = path.join(PRIVADO, 'registro.txt');
let lineasArranque = []; // lo anotado antes de estar funcionando: pasa al registro nuevo
const registro = texto => {
  const linea = `  [${new Date().toLocaleTimeString('es')}] ${texto}`;
  console.log(linea);
  if (lineasArranque) lineasArranque.push(linea);
  try { fs.appendFileSync(ARCHIVO_REGISTRO, linea + '\n'); } catch { /* ignorar */ }
};
function empezarRegistro() {
  const lineas = lineasArranque; lineasArranque = null;
  if (CAIDAS.length) return;
  try { fs.renameSync(ARCHIVO_REGISTRO, path.join(PRIVADO, 'registro-anterior.txt')); } catch { /* no había, o está en uso */ }
  try { fs.writeFileSync(ARCHIVO_REGISTRO, lineas.map(l => l + '\n').join('')); } catch { /* sin archivo, solo pantalla */ }
}
// Momentos en que el programa se cerró por un error y se reabrió solo (los pasa la copia que se cerró; ver reabrir)
const CAIDAS = String(process.env.ZO_CAIDAS || '').split(',').map(Number).filter(Boolean);
delete process.env.ZO_CAIDAS;

const ARCHIVO_CONFIG = path.join(PRIVADO, 'config.json');
const ARCHIVO_CERT = path.join(PRIVADO, 'certificado.json');
const PORT = Number(process.env.PORT) || 3000;               // puente (local)
const PORT_SEGURO = Number(process.env.PORT_SEGURO) || 3443; // orador (red, HTTPS)

// Archivos: dentro del .exe (assets) o desde el disco
// Las páginas se leen UNA vez (al primer uso) y quedan en memoria: así el programa siempre
// sirve las páginas de su propia versión, aunque en el disco haya una más nueva.
const enMemoria = new Map();
function recurso(nombre) {
  if (sea) return Buffer.from(sea.getAsset(nombre));
  if (!enMemoria.has(nombre)) enMemoria.set(nombre, fs.readFileSync(path.join(CARPETA, 'public', nombre)));
  return enMemoria.get(nombre);
}
// Cargar todas al arrancar (antes de que alguien actualice los archivos)
for (const n of ['dispositivo.html', 'puente.html', 'certificado.html', 'motor.html', 'tutorial-zoom.html']) { try { recurso(n); } catch { /* falta */ } }

// ¿Hay una versión más nueva del programa en el disco? (el puente avisa que hay que reiniciar)
// Se compara con la fecha que tenían los archivos al arrancar, no con la hora actual: los archivos
// del zip traen la fecha del servidor de GitHub (en hora UTC), que puede parecer "del futuro".
const ARCHIVOS_VERSION = [typeof __filename !== 'undefined' ? __filename : '', path.join(CARPETA, 'public', 'dispositivo.html')].filter(Boolean);
const fechaArchivo = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
const FECHAS_INICIO = ARCHIVOS_VERSION.map(fechaArchivo);
const hayVersionNueva = () => ARCHIVOS_VERSION.some((f, i) => fechaArchivo(f) !== FECHAS_INICIO[i]);
let avisadaVersionNueva = false;
setInterval(() => {
  if (!avisadaVersionNueva && hayVersionNueva()) { avisadaVersionNueva = true; registro('Hay una versión nueva en el disco: reiniciar el programa para usarla'); avisarPuente(); }
}, 15000);

// Cuentas de Zoom (una por congregación), guardadas en privado/config.json:
//   { cuentas: [{ id, nombre, sdkKey, sdkSecret, reunion, clave, nombreReunion, reuniones: [{ reunion, clave }] }],
//     ultima: id, ajustes: { escala, escalaCrono, horaActual, modo, minutos, hora, objetivo }, recorridoVisto }
// reunion/clave/nombreReunion = los datos de la última reunión de esa cuenta (para no reescribirlos).
// Las versiones anteriores guardaban una sola cuenta ({ sdkKey, sdkSecret }): se convierte sola.
const MAX_CUENTAS = 30;
const textoLimpio = (t, max) => String(t || '').replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').trim().slice(0, max);
const credencialesOk = c => Boolean(c && c.sdkKey && c.sdkSecret);
function leerConfig() {
  let c = leerJSON(ARCHIVO_CONFIG, registro) || {}; // {}: sin configurar
  if (!Array.isArray(c.cuentas)) {
    const vieja = credencialesOk(c) ? [{ id: crypto.randomBytes(6).toString('hex'), nombre: 'Cuenta principal', sdkKey: c.sdkKey, sdkSecret: c.sdkSecret }] : [];
    c = { cuentas: vieja, ultima: vieja[0] ? vieja[0].id : '' };
    if (vieja.length) guardarConfig(c);
  }
  c.cuentas = c.cuentas.filter(credencialesOk);
  return c;
}
const guardarConfig = c => guardarJSON(ARCHIVO_CONFIG, c, registro); // true si quedó guardado
const NO_GUARDADO = 'No se pudo guardar: otro programa está usando el archivo. Probá de nuevo en un momento.';
const buscarCuenta = (c, id) => c.cuentas.find(x => x.id === id);
// Lo que ve el puente de cada cuenta: nunca el Client Secret
const cuentaPublica = x => ({
  id: x.id, nombre: x.nombre, clientId: '…' + String(x.sdkKey).slice(-4),
  reunion: x.reunion || '', clave: x.clave || '', nombreReunion: x.nombreReunion || '',
  reuniones: (Array.isArray(x.reuniones) && x.reuniones.length ? x.reuniones : x.reunion ? [{ reunion: x.reunion, clave: x.clave }] : [])
    .map(r => ({ reunion: String(r.reunion || ''), clave: String(r.clave || '') })),
});

// Solo direcciones PRIVADAS de red local (192.168.x.x, 10.x.x.x, 172.16-31.x.x): nunca la IP
// pública de internet. Se descartan además los adaptadores virtuales (WSL, Hyper-V, VirtualBox,
// VMware, Docker), que tienen IP privada pero no son la red Wi-Fi/cableada donde están los teléfonos.
const esPrivada = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(String(ip || '').replace('::ffff:', ''));
const ADAPTADOR_VIRTUAL = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|Docker|Loopback|Bluetooth/i;
function ipsLocales() {
  const lista = [];
  for (const [nombre, direcciones] of Object.entries(os.networkInterfaces())) {
    if (ADAPTADOR_VIRTUAL.test(nombre)) continue;
    for (const i of direcciones || []) if (i.family === 'IPv4' && !i.internal && esPrivada(i.address)) lista.push(i.address);
  }
  // Primero las 192.168.x.x (las de casi todas las redes domésticas y de oficina)
  return lista.sort((a, b) => (b.startsWith('192.168.') - a.startsWith('192.168.')));
}

// ---- Certificados para HTTPS (ver certificados.js) ----
const enDias = d => { const f = new Date(); f.setDate(f.getDate() + d); return f; };
const vigente = (c, margenDias = 0) => c && new Date(c.vence) > enDias(margenDias);
const VERSION_CERT = 3; // subir si cambia la forma de generar los certificados (3: autoridad restringida a la red privada)

async function obtenerCertificado() {
  const ips = ipsLocales();
  let datos = leerJSON(ARCHIVO_CERT, registro) || {}; // {}: se crea

  let cambio = false;
  if (datos.version !== VERSION_CERT || !vigente(datos.ca, 30)) {
    datos = { version: VERSION_CERT, ca: await crearAutoridad() };
    cambio = true;
  }
  const s = datos.servidor;
  if (!vigente(s, 30) || !ips.every(ip => s.ips.includes(ip))) {
    datos.servidor = await crearCertServidor(datos.ca, ips);
    cambio = true;
  }
  if (cambio) guardarJSON(ARCHIVO_CERT, datos, registro);

  return {
    key: datos.servidor.key,
    cert: datos.servidor.cert.trim() + '\n' + datos.ca.cert.trim() + '\n', // servidor + autoridad
    autoridad: datos.ca.cert,
    // Huella SHA-256 de la autoridad: la misma que muestra el dispositivo al instalarla
    huella: new crypto.X509Certificate(datos.ca.cert).fingerprint256,
  };
}

// ---- Controles de acceso ----
// Solo esta misma PC puede usar el puente y pedir firmas
const esLocal = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

// Protección contra páginas web maliciosas abiertas en el navegador de esta PC:
// - Host debe ser localhost (evita "DNS rebinding").
// - Si el navegador indica el origen, debe ser la propia página del puente.
const ORIGEN_PUENTE = `http://localhost:${PORT}`;
function esPuenteLegitimo(req) {
  if (!esLocal(req)) return false;
  if (req.headers.host !== `localhost:${PORT}`) return false;
  const origen = req.headers.origin;
  return !origen || origen === ORIGEN_PUENTE;
}

// Pantalla del orador: por IP de la red o localhost (nunca un dominio externo),
// y la conexión en vivo solo desde esa misma página.
const hostValido = (h, puerto) => {
  const m = new RegExp(`^(localhost|\\d{1,3}(\\.\\d{1,3}){3}):${puerto}$`).exec(h || '');
  return !!m && (m[1] === 'localhost' || esPrivada(m[1])); // solo direcciones privadas
};
// Una conexión desde la red solo vale si entra por una dirección privada de esta PC y viene de la red local
const desdeRedLocal = req => esPrivada(req.socket.localAddress) && esPrivada(req.socket.remoteAddress);
const esOradorLegitimo = (req, proto, puerto) => hostValido(req.headers.host, puerto)
  && (!req.headers.origin || req.headers.origin === `${proto}://${req.headers.host}`);

// Firma JWT que pide Zoom para entrar a una reunión (rol 0 = participante)
function firmar(numeroReunion, { sdkKey, sdkSecret }) {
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

const SEGURIDAD = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};
function responder(res, codigo, tipo, cuerpo) {
  res.writeHead(codigo, { 'Content-Type': tipo, ...SEGURIDAD });
  res.end(cuerpo);
}
const json = (res, obj, codigo = 200) => responder(res, codigo, 'application/json', JSON.stringify(obj));
const prohibido = (res, texto) => responder(res, 403, 'text/plain; charset=utf-8', texto);

// Lo que llega de afuera puede ser cualquier cosa: si no es un objeto JSON, null (nunca un error)
function leerObjeto(texto) {
  try { const o = JSON.parse(texto); return o && typeof o === 'object' ? o : null; } catch { return null; }
}
// Dirección pedida; null si no se entiende (por ejemplo "//")
function leerRuta(req) { try { return new URL(req.url, 'http://x'); } catch { return null; } }
// Un error al atender un pedido corta ese pedido, no el programa
const atender = funcion => async (req, res) => {
  try { await funcion(req, res); } catch (e) {
    registro(`Error al atender ${req.method} ${String(req.url).slice(0, 100)}: ${e && e.stack || e}`);
    if (res.headersSent) res.destroy(); else responder(res, 500, 'text/plain; charset=utf-8', 'Error interno');
  }
};

function leerCuerpo(req) {
  return new Promise(ok => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 10000) req.destroy(); });
    req.on('end', () => { ok(leerObjeto(d) || {}); });
  });
}

let certificado; // se carga al iniciar

let diagVentana = 0;
const diagPorIP = new Map(); // mensajes de diagnóstico por dirección en el último minuto

// ---- Servidor HTTPS (red): solo la pantalla del orador ----
// Segunda barrera: aunque algo escapara a las validaciones, la página no puede cargar
// scripts de afuera ni mandar datos a otro lugar que no sea esta PC.
const CSP_RED = host => "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; " +
  `connect-src 'self' wss://${host}; img-src 'self' data:; media-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
// Identificador del dispositivo, repetido en una cookie: Safari (iPhone, iPad) borra lo que una página
// guarda en el navegador si no se la usa en unos 7 días, y el dispositivo dejaría de ser reconocido.
// Las cookies que pone el servidor no tienen ese límite: la escribe la página y acá se renueva.
// Solo le sirve a la página para recordar quién es: el servidor no la usa para dar acceso.
function renovarIdentidad(req, res) {
  const m = /(?:^|;\s*)zo_id=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '');
  if (m) res.setHeader('Set-Cookie', `zo_id=${m[1]}; Path=/; Max-Age=${400 * 86400}; Secure; SameSite=Strict`);
}
function atenderRed(req, res) {
  if (hostValido(req.headers.host, PORT_SEGURO)) res.setHeader('Content-Security-Policy', CSP_RED(req.headers.host));
  if (!desdeRedLocal(req) || !hostValido(req.headers.host, PORT_SEGURO)) {
    registro(`Página rechazada (host ${req.headers.host}) desde ${req.socket.remoteAddress}`);
    return prohibido(res, 'Dirección no permitida');
  }
  renovarIdentidad(req, res);
  const url = leerRuta(req);
  if (!url) return responder(res, 400, 'text/plain; charset=utf-8', 'Dirección no válida');
  if (url.pathname === '/' || url.pathname === '/asistente') {
    registro(`Página ${url.pathname} pedida desde ${String(req.socket.remoteAddress).replace('::ffff:', '')}`);
  }
  if (url.pathname === '/') return responder(res, 200, 'text/html; charset=utf-8', recurso('dispositivo.html'));
  if (url.pathname === '/asistente') return responder(res, 200, 'text/html; charset=utf-8', recurso('dispositivo.html'));
  // Diagnóstico: las páginas de los dispositivos informan lo que les pasa (errores, conexión).
  // Solo se anota en el registro; textos cortos y con límite por minuto.
  if (url.pathname === '/diag' && req.method === 'POST') {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 600) req.destroy(); });
    req.on('end', () => {
      const ahora = Date.now();
      if (ahora - diagVentana > 60000) { diagVentana = ahora; diagPorIP.clear(); }
      const ipDiag = String(req.socket.remoteAddress);
      diagPorIP.set(ipDiag, (diagPorIP.get(ipDiag) || 0) + 1);
      if (diagPorIP.get(ipDiag) <= 30) {
        registro(`Diag ${String(req.socket.remoteAddress).replace('::ffff:', '')}: ${d.replace(/[\r\n]+/g, ' ').slice(0, 500)}`);
      }
      responder(res, 204, 'text/plain', '');
    });
    return;
  }
  if (url.pathname === '/certificado') {
    const html = recurso('certificado.html').toString('utf8').replace('{{HUELLA}}', certificado.huella);
    return responder(res, 200, 'text/html; charset=utf-8', html);
  }
  if (url.pathname === '/certificado.crt') {
    res.writeHead(200, {
      'Content-Type': 'application/x-x509-ca-cert',
      'Content-Disposition': 'attachment; filename="ZoomOrador.crt"',
      ...SEGURIDAD,
    });
    return res.end(certificado.autoridad);
  }
  responder(res, 404, 'text/plain', 'No encontrado');
}

// ---- Servidor HTTP (solo esta PC): puente y pantalla del orador de prueba ----
async function atenderLocal(req, res) {
  if (!hostValido(req.headers.host, PORT)) return prohibido(res, 'Dirección no permitida');
  const url = leerRuta(req);
  if (!url) return responder(res, 400, 'text/plain; charset=utf-8', 'Dirección no válida');
  if (url.pathname === '/') return responder(res, 200, 'text/html; charset=utf-8', recurso('dispositivo.html'));
  if (url.pathname === '/asistente') return responder(res, 200, 'text/html; charset=utf-8', recurso('dispositivo.html'));

  if (!esPuenteLegitimo(req)) return prohibido(res, 'Solo desde esta PC');
  // Las acciones que cambian algo exigen venir de la propia página del puente
  if (req.method !== 'GET' && req.headers.origin !== ORIGEN_PUENTE) return prohibido(res, 'Origen no permitido');

  if (url.pathname === '/puente') return responder(res, 200, 'text/html; charset=utf-8', recurso('puente.html'));
  if (url.pathname === '/motor') return responder(res, 200, 'text/html; charset=utf-8', recurso('motor.html'));
  if (url.pathname === '/tutorial-zoom') return responder(res, 200, 'text/html; charset=utf-8', recurso('tutorial-zoom.html'));
  // Ícono de la ventana del panel
  if (url.pathname === '/icono.png') {
    if (!iconoPng) return responder(res, 404, 'text/plain', 'Sin ícono');
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return res.end(iconoPng);
  }
  // Otra copia del programa (abrieron el acceso directo de nuevo) pide mostrar el panel
  if (url.pathname === '/mostrar') { mostrarPanel(); return json(res, { ok: true }); }

  // Recorrido de bienvenida del panel: se recuerda acá (y no solo en el navegador del panel,
  // que se cierra a la fuerza y puede no llegar a guardar lo suyo)
  if (url.pathname === '/recorrido') {
    const config = leerConfig();
    if (req.method === 'POST' && !config.recorridoVisto) { config.recorridoVisto = true; guardarConfig(config); }
    return json(res, { visto: !!config.recorridoVisto });
  }

  if (url.pathname === '/info') {
    const direcciones = ipsLocales().map(ip => `https://${ip}:${PORT_SEGURO}`);
    // Código QR (SVG) de cada dirección, para conectar un dispositivo escaneándolo con la cámara
    const qr = await Promise.all(direcciones.map(u =>
      QRCode.toString(u, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })));
    const config = leerConfig();
    return json(res, {
      configurado: config.cuentas.length > 0,
      cuentas: config.cuentas.map(cuentaPublica),
      ultima: config.ultima || '',
      orador: direcciones,
      qr,
      huella: certificado.huella,
    });
  }

  // Agregar, modificar o borrar una cuenta de Zoom
  if (url.pathname === '/config' && req.method === 'POST') {
    const m = await leerCuerpo(req);
    const config = leerConfig();
    const id = String(m.id || '');
    if (m.accion === 'borrar') {
      if (zoomDeseado && zoomDeseado.cuenta === id) return json(res, { error: 'Esa cuenta se está usando en la reunión actual' }, 400);
      config.cuentas = config.cuentas.filter(x => x.id !== id);
      if (config.ultima === id) config.ultima = config.cuentas[0] ? config.cuentas[0].id : '';
      if (!guardarConfig(config)) return json(res, { error: NO_GUARDADO }, 500);
      registro('Cuenta de Zoom borrada');
      return json(res, { ok: true });
    }
    const nombre = textoLimpio(m.nombre, 60);
    const sdkKey = textoLimpio(m.sdkKey, 200), sdkSecret = textoLimpio(m.sdkSecret, 200);
    if (!nombre) return json(res, { error: 'Falta el nombre' }, 400);
    if (config.cuentas.some(x => x.id !== id && x.nombre.toLowerCase() === nombre.toLowerCase())) return json(res, { error: 'Ya hay una cuenta con ese nombre' }, 400);
    const existente = id && buscarCuenta(config, id);
    if (existente) {
      // Al modificar, las credenciales vacías quedan como estaban
      existente.nombre = nombre;
      if (sdkKey) existente.sdkKey = sdkKey;
      if (sdkSecret) existente.sdkSecret = sdkSecret;
    } else {
      if (!sdkKey || !sdkSecret) return json(res, { error: 'Faltan el Client ID o el Client Secret' }, 400);
      if (config.cuentas.length >= MAX_CUENTAS) return json(res, { error: 'Demasiadas cuentas' }, 400);
      const nueva = { id: crypto.randomBytes(6).toString('hex'), nombre, sdkKey, sdkSecret };
      config.cuentas.push(nueva);
      if (!config.ultima) config.ultima = nueva.id;
    }
    if (!guardarConfig(config)) return json(res, { error: NO_GUARDADO }, 500);
    registro(`Cuenta de Zoom ${existente ? 'modificada' : 'agregada'}: ${nombre}`);
    return json(res, { ok: true });
  }

  if (url.pathname === '/firma') {
    const config = leerConfig();
    const cuenta = buscarCuenta(config, url.searchParams.get('cuenta') || (zoomDeseado && zoomDeseado.cuenta) || config.ultima);
    if (!cuenta) return json(res, { error: 'Falta elegir la cuenta de Zoom' }, 400);
    const reunion = (url.searchParams.get('reunion') || '').replace(/\D/g, '');
    if (!reunion) return json(res, { error: 'Falta el número de reunión' }, 400);
    return json(res, { firma: firmar(reunion, cuenta) });
  }

  responder(res, 404, 'text/plain', 'No encontrado');
}

// ---- Estado compartido: lista de participantes, cronómetro y mensaje ----
let lista = { conectado: false, participantes: [] };
// Cronómetro. Modos:
//  - 'asc'  : cuenta hacia adelante.
//  - 'reg'  : cuenta regresiva desde `duracion`.
//  - 'hora' : cuenta regresiva hasta una hora del día (`hora` = "HH:MM").
// En los modos regresivos, al pasar de 0 sigue contando el tiempo excedido.
// objetivo: tiempo asignado opcional del modo Cronómetro (0 = sin objetivo); al pasarlo se ve como tiempo excedido
const crono = { modo: 'asc', duracion: 10 * 60000, hora: '', objetivo: 0, corriendo: false, desde: 0, acumulado: 0 }; // ms
let mensaje = null; // { id, texto }
const MAX_MENSAJE = 128;
let ultimaAlerta = 0;

// Solo se guardan campos conocidos, con tipo y largo controlados, y como mucho 2000 personas.
// Los nombres los escribe cada participante en Zoom: se recortan y se quitan caracteres de control
// (en las pantallas se muestran siempre como texto, nunca como HTML).
const MICS = ['sin', 'cerrado', 'abierto'];
function limpiarParticipantes(lista) {
  if (!Array.isArray(lista)) return [];
  return lista.slice(0, 2000).map(p => ({
    id: Number.isFinite(Number(p && p.id)) ? Number(p.id) : 0,
    nombre: String((p && p.nombre) || '(sin nombre)').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 120),
    mano: !!(p && p.mano),
    manoDesde: Number.isFinite(Number(p && p.manoDesde)) ? Number(p.manoDesde) : null,
    reaccion: Number.isFinite(Number(p && p.reaccion)) ? Number(p.reaccion) : 0,
    mic: MICS.includes(p && p.mic) ? p.mic : 'sin',
  }));
}
// ---- Ajustes de la pantalla del orador, guardados en cada cuenta de Zoom ----
// Tamaños, hora actual y cronómetro (modo, minutos, hora de fin, tiempo asignado) se guardan en
// privado/config.json para cada "perfil": cada cuenta de Zoom (cuenta.ajustes) y la reunión
// abierta en la app de Zoom, que cuenta como una más (config.ajustesApp). Sobreviven a reinicios y actualizaciones.
// Quien usa solo el cronómetro, sin haber conectado nunca Zoom, tiene los suyos (config.ajustesCrono).
// Al arrancar se aplican los del último perfil usado (config.ultimoPerfil: id de cuenta, 'app' o 'crono').
const PERFILES_PROPIOS = { app: 'ajustesApp', crono: 'ajustesCrono' }; // los que no son una cuenta → dónde se guardan
let perfilAjustes = '';
let esperaAjustes = null;
function guardarAjustes(ahora = false) {
  const guardar = () => {
    esperaAjustes = null;
    const config = leerConfig();
    const propio = PERFILES_PROPIOS[perfilAjustes];
    const cuenta = propio ? null : buscarCuenta(config, perfilAjustes);
    if (!propio && !cuenta) return;
    const antes = (cuenta ? cuenta.ajustes : config[propio]) || {};
    const ajustes = {
      escala, escalaCrono, horaActual, modo: crono.modo, hora: crono.hora, objetivo: Math.round(crono.objetivo / 1000),
      // en modo "hora de fin" la duración se calcula sola: se guardan los minutos de la regresiva
      minutos: crono.modo === 'reg' ? Math.round(crono.duracion / 60000) : (antes.minutos || 10),
    };
    if (cuenta) cuenta.ajustes = ajustes; else config[propio] = ajustes;
    config.ultimoPerfil = perfilAjustes;
    guardarConfig(config);
  };
  if (ahora) { if (esperaAjustes) { clearTimeout(esperaAjustes); guardar(); } return; }
  clearTimeout(esperaAjustes);
  esperaAjustes = setTimeout(guardar, 1000); // varios toques seguidos → una sola escritura
}
function aplicarAjustes(a) {
  if (!a) return;
  const tamaño = v => (Number(v) >= 0.5 && Number(v) <= 3 ? Math.round(Number(v) * 10) / 10 : 1);
  escala = tamaño(a.escala);
  escalaCrono = tamaño(a.escalaCrono);
  horaActual = a.horaActual === true;
  // El cronómetro solo se cambia si está detenido y en cero (no se pisa uno en uso)
  if (!crono.corriendo && crono.acumulado === 0) {
    if (['asc', 'reg', 'hora'].includes(a.modo)) crono.modo = a.modo;
    if (Number(a.minutos) > 0 && Number(a.minutos) <= 24 * 60) crono.duracion = Math.round(Number(a.minutos) * 60000);
    crono.hora = /^([01]\d|2[0-3]):[0-5]\d$/.test(a.hora || '') ? a.hora : '';
    crono.objetivo = segundosObjetivo(a.objetivo) * 1000;
  }
}
let escala = 1;      // tamaño de letra de la lista en las pantallas del orador (compartido: 0.5 a 3)
let escalaCrono = 1; // tamaño del cronómetro en las pantallas del orador (compartido: 0.5 a 3)
let horaActual = false; // mostrar la hora actual debajo del cronómetro del orador (compartido)
// Solo cronómetro: las pantallas del orador muestran el cronómetro y los mensajes, sin los participantes.
// No toca la conexión con Zoom (la lista vuelve en el acto) y sirve igual sin ninguna reunión. Es del
// momento, como el mensaje: no se guarda en los ajustes; al abrir el programa se ven los participantes.
let soloCrono = false;

// Tiempo asignado en segundos (0 a 24 h); cualquier otra cosa = sin objetivo
const segundosObjetivo = v => { const n = Math.round(Number(v)); return n > 0 && n <= 24 * 3600 ? n : 0; };
const transcurrido = () => crono.acumulado + (crono.corriendo ? Date.now() - crono.desde : 0);
// Pasar a otro perfil: lo pendiente queda guardado en el anterior y se ponen los ajustes del nuevo
// (si el nuevo todavía no tiene, sigue con los actuales y desde ahí se guardan en él)
function cambiarPerfil(perfil) {
  if (perfil === perfilAjustes) return;
  guardarAjustes(true);
  perfilAjustes = perfil;
  const config = leerConfig();
  const propio = PERFILES_PROPIOS[perfil];
  const cuenta = propio ? null : buscarCuenta(config, perfil);
  aplicarAjustes(propio ? config[propio] : cuenta ? cuenta.ajustes : null);
  if (config.ultimoPerfil !== perfil) { config.ultimoPerfil = perfil; guardarConfig(config); }
}
{
  const config = leerConfig();
  const ultimo = PERFILES_PROPIOS[config.ultimoPerfil] || buscarCuenta(config, config.ultimoPerfil || '') ? config.ultimoPerfil
    : (buscarCuenta(config, config.ultima || '') ? config.ultima : '');
  if (ultimo) cambiarPerfil(ultimo);
}

// Se envía el tiempo transcurrido (no la hora), así no importa si el reloj
// del dispositivo del orador está desfasado: cada pantalla cuenta desde ahí.
// Próxima vez que el reloj de esta PC marque "HH:MM" (hoy; mañana si ya pasó hace más de 1 hora)
function proximaHora(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const f = new Date(); f.setHours(h, m, 0, 0);
  if (f.getTime() < Date.now() - 3600000) f.setDate(f.getDate() + 1);
  return f.getTime();
}

// ---- Dispositivos de la red: cada uno nuevo hay que aprobarlo desde el puente ----
// Dos roles:
//  - 'orador'    : solo ve la pantalla del orador.
//  - 'asistente' : además maneja el cronómetro y los mensajes (no puede conectar Zoom
//                  ni aprobar dispositivos).
// Todos entran por la misma dirección. El ANFITRIÓN decide el rol al aprobar cada
// dispositivo, y el dispositivo entra siempre en ese rol (lo controla el servidor).
// Cada navegador genera un identificador secreto y lo guarda. Aquí solo se guarda su
// huella (SHA-256) en dispositivos.json, nunca el identificador.
const ROLES = ['orador', 'asistente'];
const ARCHIVO_DISP = path.join(PRIVADO, 'dispositivos.json');
let aprobados = (() => {
  const leida = leerJSON(ARCHIVO_DISP, registro);
  const lista = Array.isArray(leida) ? leida : [];
  const porHuella = new Map(); // un rol por dispositivo (si había repetidos, queda el último)
  // Versiones anteriores a la 1.3.0 guardaban en "nombre" el tipo de aparato (ej. "Android · Chrome")
  for (const a of lista) porHuella.set(a.huella, { rol: 'orador', equipo: a.equipo || a.nombre, ...a });
  return [...porHuella.values()];
})();
const guardarAprobados = () => guardarJSON(ARCHIVO_DISP, aprobados, registro);
// Dispositivos que estuvieron aprobados y se quitaron: si vuelven a pedir acceso (el mismo navegador),
// su ficha viene con el nombre y el rol que tenían. Solo la huella, nunca el identificador.
const ARCHIVO_ANTERIORES = path.join(PRIVADO, 'dispositivos-anteriores.json');
let anteriores = (() => {
  const l = leerJSON(ARCHIVO_ANTERIORES, registro);
  return Array.isArray(l) ? l : [];
})();
function recordarAnterior(a) {
  anteriores = [{ huella: a.huella, nombre: a.nombre, rol: a.rol, equipo: a.equipo, hasta: new Date().toISOString() },
    ...anteriores.filter(x => x.huella !== a.huella)].slice(0, 50);
  guardarJSON(ARCHIVO_ANTERIORES, anteriores, registro);
}
// Los aprobados no son eternos: se recuerdan mientras no pasen DIAS_RECUERDO sin conectarse. Al volver
// antes entran solos; después tienen que pedir acceso de nuevo (con su nombre y su rol ya propuestos).
// a.visto = última vez que estuvo conectado (con una hora de margen, para no escribir a cada rato).
const DIAS_RECUERDO = 45;
if (aprobados.some(a => !Date.parse(a.visto))) { // versiones anteriores a la 1.10.0: el plazo empieza a correr ahora
  for (const a of aprobados) if (!Date.parse(a.visto)) a.visto = new Date().toISOString();
  guardarAprobados();
}
function marcarVisto(huella) {
  const a = aprobados.find(x => x.huella === huella);
  if (!a || Math.abs(Date.now() - Date.parse(a.visto)) < 3600000) return;
  a.visto = new Date().toISOString();
  guardarAprobados();
}
function olvidarViejos() {
  const conectados = new Set([...clientes].map(w => w.huella));
  const viejos = aprobados.filter(a => !conectados.has(a.huella) && Date.now() - Date.parse(a.visto) > DIAS_RECUERDO * 86400000);
  if (!viejos.length) return;
  aprobados = aprobados.filter(a => !viejos.includes(a));
  guardarAprobados();
  for (const a of viejos) { recordarAnterior(a); registro(`Olvidado: ${a.nombre} (más de ${DIAS_RECUERDO} días sin conectarse)`); }
  avisarPuente();
}
const huellaDe = id => crypto.createHash('sha256').update(id).digest('hex');
// Código de 4 cifras que se ve en ambas pantallas, para saber qué dispositivo se aprueba
const codigoDe = h => String(parseInt(h.slice(0, 8), 16) % 10000).padStart(4, '0');
const idPublico = a => a.huella.slice(0, 16);
const NOMBRE_PC = textoLimpio(os.hostname(), 40);   // los dispositivos ven a qué PC se conectan
const nombreDisp = t => textoLimpio(t, 40);          // nombre coloquial ("Tablet del orador")

const clientes = new Set();   // dispositivos aprobados y conectados (ws.huella, ws.rol)
const pendientes = new Map(); // clave → { ws, huella, nombre (propuesto), equipo, ip, codigo }
const rechazados = new Set(); // huellas rechazadas mientras el programa está abierto
const MAX_PENDIENTES = 10;      // en total
const MAX_PENDIENTES_POR_IP = 2; // así nadie puede ocupar todos los lugares de espera
setInterval(olvidarViejos, 3600000);
const contar = rol => [...clientes].filter(w => w.rol === rol).length;

const estado = () => ({
  tipo: 'estado', ...lista,
  oradores: contar('orador'),
  asistentes: contar('asistente'),
  crono: {
    modo: crono.modo, hora: crono.hora, corriendo: crono.corriendo,
    transcurrido: transcurrido(), duracion: crono.duracion, objetivo: crono.objetivo,
    // Modo hora antes de iniciar: cuánto falta para esa hora (para mostrarlo en vivo)
    falta: crono.modo === 'hora' && crono.hora ? proximaHora(crono.hora) - Date.now() : null,
  },
  mensaje,
  escala,
  escalaCrono,
  horaActual,
  soloCrono,
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
// El estado va solo a los dispositivos aprobados; el puente además recibe los dispositivos.
function repartir() {
  const texto = JSON.stringify(estado());
  for (const c of clientes) if (c.readyState === 1) c.send(texto);
  avisarPuente();
}
function avisarPuente() {
  actualizarBandeja();
  if (!puentes.size) return;
  // IP actual de cada dispositivo conectado (puede no ser la que tenía al aprobarlo)
  const conectados = new Map([...clientes].map(w => [w.huella, w.ip]));
  const texto = JSON.stringify({
    ...estado(),
    dispositivos: {
      pendientes: [...pendientes].map(([clave, p]) => ({ clave, nombre: p.nombre, equipo: p.equipo, ip: p.ip, codigo: p.codigo, anterior: p.anterior })),
      aprobados: aprobados.map(a => ({
        id: idPublico(a), rol: a.rol, nombre: a.nombre, equipo: a.equipo, ip: conectados.get(a.huella) || a.ip, desde: a.desde, conectado: conectados.has(a.huella),
        codigo: codigoDe(a.huella), visto: a.visto,
      })),
      diasRecuerdo: DIAS_RECUERDO,
    },
    cambioIP,
    zoom, motorListo: !!(motorWs && motorWs.readyState === 1),
    versionNueva: hayVersionNueva(),
    actualizacion,
  });
  for (const p of puentes) if (p.readyState === 1) p.send(texto);
}

// Echar a las conexiones de un dispositivo (al quitarlo o cambiarle el rol)
function desconectar(huella, aviso) {
  for (const w of clientes) {
    if (w.huella === huella) { w.send(JSON.stringify(aviso)); w.close(); }
  }
}

function procesarDispositivo(m) {
  const p = pendientes.get(m.clave);
  if (m.accion === 'aceptar' && p && ROLES.includes(m.rol)) {
    pendientes.delete(m.clave);
    const nombre = nombreDisp(m.nombre) || p.nombre || p.equipo;
    aprobados.push({ huella: p.huella, rol: m.rol, nombre, equipo: p.equipo, ip: p.ip, desde: new Date().toISOString(), visto: new Date().toISOString() });
    guardarAprobados();
    Object.assign(p.ws, { rol: m.rol, nombre });
    registro(`Aprobado como ${m.rol}: ${nombre} (${p.equipo}, ${p.ip})`);
    admitir(p.ws);
  }
  if (m.accion === 'rechazar' && p) {
    pendientes.delete(m.clave);
    rechazados.add(p.huella);
    registro(`Rechazado: ${p.nombre || p.equipo} (${p.ip})`);
    p.ws.send(JSON.stringify({ tipo: 'rechazado' }));
    p.ws.close();
  }
  const a = aprobados.find(x => idPublico(x) === m.id);
  if (m.accion === 'quitar' && a) {
    aprobados = aprobados.filter(x => x !== a);
    guardarAprobados();
    recordarAnterior(a);
    desconectar(a.huella, { tipo: 'revocado' });
    registro(`Quitado: ${a.nombre}`);
  }
  if (m.accion === 'renombrar' && a && nombreDisp(m.nombre)) {
    const antes = a.nombre;
    a.nombre = nombreDisp(m.nombre);
    guardarAprobados();
    // El dispositivo lo ve en el acto (y lo recuerda para proponerlo si alguna vez pide acceso de nuevo)
    for (const w of clientes) if (w.huella === a.huella) { w.nombre = a.nombre; w.send(JSON.stringify({ tipo: 'nombre', nombre: a.nombre })); }
    registro(`Renombrado: ${antes} → ${a.nombre}`);
  }
  if (m.accion === 'cambiarRol' && a && ROLES.includes(m.rol) && a.rol !== m.rol) {
    a.rol = m.rol;
    guardarAprobados();
    // Sin cortar la conexión: el dispositivo cambia de vista en el acto
    for (const w of clientes) if (w.huella === a.huella) { w.rol = m.rol; w.send(JSON.stringify({ tipo: 'rol', rol: m.rol })); }
    registro(`Rol cambiado a ${m.rol}: ${a.nombre}`);
  }
}

// Órdenes que llegan desde el puente (solo esta PC)
function procesarOrden(m) {
  switch (m.tipo) {
    case 'lista':
      lista = { conectado: !!m.conectado, participantes: limpiarParticipantes(m.participantes) };
      break;
    case 'crono':
      if (m.accion === 'configurar') {
        // Cambiar de modo o de valor deja el cronómetro detenido y en cero
        if (['asc', 'reg', 'hora'].includes(m.modo)) crono.modo = m.modo;
        const min = Number(m.minutos);
        if (min > 0 && min <= 24 * 60) crono.duracion = Math.round(min * 60000);
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(m.hora || '')) crono.hora = m.hora;
        Object.assign(crono, { corriendo: false, acumulado: 0 });
        guardarAjustes();
      }
      if (m.accion === 'iniciar' && !crono.corriendo) {
        // Modo hora: la cuenta siempre termina a esa hora, aunque se haya pausado
        if (crono.modo === 'hora') {
          if (!crono.hora) return;
          crono.duracion = proximaHora(crono.hora) - Date.now() + crono.acumulado;
        }
        crono.corriendo = true; crono.desde = Date.now();
      }
      if (m.accion === 'parar' && crono.corriendo) { crono.acumulado = transcurrido(); crono.corriendo = false; }
      if (m.accion === 'reiniciar') { crono.acumulado = 0; crono.corriendo = false; }
      // El tiempo asignado se puede cambiar en cualquier momento, sin detener el cronómetro
      if (m.accion === 'objetivo') { crono.objetivo = segundosObjetivo(m.segundos) * 1000; guardarAjustes(); }
      break;
    case 'mensaje': {
      const texto = String(m.texto || '').trim().slice(0, MAX_MENSAJE);
      mensaje = texto ? { id: Date.now(), texto } : null;
      break;
    }
    case 'borrarMensaje':
      mensaje = null;
      break;
    case 'dispositivo':
      procesarDispositivo(m);
      break;
    case 'escala': {
      // Tamaño de letra (lista) o del cronómetro del orador: lo cambian puente, asistentes y orador
      const actual = m.que === 'crono' ? escalaCrono : escala;
      const nueva = m.accion === 'mas' ? actual + 0.1 : m.accion === 'menos' ? actual - 0.1 : m.accion === 'normal' ? 1 : actual;
      const limitada = Math.min(3, Math.max(0.5, Math.round(nueva * 10) / 10));
      if (m.que === 'crono') escalaCrono = limitada; else escala = limitada;
      guardarAjustes();
      break;
    }
    case 'horaActual':
      // Mostrar u ocultar la hora actual debajo del cronómetro del orador
      horaActual = m.valor === true;
      guardarAjustes();
      break;
    case 'soloCrono': {
      // Solo cronómetro (sin participantes) o la pantalla completa del orador
      const valor = m.valor === true;
      if (valor === soloCrono) return;
      soloCrono = valor;
      registro(soloCrono ? 'Pantalla del orador: solo cronómetro' : 'Pantalla del orador: participantes y cronómetro');
      if (soloCrono && !perfilAjustes) cambiarPerfil('crono'); // sin cuentas: los ajustes también se guardan
      // Sin la lista a la vista no hace falta avisar que no se puede leer; al volver a mostrarla, sí
      if (soloCrono) clearInterval(repetirAlertaApp);
      else if (appSinLeer) alertarApp(zoom.detalle);
      break;
    }
    case 'destacar':
      // Volver a destacar el mensaje actual en las pantallas del orador (aviso de un momento)
      if (!mensaje) return;
      registro('Mensaje destacado de nuevo');
      for (const c of clientes) if (c.readyState === 1) c.send('{"tipo":"destacar"}');
      return;
    case 'zoom':
      if (m.accion === 'conectar' && m.modo === 'app') { usarAppZoom(); break; }
      if (m.accion === 'conectar') {
        if (lectorApp) dejarAppZoom();
        const reunion = String(m.reunion || '').replace(/\D/g, '');
        if (!reunion) return;
        const config = leerConfig();
        const cuenta = buscarCuenta(config, String(m.cuenta || ''));
        if (!cuenta) { zoom = { estado: 'error', detalle: 'Elegí la cuenta de Zoom (congregación)', reunion: '', cuenta: '' }; break; }
        zoomDeseado = { reunion, clave: String(m.clave || '').slice(0, 64), nombre: textoLimpio(m.nombre, 60) || 'Panel orador', cuenta: cuenta.id };
        // Recordar la cuenta elegida y los datos de su reunión para la próxima vez
        Object.assign(cuenta, { reunion, clave: zoomDeseado.clave, nombreReunion: zoomDeseado.nombre });
        // Reuniones usadas con esta cuenta (número + código), la más reciente primero: suelen repetirse
        cuenta.reuniones = [{ reunion, clave: zoomDeseado.clave },
          ...(Array.isArray(cuenta.reuniones) ? cuenta.reuniones : []).filter(x => x && x.reunion !== reunion)].slice(0, 12);
        config.ultima = cuenta.id;
        guardarConfig(config);
        cambiarPerfil(cuenta.id); // después de guardar: lee y escribe config.json por su cuenta
        zoom = { estado: 'conectando', detalle: '', reunion, cuenta: cuenta.nombre };
        registro(`Conectar a la reunión ${reunion} (cuenta ${cuenta.nombre})`);
        enviarAlMotor({ tipo: 'zoom', accion: 'conectar', ...zoomDeseado });
      }
      if (m.accion === 'salir' && lectorApp) { dejarAppZoom(); break; }
      if (m.accion === 'salir') {
        zoomDeseado = null;
        registro('Salir de la reunión');
        enviarAlMotor({ tipo: 'zoom', accion: 'salir' });
        // Sin motor conectado no hay de qué salir: queda desconectado (si no, quedaría "esperando")
        if (!(motorWs && motorWs.readyState === 1)) zoom = { estado: 'desconectado', detalle: '', reunion: '', cuenta: '' };
      }
      break;
    case 'alerta': {
      // "Llamar la atención": un destello rojo en las pantallas del orador. Es un aviso de
      // un solo momento (no forma parte del estado), y como mucho uno cada 2 segundos.
      if (Date.now() - ultimaAlerta < 2000) return;
      ultimaAlerta = Date.now();
      registro('Llamada de atención al orador');
      // El orador destella entero; asistentes y puente ven un aviso discreto de que ocurrió
      for (const c of clientes) if (c.readyState === 1) c.send('{"tipo":"alerta"}');
      for (const p of puentes) if (p.readyState === 1) p.send('{"tipo":"alerta"}');
      return;
    }
    default:
      return;
  }
  repartir();
}

// ---- Puente: tablero del anfitrión. Puede haber varias pestañas; recargarlas no afecta nada ----
const puentes = new Set();
function conectarPuente(ws) {
  puentes.add(ws);
  avisarPuente();
  ws.on('message', msg => {
    const m = leerObjeto(msg);
    if (!m) return;
    if (m.tipo === 'lista') return; // la lista de Zoom solo la manda el motor
    // Actualizar el programa: solo desde el puente (nunca un asistente)
    if (m.tipo === 'actualizacion') return m.accion === 'instalar' ? actualizarPrograma() : buscarActualizacion();
    procesarOrden(m);
  });
  ws.on('close', () => { puentes.delete(ws); setTimeout(alCerrarPuente, 3000); }); // 3 s: una recarga no cuenta
}

// ---- Motor de Zoom: ventana oculta de Edge que el programa abre y vigila ----
// Es la única que habla con Zoom. Si se cae, el programa la vuelve a abrir y, si había
// una reunión en curso, vuelve a entrar solo.
let zoom = { estado: 'desconectado', detalle: '', reunion: '', cuenta: '' }; // cuenta = nombre de la congregación
let zoomDeseado = null; // la reunión pedida por el anfitrión (para reentrar si el motor se reinicia)
let motorWs = null;
function enviarAlMotor(obj) {
  if (motorWs && motorWs.readyState === 1) motorWs.send(JSON.stringify(obj));
  else zoom = { ...zoom, estado: 'esperando', detalle: 'El motor de Zoom se está iniciando…' };
}
// ---- Reunión abierta (modo 'app', sin credenciales): leer la lista de la app de Zoom de esta PC (ver lector-zoom.js) ----
let lectorApp = null;
const TEXTO_APP = {
  sinZoom: 'Abrí la aplicación de Zoom y entrá a la reunión',
  sinReunion: 'Entrá a la reunión con la aplicación de Zoom de esta PC',
  flotante: 'Agrandá la ventana de la reunión de Zoom (achicada a la ventanita flotante no se puede leer)',
  sinPanel: 'En la reunión de Zoom, abrí "Participantes"',
  error: 'No se pudo leer la reunión abierta en Zoom',
};
function usarAppZoom() {
  if (lectorApp) return;
  if (zoomDeseado || ['conectado', 'conectando'].includes(zoom.estado)) enviarAlMotor({ tipo: 'zoom', accion: 'salir' });
  zoomDeseado = null;
  cambiarPerfil('app');
  registro('Conectarse a la reunión abierta en la app de Zoom (sin credenciales)');
  zoom = { estado: 'esperando', detalle: 'Buscando la reunión abierta en Zoom…', reunion: '', cuenta: 'Reunión abierta', modo: 'app' };
  lista = { conectado: false, participantes: [] };
  const entorno = { ...process.env }; delete entorno.PSModulePath;
  lectorApp = iniciarLector({
    entorno, registro,
    alLeer: ({ estado: e, detalle, participantes }) => {
      if (!lectorApp) return;
      const ok = e === 'ok';
      const nuevo = { estado: ok ? 'conectado' : 'esperando', detalle: ok ? '' : (TEXTO_APP[e] || e) + (e === 'error' && detalle ? ` (${detalle})` : ''), reunion: '', cuenta: 'Reunión abierta', modo: 'app' };
      if (nuevo.estado !== zoom.estado || nuevo.detalle !== zoom.detalle) registro(`Reunión abierta: ${nuevo.estado}${nuevo.detalle ? ' (' + nuevo.detalle + ')' : ''}`);
      // Se estaba leyendo y se dejó de poder (ventana achicada, Participantes cerrado, Zoom cerrado):
      // la pantalla del orador queda sin lista, así que se avisa también desde el ícono junto al reloj
      // (con "solo cronómetro" nadie está viendo la lista: se avisa recién al volver a mostrarla)
      if (zoom.estado === 'conectado' && !ok) { appSinLeer = true; if (!soloCrono) alertarApp(nuevo.detalle); }
      if (ok) { appSinLeer = false; clearInterval(repetirAlertaApp); }
      zoom = nuevo;
      procesarOrden({ tipo: 'lista', conectado: ok, participantes });
    },
  });
  repartir();
}
// Se dejó de leer la reunión: notificación de Windows y el panel al frente (restaurado o abierto).
// Mientras siga sin leerse, la notificación se repite cada minuto.
let repetirAlertaApp = null, appSinLeer = false; // appSinLeer: se estaba leyendo y se dejó de poder
function alertarApp(detalle) {
  const texto = `Dejó de leer la reunión: ${detalle}.`;
  if (bandeja) bandeja.enviar('alerta ' + texto);
  if (!puentes.size) abrirPanel();
  clearInterval(repetirAlertaApp);
  repetirAlertaApp = setInterval(() => {
    if (!lectorApp || zoom.estado === 'conectado') return clearInterval(repetirAlertaApp);
    if (bandeja) bandeja.enviar(`aviso Sigue sin leer la reunión: ${zoom.detalle}.`);
  }, 60000);
}
function dejarAppZoom() {
  clearInterval(repetirAlertaApp);
  appSinLeer = false;
  if (!lectorApp) return;
  lectorApp.detener(); lectorApp = null;
  registro('Desconectarse de la reunión abierta');
  zoom = { estado: 'desconectado', detalle: '', reunion: '', cuenta: '' };
  lista = { conectado: false, participantes: [] };
  repartir();
}

function conectarMotor(ws) {
  if (motorWs && motorWs.readyState === 1) motorWs.close(); // un solo motor
  motorWs = ws;
  registro('Motor de Zoom conectado');
  // Si había una reunión pedida (por ejemplo, el motor se reinició), volver a entrar
  if (zoomDeseado) enviarAlMotor({ tipo: 'zoom', accion: 'conectar', ...zoomDeseado });
  ws.on('message', msg => {
    const m = leerObjeto(msg);
    if (!m) return;
    if (lectorApp) return; // reunión abierta (modo 'app'): el motor no manda
    if (m.tipo === 'lista') return procesarOrden(m);
    if (m.tipo === 'zoomEstado') {
      zoom = { estado: String(m.estado), detalle: String(m.detalle || '').slice(0, 300), reunion: zoomDeseado ? zoomDeseado.reunion : '', cuenta: zoomDeseado ? zoom.cuenta : '' };
      registro(`Zoom: ${zoom.estado}${zoom.detalle ? ' (' + zoom.detalle + ')' : ''}`);
      // Error, o la reunión terminó / echaron al panel: no reintentar por cuenta propia
      if (zoom.estado === 'error' || (zoom.estado === 'desconectado' && zoom.detalle)) zoomDeseado = null;
      avisarPuente();
    }
  });
  ws.on('close', () => {
    if (motorWs !== ws) return;
    motorWs = null;
    registro('Motor de Zoom desconectado');
    if (lectorApp) return;
    lista = { conectado: false, participantes: [] };
    zoom = { ...zoom, estado: zoomDeseado ? 'esperando' : 'desconectado', detalle: zoomDeseado ? 'Reiniciando el motor de Zoom…' : '' };
    repartir();
  });
  avisarPuente();
}

// Navegador para el motor: Edge (viene con Windows) o, si no está, Chrome
function buscarNavegador() {
  const bases = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const candidatos = [];
  for (const b of bases) {
    candidatos.push(path.join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    candidatos.push(path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  }
  return candidatos.find(c => fs.existsSync(c));
}
// Una carpeta de perfil por puerto: dos copias del programa nunca comparten (ni se cierran) el motor
const PERFIL_MOTOR = path.join(PRIVADO, `motor-perfil-${PORT}`);
let motorProceso = null, cerrando = false;

// Cerrar motores que hayan quedado de una ejecución anterior (se reconocen por su carpeta de perfil)
function cerrarMotoresViejos() {
  return new Promise(ok => {
    // Los de este puerto y los de versiones anteriores (carpeta "motor-perfil" sin puerto)
    const propio = PERFIL_MOTOR.replace(/'/g, "''");
    const viejo = path.join(CARPETA, 'motor-perfil').replace(/'/g, "''");
    const viejoPuerto = path.join(CARPETA, `motor-perfil-${PORT}`).replace(/'/g, "''");
    execFile('powershell.exe', ['-NoProfile', '-Command',
      `Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" | Where-Object { $_.CommandLine -and ($_.CommandLine.Contains('${propio}') -or $_.CommandLine.Contains('${viejoPuerto}') -or $_.CommandLine.Contains('${viejo}"') -or $_.CommandLine.Contains('${viejo} ') -or $_.CommandLine.EndsWith('${viejo}')) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`],
      { windowsHide: true }, () => {
        for (const d of ['motor-perfil', `motor-perfil-${PORT}`]) { try { fs.rmSync(path.join(CARPETA, d), { recursive: true, force: true }); } catch { /* en uso */ } }
        ok();
      });
  });
}

// Antes de abrir el motor se borra todo su perfil MENOS la caché web, donde queda guardado el
// SDK de Zoom (así arranca rápido sin volver a descargarlo). Nada más se acumula entre usos.
const CONSERVAR = new Set(['Cache', 'Code Cache']);
function limpiarPerfilMotor() {
  if (!fs.existsSync(PERFIL_MOTOR)) return;
  for (const e of fs.readdirSync(PERFIL_MOTOR)) {
    const ruta = path.join(PERFIL_MOTOR, e);
    if (e === 'Default') {
      for (const d of fs.readdirSync(ruta)) {
        if (!CONSERVAR.has(d)) { try { fs.rmSync(path.join(ruta, d), { recursive: true, force: true }); } catch { /* en uso */ } }
      }
    } else {
      try { fs.rmSync(ruta, { recursive: true, force: true }); } catch { /* en uso */ }
    }
  }
}

function lanzarMotor() {
  if (cerrando || process.env.SIN_MOTOR) return;
  const nav = buscarNavegador();
  if (!nav) {
    zoom = { estado: 'error', detalle: 'No se encontró Microsoft Edge ni Google Chrome para conectar con Zoom.', reunion: '' };
    registro(zoom.detalle);
    return;
  }
  try { limpiarPerfilMotor(); } catch { /* en uso: se abre con lo que haya */ }
  motorProceso = spawn(nav, [
    '--headless=new', `--user-data-dir=${PERFIL_MOTOR}`, '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    // Caché web con tope de 100 MB (ahí queda el SDK de Zoom, para arrancar rápido)
    '--disk-cache-size=104857600',
    // Liviano: sin actualizar componentes ni descargar modelos, sin extensiones ni tráfico de fondo
    '--disable-component-update', '--disable-extensions', '--disable-sync', '--disable-background-networking',
    '--disable-default-apps', '--disable-breakpad', '--disable-domain-reliability', '--no-pings',
    '--disable-features=Translate,OptimizationHints,MediaRouter,EdgeCollections,msEdgeLanguageDetection',
    `http://localhost:${PORT}/motor`,
  ], { stdio: 'ignore', windowsHide: true });
  registro(`Motor de Zoom iniciado (${path.basename(nav)})`);
  motorProceso.on('error', e => { // no se pudo abrir (o cerrar)
    registro(`Error con el motor de Zoom: ${e.message}`);
    if (motorProceso && !motorProceso.pid) { motorProceso = null; if (!cerrando) setTimeout(lanzarMotor, 10000); }
  });
  motorProceso.on('exit', () => {
    motorProceso = null;
    if (cerrando) return;
    registro('El motor de Zoom se cerró: se vuelve a abrir');
    setTimeout(lanzarMotor, 3000);
  });
}

// Al cerrar la ventana negra (o Ctrl+C) se cierra también el motor: sale de la reunión
// Orden: 1) el motor SALE de la reunión (así Zoom no deja un "Panel orador" fantasma),
// 2) se espera su confirmación (hasta 2,5 s), 3) recién entonces se cierra el motor.
function alCerrar() {
  if (cerrando) return;
  cerrando = true;
  registro('Cerrando el programa: el panel sale de la reunión');
  guardarAjustes(true);
  if (lectorApp) lectorApp.detener();
  if (bandeja) bandeja.cerrar();
  // Las ventanas del panel se cierran solas (si no, quedarían diciendo "sin conexión")
  for (const p of puentes) if (p.readyState === 1) p.send('{"tipo":"cerrar"}');
  const matarMotor = () => {
    if (ventanaProceso) { try { execFile('taskkill', ['/PID', String(ventanaProceso.pid), '/T', '/F'], { windowsHide: true }); } catch { /* ya cerrada */ } }
    if (motorProceso) { try { execFile('taskkill', ['/PID', String(motorProceso.pid), '/T', '/F'], { windowsHide: true }); } catch { /* ya cerrado */ } }
    setTimeout(() => process.exit(0), 400);
  };
  if (motorWs && motorWs.readyState === 1 && zoom.estado !== 'desconectado') {
    motorWs.on('message', msg => { try { if (JSON.parse(msg).estado === 'desconectado') matarMotor(); } catch { /* ignorar */ } });
    motorWs.send(JSON.stringify({ tipo: 'zoom', accion: 'salir' }));
    setTimeout(matarMotor, 2500);
  } else {
    matarMotor();
  }
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, alCerrar);

// Vigilancia del motor: si su ventana sigue abierta pero no está conectada hace 15 s
// (por ejemplo, quedó detenida), se cierra y se abre una nueva.
let motorSinConexionDesde = 0;
setInterval(() => {
  if (cerrando || process.env.SIN_MOTOR || !motorProceso) return;
  if (motorWs && motorWs.readyState === 1) { motorSinConexionDesde = 0; return; }
  if (!motorSinConexionDesde) motorSinConexionDesde = Date.now();
  if (Date.now() - motorSinConexionDesde > 15000) {
    motorSinConexionDesde = 0;
    registro('El motor de Zoom no responde: se reinicia');
    try { execFile('taskkill', ['/PID', String(motorProceso.pid), '/T', '/F'], { windowsHide: true }); } catch { /* ya cerrado */ }
  }
}, 5000);

const quien = ws => `${ws.rol || 'dispositivo'} · código ${ws.huella ? codigoDe(ws.huella) : '?'} · ${ws.nombre || '?'} (${ws.ip || ws.ipRemota || '?'}:${ws.puerto || '?'})`;

// Lo único que puede ordenar un asistente: cronómetro, mensajes y qué se ve en la pantalla del orador
const ORDENES_ASISTENTE = ['crono', 'mensaje', 'borrarMensaje', 'alerta', 'escala', 'destacar', 'horaActual', 'soloCrono'];

function admitir(ws) {
  // Primero se le dice al dispositivo en qué rol entra: la página muestra esa vista
  ws.send(JSON.stringify({ tipo: 'rol', rol: ws.rol, codigo: codigoDe(ws.huella), nombre: ws.nombre, servidor: NOMBRE_PC }));
  clientes.add(ws);
  marcarVisto(ws.huella);
  registro(`Conectado: ${quien(ws)}`);
  ws.on('close', (codigo, motivo) => {
    clientes.delete(ws);
    marcarVisto(ws.huella);
    registro(`Desconectado: ${quien(ws)} (código ${codigo}${motivo && motivo.length ? ', ' + motivo : ''})`);
    repartir();
  });
  // Las órdenes se aceptan solo si la conexión tiene HOY el rol asistente (el rol puede cambiar)
  ws.on('message', msg => {
    const m = leerObjeto(msg);
    if (!m) return;
    if (m.tipo === 'latido') { ws.vivo = true; return; } // la página avisa que sigue viva
    // Cualquier dispositivo aprobado puede cambiar su propio nombre (desde su ⚙ Ajustes)
    if (m.tipo === 'renombrarme') {
      const a = aprobados.find(x => x.huella === ws.huella);
      if (a && nombreDisp(m.nombre) && nombreDisp(m.nombre) !== a.nombre) procesarOrden({ tipo: 'dispositivo', accion: 'renombrar', id: idPublico(a), nombre: m.nombre });
      return;
    }
    // El orador solo puede cambiar el tamaño de la letra (sus botones A− / A+)
    if (ws.rol === 'orador' && m.tipo === 'escala') return procesarOrden(m);
    if (ws.rol !== 'asistente' || !ORDENES_ASISTENTE.includes(m.tipo)) {
      return registro(`Orden no permitida de ${quien(ws)}: ${m.tipo}`);
    }
    registro(`Asistente ${ws.nombre}: ${m.tipo}${m.accion ? ' ' + m.accion : ''}`);
    procesarOrden(m);
  });
  repartir(); // recibe el estado y el puente ve que se conectó
}

// Un dispositivo se presenta con su identificador. Si ya fue aprobado entra en el rol que
// le asignó el anfitrión (lo que pida la página no importa); si es nuevo, queda esperando.
function conectarDispositivo(ws, req, esEstaPC) {
  const ip = String(req.socket.remoteAddress || '').replace('::ffff:', '');
  const espera = setTimeout(() => {
    registro(`Conexión desde ${ip} cerrada: no se identificó (¿página vieja? recargarla)`);
    ws.close();
  }, 5000);
  ws.once('message', msg => {
    clearTimeout(espera);
    const m = leerObjeto(msg);
    if (!m || m.tipo !== 'hola' || !/^[a-f0-9]{64}$/.test(m.id || '')) return ws.close();
    const huella = huellaDe(m.id);
    // equipo: tipo de aparato que detecta la página; nombre: el que propone quien tiene el dispositivo
    const equipo = String(m.equipo || m.nombre || 'Dispositivo').replace(/[^\p{L}\p{N} ·.,()-]/gu, '').slice(0, 60);
    const propuesto = m.equipo ? nombreDisp(m.nombre) : '';
    Object.assign(ws, { huella, nombre: propuesto || equipo, ip, puerto: req.socket.remotePort });

    // La propia PC del anfitrión no necesita aprobación (vista de prueba de cualquiera de los dos roles)
    if (esEstaPC) { Object.assign(ws, { rol: ROLES.includes(m.vista) ? m.vista : 'orador', nombre: 'Esta PC' }); return admitir(ws); }
    olvidarViejos();
    const aprobado = aprobados.find(a => a.huella === huella);
    if (aprobado) { Object.assign(ws, { rol: aprobado.rol, nombre: aprobado.nombre }); return admitir(ws); }
    if (rechazados.has(huella)) { ws.send(JSON.stringify({ tipo: 'rechazado' })); return ws.close(); }

    // El mismo dispositivo esperando en otra pestaña: se reemplaza
    for (const [k, p] of pendientes) if (p.huella === huella) { pendientes.delete(k); p.ws.close(); }
    const deEsaIP = [...pendientes.values()].filter(x => x.ip === ip).length;
    if (pendientes.size >= MAX_PENDIENTES || deEsaIP >= MAX_PENDIENTES_POR_IP) {
      registro(`Solicitud rechazada desde ${ip}: demasiadas solicitudes pendientes`);
      return ws.close();
    }

    const clave = crypto.randomBytes(8).toString('hex');
    const codigo = codigoDe(huella);
    // ¿Ya había estado aprobado? Se proponen su nombre y su rol de antes
    const ant = anteriores.find(x => x.huella === huella);
    const nombreInicial = propuesto || (ant ? nombreDisp(ant.nombre) : '');
    const pendiente = { ws, huella, nombre: nombreInicial, equipo, ip, codigo,
      anterior: ant && ROLES.includes(ant.rol) ? { rol: ant.rol, nombre: nombreDisp(ant.nombre) } : null };
    pendientes.set(clave, pendiente);
    ws.send(JSON.stringify({ tipo: 'pendiente', codigo, nombre: nombreInicial, servidor: NOMBRE_PC }));
    avisarPendiente();
    registro(`Esperando aprobación: ${propuesto || equipo} (${equipo}, ${ip}:${req.socket.remotePort}), código ${codigo}`);
    // Mientras espera, quien tiene el dispositivo puede escribir cómo se llama (lo ve el anfitrión)
    ws.on('message', msg => {
      const n = leerObjeto(msg);
      if (!n || n.tipo !== 'nombre' || pendientes.get(clave) !== pendiente) return;
      pendiente.nombre = nombreDisp(n.nombre);
      avisarPuente();
    });
    ws.on('close', () => {
      if (pendientes.get(clave)?.ws === ws) { pendientes.delete(clave); avisarPuente(); }
    });
    avisarPuente();
  });
}

// Identifica esta ejecución del programa. Las páginas abiertas lo comparan al reconectarse:
// si cambió (se reinició o actualizó el programa), se recargan solas para usar el código nuevo.
const VERSION = crypto.randomBytes(6).toString('hex');
const conVersion = alConectar => ws => {
  ws.vivo = true;
  ws.ipRemota = String(ws._socket && ws._socket.remoteAddress || '').replace('::ffff:', '');
  // Un mensaje inválido o demasiado grande cierra esa conexión (sin esto, cerraría el programa)
  ws.on('error', e => registro(`Error de conexión con ${quien(ws)}: ${e.message}`));
  ws.on('pong', () => { ws.vivo = true; });
  ws.send(JSON.stringify({ tipo: 'version', v: VERSION }));
  alConectar(ws);
};

// Latido cada 5 s:
//  - un "ping" de WebSocket: si una conexión no responde al siguiente latido, está muerta
//    (por ejemplo, el teléfono se apagó o perdió el Wi-Fi) y se cierra, así el puente
//    no muestra como conectado a quien ya no lo está;
//  - un mensaje {tipo:'ping'}: la página sabe que la conexión sigue viva; si pasa mucho
//    sin recibir nada, se reconecta sola.
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.vivo === false) { registro(`Conexión sin respuesta, se cierra: ${quien(ws)}`); ws.terminate(); continue; }
    ws.vivo = false;
    try { ws.ping(); ws.send('{"tipo":"ping"}'); } catch { /* se cerrará en el próximo latido */ }
  }
}, 5000);

// Conexiones en vivo (WebSocket). El navegador siempre envía Origin, así que
// solo se aceptan conexiones desde las propias páginas del programa.
function aceptarWS(seguro) {
  return (req, socket, head) => {
    socket.on('error', () => { /* se cortó antes de terminar de conectarse */ });
    const ip = String(req.socket.remoteAddress || '').replace('::ffff:', '');
    const rechazar = () => {
      registro(`Conexión rechazada desde ${ip}: url=${req.url} host=${req.headers.host} origin=${req.headers.origin}`);
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy();
    };
    if (!seguro && req.url === '/ws?rol=motor') {
      if (!esPuenteLegitimo(req) || req.headers.origin !== ORIGEN_PUENTE) return rechazar();
      return wss.handleUpgrade(req, socket, head, conVersion(conectarMotor));
    }
    if (seguro || req.url !== '/ws?rol=puente') registro(`Intento de conexión desde ${ip}:${req.socket.remotePort} (${seguro ? 'https' : 'http'})`);
    if (!seguro && req.url === '/ws?rol=puente') {
      if (!esPuenteLegitimo(req) || req.headers.origin !== ORIGEN_PUENTE) return rechazar();
      return wss.handleUpgrade(req, socket, head, conVersion(conectarPuente));
    }
    if (req.url === '/ws') {
      if (seguro && !desdeRedLocal(req)) return rechazar();
      if (seguro && [...wss.clients].filter(c => c.ipRemota === ip).length >= 20) return rechazar();
      const ok = seguro ? esOradorLegitimo(req, 'https', PORT_SEGURO) : esOradorLegitimo(req, 'http', PORT);
      if (!ok) return rechazar();
      const esEstaPC = !seguro && esLocal(req);
      return wss.handleUpgrade(req, socket, head, conVersion(ws => conectarDispositivo(ws, req, esEstaPC)));
    }
    rechazar();
  };
}

const urlPuente = `http://localhost:${PORT}/puente`;
const abrirPuente = () => exec(`start "" "${urlPuente}"`, { windowsHide: true });

// ---- Aspecto de aplicación: ventana propia del panel e ícono junto al reloj (ver bandeja.js) ----
// Solo en el programa empaquetado; con "npm start" se usa el navegador como siempre.
const CON_BANDEJA = EMPAQUETADO && !process.env.SIN_BANDEJA;
let bandeja = null, ventanaProceso = null, ultimaVentana = 0, iconoPng = null;
// Abrir la ventana del panel (como mucho una vez cada 5 s: evita ventanas repetidas)
function abrirPanel() {
  if (process.env.NO_ABRIR || Date.now() - ultimaVentana < 5000) return;
  ultimaVentana = Date.now();
  const nav = CON_BANDEJA && buscarNavegador();
  if (!nav) return abrirPuente();
  ventanaProceso = abrirVentana(nav, urlPuente, path.join(PRIVADO, `panel-perfil-${PORT}`));
  ventanaProceso.on('error', () => abrirPuente());
  ventanaProceso.on('exit', () => { ventanaProceso = null; });
  ventanaProceso.unref();
}
// Mostrar el panel: si ya hay una ventana abierta, la bandeja la trae al frente
function mostrarPanel() {
  if (bandeja && puentes.size) bandeja.enviar('activar');
  else abrirPanel();
}
// Lo que muestra el ícono de la bandeja al pasar el mouse y en su menú
let avisoCerrarPanel = false, avisoVersion = '';
function actualizarBandeja() {
  if (!bandeja) return;
  const enCurso = ['conectado', 'conectando', 'esperando'].includes(zoom.estado);
  let texto = zoom.estado === 'conectado' && zoom.modo === 'app' ? `Leyendo la reunión abierta (${lista.participantes.length} participantes)`
    : zoom.estado === 'conectado' ? `${zoom.cuenta ? zoom.cuenta + ': ' : ''}en la reunión (${lista.participantes.length} participantes)`
    : enCurso ? 'Conectando a Zoom…'
    : zoom.estado === 'error' ? 'Error al conectar con Zoom'
    : soloCrono ? 'Solo cronómetro' : 'Sin reunión';
  if (pendientes.size) texto = `Dispositivo esperando aprobación · ${texto}`;
  bandeja.enviar(`estado ${texto}`);
  bandeja.enviar(`reunion ${enCurso ? 1 : 0}`);
  if (actualizacion.nueva && avisoVersion !== actualizacion.nueva) {
    avisoVersion = actualizacion.nueva;
    bandeja.enviar(`aviso Hay una versión nueva (${actualizacion.nueva}). Abrí el panel para actualizar.`);
  }
}
function iniciarAplicacion() {
  if (!CON_BANDEJA) return;
  bandeja = iniciarBandeja({
    alAbrir: abrirPanel,
    alSalir: alCerrar,
    registro,
    // Al anclar el panel a la barra de tareas: abre el programa (no Edge), con su ícono
    relanzar: `"${process.execPath}" "${process.argv[1]}"`,
    icono: path.join(CARPETA, 'zoom-orador.ico'),
  });
  actualizarBandeja();
  crearIcono(CARPETA).then(png => {
    iconoPng = png;
    if (!process.env.SIN_ACCESOS) {
      return crearAccesos(CARPETA, PRIVADO).then(c => c && registro('Accesos directos creados en el escritorio y en el menú Inicio'));
    }
  }).catch(e => registro(`No se pudo preparar el ícono o los accesos directos: ${e.message}`));
}
// Cerraron la ventana del panel: el programa sigue (se avisa una vez)
function alCerrarPuente() {
  if (!bandeja || cerrando || puentes.size || avisoCerrarPanel) return;
  avisoCerrarPanel = true;
  bandeja.enviar('aviso Zoom Orador sigue funcionando. Para volver al panel, tocá este ícono; para cerrarlo, clic derecho → Salir.');
}
// Un dispositivo pide permiso y no hay ningún panel abierto: avisar
function avisarPendiente() {
  if (bandeja && !puentes.size) bandeja.enviar('aviso Un dispositivo nuevo quiere conectarse. Tocá acá para abrir el panel y aprobarlo.');
}

// ---- Actualizaciones (ver actualizar.js) ----
// estado: '' | 'buscando' | 'descargando' | 'reiniciando' | 'error'
const actualizacion = { actual: VERSION_APP, empaquetado: EMPAQUETADO, nueva: '', notas: '', url: '', estado: '', detalle: '', revisado: 0 };
async function buscarActualizacion() {
  if (!EMPAQUETADO || ['buscando', 'descargando', 'reiniciando'].includes(actualizacion.estado)) return;
  Object.assign(actualizacion, { estado: 'buscando', detalle: '' });
  avisarPuente();
  try {
    const v = await buscarVersion();
    const hay = v && esMasNueva(v.version, VERSION_APP);
    Object.assign(actualizacion, { nueva: hay ? v.version : '', notas: hay ? v.notas : '', url: hay ? v.url : '', estado: '' });
    if (hay) registro(`Hay una versión nueva del programa: ${v.version}`);
  } catch (e) {
    Object.assign(actualizacion, { estado: 'error', detalle: `No se pudo buscar actualizaciones (${e.message})` });
  }
  actualizacion.revisado = Date.now();
  avisarPuente();
}
const enReunion = () => ['conectado', 'conectando', 'esperando'].includes(zoom.estado) || !!zoomDeseado;
async function actualizarPrograma() {
  if (!EMPAQUETADO || !actualizacion.url || ['descargando', 'reiniciando'].includes(actualizacion.estado)) return;
  if (enReunion()) {
    Object.assign(actualizacion, { estado: 'error', detalle: 'Primero salí de la reunión: al actualizar, el programa se reinicia.' });
    return avisarPuente();
  }
  Object.assign(actualizacion, { estado: 'descargando', detalle: '' });
  avisarPuente();
  registro(`Actualizando a la versión ${actualizacion.nueva}…`);
  let lanzadorNuevo;
  try {
    lanzadorNuevo = await instalar(actualizacion.url, CARPETA, PRIVADO);
  } catch (e) {
    registro(`No se pudo actualizar: ${e.message}`);
    Object.assign(actualizacion, { estado: 'error', detalle: `No se pudo actualizar: ${e.message}` });
    return avisarPuente();
  }
  actualizacion.estado = 'reiniciando';
  avisarPuente();
  registro('Actualización instalada: reiniciando el programa');
  // Cerrar todo lo de esta versión (motor, conexiones y puertos) y abrir la nueva
  cerrando = true;
  if (motorProceso) { try { execFile('taskkill', ['/PID', String(motorProceso.pid), '/T', '/F'], { windowsHide: true }); } catch { /* ya cerrado */ } }
  setTimeout(async () => {
    for (const ws of wss.clients) ws.terminate();
    for (const s of servidores) { s.close(); s.closeAllConnections?.(); }
    await reiniciar(CARPETA, lanzadorNuevo, EN_FONDO);
    process.exit(0);
  }, 500);
}

// Si cambió la IP de esta PC, los dispositivos aprobados no la encuentran (y el navegador guarda su
// identidad por dirección): se avisa en el panel, con la sugerencia de reservar la IP en el router.
let cambioIP = null;
function revisarIP() {
  const archivo = path.join(PRIVADO, 'red.json');
  const ahora = ipsLocales()[0];
  if (!ahora) return;
  let antes = null;
  try { antes = JSON.parse(fs.readFileSync(archivo, 'utf8')).ip; } catch { /* primera vez */ }
  if (antes && antes !== ahora && aprobados.length) {
    cambioIP = { antes, ahora };
    registro(`La IP de esta PC cambió: ${antes} → ${ahora}`);
  }
  try { fs.writeFileSync(archivo, JSON.stringify({ ip: ahora })); } catch { /* ignorar */ }
}

// ---- Reabrirse solo después de un error inesperado ----
// El programa en segundo plano no tiene quien lo vuelva a abrir: antes de cerrarse guarda lo que estaba
// en curso (reunión, cronómetro, mensaje y si se ve solo el cronómetro) y abre otra copia, que lo retoma. Los dispositivos y el panel
// se reconectan solos. Como mucho 3 veces en 5 minutos: si el error se repite, no queda dando vueltas.
const ARCHIVO_EN_CURSO = path.join(PRIVADO, 'en-curso.json');
const MAX_CAIDAS = 3, VENTANA_CAIDAS = 5 * 60000;
let reabriendo = false;
function reabrir(e) {
  if (reabriendo) return;
  reabriendo = true;
  registro(`Error inesperado: ${e && e.stack || e}`);
  const recientes = CAIDAS.filter(t => Date.now() - t < VENTANA_CAIDAS);
  if (cerrando || recientes.length >= MAX_CAIDAS) {
    if (!cerrando) registro('El error se repite: el programa no se vuelve a abrir solo');
    process.exit(1);
  }
  try {
    fs.writeFileSync(ARCHIVO_EN_CURSO, JSON.stringify({ momento: Date.now(), zoomDeseado, cuenta: zoom.cuenta, app: !!lectorApp, crono, mensaje, soloCrono }));
  } catch { /* se reabre sin retomar */ }
  try {
    const hijo = spawn(process.execPath, [process.argv[1], '--fondo'], { detached: true, stdio: 'ignore', windowsHide: true, cwd: CARPETA,
      env: { ...process.env, ZO_REINICIO: '1', ZO_CAIDAS: [...recientes, Date.now()].join(',') } });
    hijo.on('spawn', () => { hijo.unref(); process.exit(1); });
    hijo.on('error', () => process.exit(1));
  } catch { process.exit(1); }
}
// La copia nueva retoma lo que estaba en curso (una sola vez, y solo si fue recién)
function recuperar() {
  let r = null;
  try { r = leerObjeto(fs.readFileSync(ARCHIVO_EN_CURSO, 'utf8')); } catch { return; }
  try { fs.rmSync(ARCHIVO_EN_CURSO, { force: true }); } catch { /* en uso */ }
  if (!r || !CAIDAS.length || !(Date.now() - r.momento < VENTANA_CAIDAS)) return;
  if (r.crono) Object.assign(crono, r.crono);
  mensaje = r.mensaje || null;
  soloCrono = r.soloCrono === true;
  if (r.app) usarAppZoom();
  else if (r.zoomDeseado) {
    // El motor entra solo a la reunión en cuanto se conecta (ver conectarMotor)
    zoomDeseado = r.zoomDeseado;
    zoom = { estado: 'esperando', detalle: 'Volviendo a entrar a la reunión…', reunion: zoomDeseado.reunion, cuenta: r.cuenta || '' };
  }
}

const servidores = [];
async function iniciar() {
  certificado = await obtenerCertificado();
  olvidarViejos();
  revisarIP();
  recuperar();

  const local = http.createServer(atender(atenderLocal));
  const red = https.createServer({ key: certificado.key, cert: certificado.cert, minVersion: 'TLSv1.2' }, atender(atenderRed));
  servidores.push(local, red);
  local.on('upgrade', aceptarWS(false));
  red.on('upgrade', aceptarWS(true));

  // Recién actualizado: la versión anterior puede tardar un instante en soltar los puertos
  let reintentos = process.env.ZO_REINICIO ? 20 : 0;
  const reintentar = s => (err, ...args) => {
    if (err.code === 'EADDRINUSE' && reintentos-- > 0) { setTimeout(() => s.listen(...args), 500); return true; }
    return false;
  };
  local.on('error', err => {
    if (reintentar(local)(err, PORT, '127.0.0.1')) return;
    if (err.code === 'EADDRINUSE') {
      // Ya hay uno abierto: solo abrir el navegador
      console.log('El programa ya estaba abierto. Mostrando el panel…');
      // Se le pide a la copia que ya funciona que muestre su panel (o se abre el navegador)
      fetch(`http://localhost:${PORT}/mostrar`, { signal: AbortSignal.timeout(3000) })
        .catch(() => { if (!process.env.NO_ABRIR) abrirPuente(); })
        .finally(() => setTimeout(() => process.exit(0), 300));
    } else {
      console.error(err);
    }
  });
  red.on('error', err => {
    if (reintentar(red)(err, PORT_SEGURO)) return;
    console.error('Error en el servidor seguro:', err.message);
  });

  local.listen(PORT, '127.0.0.1', () => {
    red.listen(PORT_SEGURO, () => {
      empezarRegistro(); // recién ahora: el programa arrancó de verdad
      registro(`Programa iniciado: versión ${VERSION_APP}, ${new Date().toLocaleDateString('es')}`);
      console.log(`\nZoom → Orador ${EMPAQUETADO ? 'versión ' + VERSION_APP + ' ' : ''}funcionando. No cierres esta ventana durante la reunión.\n`);
      console.log(`  Puente (en esta PC):   ${urlPuente}`);
      for (const ip of ipsLocales()) console.log(`  Orador (en la red):    https://${ip}:${PORT_SEGURO}`);
      console.log(`\n  Huella del certificado: ${certificado.huella}\n`);
      if (!process.env.SIN_MOTOR) {
        // Reabierto tras un error: el motor anterior está saliendo de la reunión; se le da tiempo
        // antes de cerrarlo, para que no quede un "Panel orador" repetido
        setTimeout(() => cerrarMotoresViejos().then(lanzarMotor), CAIDAS.length ? 2500 : 0);
      }
      iniciarAplicacion();
      if (CAIDAS.length) registro('El programa se reabrió solo después de un error');
      else if (process.env.ZO_REINICIO) registro(`Programa actualizado a la versión ${VERSION_APP}`);
      // Una sola ventana del panel: si quedó una abierta (el programa se reinició, se actualizó o
      // se cayó), se reconecta sola en unos segundos y se reusa. Solo si no aparece, se abre una.
      const espera = process.env.ZO_REINICIO ? 8000 : 3500;
      setTimeout(() => { if (!puentes.size) abrirPanel(); }, espera); // NO_ABRIR=1 para pruebas
      if (EMPAQUETADO) {
        // Buscar versiones nuevas al arrancar y cada 6 horas
        setTimeout(buscarActualizacion, 10000);
        setInterval(buscarActualizacion, 6 * 3600000);
      }
    });
  });
}

// Sin ventana negra: el programa empaquetado se vuelve a abrir a sí mismo en segundo plano
// ("--fondo", sin consola) y esta copia termina. ZO_CONSOLA=1 lo deja en la ventana (para ver errores).
const EN_FONDO = process.argv.includes('--fondo');
// En segundo plano no hay ventana donde ver un error: queda en registro.txt y el programa se reabre
if (EN_FONDO) process.on('uncaughtException', reabrir);
if (EMPAQUETADO && !EN_FONDO && !process.env.ZO_CONSOLA) {
  const hijo = spawn(process.execPath, [process.argv[1], '--fondo'], { detached: true, stdio: 'ignore', windowsHide: true, cwd: CARPETA });
  hijo.on('spawn', () => { hijo.unref(); process.exit(0); });
  hijo.on('error', e => { console.error('No se pudo abrir en segundo plano:', e.message); iniciar(); });
} else {
  iniciar();
}
