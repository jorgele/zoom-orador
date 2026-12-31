// Motor de Zoom: ventana oculta de Edge (public/motor.html) que el programa abre y vigila.
// Es la única que habla con Zoom. Si se cae, el programa la vuelve a abrir y, si había
// una reunión en curso, vuelve a entrar solo (ver zoom.js).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CAIDAS, CARPETA, PORT, enPrivado, registro, seEstaCerrando } from './programa.js';
import { ORIGEN_PUENTE } from './red.js';
import { buscarNavegador, comillas, ejecutar, terminar } from './windows.js';
import { falloZoom, motorListo } from './zoom.js';

// Una carpeta de perfil por puerto: dos copias del programa nunca comparten (ni se cierran) el motor
const PERFIL = enPrivado(`motor-perfil-${PORT}`);
let proceso = null;

export function iniciarMotor() {
  if (process.env.SIN_MOTOR) return;
  // Reabierto tras un error: el motor anterior está saliendo de la reunión; se le da tiempo
  // antes de cerrarlo, para que no quede un "Panel orador" repetido
  setTimeout(() => cerrarViejos().then(lanzar), CAIDAS.length ? 2500 : 0);
  setInterval(vigilar, 5000);
}
export const cerrarMotor = () => terminar(proceso);

// Cerrar motores que hayan quedado de una ejecución anterior (se reconocen por su carpeta de perfil):
// los de este puerto y los de versiones anteriores (junto al programa, con y sin puerto)
async function cerrarViejos() {
  const viejo = path.join(CARPETA, 'motor-perfil'), viejoPuerto = path.join(CARPETA, `motor-perfil-${PORT}`);
  const contiene = texto => `$_.CommandLine.Contains(${comillas(texto)})`;
  const esMotor = [contiene(PERFIL), contiene(viejoPuerto), contiene(viejo + '"'), contiene(viejo + ' '), `$_.CommandLine.EndsWith(${comillas(viejo)})`].join(' -or ');
  await ejecutar('powershell.exe', ['-NoProfile', '-Command',
    `Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" | Where-Object { $_.CommandLine -and (${esMotor}) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
  ]).catch(() => { /* se sigue igual */ });
  borrar(viejo); borrar(viejoPuerto);
}
function borrar(ruta) { try { fs.rmSync(ruta, { recursive: true, force: true }); } catch { /* en uso */ } }

// Antes de abrir el motor se borra todo su perfil MENOS la caché web, donde queda guardado el
// SDK de Zoom (así arranca rápido sin volver a descargarlo). Nada más se acumula entre usos.
const CONSERVAR = ['Cache', 'Code Cache'];
function limpiarPerfil() {
  if (!fs.existsSync(PERFIL)) return;
  const porDefecto = path.join(PERFIL, 'Default');
  for (const e of fs.readdirSync(PERFIL)) if (e !== 'Default') borrar(path.join(PERFIL, e));
  if (fs.existsSync(porDefecto)) for (const e of fs.readdirSync(porDefecto)) if (!CONSERVAR.includes(e)) borrar(path.join(porDefecto, e));
}

function lanzar() {
  if (seEstaCerrando()) return;
  const navegador = buscarNavegador();
  if (!navegador) {
    const detalle = 'No se encontró Microsoft Edge ni Google Chrome para conectar con Zoom.';
    falloZoom(detalle);
    return registro(detalle);
  }
  try { limpiarPerfil(); } catch { /* en uso: se abre con lo que haya */ }
  proceso = spawn(navegador, [
    '--headless=new', `--user-data-dir=${PERFIL}`, '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=2000,1300',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    // Caché web con tope de 100 MB (ahí queda el SDK de Zoom, para arrancar rápido)
    '--disk-cache-size=104857600',
    // Liviano: sin actualizar componentes ni descargar modelos, sin extensiones ni tráfico de fondo
    '--disable-component-update', '--disable-extensions', '--disable-sync', '--disable-background-networking',
    '--disable-default-apps', '--disable-breakpad', '--disable-domain-reliability', '--no-pings',
    '--disable-features=Translate,OptimizationHints,MediaRouter,EdgeCollections,msEdgeLanguageDetection',
    `${ORIGEN_PUENTE}/motor`,
  ], { stdio: 'ignore', windowsHide: true });
  registro(`Motor de Zoom iniciado (${path.basename(navegador)})`);
  proceso.on('error', e => { // no se pudo abrir (o cerrar)
    registro(`Error con el motor de Zoom: ${e.message}`);
    if (proceso && !proceso.pid) { proceso = null; setTimeout(lanzar, 10000); }
  });
  proceso.on('exit', () => {
    proceso = null;
    if (seEstaCerrando()) return;
    registro('El motor de Zoom se cerró: se vuelve a abrir');
    setTimeout(lanzar, 3000);
  });
}

// Si su ventana sigue abierta pero no está conectada hace 15 s (por ejemplo, quedó detenida),
// se cierra y se abre una nueva.
let sinConexionDesde = 0;
function vigilar() {
  if (seEstaCerrando() || !proceso) return;
  if (motorListo()) { sinConexionDesde = 0; return; }
  if (!sinConexionDesde) sinConexionDesde = Date.now();
  if (Date.now() - sinConexionDesde <= 15000) return;
  sinConexionDesde = 0;
  registro('El motor de Zoom no responde: se reinicia');
  cerrarMotor(); // al cerrarse se vuelve a abrir
}
