// Lo básico del programa, que usan todos los demás archivos: versión, carpetas, puertos y registro.
import fs from 'node:fs';
import path from 'node:path';

// Versión del programa: la pone build.mjs (desde package.json) al empaquetar.
// Con "npm start" no hay versión: no se buscan actualizaciones ni se crean accesos directos.
export const VERSION_APP = typeof __VERSION_APP__ !== 'undefined' ? __VERSION_APP__ : 'desarrollo';
export const EMPAQUETADO = VERSION_APP !== 'desarrollo';
// Corre en segundo plano, sin ventana (así se relanza a sí mismo el programa empaquetado)
export const EN_FONDO = process.argv.includes('--fondo');

// Si se abrió desde PowerShell 7, Windows PowerShell (el que usa el programa) buscaría sus módulos en
// las carpetas de la 7 y fallaría. Vale para todos los procesos que se abren después.
delete process.env.PSModulePath;

// Carpeta de trabajo: la del programa empaquetado (app.cjs), o la del proyecto con npm start
export const CARPETA = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
// Todo lo privado (credenciales, certificado, dispositivos, registro y perfil del motor) va en la
// subcarpeta "privado": para compartir el programa sin tus datos, alcanza con borrar esa carpeta.
export const PRIVADO = path.join(CARPETA, 'privado');
export const enPrivado = nombre => path.join(PRIVADO, nombre);
fs.mkdirSync(PRIVADO, { recursive: true });
// Versiones anteriores guardaban estos archivos junto al programa: se mudan solos a "privado"
for (const f of ['config.json', 'certificado.json', 'dispositivos.json', 'registro.txt']) {
  const viejo = path.join(CARPETA, f);
  try { if (fs.existsSync(viejo) && !fs.existsSync(enPrivado(f))) fs.renameSync(viejo, enPrivado(f)); } catch { /* se deja como está */ }
}

// Con lo que se abre el programa (lo escribe build.mjs)
export const LANZADOR = path.join(CARPETA, 'Iniciar Zoom Orador.cmd');

export const PORT = Number(process.env.PORT) || 3000;               // puente (local)
export const PORT_SEGURO = Number(process.env.PORT_SEGURO) || 3443; // orador (red, HTTPS)

// Momentos en que el programa se cerró por un error y se reabrió solo (los pasa la copia que se cerró; ver recuperar.js)
export const CAIDAS = String(process.env.ZO_CAIDAS || '').split(',').map(Number).filter(Boolean);
delete process.env.ZO_CAIDAS;

// ---- Registro: en la ventana del programa y en registro.txt ----
// Quién se conecta y qué hace (ayuda a diagnosticar). Al arrancar, el de la vez anterior queda en
// registro-anterior.txt; si el programa se reabrió solo por un error, se sigue escribiendo en el mismo,
// así el error no se pierde.
const ARCHIVO_REGISTRO = enPrivado('registro.txt');
let lineasArranque = []; // lo anotado antes de estar funcionando: pasa al registro nuevo
export function registro(texto) {
  const linea = `  [${new Date().toLocaleTimeString('es')}] ${texto}`;
  console.log(linea);
  if (lineasArranque) lineasArranque.push(linea);
  try { fs.appendFileSync(ARCHIVO_REGISTRO, linea + '\n'); } catch { /* ignorar */ }
}
export function empezarRegistro() {
  const lineas = lineasArranque; lineasArranque = null;
  if (CAIDAS.length) return;
  try { fs.renameSync(ARCHIVO_REGISTRO, enPrivado('registro-anterior.txt')); } catch { /* no había, o está en uso */ }
  try { fs.writeFileSync(ARCHIVO_REGISTRO, lineas.map(l => l + '\n').join('')); } catch { /* sin archivo, solo pantalla */ }
}

// ---- ¿Se está cerrando? (nada se vuelve a abrir solo) ----
let cerrando = false;
export const seEstaCerrando = () => cerrando;
export const empezarCierre = () => { cerrando = true; };
