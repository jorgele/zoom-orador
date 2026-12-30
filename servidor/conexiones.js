// Las conexiones en vivo (WebSocket) abiertas, cómo mandarles algo y cómo cerrar todo.
import { WebSocketServer } from 'ws';

export const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
export const puentes = new Set();  // pestañas del panel del anfitrión
export const clientes = new Set(); // dispositivos aprobados y conectados (ws.huella, ws.rol, ws.nombre)

export const abierta = ws => !!ws && ws.readyState === 1;
export function enviar(ws, obj) { if (abierta(ws)) ws.send(JSON.stringify(obj)); }
export function enviarATodos(conexiones, obj) {
  const texto = JSON.stringify(obj);
  for (const ws of conexiones) if (abierta(ws)) ws.send(texto);
}

// Cortar todas las conexiones y soltar los puertos (los usa la copia nueva del programa al actualizar)
export const servidores = []; // el de esta PC y el de la red (los abre server.js)
export function soltarPuertos() {
  for (const ws of wss.clients) ws.terminate();
  for (const s of servidores) { s.close(); s.closeAllConnections(); }
}
