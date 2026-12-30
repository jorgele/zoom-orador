// Actualizaciones automáticas desde GitHub.
//
// Cada versión publicada en https://github.com/jorgele/zoom-orador/releases trae dos archivos:
//   - ZoomOrador.zip     → el programa completo, para instalarlo por primera vez.
//   - actualizacion.zip  → solo app.cjs, public/ y el lanzador: lo que se reemplaza al actualizar.
// El node.exe (firmado por Node.js) no se toca, así Smart App Control no bloquea nada.
// La carpeta privado/ (cuentas, certificado, dispositivos) nunca se toca.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CARPETA, EMPAQUETADO, EN_FONDO, LANZADOR, VERSION_APP, empezarCierre, enPrivado, registro } from './programa.js';
import { avisarPuente } from './cambios.js';
import { soltarPuertos } from './conexiones.js';
import { cerrarMotor } from './motor.js';
import { hayReunion } from './zoom.js';
import { abrirEnFondo, ejecutar } from './windows.js';

// ZO_ACTUALIZACIONES: otra dirección, solo para probar el actualizador
const API = process.env.ZO_ACTUALIZACIONES || 'https://api.github.com/repos/jorgele/zoom-orador/releases/latest';

// "1.10.2" > "1.9.0"
function esMasNueva(nueva, actual) {
  const a = String(nueva).replace(/^v/, '').split('.').map(Number);
  const b = String(actual).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

// Última versión publicada: { version, notas, url } o null si no hay o no hay internet
async function buscarVersion() {
  const r = await fetch(API, { headers: { 'User-Agent': 'zoom-orador', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return null; // todavía no hay versiones publicadas
  if (!r.ok) throw new Error(`GitHub respondió ${r.status}`);
  const rel = await r.json();
  const zip = (rel.assets || []).find(a => a.name === 'actualizacion.zip');
  if (!zip) return null;
  return { version: String(rel.tag_name || '').replace(/^v/, ''), notas: String(rel.body || '').slice(0, 2000), url: zip.browser_download_url };
}

// Descarga y reemplaza los archivos del programa. Devuelve cuando todo quedó copiado.
async function instalar(url) {
  const temp = enPrivado('actualizacion');
  fs.rmSync(temp, { recursive: true, force: true });
  fs.mkdirSync(temp, { recursive: true });
  const r = await fetch(url, { headers: { 'User-Agent': 'zoom-orador' }, signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`No se pudo descargar (${r.status})`);
  const zip = path.join(temp, 'actualizacion.zip');
  fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
  const destino = path.join(temp, 'archivos');
  fs.mkdirSync(destino);
  // tar.exe viene con Windows 10/11 y abre .zip (Expand-Archive de PowerShell falla en algunos entornos)
  await ejecutar(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', destino]);

  // Comprobar que esté todo antes de tocar nada
  const necesarios = ['app.cjs', 'Iniciar Zoom Orador.cmd', 'public/comun.js', 'public/dispositivo.html', 'public/puente.html', 'public/motor.html', 'public/certificado.html'];
  for (const f of necesarios) if (!fs.existsSync(path.join(destino, f))) throw new Error(`La actualización está incompleta (falta ${f})`);

  // Copiar: primero a un archivo ".nuevo" y después renombrar (si se corta a mitad, no queda un archivo roto)
  const copiar = rel => {
    const final = path.join(CARPETA, rel);
    fs.mkdirSync(path.dirname(final), { recursive: true });
    fs.copyFileSync(path.join(destino, rel), final + '.nuevo');
    fs.renameSync(final + '.nuevo', final);
  };
  for (const f of fs.readdirSync(path.join(destino, 'public'))) copiar(path.join('public', f));
  copiar('app.cjs');
  // El lanzador se copia al final, justo antes de reiniciar (ver reiniciar)
  return path.join(destino, 'Iniciar Zoom Orador.cmd');
}

// Cierra esta ventana y abre el programa de nuevo (ya actualizado).
// La ventana negra es un "cmd" que ejecuta node.exe: se cierra ese cmd y se abre uno nuevo.
async function reiniciar(lanzadorNuevo) {
  // Desde la versión 1.2.0 el programa corre en segundo plano (sin ventana): se abre la copia
  // nueva directamente, también en segundo plano.
  if (EN_FONDO) {
    cambiarLanzador(lanzadorNuevo);
    return abrirEnFondo({ ZO_REINICIO: '1' }).then(() => pausa(300), () => { /* no se pudo */ });
  }
  let padre = '';
  try {
    padre = (await ejecutar('powershell.exe', ['-NoProfile', '-Command',
      `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(process.ppid)}").Name`])).trim().toLowerCase();
  } catch { /* no se sabe */ }
  // Cerrar el cmd viejo ANTES de cambiar su archivo (cmd lee el .cmd mientras lo ejecuta)
  if (padre === 'cmd.exe') { try { await ejecutar('taskkill', ['/PID', String(process.ppid), '/F']); } catch { /* ya cerrado */ } }
  cambiarLanzador(lanzadorNuevo);
  // ZO_REINICIO: el programa nuevo no abre otra pestaña del puente si la que estaba abierta se reconecta
  // (línea de comandos armada a mano: cmd necesita las comillas tal cual). Sin esperar a que
  // termine y sin compartir la salida: la ventana nueva sigue abierta mientras se usa el programa.
  const hijo = spawn('cmd.exe', ['/d', '/s', '/c', `"start "Zoom Orador" "${LANZADOR}""`],
    { windowsVerbatimArguments: true, stdio: 'ignore', detached: true, env: { ...process.env, ZO_REINICIO: '1' } });
  hijo.unref();
  await new Promise(ok => { hijo.on('spawn', () => setTimeout(ok, 300)); hijo.on('error', ok); });
}
function cambiarLanzador(nuevo) { try { fs.copyFileSync(nuevo, LANZADOR); } catch { /* queda el anterior */ } }
const pausa = ms => new Promise(ok => { setTimeout(ok, ms); });

// ---- Lo que ve y ordena el panel ----
// estado: '' | 'buscando' | 'descargando' | 'reiniciando' | 'error'
export const actualizacion = { actual: VERSION_APP, empaquetado: EMPAQUETADO, nueva: '', notas: '', url: '', estado: '', detalle: '', revisado: 0 };
function informar(cambio) {
  Object.assign(actualizacion, cambio);
  avisarPuente();
}

// Buscar versiones nuevas al arrancar y cada 6 horas
export function empezarABuscar() {
  if (!EMPAQUETADO) return;
  setTimeout(buscarActualizacion, 10000);
  setInterval(buscarActualizacion, 6 * 3600000);
}
export async function buscarActualizacion() {
  if (!EMPAQUETADO || ['buscando', 'descargando', 'reiniciando'].includes(actualizacion.estado)) return;
  informar({ estado: 'buscando', detalle: '' });
  let resultado;
  try {
    const v = await buscarVersion();
    const hay = v && esMasNueva(v.version, VERSION_APP);
    resultado = { nueva: hay ? v.version : '', notas: hay ? v.notas : '', url: hay ? v.url : '', estado: '' };
    if (hay) registro(`Hay una versión nueva del programa: ${v.version}`);
  } catch (e) {
    resultado = { estado: 'error', detalle: `No se pudo buscar actualizaciones (${e.message})` };
  }
  informar({ ...resultado, revisado: Date.now() });
}
export async function actualizarPrograma() {
  if (!EMPAQUETADO || !actualizacion.url || ['descargando', 'reiniciando'].includes(actualizacion.estado)) return;
  if (hayReunion()) return informar({ estado: 'error', detalle: 'Primero salí de la reunión: al actualizar, el programa se reinicia.' });
  informar({ estado: 'descargando', detalle: '' });
  registro(`Actualizando a la versión ${actualizacion.nueva}…`);
  let lanzadorNuevo;
  try {
    lanzadorNuevo = await instalar(actualizacion.url);
  } catch (e) {
    registro(`No se pudo actualizar: ${e.message}`);
    return informar({ estado: 'error', detalle: `No se pudo actualizar: ${e.message}` });
  }
  informar({ estado: 'reiniciando' });
  registro('Actualización instalada: reiniciando el programa');
  // Cerrar todo lo de esta versión (motor, conexiones y puertos) y abrir la nueva
  empezarCierre();
  cerrarMotor();
  await pausa(500);
  soltarPuertos();
  await reiniciar(lanzadorNuevo);
  process.exit(0);
}
