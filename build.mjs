// Genera la carpeta dist/ZoomOrador, lista para copiar a otra PC:
//   node.exe                  → Node.js oficial, con su firma digital intacta
//   app.cjs                   → el servidor con sus dependencias
//   public/                   → las páginas del puente y del orador
//   Iniciar Zoom Orador.cmd   → doble clic para arrancar
// Se usa el node.exe firmado (en vez de un único .exe modificado) porque Windows
// "Smart App Control" bloquea los ejecutables sin firma.
// Uso: npm run build            → solo la carpeta
//      npm run build -- --zip   → además dist/ZoomOrador.zip (instalar) y dist/actualizacion.zip
//                                 (lo que baja el actualizador): los publica GitHub en cada versión
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as esbuild from 'esbuild';

const version = process.env.VERSION_APP || JSON.parse(fs.readFileSync('package.json', 'utf8')).version; // VERSION_APP: solo para pruebas

const DESTINO = (process.env.DESTINO || 'dist/ZoomOrador').replace(/\\/g, '/'); // DESTINO: otra carpeta (para pruebas)
const ZIPS = DESTINO.replace(/\/[^/]+$/, '');
fs.mkdirSync(`${DESTINO}/public`, { recursive: true }); // se conservan privado/ (credenciales, certificado, etc.)

// 1. Unir el servidor y sus dependencias en un solo script
await esbuild.build({
  entryPoints: ['server.js'], bundle: true, platform: 'node', format: 'cjs',
  target: 'node22', outfile: `${DESTINO}/app.cjs`, logLevel: 'warning',
  define: { __VERSION_APP__: JSON.stringify(version) }, // activa actualizaciones y accesos directos
});

// 2. Páginas
const PAGINAS = ['comun.js', 'dispositivo.html', 'puente.html', 'certificado.html', 'motor.html', 'tutorial-zoom.html'];
for (const f of fs.readdirSync(`${DESTINO}/public`)) if (!PAGINAS.includes(f)) fs.rmSync(`${DESTINO}/public/${f}`); // páginas viejas
for (const f of PAGINAS) fs.copyFileSync(`public/${f}`, `${DESTINO}/public/${f}`);

// 3. Node.js oficial (firmado) y el lanzador
const nodeDestino = `${DESTINO}/node.exe`;
const mismoNode = fs.existsSync(nodeDestino) && fs.statSync(nodeDestino).size === fs.statSync(process.execPath).size;
if (!mismoNode) fs.copyFileSync(process.execPath, nodeDestino); // si ya está, no se toca (puede estar en uso)
fs.writeFileSync(`${DESTINO}/Iniciar Zoom Orador.cmd`,
  // Si el programa termina con un error, la ventana queda abierta para poder leerlo
  '@echo off\r\ntitle Zoom Orador\r\n"%~dp0node.exe" "%~dp0app.cjs"\r\nif errorlevel 1 pause\r\nexit\r\n'); // "exit": la ventana se cierra aunque la hayan abierto con "cmd /K"

// 4. Zips para publicar (sin la carpeta privado/, que es de cada PC)
if (process.argv.includes('--zip')) {
  const ps = cmd => execFileSync('powershell.exe', ['-NoProfile', '-Command', cmd], { stdio: 'inherit' });
  for (const z of [`${ZIPS}/ZoomOrador.zip`, `${ZIPS}/actualizacion.zip`]) fs.rmSync(z, { force: true });
  const archivos = ['node.exe', 'app.cjs', 'public', 'Iniciar Zoom Orador.cmd'];
  ps(`Compress-Archive -Path ${archivos.map(a => `'${DESTINO}/${a}'`).join(',')} -DestinationPath '${ZIPS}/ZoomOrador.zip'`);
  ps(`Compress-Archive -Path ${archivos.slice(1).map(a => `'${DESTINO}/${a}'`).join(',')} -DestinationPath '${ZIPS}/actualizacion.zip'`);
  console.log(`Zips: ${ZIPS}/ZoomOrador.zip y ${ZIPS}/actualizacion.zip`);
}

console.log(`\nListo: ${DESTINO} versión ${version}  (abrir "Iniciar Zoom Orador.cmd")`);
