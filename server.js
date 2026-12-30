// Zoom Orador: muestra en la pantalla de un orador (otra PC, tablet o teléfono de la red local) los
// participantes de una reunión de Zoom, un cronómetro y mensajes. Este archivo arranca y cierra el
// programa; cada tema está en la carpeta servidor/.
// Funciona igual con `npm start` o empaquetado (build.mjs).
//
// Dos servidores:
//  - HTTP  en 127.0.0.1:3000 → solo esta PC (puente). El tráfico nunca sale de la PC.
//  - HTTPS en la red:3443    → pantalla del orador, cifrada con un certificado propio.
import http from 'node:http';
import https from 'node:https';
import {
  CAIDAS, EMPAQUETADO, EN_FONDO, PORT, PORT_SEGURO, VERSION_APP, empezarCierre, empezarRegistro, registro, seEstaCerrando,
} from './servidor/programa.js';
import { cargarPaginas, vigilarVersion } from './servidor/paginas.js';
import { cargarCertificado, certificado } from './servidor/certificados.js';
import { direccionesSeguras, revisarIP } from './servidor/red.js';
import { guardarPendientes, retomarPerfil } from './servidor/pantalla.js';
import { cargarDispositivos, hayAprobados } from './servidor/dispositivos.js';
import { recuperar, reabrir } from './servidor/recuperar.js';
import { empezarReparto } from './servidor/reparto.js';
import { aceptarWS, empezarLatido } from './servidor/websocket.js';
import { atenderLocal, atenderRed } from './servidor/rutas.js';
import { enviarATodos, puentes, servidores } from './servidor/conexiones.js';
import { salirAlCerrar } from './servidor/zoom.js';
import { cerrarMotor, iniciarMotor } from './servidor/motor.js';
import { URL_PUENTE, abrirEnNavegador, abrirPanel, cerrarBandeja, cerrarPanel, iniciarEscritorio } from './servidor/escritorio.js';
import { empezarABuscar } from './servidor/actualizar.js';
import { abrirEnFondo } from './servidor/windows.js';

const REINICIADO = !!process.env.ZO_REINICIO; // se actualizó, o se cayó y se volvió a abrir

async function iniciar() {
  cargarPaginas();
  vigilarVersion();
  retomarPerfil();
  cargarDispositivos();
  await cargarCertificado();
  revisarIP(hayAprobados());
  recuperar();
  empezarReparto();

  const local = http.createServer(atenderLocal);
  const red = https.createServer({ key: certificado.key, cert: certificado.cert, minVersion: 'TLSv1.2' }, atenderRed);
  servidores.push(local, red);
  local.on('upgrade', aceptarWS(false));
  red.on('upgrade', aceptarWS(true));
  empezarLatido();
  escuchar(local, [PORT, '127.0.0.1'], () => escuchar(red, [PORT_SEGURO], alFuncionar, e => {
    console.error('Error en el servidor seguro:', e.message);
  }), e => {
    if (e.code === 'EADDRINUSE') yaEstabaAbierto(); else console.error(e);
  });
}

// Recién actualizado: la versión anterior puede tardar un instante en soltar los puertos
let reintentos = REINICIADO ? 20 : 0;
function escuchar(servidor, direccion, alAbrir, alFallar) {
  servidor.on('error', e => {
    if (e.code === 'EADDRINUSE' && reintentos-- > 0) setTimeout(() => servidor.listen(...direccion), 500);
    else alFallar(e);
  });
  servidor.on('listening', alAbrir);
  servidor.listen(...direccion);
}
// Se le pide a la copia que ya funciona que muestre su panel (o se abre el navegador) y esta termina
function yaEstabaAbierto() {
  console.log('El programa ya estaba abierto. Mostrando el panel…');
  fetch(`http://localhost:${PORT}/mostrar`, { signal: AbortSignal.timeout(3000) })
    .catch(() => { if (!process.env.NO_ABRIR) abrirEnNavegador(); })
    .finally(() => setTimeout(() => process.exit(0), 300));
}

function alFuncionar() {
  empezarRegistro(); // recién ahora: el programa arrancó de verdad
  registro(`Programa iniciado: versión ${VERSION_APP}, ${new Date().toLocaleDateString('es')}`);
  console.log(`\nZoom → Orador ${EMPAQUETADO ? 'versión ' + VERSION_APP + ' ' : ''}funcionando. No cierres esta ventana durante la reunión.\n`);
  console.log(`  Puente (en esta PC):   ${URL_PUENTE}`);
  for (const direccion of direccionesSeguras()) console.log(`  Orador (en la red):    ${direccion}`);
  console.log(`\n  Huella del certificado: ${certificado.huella}\n`);
  iniciarMotor();
  iniciarEscritorio(alCerrar);
  if (CAIDAS.length) registro('El programa se reabrió solo después de un error');
  else if (REINICIADO) registro(`Programa actualizado a la versión ${VERSION_APP}`);
  // Una sola ventana del panel: si quedó una abierta (el programa se reinició, se actualizó o
  // se cayó), se reconecta sola en unos segundos y se reusa. Solo si no aparece, se abre una.
  setTimeout(() => { if (!puentes.size) abrirPanel(); }, REINICIADO ? 8000 : 3500); // NO_ABRIR=1 para pruebas
  empezarABuscar();
}

// Al cerrar la ventana negra (o Ctrl+C, o "Salir" en el ícono) se cierra también el motor. Orden: el motor
// SALE de la reunión (así Zoom no deja un "Panel orador" fantasma) y, cuando confirma, se cierra.
async function alCerrar() {
  if (seEstaCerrando()) return;
  empezarCierre();
  registro('Cerrando el programa: el panel sale de la reunión');
  guardarPendientes();
  cerrarBandeja();
  // Las ventanas del panel se cierran solas (si no, quedarían diciendo "sin conexión")
  enviarATodos(puentes, { tipo: 'cerrar' });
  await salirAlCerrar();
  cerrarPanel();
  cerrarMotor();
  setTimeout(() => process.exit(0), 400);
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(s, alCerrar);

// En segundo plano no hay ventana donde ver un error: queda en registro.txt y el programa se reabre
if (EN_FONDO) process.on('uncaughtException', reabrir);
// Sin ventana negra: el programa empaquetado se vuelve a abrir a sí mismo en segundo plano
// ("--fondo", sin consola) y esta copia termina. ZO_CONSOLA=1 lo deja en la ventana (para ver errores).
if (EMPAQUETADO && !EN_FONDO && !process.env.ZO_CONSOLA) {
  abrirEnFondo().then(() => process.exit(0), e => { console.error('No se pudo abrir en segundo plano:', e.message); iniciar(); });
} else {
  iniciar();
}
