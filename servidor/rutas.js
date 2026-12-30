// Las direcciones que atiende el programa: las de la red (dispositivos) y las de esta PC (panel y motor).
import QRCode from 'qrcode';
import { PORT, PORT_SEGURO, registro } from './programa.js';
import { leerObjeto } from './util.js';
import { desdeRedLocal, direccionesSeguras, esPuenteLegitimo, hostValido, ipDe, vieneDelPuente } from './red.js';
import { pagina } from './paginas.js';
import { certificado } from './certificados.js';
import { borrarCuenta, buscarCuenta, cuentaPublica, firmar, guardarConfig, guardarCuenta, leerConfig } from './cuentas.js';
import { cuentaEnUso } from './zoom.js';
import { iconoPng, mostrarPanel } from './escritorio.js';

// ---- Responder ----
const TEXTO = 'text/plain; charset=utf-8', HTML = 'text/html; charset=utf-8';
const SEGURIDAD = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};
function responder(res, codigo, tipo, cuerpo, mas) {
  res.writeHead(codigo, { 'Content-Type': tipo, ...SEGURIDAD, ...mas });
  res.end(cuerpo);
}
const json = (res, obj, codigo = 200) => responder(res, codigo, 'application/json', JSON.stringify(obj));
const mal = (res, error, codigo = 400) => json(res, { error }, codigo);
const noEncontrado = (req, res) => responder(res, 404, 'text/plain', 'No encontrado');
const servir = nombre => (req, res) => responder(res, 200, HTML, pagina(nombre));

// Lo que manda la página; si es más largo que el máximo se corta la conexión
const leerTexto = (req, max) => new Promise(ok => {
  let d = '';
  req.on('data', c => { d += c; if (d.length > max) req.destroy(); });
  req.on('end', () => ok(d));
});
// Dirección pedida; null si no se entiende (por ejemplo "//")
function leerRuta(req) { try { return new URL(req.url, 'http://x'); } catch { return null; } }

// ---- Red (HTTPS): solo la pantalla del orador ----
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

// Diagnóstico: las páginas de los dispositivos informan lo que les pasa (errores, conexión).
// Solo se anota en el registro; textos cortos y con límite por minuto.
const MAX_DIAG = 30;
let diagDesde = 0;
const diagPorIP = new Map(); // mensajes por dirección en el último minuto
async function diagnostico(req, res) {
  if (req.method !== 'POST') return noEncontrado(req, res);
  const ip = ipDe(req), texto = await leerTexto(req, 600);
  if (Date.now() - diagDesde > 60000) { diagDesde = Date.now(); diagPorIP.clear(); }
  const van = (diagPorIP.get(ip) || 0) + 1;
  diagPorIP.set(ip, van);
  if (van <= MAX_DIAG) registro(`Diag ${ip}: ${texto.replace(/[\r\n]+/g, ' ').slice(0, 500)}`);
  responder(res, 204, 'text/plain', '');
}

const DISPOSITIVO = { '/': servir('dispositivo.html'), '/asistente': servir('dispositivo.html') };
const RUTAS_RED = {
  ...DISPOSITIVO,
  '/diag': diagnostico,
  '/certificado': (req, res) => responder(res, 200, HTML, pagina('certificado.html').replace('{{HUELLA}}', certificado.huella)),
  '/certificado.crt': (req, res) => responder(res, 200, 'application/x-x509-ca-cert', certificado.autoridad,
    { 'Content-Disposition': 'attachment; filename="ZoomOrador.crt"' }),
};

// ---- Esta PC (HTTP): panel del anfitrión y motor ----
async function info(req, res) {
  const direcciones = direccionesSeguras(), config = leerConfig();
  // Código QR (SVG) de cada dirección, para conectar un dispositivo escaneándolo con la cámara
  const qr = await Promise.all(direcciones.map(u =>
    QRCode.toString(u, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })));
  json(res, {
    configurado: config.cuentas.length > 0,
    cuentas: config.cuentas.map(cuentaPublica),
    ultima: config.ultima || '',
    orador: direcciones,
    qr,
    huella: certificado.huella,
  });
}
// Agregar, modificar o borrar una cuenta de Zoom
async function cuentas(req, res) {
  if (req.method !== 'POST') return noEncontrado(req, res);
  const m = leerObjeto(await leerTexto(req, 10000)) || {};
  const r = m.accion === 'borrar' ? borrarCuenta(String(m.id || ''), cuentaEnUso()) : guardarCuenta(m);
  if (r.error) mal(res, r.error, r.codigo); else json(res, r);
}
function firma(req, res, url) {
  const config = leerConfig();
  const cuenta = buscarCuenta(config, url.searchParams.get('cuenta') || cuentaEnUso() || config.ultima);
  if (!cuenta) return mal(res, 'Falta elegir la cuenta de Zoom');
  const reunion = (url.searchParams.get('reunion') || '').replace(/\D/g, '');
  if (!reunion) return mal(res, 'Falta el número de reunión');
  json(res, { firma: firmar(reunion, cuenta) });
}
// Recorrido de bienvenida del panel: se recuerda acá (y no solo en el navegador del panel,
// que se cierra a la fuerza y puede no llegar a guardar lo suyo)
// novedad: número de la última función nueva que ya se le mostró (ver PASOS en puente.html)
async function recorrido(req, res) {
  const nueva = req.method === 'POST' ? Math.floor(Number((leerObjeto(await leerTexto(req, 200)) || {}).novedad)) || 0 : 0;
  const config = leerConfig(), novedad = Math.max(Number(config.novedadVista) || 0, nueva);
  if (req.method === 'POST' && (!config.recorridoVisto || novedad !== config.novedadVista)) {
    Object.assign(config, { recorridoVisto: true, novedadVista: novedad });
    guardarConfig(config);
  }
  json(res, { visto: !!config.recorridoVisto, novedad: Number(config.novedadVista) || 0 });
}
function icono(req, res) {
  if (!iconoPng) return responder(res, 404, 'text/plain', 'Sin ícono');
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400', 'X-Content-Type-Options': 'nosniff' });
  res.end(iconoPng);
}
const RUTAS_LOCAL = {
  '/puente': servir('puente.html'),
  '/motor': servir('motor.html'),
  '/tutorial-zoom': servir('tutorial-zoom.html'),
  '/icono.png': icono, // el de la ventana del panel
  '/mostrar': (req, res) => { mostrarPanel(); json(res, { ok: true }); }, // otra copia del programa pide mostrar el panel
  '/recorrido': recorrido,
  '/info': info,
  '/config': cuentas,
  '/firma': firma,
};

// ---- Atender ----
function rutaRed(req, res) {
  const { host } = req.headers, hostOk = hostValido(req, PORT_SEGURO);
  if (hostOk) res.setHeader('Content-Security-Policy', CSP_RED(host));
  if (!hostOk || !desdeRedLocal(req)) {
    registro(`Página rechazada (host ${host}) desde ${req.socket.remoteAddress}`);
    return responder(res, 403, TEXTO, 'Dirección no permitida');
  }
  renovarIdentidad(req, res);
  const url = leerRuta(req);
  if (!url) return responder(res, 400, TEXTO, 'Dirección no válida');
  if (DISPOSITIVO[url.pathname]) registro(`Página ${url.pathname} pedida desde ${ipDe(req)}`);
  return (RUTAS_RED[url.pathname] || noEncontrado)(req, res, url);
}
function rutaLocal(req, res) {
  if (!hostValido(req, PORT)) return responder(res, 403, TEXTO, 'Dirección no permitida');
  const url = leerRuta(req);
  if (!url) return responder(res, 400, TEXTO, 'Dirección no válida');
  // Pantalla del orador, para probarla en esta PC
  if (DISPOSITIVO[url.pathname]) return DISPOSITIVO[url.pathname](req, res);

  if (!esPuenteLegitimo(req)) return responder(res, 403, TEXTO, 'Solo desde esta PC');
  // Las acciones que cambian algo exigen venir de la propia página del puente
  if (req.method !== 'GET' && !vieneDelPuente(req)) return responder(res, 403, TEXTO, 'Origen no permitido');
  return (RUTAS_LOCAL[url.pathname] || noEncontrado)(req, res, url);
}

// Un error al atender un pedido corta ese pedido, no el programa
const atender = funcion => async (req, res) => {
  try { await funcion(req, res); } catch (e) {
    registro(`Error al atender ${req.method} ${String(req.url).slice(0, 100)}: ${e && e.stack || e}`);
    if (res.headersSent) res.destroy(); else responder(res, 500, TEXTO, 'Error interno');
  }
};
export const atenderRed = atender(rutaRed);
export const atenderLocal = atender(rutaLocal);
