// Conexiones en vivo (WebSocket): quién puede abrir una, el latido y el panel del anfitrión.
import crypto from 'node:crypto';
import { PORT, PORT_SEGURO, registro } from './programa.js';
import { avisarPuente } from './cambios.js';
import { abierta, enviar, puentes, wss } from './conexiones.js';
import { desdeRedLocal, esLocal, esOradorLegitimo, esPuenteLegitimo, ipDe, ipPropiaDe, vieneDelPuente } from './red.js';
import { leerObjeto } from './util.js';
import { quien } from './dispositivos.js';
import { conectarDispositivo } from './entrada.js';
import { conectarMotor } from './zoom.js';
import { procesarOrden } from './ordenes.js';
import { actualizarPrograma, buscarActualizacion } from './actualizar.js';
import { avisarQueSigue } from './escritorio.js';

const MAX_POR_IP = 20; // conexiones desde una misma dirección de la red

// Identifica esta ejecución del programa. Las páginas abiertas lo comparan al reconectarse:
// si cambió (se reinició o actualizó el programa), se recargan solas para usar el código nuevo.
const EJECUCION = crypto.randomBytes(6).toString('hex');

// Panel del anfitrión. Puede haber varias pestañas; recargarlas no afecta nada
function conectarPuente(ws) {
  puentes.add(ws);
  avisarPuente();
  ws.on('message', msg => {
    const m = leerObjeto(msg);
    if (!m) return;
    // Actualizar el programa: solo desde el puente (nunca un asistente)
    if (m.tipo !== 'actualizacion') procesarOrden(m);
    else if (m.accion === 'instalar') actualizarPrograma();
    else buscarActualizacion();
  });
  ws.on('close', () => { puentes.delete(ws); setTimeout(avisarQueSigue, 3000); }); // 3 s: una recarga no cuenta
}

// El navegador siempre envía Origin, así que solo se aceptan conexiones desde las propias páginas del
// programa. seguro: por la red (https); si no, desde esta PC.
export const aceptarWS = seguro => (req, socket, head) => {
  socket.on('error', () => { /* se cortó antes de terminar de conectarse */ });
  const ip = ipDe(req);
  const rechazar = () => {
    registro(`Conexión rechazada desde ${ip}: url=${req.url} host=${req.headers.host} origin=${req.headers.origin}`);
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy();
  };
  const aceptar = alConectar => wss.handleUpgrade(req, socket, head, ws => {
    ws.vivo = true;
    ws.ipRemota = ip;
    ws.ipPropia = ipPropiaDe(req);
    // Un mensaje inválido o demasiado grande cierra esa conexión (sin esto, cerraría el programa)
    ws.on('error', e => registro(`Error de conexión con ${quien(ws)}: ${e.message}`));
    ws.on('pong', () => { ws.vivo = true; });
    enviar(ws, { tipo: 'version', v: EJECUCION });
    alConectar(ws);
  });

  const propia = seguro ? null : { '/ws?rol=motor': conectarMotor, '/ws?rol=puente': conectarPuente }[req.url]; // el programa mismo
  if (propia) return esPuenteLegitimo(req) && vieneDelPuente(req) ? aceptar(propia) : rechazar();

  registro(`Intento de conexión desde ${ip}:${req.socket.remotePort} (${seguro ? 'https' : 'http'})`);
  if (req.url !== '/ws') return rechazar();
  if (seguro && (!desdeRedLocal(req) || [...wss.clients].filter(c => c.ipRemota === ip).length >= MAX_POR_IP)) return rechazar();
  if (!(seguro ? esOradorLegitimo(req, 'https', PORT_SEGURO) : esOradorLegitimo(req, 'http', PORT))) return rechazar();
  const esEstaPC = !seguro && esLocal(req);
  aceptar(ws => conectarDispositivo(ws, req, esEstaPC));
};

// Latido cada 5 s:
//  - un "ping" de WebSocket: si una conexión no responde al siguiente latido, está muerta
//    (por ejemplo, el teléfono se apagó o perdió el Wi-Fi) y se cierra, así el puente
//    no muestra como conectado a quien ya no lo está;
//  - un mensaje {tipo:'ping'}: la página sabe que la conexión sigue viva; si pasa mucho
//    sin recibir nada, se reconecta sola.
export function empezarLatido() {
  setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.vivo) { registro(`Conexión sin respuesta, se cierra: ${quien(ws)}`); ws.terminate(); continue; }
      ws.vivo = false;
      if (abierta(ws)) ws.ping();
      enviar(ws, { tipo: 'ping' });
    }
  }, 5000);
}
