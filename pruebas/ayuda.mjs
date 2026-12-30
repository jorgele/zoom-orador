// Lo que comparten las pruebas: abrir el programa en una carpeta temporal (nunca en la del usuario),
// conectarse como motor, panel o dispositivo, y esperar a que algo pase.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import WebSocket from 'ws';

export const RAIZ = path.resolve(import.meta.dirname, '..');
export const pausa = ms => new Promise(r => setTimeout(r, ms));

// Espera a que la condición se cumpla (hasta 6 s) y devuelve lo que dio; si no se cumple, falla
export async function hasta(condicion, que, ms = 6000) {
  const limite = Date.now() + ms;
  for (;;) {
    const r = await condicion();
    if (r) return r;
    if (Date.now() > limite) throw new Error(`No pasó: ${que}`);
    await pausa(40);
  }
}

const puertoLibre = () => new Promise((ok, mal) => {
  const s = net.createServer().on('error', mal);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});

export function carpetaNueva() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'zoom-orador-'));
}

// Abre el programa. privado: archivos JSON que ya tiene la carpeta privado/ ({ 'config.json': {…} }).
// comando: qué ejecutar (por defecto, server.js desde el código fuente).
export async function abrirPrograma({ privado = {}, env = {}, carpeta = carpetaNueva(), comando = [path.join(RAIZ, 'server.js')] } = {}) {
  const enPrivado = nombre => path.join(carpeta, 'privado', nombre);
  fs.mkdirSync(path.join(carpeta, 'privado'), { recursive: true });
  for (const [nombre, datos] of Object.entries(privado)) fs.writeFileSync(enPrivado(nombre), typeof datos === 'string' ? datos : JSON.stringify(datos));
  if (!fs.existsSync(path.join(carpeta, 'public'))) fs.symlinkSync(path.join(RAIZ, 'public'), path.join(carpeta, 'public'), 'junction');

  const puerto = await puertoLibre(), puertoSeguro = await puertoLibre();
  const local = `http://localhost:${puerto}`;
  const conexiones = [];
  let salida = '', proceso;

  async function arrancar(mas = {}) {
    proceso = spawn(process.execPath, comando, {
      cwd: carpeta, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PORT: puerto, PORT_SEGURO: puertoSeguro, NO_ABRIR: 1, SIN_MOTOR: 1, ...env, ...mas },
    });
    for (const s of [proceso.stdout, proceso.stderr]) s.on('data', d => { salida += d; });
    await hasta(() => fetch(`${local}/info`).then(r => r.ok, () => false), `que arranque el programa\n${salida}`, 15000);
  }
  const parar = () => new Promise(r => {
    if (!proceso || proceso.exitCode !== null || proceso.signalCode) return r();
    proceso.on('exit', r); proceso.kill('SIGKILL');
  });

  // Conexión en vivo que recuerda lo recibido: .estado (el último) y .recibidos (todo menos los latidos)
  function conectar(ruta, { origen = local, base = `ws://localhost:${puerto}`, opciones = {} } = {}) {
    const ws = new WebSocket(base + ruta, { origin: origen, ...opciones });
    ws.recibidos = []; ws.estados = 0; ws.cerrada = false;
    ws.on('message', d => {
      const m = JSON.parse(d);
      if (m.tipo === 'ping') return;
      if (m.tipo === 'estado') { ws.estado = m; ws.estados++; }
      ws.recibidos.push(m);
    });
    ws.on('close', () => { ws.cerrada = true; });
    ws.mandar = obj => ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
    ws.recibio = tipo => ws.recibidos.filter(m => m.tipo === tipo);
    conexiones.push(ws);
    return new Promise((ok, mal) => { ws.on('open', () => ok(ws)); ws.on('error', mal); });
  }

  await arrancar();
  return {
    carpeta, puerto, puertoSeguro, local, conectar, parar, arrancar,
    seguro: ip => `https://${ip}:${puertoSeguro}`,
    leer: nombre => JSON.parse(fs.readFileSync(enPrivado(nombre), 'utf8')),
    existe: nombre => fs.existsSync(enPrivado(nombre)),
    escribir: (nombre, datos) => fs.writeFileSync(enPrivado(nombre), JSON.stringify(datos)),
    salida: () => salida,
    async panel() {
      const ws = await conectar('/ws?rol=puente');
      await hasta(() => ws.estado, 'el primer estado del panel');
      return ws;
    },
    // Motor de Zoom simulado: anota las órdenes que recibe
    motor: () => conectar('/ws?rol=motor'),
    // Dispositivo de esta misma PC: entra sin aprobación, con la vista que pide
    async dispositivo(vista = 'orador') {
      const ws = await conectar('/ws');
      ws.mandar({ tipo: 'hola', vista, id: 'a'.repeat(64), equipo: 'Prueba' });
      await hasta(() => ws.estado, 'el primer estado del dispositivo');
      return ws;
    },
    pedir: (ruta, opciones) => fetch(local + ruta, opciones),
    guardarCuenta: datos => fetch(`${local}/config`, { method: 'POST', headers: { Origin: local }, body: JSON.stringify(datos) }),
    async cerrar() {
      for (const c of conexiones) c.terminate();
      await parar();
      fs.rmSync(carpeta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

export const CUENTA = { id: 'a1', nombre: 'Congregación Ejemplo', sdkKey: 'clave-publica', sdkSecret: 'clave-secreta' };
export const CON_CUENTA = { 'config.json': { cuentas: [CUENTA], ultima: 'a1', recorridoVisto: true, novedadVista: 99 } };
export const gente = (cuantos, manos = 0) => Array.from({ length: cuantos }, (_, i) => (
  { id: i + 1, nombre: `Participante ${i + 1}`, mano: i < manos, manoDesde: i < manos ? i + 1 : null, reaccion: 0, mic: i % 2 ? 'cerrado' : 'abierto' }));

// IP privada de esta PC, para probar la entrada desde la red (sin una, esas pruebas se saltean).
// En Linux sin red privada: unshare -n python3 pruebas/con-red.py npm test
export const IP_PRIVADA = Object.values(os.networkInterfaces()).flat()
  .find(i => i.family === 'IPv4' && !i.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address))?.address;

// Playwright no es una dependencia del proyecto: si no está instalado, las pruebas de páginas se saltean
export async function abrirNavegador() {
  let chromium;
  try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { return null; }
  return chromium.launch().catch(() => chromium.launch({ channel: 'msedge' })).catch(() => null);
}
