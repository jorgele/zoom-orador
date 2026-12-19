// Actualizaciones automáticas desde GitHub y accesos directos de Windows.
//
// Cada versión publicada en https://github.com/jorgele/zoom-orador/releases trae dos archivos:
//   - ZoomOrador.zip     → el programa completo, para instalarlo por primera vez.
//   - actualizacion.zip  → solo app.cjs, public/ y el lanzador: lo que se reemplaza al actualizar.
// El node.exe (firmado por Node.js) no se toca, así Smart App Control no bloquea nada.
// La carpeta privado/ (cuentas, certificado, dispositivos) nunca se toca.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';

export const REPO = 'jorgele/zoom-orador';
// ZO_ACTUALIZACIONES: otra dirección, solo para probar el actualizador
const API = process.env.ZO_ACTUALIZACIONES || `https://api.github.com/repos/${REPO}/releases/latest`;

// "1.10.2" > "1.9.0"
export function esMasNueva(nueva, actual) {
  const a = String(nueva).replace(/^v/, '').split('.').map(Number);
  const b = String(actual).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

// Sin PSModulePath heredado: si el programa se abrió desde PowerShell 7, Windows PowerShell
// buscaría sus módulos en las carpetas de la 7 y fallaría.
const entorno = () => { const e = { ...process.env }; delete e.PSModulePath; return e; };
const ejecutar = (archivo, args) => new Promise((ok, mal) =>
  execFile(archivo, args, { windowsHide: true, timeout: 120000, env: entorno() }, (e, salida) => (e ? mal(e) : ok(String(salida || '')))));
const comillas = t => `'${String(t).replace(/'/g, "''")}'`; // texto literal para PowerShell

// Última versión publicada: { version, notas, url } o null si no hay o no hay internet
export async function buscarVersion() {
  const r = await fetch(API, { headers: { 'User-Agent': 'zoom-orador', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return null; // todavía no hay versiones publicadas
  if (!r.ok) throw new Error(`GitHub respondió ${r.status}`);
  const rel = await r.json();
  const zip = (rel.assets || []).find(a => a.name === 'actualizacion.zip');
  if (!zip) return null;
  return { version: String(rel.tag_name || '').replace(/^v/, ''), notas: String(rel.body || '').slice(0, 2000), url: zip.browser_download_url };
}

// Descarga y reemplaza los archivos del programa. Devuelve cuando todo quedó copiado.
export async function instalar(url, carpeta, privado) {
  const temp = path.join(privado, 'actualizacion');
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
  const necesarios = ['app.cjs', 'Iniciar Zoom Orador.cmd', 'public/dispositivo.html', 'public/puente.html', 'public/motor.html', 'public/certificado.html'];
  for (const f of necesarios) if (!fs.existsSync(path.join(destino, f))) throw new Error(`La actualización está incompleta (falta ${f})`);

  // Copiar: primero a un archivo ".nuevo" y después renombrar (si se corta a mitad, no queda un archivo roto)
  const copiar = rel => {
    const final = path.join(carpeta, rel);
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
export async function reiniciar(carpeta, lanzadorNuevo, enFondo = false) {
  const lanzador = path.join(carpeta, 'Iniciar Zoom Orador.cmd');
  // Desde la versión 1.2.0 el programa corre en segundo plano (sin ventana): se abre la copia
  // nueva directamente, también en segundo plano.
  if (enFondo) {
    if (lanzadorNuevo) { try { fs.copyFileSync(lanzadorNuevo, lanzador); } catch { /* queda el anterior */ } }
    const nuevo = spawn(process.execPath, [path.join(carpeta, 'app.cjs'), '--fondo'],
      { detached: true, stdio: 'ignore', windowsHide: true, cwd: carpeta, env: { ...entorno(), ZO_REINICIO: '1' } });
    nuevo.unref();
    return new Promise(ok => { nuevo.on('spawn', () => setTimeout(ok, 300)); nuevo.on('error', ok); });
  }
  let padre = '';
  try {
    padre = (await ejecutar('powershell.exe', ['-NoProfile', '-Command',
      `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(process.ppid)}").Name`])).trim().toLowerCase();
  } catch { /* no se sabe */ }
  // Cerrar el cmd viejo ANTES de cambiar su archivo (cmd lee el .cmd mientras lo ejecuta)
  if (padre === 'cmd.exe') { try { await ejecutar('taskkill', ['/PID', String(process.ppid), '/F']); } catch { /* ya cerrado */ } }
  if (lanzadorNuevo) { try { fs.copyFileSync(lanzadorNuevo, lanzador); } catch { /* queda el anterior */ } }
  // ZO_REINICIO: el programa nuevo no abre otra pestaña del puente si la que estaba abierta se reconecta
  // (línea de comandos armada a mano: cmd necesita las comillas tal cual). Sin esperar a que
  // termine y sin compartir la salida: la ventana nueva sigue abierta mientras se usa el programa.
  const hijo = spawn('cmd.exe', ['/d', '/s', '/c', `"start "Zoom Orador" "${lanzador}""`],
    { windowsVerbatimArguments: true, stdio: 'ignore', detached: true, env: { ...entorno(), ZO_REINICIO: '1' } });
  hijo.unref();
  await new Promise(ok => { hijo.on('spawn', () => setTimeout(ok, 300)); hijo.on('error', ok); });
}

// Accesos directos "Zoom Orador" en el escritorio y en el menú Inicio (una vez, o si se movió la carpeta)
export async function crearAccesos(carpeta, privado) {
  const marca = path.join(privado, 'accesos.txt');
  const lanzador = path.join(carpeta, 'Iniciar Zoom Orador.cmd');
  const icono = path.join(carpeta, 'zoom-orador.ico');
  const node = path.join(carpeta, 'node.exe');
  const app = path.join(carpeta, 'app.cjs');
  const firma = `${lanzador}|2`; // "|2": accesos de la versión 1.2.0 (ícono propio, sin ventana)
  try { if (fs.readFileSync(marca, 'utf8') === firma) return false; } catch { /* no estaban */ }
  if (!fs.existsSync(node) || !fs.existsSync(app)) return false;
  await ejecutar('powershell.exe', ['-NoProfile', '-Command', [
    '$s = New-Object -ComObject WScript.Shell',
    "foreach ($d in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {",
    "  $l = $s.CreateShortcut((Join-Path $d 'Zoom Orador.lnk'))",
    // node.exe directo y minimizado: el programa enseguida pasa a segundo plano
    `  $l.TargetPath = ${comillas(node)}`,
    `  $l.Arguments = ${comillas('"' + app + '"')}`,
    '  $l.WindowStyle = 7',
    `  $l.WorkingDirectory = ${comillas(carpeta)}`,
    fs.existsSync(icono) ? `  $l.IconLocation = ${comillas(icono)}` : '',
    "  $l.Description = 'Zoom Orador'",
    '  $l.Save()',
    '}',
  ].join('\n')]);
  fs.writeFileSync(marca, firma);
  return true;
}
