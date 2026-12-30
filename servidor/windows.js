// Los otros programas que se usan por detrás: PowerShell, taskkill, el navegador (Edge o Chrome) y otra
// copia de este mismo.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { CARPETA } from './programa.js';

export const comillas = t => `'${String(t).replace(/'/g, "''")}'`; // texto literal para PowerShell

// Corre un programa oculto y devuelve lo que escribió
export const ejecutar = (archivo, args, opciones) => new Promise((ok, mal) => {
  execFile(archivo, args, { windowsHide: true, timeout: 120000, ...opciones }, (e, salida) => (e ? mal(e) : ok(String(salida || ''))));
});

// Script largo de PowerShell: va codificado, para que las comillas y los acentos lleguen tal cual
const argsDeScript = (script, extra = []) => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...extra,
  '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
export const ejecutarScript = (script, opciones) => ejecutar('powershell.exe', argsDeScript(script), opciones);

// PowerShell que queda abierto y conversa por líneas de texto (entrada y salida estándar).
//  - alLinea(texto): cada línea que escribe.
//  - alTerminar(codigo, errores): se cerró, o no se pudo abrir (una sola vez).
export function conversarConScript(script, { extra, env, alLinea, alTerminar }) {
  const proceso = spawn('powershell.exe', argsDeScript(script, extra), { windowsHide: true, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  let resto = '', errores = '';
  proceso.stdin.on('error', () => { /* ya cerrado */ });
  proceso.stdout.setEncoding('utf8');
  proceso.stdout.on('data', d => {
    const lineas = (resto + d).split('\n');
    resto = lineas.pop();
    for (const l of lineas) alLinea(l.trim());
  });
  proceso.stderr.on('data', d => { errores = (errores + d).slice(-500); });
  proceso.on('exit', codigo => alTerminar(codigo, errores));
  proceso.on('error', e => { if (!proceso.pid) alTerminar('no se pudo abrir', e.message); });
  return proceso;
}

// Cierra un proceso y todo lo que abrió
export function terminar(proceso) {
  if (proceso) execFile('taskkill', ['/PID', String(proceso.pid), '/T', '/F'], { windowsHide: true }, () => { /* ya estaba cerrado */ });
}

// Edge (viene con Windows) o, si no está, Chrome
export function buscarNavegador() {
  return [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean)
    .flatMap(base => [
      path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]).find(f => fs.existsSync(f));
}

// Abre otra copia de este programa en segundo plano, sin ventana (la actual puede cerrarse)
export const abrirEnFondo = variables => new Promise((ok, mal) => {
  const copia = spawn(process.execPath, [process.argv[1], '--fondo'],
    { detached: true, stdio: 'ignore', windowsHide: true, cwd: CARPETA, env: { ...process.env, ...variables } });
  copia.on('spawn', () => { copia.unref(); ok(); });
  copia.on('error', mal);
});
