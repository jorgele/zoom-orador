// La red local: qué direcciones tiene esta PC y desde dónde se acepta una conexión.
import os from 'node:os';
import { PORT, PORT_SEGURO, enPrivado, registro } from './programa.js';
import { leerJSON, guardarJSON } from './archivos.js';

// Solo direcciones PRIVADAS de red local (192.168.x.x, 10.x.x.x, 172.16-31.x.x): nunca la IP
// pública de internet. Se descartan además los adaptadores virtuales (WSL, Hyper-V, VirtualBox,
// VMware, Docker), que tienen IP privada pero no son la red Wi-Fi/cableada donde están los teléfonos.
const sinPrefijo = ip => String(ip || '').replace('::ffff:', ''); // IPv4 escrita como IPv6
const esPrivada = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(sinPrefijo(ip));
const ADAPTADOR_VIRTUAL = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|Docker|Loopback|Bluetooth/i;
export function ipsLocales() {
  return Object.entries(os.networkInterfaces())
    .filter(([nombre]) => !ADAPTADOR_VIRTUAL.test(nombre))
    .flatMap(([, direcciones]) => direcciones || [])
    .filter(d => d.family === 'IPv4' && !d.internal && esPrivada(d.address))
    .map(d => d.address)
    // Primero las 192.168.x.x (las de casi todas las redes domésticas y de oficina)
    .sort((a, b) => b.startsWith('192.168.') - a.startsWith('192.168.'));
}
export const direccionesSeguras = () => ipsLocales().map(ip => `https://${ip}:${PORT_SEGURO}`);

// IP de quien hace un pedido
export const ipDe = req => sinPrefijo(req.socket.remoteAddress);
// La dirección de esta PC a la que se conectó
export const ipPropiaDe = req => sinPrefijo(req.socket.localAddress);

// ---- Controles de acceso ----
// Solo esta misma PC puede usar el puente y pedir firmas
export const esLocal = req => ['127.0.0.1', '::1'].includes(ipDe(req));

// Protección contra páginas web maliciosas abiertas en el navegador de esta PC:
// - Host debe ser localhost (evita "DNS rebinding").
// - Si el navegador indica el origen, debe ser la propia página del puente.
export const ORIGEN_PUENTE = `http://localhost:${PORT}`;
export const vieneDelPuente = req => req.headers.origin === ORIGEN_PUENTE;
export const esPuenteLegitimo = req => esLocal(req) && req.headers.host === `localhost:${PORT}`
  && (!req.headers.origin || vieneDelPuente(req));

// Pantalla del orador: por IP de la red o localhost (nunca un dominio externo),
// y la conexión en vivo solo desde esa misma página.
export function hostValido(req, puerto) {
  const m = new RegExp(`^(localhost|\\d{1,3}(\\.\\d{1,3}){3}):${puerto}$`).exec(req.headers.host || '');
  return !!m && (m[1] === 'localhost' || esPrivada(m[1])); // solo direcciones privadas
}
// Una conexión desde la red solo vale si entra por una dirección privada de esta PC y viene de la red local
export const desdeRedLocal = req => esPrivada(req.socket.localAddress) && esPrivada(req.socket.remoteAddress);
export const esOradorLegitimo = (req, protocolo, puerto) => hostValido(req, puerto)
  && (!req.headers.origin || req.headers.origin === `${protocolo}://${req.headers.host}`);

// ---- ¿Cambió la IP de esta PC? ----
// Los dispositivos aprobados no la encuentran (y el navegador guarda su identidad por dirección): se
// avisa en el panel, con la sugerencia de reservar la IP en el router.
export let cambioIP = null; // { antes, ahora }
export function revisarIP(hayAprobados) {
  const archivo = enPrivado('red.json');
  const [ahora] = ipsLocales();
  if (!ahora) return;
  const antes = leerJSON(archivo, registro)?.ip;
  if (antes === ahora) return;
  if (antes && hayAprobados) {
    cambioIP = { antes, ahora };
    registro(`La IP de esta PC cambió: ${antes} → ${ahora}`);
  }
  guardarJSON(archivo, { ip: ahora }, registro);
}
