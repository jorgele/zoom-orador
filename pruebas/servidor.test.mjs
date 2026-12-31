// El servidor visto desde afuera: órdenes, permisos, cuentas y lo que se guarda en privado/.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { abrirPrograma, hasta, pausa, gente, CON_CUENTA } from './ayuda.mjs';

const conPrograma = (opciones, prueba) => async t => {
  const p = await abrirPrograma(opciones);
  try { await prueba(p, t); } finally { await p.cerrar(); }
};
// Manda una orden y espera el estado que produce
async function ordenar(ws, orden) {
  const antes = ws.estados;
  ws.mandar(orden);
  await hasta(() => ws.estados > antes, `un estado después de ${JSON.stringify(orden)}`);
  return ws.estado;
}

test('cronómetro: los tres modos', conPrograma({}, async p => {
  const panel = await p.panel();
  const crono = async orden => (await ordenar(panel, { tipo: 'crono', ...orden })).crono;

  let c = await crono({ accion: 'iniciar' });
  assert.equal(c.corriendo, true);
  await pausa(300);
  c = await crono({ accion: 'parar' });
  assert.equal(c.corriendo, false);
  assert.ok(c.transcurrido >= 280 && c.transcurrido < 1500, `transcurrido ${c.transcurrido}`);
  assert.equal((await crono({ accion: 'reiniciar' })).transcurrido, 0);

  c = await crono({ accion: 'configurar', modo: 'reg', minutos: '25' });
  assert.deepEqual([c.modo, c.duracion, c.corriendo], ['reg', 25 * 60000, false]);
  c = await crono({ accion: 'configurar', modo: 'inventado', minutos: '-3', hora: '99:99' });
  assert.deepEqual([c.modo, c.duracion, c.hora], ['reg', 25 * 60000, ''], 'los valores que no sirven se ignoran');

  const dentroDe = min => { const f = new Date(Date.now() + min * 60000); return [f.getHours(), f.getMinutes()].map(n => String(n).padStart(2, '0')).join(':'); };
  c = await crono({ accion: 'configurar', modo: 'hora', hora: dentroDe(30) });
  assert.ok(c.falta > 28 * 60000 && c.falta <= 30 * 60000, `falta ${c.falta}`);
  c = await crono({ accion: 'iniciar' });
  assert.ok(c.duracion > 28 * 60000 && c.duracion <= 30 * 60000);

  c = await crono({ accion: 'configurar', modo: 'asc' });
  c = await crono({ accion: 'iniciar' });
  c = await crono({ accion: 'objetivo', segundos: 90 });
  assert.deepEqual([c.objetivo, c.corriendo], [90000, true], 'el tiempo asignado no detiene el cronómetro');
  assert.equal((await crono({ accion: 'objetivo', segundos: 'x' })).objetivo, 0);
}));

test('mensajes, tamaños y llamada de atención', conPrograma({}, async p => {
  const panel = await p.panel(), orador = await p.dispositivo('orador');
  assert.equal((await ordenar(panel, { tipo: 'mensaje', texto: '  ' + 'x'.repeat(200) })).mensaje.texto.length, 128);
  panel.mandar({ tipo: 'destacar' });
  await hasta(() => orador.recibio('destacar').length === 1, 'que el orador lo destaque');
  assert.equal((await ordenar(panel, { tipo: 'borrarMensaje' })).mensaje, null);

  for (let i = 0; i < 25; i++) await ordenar(panel, { tipo: 'escala', accion: 'mas' });
  assert.equal(panel.estado.escala, 3, 'tope de arriba');
  for (let i = 0; i < 30; i++) await ordenar(panel, { tipo: 'escala', que: 'crono', accion: 'menos' });
  assert.deepEqual([panel.estado.escala, panel.estado.escalaCrono], [3, 0.5], 'tope de abajo, y cada tamaño por separado');
  assert.equal((await ordenar(panel, { tipo: 'escala', accion: 'normal' })).escala, 1);
  assert.equal((await ordenar(panel, { tipo: 'horaActual', valor: true })).horaActual, true);

  assert.equal(panel.estado.posCrono, 'auto');
  panel.mandar({ tipo: 'posCrono', valor: 'izquierda' }); // lo que no existe se ignora
  for (const donde of ['arriba', 'abajo', 'auto']) assert.equal((await ordenar(panel, { tipo: 'posCrono', valor: donde })).posCrono, donde);

  panel.mandar({ tipo: 'alerta' }); panel.mandar({ tipo: 'alerta' });
  await hasta(() => orador.recibio('alerta').length && panel.recibio('alerta').length, 'la llamada de atención');
  await pausa(200);
  assert.equal(orador.recibio('alerta').length, 1, 'como mucho una cada 2 segundos');
}));

test('permisos de cada rol', conPrograma({}, async p => {
  const orador = await p.dispositivo('orador'), asistente = await p.dispositivo('asistente');
  assert.deepEqual([orador.recibio('rol')[0].rol, asistente.recibio('rol')[0].rol], ['orador', 'asistente']);
  assert.equal('dispositivos' in orador.estado, false, 'los dispositivos no ven a los demás dispositivos');

  for (const tipo of ['crono', 'mensaje', 'soloCrono', 'horaActual', 'zoom', 'dispositivo']) orador.mandar({ tipo, accion: 'iniciar', texto: 'no', valor: true });
  orador.mandar({ tipo: 'posCrono', valor: 'arriba' });
  for (const orden of [{ tipo: 'zoom', accion: 'conectar', modo: 'app' }, { tipo: 'dispositivo', accion: 'quitar' }, { tipo: 'lista', conectado: true, participantes: gente(3) }]) asistente.mandar(orden);
  for (const basura of ['no es json', '[]', '"texto"', 'null', '{"tipo":["crono"]}', '{"tipo":"constructor"}']) asistente.mandar(basura);
  await ordenar(orador, { tipo: 'escala', accion: 'mas' }); // lo único que puede el orador
  const e = orador.estado;
  assert.deepEqual([e.crono.corriendo, e.mensaje, e.soloCrono, e.horaActual, e.posCrono, e.participantes.length, e.escala], [false, null, false, false, 'auto', 0, 1.1]);

  await hasta(() => asistente.estado.escala === 1.1, 'que le llegue también al asistente'); // va por otra conexión: puede llegar un instante después
  assert.equal((await ordenar(asistente, { tipo: 'mensaje', texto: 'Hola' })).mensaje.texto, 'Hola');
  assert.equal((await ordenar(asistente, { tipo: 'soloCrono', valor: true })).soloCrono, true);
  assert.equal((await ordenar(asistente, { tipo: 'posCrono', valor: 'arriba' })).posCrono, 'arriba');
  assert.equal((await ordenar(asistente, { tipo: 'crono', accion: 'iniciar' })).crono.corriendo, true);

  const panel = await p.panel();
  panel.mandar({ tipo: 'lista', conectado: true, participantes: gente(3) });
  await pausa(200);
  assert.equal(panel.estado.participantes.length, 0, 'la lista solo la manda el motor');
}));

test('reunión con cuenta de Zoom: conectar, lista y desconectar', conPrograma({ privado: CON_CUENTA }, async p => {
  const panel = await p.panel(), motor = await p.motor(), orador = await p.dispositivo();
  await hasta(() => panel.estado.motorListo, 'que el panel vea al motor');

  await ordenar(panel, { tipo: 'zoom', accion: 'conectar', cuenta: 'no-existe', reunion: '123' });
  assert.deepEqual([panel.estado.zoom.estado, panel.estado.zoom.detalle], ['error', 'Elegí la cuenta de Zoom (congregación)']);

  await ordenar(panel, { tipo: 'zoom', accion: 'conectar', cuenta: 'a1', reunion: '123 4567 8901', clave: 'abc', nombre: 'Panel' });
  const pedido = await hasta(() => motor.recibio('zoom')[0], 'que el motor reciba la orden');
  assert.deepEqual(pedido, { tipo: 'zoom', accion: 'conectar', reunion: '12345678901', clave: 'abc', nombre: 'Panel', cuenta: 'a1' });
  assert.deepEqual([panel.estado.zoom.estado, panel.estado.zoom.cuenta], ['conectando', 'Congregación Ejemplo']);
  const { cuentas: [cuenta] } = p.leer('config.json');
  assert.deepEqual([cuenta.reunion, cuenta.reuniones], ['12345678901', [{ reunion: '12345678901', clave: 'abc' }]], 'la reunión queda guardada en la cuenta');

  motor.mandar({ tipo: 'zoomEstado', estado: 'conectado' });
  motor.mandar({ tipo: 'lista', conectado: true, participantes: [
    { id: 1, nombre: 'Ana\u0007\u202e', mano: true, manoDesde: 5, mic: 'abierto', extra: 'no' }, { id: 'x', nombre: 'n'.repeat(300), mic: 'raro' }, null] });
  await hasta(() => orador.estado.participantes.length === 3, 'la lista en el orador');
  assert.deepEqual(orador.estado.participantes[0], { id: 1, nombre: 'Ana', mano: true, manoDesde: 5, reaccion: 0, mic: 'abierto' });
  assert.deepEqual([orador.estado.participantes[1].id, orador.estado.participantes[1].nombre.length, orador.estado.participantes[1].mic], [0, 120, 'sin']);
  assert.equal(orador.estado.participantes[2].nombre, '(sin nombre)');

  // El motor repite la lista por las dudas: a las pantallas se les manda solo si cambió
  const antes = orador.recibidos.length, igual = gente(5, 1);
  for (const participantes of [igual, igual, igual, gente(6, 1)]) motor.mandar({ tipo: 'lista', conectado: true, participantes });
  await hasta(() => orador.estado.participantes.length === 6, 'la lista cambiada');
  assert.deepEqual(orador.recibidos.slice(antes).filter(m => m.tipo === 'estado').map(m => m.participantes.length), [5, 6]);

  // Si el motor se cae y vuelve, entra solo a la misma reunión
  motor.close();
  await hasta(() => panel.estado.zoom.estado === 'esperando' && !orador.estado.conectado, 'que se note la caída del motor');
  const otro = await p.motor();
  assert.equal((await hasta(() => otro.recibio('zoom')[0], 'que reentre')).reunion, '12345678901');

  await ordenar(panel, { tipo: 'zoom', accion: 'salir' });
  await hasta(() => otro.recibio('zoom').some(m => m.accion === 'salir'), 'la orden de salir');
  otro.mandar({ tipo: 'zoomEstado', estado: 'desconectado' });
  otro.mandar({ tipo: 'lista', conectado: false, participantes: [] });
  await hasta(() => panel.estado.zoom.estado === 'desconectado' && !orador.estado.conectado, 'la desconexión');
}));

test('ni el anfitrión ni la conexión propia están en la lista ni en la cuenta, y se recuerda el pico', conPrograma({ privado: CON_CUENTA }, async p => {
  const panel = await p.panel(), motor = await p.motor();
  const conectar = async nombre => {
    await ordenar(panel, { tipo: 'zoom', accion: 'conectar', cuenta: 'a1', reunion: '123', nombre });
    motor.mandar({ tipo: 'zoomEstado', estado: 'conectado' });
  };
  const salir = async () => {
    await ordenar(panel, { tipo: 'zoom', accion: 'salir' });
    motor.mandar({ tipo: 'zoomEstado', estado: 'desconectado' }); motor.mandar({ tipo: 'lista', conectado: false, participantes: [] });
    await hasta(() => !panel.estado.conectado, 'la desconexión');
  };
  const llega = async (participantes, ids, pico, que) => {
    motor.mandar({ tipo: 'lista', conectado: true, participantes });
    await hasta(() => panel.estado.conectado && JSON.stringify([panel.estado.participantes.map(x => x.id), panel.estado.pico.cuantos]) === JSON.stringify([ids, pico]), que);
  };
  await conectar('Ana');
  const ana = { id: 10, nombre: 'Ana' }, otra = { id: 11, nombre: 'Beto' }, propia = { id: 20, nombre: 'ana ' };
  await llega([ana, { ...propia, propio: true }, otra], [10, 11], 2, 'marcada por el motor: queda la persona del mismo nombre');
  await llega([ana, propia, otra, { id: 12, nombre: 'Caro' }], [10, 11, 12], 3, 'sin marcar: se saca por el nombre, solo la última');
  await llega([{ ...propia, propio: true }, otra, { id: 5, nombre: 'Panel orador' }], [11], 3, 'un panel viejo tampoco se ve, y el pico queda');
  await llega([{ id: 6, nombre: 'Salón', anfitrion: true }, otra], [11], 3, 'el anfitrión, tampoco');
  const { momento } = panel.estado.pico;
  assert.ok(Math.abs(Date.now() - momento) < 10000, 'la hora del pico');
  await llega([otra], [11], 3, 'baja la cantidad');
  assert.equal(panel.estado.pico.momento, momento, 'la hora es la del pico, no la última');
  await salir();
  assert.equal(panel.estado.pico.cuantos, 3, 'al terminar se sigue viendo');
  await conectar('');
  await llega([{ id: 30, nombre: 'Panel orador' }, otra], [11], 1, 'otra reunión empieza de cero');
}));

test('ajustes: cada cuenta recuerda los suyos y sobreviven a un reinicio', conPrograma({ privado: CON_CUENTA }, async p => {
  let panel = await p.panel();
  await ordenar(panel, { tipo: 'escala', accion: 'mas' });
  await ordenar(panel, { tipo: 'horaActual', valor: true });
  await ordenar(panel, { tipo: 'posCrono', valor: 'arriba' });
  await ordenar(panel, { tipo: 'crono', accion: 'configurar', modo: 'reg', minutos: 7 });
  await hasta(() => p.leer('config.json').cuentas[0].ajustes?.minutos === 7, 'que se guarden');
  assert.deepEqual(p.leer('config.json').cuentas[0].ajustes, { escala: 1.1, escalaCrono: 1, horaActual: true, posCrono: 'arriba', modo: 'reg', hora: '', objetivo: 0, minutos: 7 });
  await ordenar(panel, { tipo: 'soloCrono', valor: true });
  await p.parar(); await p.arrancar();
  panel = await p.panel();
  const e = panel.estado;
  assert.deepEqual([e.escala, e.horaActual, e.posCrono, e.crono.modo, e.crono.duracion, e.soloCrono], [1.1, true, 'arriba', 'reg', 7 * 60000, false], '"solo cronómetro" es del momento');
}));

test('solo cronómetro sin ninguna cuenta: los ajustes también se guardan', conPrograma({}, async p => {
  const panel = await p.panel();
  await ordenar(panel, { tipo: 'soloCrono', valor: true });
  await ordenar(panel, { tipo: 'horaActual', valor: true });
  await hasta(() => p.existe('config.json') && p.leer('config.json').ajustesCrono?.horaActual, 'que se guarden');
  assert.equal(p.leer('config.json').ultimoPerfil, 'crono');
}));

test('si se reabre después de un error, retoma lo que estaba en curso', conPrograma({ privado: CON_CUENTA }, async p => {
  await p.parar();
  p.escribir('en-curso.json', { momento: Date.now(), zoomDeseado: { reunion: '99', clave: '', nombre: 'Panel', cuenta: 'a1' }, cuenta: 'Congregación Ejemplo', app: false,
    crono: { modo: 'asc', corriendo: true, desde: Date.now() - 60000, acumulado: 0, duracion: 600000, objetivo: 0, hora: '' }, mensaje: { id: 1, texto: 'Sigo' }, soloCrono: true });
  await p.arrancar({ ZO_CAIDAS: String(Date.now()) });
  const panel = await p.panel(), e = panel.estado;
  assert.deepEqual([e.zoom.estado, e.zoom.reunion, e.zoom.cuenta, e.mensaje.texto, e.soloCrono, e.crono.corriendo], ['esperando', '99', 'Congregación Ejemplo', 'Sigo', true, true]);
  assert.ok(e.crono.transcurrido >= 60000);
  assert.equal(p.existe('en-curso.json'), false, 'se retoma una sola vez');
  const motor = await p.motor();
  assert.equal((await hasta(() => motor.recibio('zoom')[0], 'que reentre')).reunion, '99');
}));

test('cuentas: agregar, modificar y borrar, sin mostrar nunca el Client Secret', conPrograma({}, async p => {
  const guardar = async datos => { const r = await p.guardarCuenta(datos); return [r.status, (await r.json()).error || 'ok']; };
  assert.deepEqual(await guardar({ nombre: '' }), [400, 'Falta el nombre']);
  assert.deepEqual(await guardar({ nombre: 'Norte' }), [400, 'Faltan el Client ID o el Client Secret']);
  assert.deepEqual(await guardar({ nombre: 'Norte', sdkKey: 'abcdef', sdkSecret: 'secreto-uno' }), [200, 'ok']);
  assert.deepEqual(await guardar({ nombre: 'norte', sdkKey: 'x', sdkSecret: 'y' }), [400, 'Ya hay una cuenta con ese nombre']);
  assert.deepEqual(await guardar({ nombre: 'Sur', sdkKey: 'x', sdkSecret: 'secreto-dos' }), [200, 'ok']);

  const texto = await (await p.pedir('/info')).text(), info = JSON.parse(texto);
  assert.ok(!texto.includes('secreto'), 'el Client Secret no sale del programa');
  assert.deepEqual([info.configurado, info.cuentas.map(c => c.nombre), info.cuentas[0].clientId], [true, ['Norte', 'Sur'], '…cdef']);
  const [norte, sur] = info.cuentas;
  assert.equal(info.ultima, norte.id);

  assert.deepEqual(await guardar({ id: norte.id, nombre: 'Norte 2', sdkKey: '', sdkSecret: '' }), [200, 'ok']);
  assert.equal(p.leer('config.json').cuentas[0].sdkSecret, 'secreto-uno', 'las credenciales vacías no se tocan');

  // Firma para entrar a la reunión: con las credenciales de la cuenta pedida
  const { firma } = await (await p.pedir(`/firma?reunion=123-456&cuenta=${sur.id}`)).json();
  const [cabeza, cuerpo, sello] = firma.split('.');
  assert.equal(sello, crypto.createHmac('sha256', 'secreto-dos').update(`${cabeza}.${cuerpo}`).digest('base64url'));
  const datos = JSON.parse(Buffer.from(cuerpo, 'base64url'));
  assert.deepEqual([datos.mn, datos.role, datos.appKey, datos.exp - datos.iat], ['123456', 0, 'x', 7200]);
  assert.equal((await p.pedir('/firma?reunion=')).status, 400);

  const panel = await p.panel();
  await ordenar(panel, { tipo: 'zoom', accion: 'conectar', cuenta: sur.id, reunion: '1' });
  assert.deepEqual(await guardar({ accion: 'borrar', id: sur.id }), [400, 'Esa cuenta se está usando en la reunión actual']);
  assert.deepEqual(await guardar({ accion: 'borrar', id: norte.id }), [200, 'ok']);
  assert.equal(p.leer('config.json').ultima, sur.id);
}));

test('la configuración de una versión vieja se convierte sola', conPrograma({ privado: { 'config.json': { sdkKey: 'k', sdkSecret: 's' } } }, async p => {
  const info = await (await p.pedir('/info')).json();
  assert.deepEqual(info.cuentas.map(c => c.nombre), ['Cuenta principal']);
  assert.equal(info.ultima, info.cuentas[0].id);
}));

test('páginas y direcciones locales', conPrograma({}, async p => {
  for (const ruta of ['/', '/asistente', '/puente', '/motor', '/tutorial-zoom']) {
    const r = await p.pedir(ruta);
    assert.deepEqual([ruta, r.status, r.headers.get('content-type'), r.headers.get('x-frame-options'), r.headers.get('cache-control')], [ruta, 200, 'text/html; charset=utf-8', 'DENY', 'no-store']);
    const texto = await r.text();
    assert.match(texto, /<\/html>\s*$/);
    assert.ok(!texto.includes('comun.js"'), `${ruta}: lo que comparten las páginas va adentro, en un solo pedido`);
  }
  for (const ruta of ['/no-existe', '/config', '/icono.png', '/certificado']) assert.equal((await p.pedir(ruta)).status, 404, ruta);
  const recorrido = async body => (await p.pedir('/recorrido', body === undefined ? {} : { method: 'POST', headers: { Origin: p.local }, body })).json();
  assert.deepEqual(await recorrido(), { visto: false, novedad: 0 });
  assert.deepEqual(await recorrido(''), { visto: true, novedad: 0 });
  assert.deepEqual(await recorrido('{"novedad":2}'), { visto: true, novedad: 2 });
  for (const malo of ['{"novedad":1}', '{"novedad":"x"}', 'null', '{']) assert.deepEqual(await recorrido(malo), { visto: true, novedad: 2 }, malo);
  assert.deepEqual(await recorrido(), { visto: true, novedad: 2 });
}));

test('nadie de afuera puede usar el puerto local', conPrograma({ privado: CON_CUENTA }, async p => {
  const pedir = (path, headers, method = 'GET') => new Promise((ok, mal) => http.request({ port: p.puerto, host: '127.0.0.1', path, method, headers }, r => { r.resume(); ok(r.statusCode); }).on('error', mal).end());
  const Host = `localhost:${p.puerto}`;
  assert.equal(await pedir('/info', { Host }), 200);
  assert.equal(await pedir('/info', { Host: 'malicioso.example' }), 403, 'otro nombre (DNS rebinding)');
  assert.equal(await pedir('/info', { Host: `127.0.0.1:${p.puerto}` }), 403);
  assert.equal(await pedir('/info', { Host, Origin: 'https://malicioso.example' }), 403, 'otra página abierta en esta PC');
  assert.equal(await pedir('/config', { Host }, 'POST'), 403, 'cambiar algo exige venir del panel');
  assert.equal(await pedir('//', { Host }), 400, 'una dirección que no se entiende no rompe nada');
  for (const ruta of ['/ws?rol=puente', '/ws?rol=motor', '/ws', '/otra']) await assert.rejects(p.conectar(ruta, { origen: 'https://malicioso.example' }), /403/, ruta);
  await assert.rejects(p.conectar('/ws?rol=puente', { opciones: { origin: undefined } }), /403/, 'sin origen');
}));
