// Cómo entra un dispositivo: se presenta con su identificador. Si ya fue aprobado entra en el rol que
// le asignó el anfitrión (lo que pida la página no importa); si es nuevo, queda esperando.
import crypto from 'node:crypto';
import os from 'node:os';
import { registro } from './programa.js';
import { repartir, avisarPuente } from './cambios.js';
import { clientes, enviar } from './conexiones.js';
import { ipDe } from './red.js';
import { leerObjeto, textoLimpio } from './util.js';
import { avisarPendiente } from './escritorio.js';
import { procesarOrden } from './ordenes.js';
import { anotarBateria } from './baterias.js';
import { pedirVideo } from './video.js';
import {
  pendientes, fueRechazado, buscarAprobado, buscarAnterior, olvidarViejos, marcarVisto, renombrarPropio,
  esRol, nombreDisp, huellaDe, codigoDe, quien,
} from './dispositivos.js';

const NOMBRE_PC = textoLimpio(os.hostname(), 40); // los dispositivos ven a qué PC se conectan
// Lo que manda un dispositivo son siempre valores sueltos. Con un objeto o una lista adentro no se lee: convertirlos en
// texto puede dar error, y eso cerraría el programa (lo puede mandar cualquiera de la red, sin aprobación)
function leerPlano(texto) {
  const m = leerObjeto(texto);
  return m && Object.values(m).every(v => v === null || typeof v !== 'object') ? m : null;
}
const MAX_PENDIENTES = 10;       // en total
const MAX_PENDIENTES_POR_IP = 2; // así nadie puede ocupar todos los lugares de espera

export function conectarDispositivo(ws, req, esEstaPC) {
  const ip = ipDe(req);
  const espera = setTimeout(() => {
    registro(`Conexión desde ${ip} cerrada: no se identificó (¿página vieja? recargarla)`);
    ws.close();
  }, 5000);
  ws.once('message', msg => {
    clearTimeout(espera);
    const m = leerPlano(msg);
    if (!m || m.tipo !== 'hola' || !/^[a-f0-9]{64}$/.test(m.id || '')) return ws.close();
    const huella = huellaDe(m.id);
    // equipo: tipo de aparato que detecta la página; nombre: el que propone quien tiene el dispositivo
    const equipo = String(m.equipo || m.nombre || 'Dispositivo').replace(/[^\p{L}\p{N} ·.,()-]/gu, '').slice(0, 60);
    const propuesto = m.equipo ? nombreDisp(m.nombre) : '';
    Object.assign(ws, { huella, nombre: propuesto || equipo, ip, puerto: req.socket.remotePort });

    // La propia PC del anfitrión no necesita aprobación (vista de prueba de cualquiera de los dos roles)
    if (esEstaPC) return admitir(ws, esRol(m.vista) ? m.vista : 'orador', 'Esta PC');
    olvidarViejos();
    const aprobado = buscarAprobado(huella);
    if (aprobado) return admitir(ws, aprobado.rol, aprobado.nombre);
    if (fueRechazado(huella)) { enviar(ws, { tipo: 'rechazado' }); return ws.close(); }
    pedirAcceso(ws, { huella, equipo, propuesto, ip });
  });
}

function pedirAcceso(ws, { huella, equipo, propuesto, ip }) {
  // El mismo dispositivo esperando en otra pestaña: se reemplaza
  for (const [k, p] of pendientes) if (p.huella === huella) { pendientes.delete(k); p.ws.close(); }
  const deEsaIP = [...pendientes.values()].filter(x => x.ip === ip).length;
  if (pendientes.size >= MAX_PENDIENTES || deEsaIP >= MAX_PENDIENTES_POR_IP) {
    registro(`Solicitud rechazada desde ${ip}: demasiadas solicitudes pendientes`);
    return ws.close();
  }

  const clave = crypto.randomBytes(8).toString('hex'), codigo = codigoDe(huella);
  // ¿Ya había estado aprobado? Se proponen su nombre y su rol de antes
  const antes = buscarAnterior(huella), nombreAntes = antes ? nombreDisp(antes.nombre) : '';
  const pendiente = {
    ws, huella, nombre: propuesto || nombreAntes, equipo, ip, codigo,
    anterior: antes && esRol(antes.rol) ? { rol: antes.rol, nombre: nombreAntes } : null,
    admitir: (rol, nombre) => admitir(ws, rol, nombre),
  };
  pendientes.set(clave, pendiente);
  enviar(ws, { tipo: 'pendiente', codigo, nombre: pendiente.nombre, servidor: NOMBRE_PC });
  avisarPendiente();
  registro(`Esperando aprobación: ${ws.nombre} (${equipo}, ${ip}:${ws.puerto}), código ${codigo}`);
  // Mientras espera, quien tiene el dispositivo puede escribir cómo se llama (lo ve el anfitrión)
  ws.on('message', msg => {
    const m = leerPlano(msg);
    if (!m || m.tipo !== 'nombre' || pendientes.get(clave) !== pendiente) return;
    pendiente.nombre = nombreDisp(m.nombre);
    avisarPuente();
  });
  ws.on('close', () => { if (pendientes.delete(clave)) avisarPuente(); });
  avisarPuente();
}

function admitir(ws, rol, nombre) {
  Object.assign(ws, { rol, nombre });
  // Primero se le dice al dispositivo en qué rol entra: la página muestra esa vista
  enviar(ws, { tipo: 'rol', rol, codigo: codigoDe(ws.huella), nombre, servidor: NOMBRE_PC });
  clientes.add(ws);
  marcarVisto(ws.huella);
  registro(`Conectado: ${quien(ws)}`);
  ws.on('close', (codigo, motivo) => {
    clientes.delete(ws);
    marcarVisto(ws.huella);
    registro(`Desconectado: ${quien(ws)} (código ${codigo}${motivo && motivo.length ? ', ' + motivo : ''})`);
    repartir();
  });
  ws.on('message', msg => {
    const m = leerPlano(msg);
    if (m) recibirOrden(ws, m);
  });
  repartir(); // recibe el estado y el puente ve que se conectó
}

// Cuánta batería tiene el dispositivo: solo le interesa al panel
function recibirBateria(ws, m) {
  const cambio = anotarBateria(ws.huella, m);
  if (cambio === 'carga') registro(`Batería: ${m.nivel}%${m.cargando ? ', cargando' : ''} · ${quien(ws)}`);
  if (cambio) avisarPuente();
}

// Lo único que puede ordenar cada rol. Se mira el rol que la conexión tiene HOY (puede cambiar)
const PERMITIDAS = {
  orador: ['escala'], // el tamaño de la letra (sus botones A− / A+)
  asistente: ['crono', 'mensaje', 'borrarMensaje', 'alerta', 'escala', 'destacar', 'horaActual', 'posCrono', 'soloCrono'],
};
function recibirOrden(ws, m) {
  if (m.tipo === 'latido') { ws.vivo = true; return; } // la página avisa que sigue viva
  if (m.tipo === 'bateria') return recibirBateria(ws, m);
  if (m.tipo === 'verVideo') { if (ws.rol === 'orador') pedirVideo(ws, m); return; }
  if (m.tipo === 'renombrarme') { if (renombrarPropio(ws.huella, m)) repartir(); return; }
  if (!PERMITIDAS[ws.rol]?.includes(m.tipo)) return registro(`Orden no permitida de ${quien(ws)}: ${m.tipo}`);
  if (ws.rol === 'asistente') registro(`Asistente ${ws.nombre}: ${m.tipo}${m.accion ? ' ' + m.accion : ''}`);
  procesarOrden(m);
}
