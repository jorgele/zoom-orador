// Las páginas en un navegador de verdad: panel, orador, asistente y motor.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ, abrirPrograma, abrirNavegador, hasta, pausa, gente, CON_CUENTA, CUENTA, IP_PRIVADA } from './ayuda.mjs';

const navegador = await abrirNavegador();
const skip = navegador ? false : 'falta Playwright (o un navegador)';
after(() => navegador?.close());

// Abre el programa y da .pagina(ruta, ancho, alto, antes). antes: función que corre en la página antes que la página. Al final, ninguna página tuvo errores de JavaScript.
const conPaginas = (opciones, prueba) => async () => {
  const p = await abrirPrograma(opciones), errores = [];
  p.pagina = async (ruta, width = 1100, height = 900, antes = null) => {
    const contexto = await navegador.newContext({ viewport: { width, height } }), pagina = await contexto.newPage();
    pagina.on('pageerror', e => errores.push(`${ruta}: ${e.message}`));
    if (!opciones.recorrido) await pagina.addInitScript(() => { localStorage.setItem('zo_recorrido', '1'); localStorage.setItem('zo_novedad', '99'); });
    if (antes) await pagina.addInitScript(antes);
    await pagina.goto(p.local + ruta);
    pagina.ve = s => pagina.locator(s).isVisible();
    pagina.texto = s => pagina.locator(s).textContent();
    pagina.hastaVer = (s, si = true) => hasta(async () => await pagina.ve(s) === si, `${ruta}: que ${s} ${si ? 'se vea' : 'no se vea'}`);
    pagina.hastaDecir = (s, texto) => hasta(async () => (await pagina.texto(s)).includes(texto), `${ruta}: que ${s} diga "${texto}"`);
    return pagina;
  };
  try { await prueba(p); assert.deepEqual(errores, []); } finally { for (const c of navegador.contexts()) await c.close(); await p.cerrar(); }
};
// Motor simulado que contesta como Zoom: entra y sale en el momento
async function motorQueContesta(p) {
  const motor = await p.motor();
  motor.on('message', d => {
    const m = JSON.parse(d);
    if (m.tipo === 'zoom') motor.mandar({ tipo: 'zoomEstado', estado: m.accion === 'conectar' ? 'conectado' : 'desconectado' });
  });
  return motor;
}

test('ninguna página repite un id', () => {
  for (const f of fs.readdirSync(path.join(RAIZ, 'public')).filter(x => x.endsWith('.html'))) {
    const ids = [...fs.readFileSync(path.join(RAIZ, 'public', f), 'utf8').matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], f);
  }
});

test('conectar, mandar un mensaje, desconectar y volver a conectar', { skip }, conPaginas({ privado: CON_CUENTA }, async p => {
  const motor = await motorQueContesta(p), panel = await p.pagina('/puente');
  const conectar = async () => { await panel.hastaVer('#formReunion'); await panel.fill('#reunion', '123 456'); await panel.click('#formReunion .boton-principal'); await panel.hastaVer('#salir'); };
  await conectar();
  await panel.fill('#textoMensaje', 'Quedan 5 minutos');
  assert.equal(await panel.texto('.contador'), '16/128');
  await panel.press('#textoMensaje', 'Enter');
  await panel.hastaDecir('#mensajeActual', 'Quedan 5 minutos');
  assert.equal(await panel.texto('.contador'), '0/128');
  await panel.click('#salir');
  await conectar();
  assert.equal(motor.recibio('zoom').filter(m => m.accion === 'conectar').length, 2);
}));

test('al elegir la congregación aparecen su última reunión y las anteriores', { skip }, conPaginas({ privado: { 'config.json': {
  cuentas: [
    { ...CUENTA, reunion: '11111111111', clave: 'uno', reuniones: [{ reunion: '11111111111', clave: 'uno' }, { reunion: '2222222222', clave: 'dos' }] },
    { ...CUENTA, id: 'b2', nombre: 'Otra Congregación', reunion: '33333333333', clave: '', reuniones: [{ reunion: '33333333333', clave: '' }] },
    { ...CUENTA, id: 'c3', nombre: 'Sin usar' }],
  ultima: 'a1', recorridoVisto: true, novedadVista: 99 } } }, async p => {
  await motorQueContesta(p);
  const panel = await p.pagina('/puente');
  const campos = () => panel.evaluate(() => ['reunion', 'clave', 'guardadas'].map(id => document.getElementById(id).value));
  await panel.hastaVer('#guardadas');
  assert.deepEqual(await campos(), ['11111111111', 'uno', '11111111111']);
  assert.deepEqual(await panel.locator('#guardadas option').allTextContents(), ['111 1111 1111 · código uno', '222 222 2222 · código dos', 'Otra reunión…']);
  await panel.selectOption('#guardadas', '2222222222');
  assert.deepEqual(await campos(), ['2222222222', 'dos', '2222222222']);
  await panel.selectOption('#cuenta', 'b2');
  assert.deepEqual(await campos(), ['33333333333', '', '33333333333']);
  await panel.selectOption('#cuenta', 'c3');
  assert.deepEqual([await campos(), await panel.locator('#campoGuardadas').isVisible()], [['', '', ''], false]);
  await panel.selectOption('#cuenta', 'a1');
  await panel.selectOption('#guardadas', '');
  assert.deepEqual(await campos(), ['', '', '']);
  await panel.fill('#reunion', '222 222 2222'); // escrita a mano, también se reconoce
  assert.deepEqual(await campos(), ['222 222 2222', 'dos', '2222222222']);
  // Una nueva queda guardada al conectar, y sigue ahí al recargar el panel
  await panel.fill('#reunion', '444 4444 4444'); await panel.fill('#clave', 'cuatro');
  await panel.click('#formReunion .boton-principal');
  await panel.hastaVer('#salir');
  await panel.click('#salir');
  await panel.reload();
  await panel.hastaVer('#guardadas');
  assert.deepEqual(await campos(), ['44444444444', 'cuatro', '44444444444']);
  assert.equal(await panel.locator('#guardadas option').count(), 4);
}));

test('primera vez: agregar una cuenta, y el recorrido de bienvenida', { skip }, conPaginas({ recorrido: true }, async p => {
  const panel = await p.pagina('/puente');
  await panel.hastaVer('#panelCuentas');
  await panel.hastaVer('#recorrido');
  const pasos = [];
  // Cada tarjeta señala algo que se ve, aunque todavía no haya cuenta ni reunión (salvo la primera y la última, que no son de una parte)
  const sinSenalar = [];
  while (await panel.locator('#recorrido').count()) {
    const titulo = await panel.texto('#recorrido h3');
    pasos.push(titulo);
    if (await panel.locator('#recorrido .foco.sin').count()) sinSenalar.push(titulo);
    if (titulo === 'Conectar la reunión') assert.ok(await panel.ve('#formReunion'));
    if (titulo === 'Cronómetro') assert.ok(await panel.ve('#cronoIniciar'));
    await panel.click('#recorrido .siguiente');
  }
  assert.deepEqual(sinSenalar, ['Bienvenido a Zoom Orador', 'Siempre encendido']);
  assert.deepEqual([await panel.ve('#formReunion'), await panel.ve('#controles')], [false, false]); // al terminar, todo como estaba
  assert.deepEqual([pasos[0], pasos.at(-1), pasos.length > 6], ['Bienvenido a Zoom Orador', 'Siempre encendido', true]);
  await hasta(() => p.existe('config.json') && p.leer('config.json').recorridoVisto, 'que se recuerde');

  await panel.fill('#nombreCuenta', 'Congregación Ejemplo'); await panel.fill('#sdkKey', 'abcd'); await panel.fill('#sdkSecret', 'efgh');
  await panel.click('#formConfig .boton-principal');
  await panel.hastaVer('#formReunion');
  assert.equal(await panel.inputValue('#cuenta'), p.leer('config.json').cuentas[0].id);

  const ayudas = panel.locator('.info:visible');
  assert.ok(await ayudas.count() > 3);
  for (let i = 0; i < await ayudas.count(); i++) {
    await ayudas.nth(i).click();
    assert.ok((await panel.texto('#burbuja')).length > 40, `la ayuda ${i + 1} explica algo`);
    await panel.keyboard.press('Escape'); // abierta puede tapar al botón siguiente
  }
}));

test('al actualizar no se repite el recorrido: solo la novedad, una vez y fuera de una reunión', { skip }, conPaginas({ recorrido: true,
  privado: { 'config.json': { ...CON_CUENTA['config.json'], novedadVista: 1 } } }, async p => {
  const motor = await motorQueContesta(p);
  motor.mandar({ tipo: 'zoomEstado', estado: 'conectado' });
  const enReunion = await p.pagina('/puente');
  await enReunion.hastaVer('#salir');
  await pausa(2200);
  assert.equal(await enReunion.locator('#recorrido').count(), 0, 'en medio de una reunión no molesta');
  await enReunion.click('#salir');
  await enReunion.hastaVer('#formReunion');

  const panel = await p.pagina('/puente');
  await panel.hastaVer('#recorrido');
  assert.deepEqual([await panel.texto('#recorrido h3'), await panel.texto('#recorrido .siguiente')], ['Novedad: el video de la reunión', 'Entendido']);
  await panel.click('#recorrido .siguiente');
  assert.equal(await panel.locator('#recorrido').count(), 0, 'es una sola tarjeta');
  await hasta(() => p.leer('config.json').novedadVista === 2, 'que se recuerde');
  const otraVez = await p.pagina('/puente');
  await otraVez.hastaVer('#formReunion');
  await pausa(2200);
  assert.equal(await otraVez.locator('#recorrido').count(), 0, 'no vuelve a salir');
}));

test('conectar un dispositivo: un solo botón, con el QR y la dirección', { skip: skip || (!IP_PRIVADA && 'falta una IP privada') }, conPaginas({ privado: CON_CUENTA }, async p => {
  const panel = await p.pagina('/puente');
  await panel.hastaVer('#conectarDispositivo');
  assert.equal(await panel.locator('#orador button:has-text("Conectar")').count(), 1);
  await panel.click('#conectarDispositivo');
  assert.ok(await panel.ve('#qrImagen svg'));
  const direccion = (await (await p.pedir('/info')).json()).orador[0];
  assert.deepEqual([await panel.texto('#qrDireccion'), await panel.getAttribute('#qrDireccion', 'href')], [direccion, direccion]);
  await panel.click('#cerrarQR');
  await panel.hastaVer('#ventanaQR', false);
}));

const VISTO = new Date(Date.now() - 10 * 86400000);
test('dispositivos recordados: hasta cuándo, y cambiarles el nombre', { skip: skip || (!IP_PRIVADA && 'falta una IP privada') }, conPaginas({ privado: { ...CON_CUENTA, CUENTA,
  'dispositivos.json': [{ huella: 'b'.repeat(64), rol: 'orador', nombre: 'Sin nombre claro', equipo: 'Android · Chrome', ip: '192.168.77.10', desde: VISTO.toISOString(), visto: VISTO.toISOString() }] } }, async p => {
  const panel = await p.pagina('/puente');
  await panel.hastaVer('#recordados');
  await panel.click('#resumenRecordados');
  const vence = new Date(VISTO); vence.setDate(vence.getDate() + 45);
  const fecha = vence.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
  await panel.hastaDecir('#listaRecordados', `última vez hace 10 días · recordado hasta el ${fecha}`);
  panel.once('dialog', d => d.accept('Tablet del orador'));
  await panel.click('#listaRecordados button:has-text("Cambiar nombre")');
  await panel.hastaDecir('#listaRecordados .nombreDisp', 'Tablet del orador');
  assert.equal(p.leer('dispositivos.json')[0].nombre, 'Tablet del orador');
}));

test('se nota qué ve el orador: color, cartel y dibujo, igual en el panel y el asistente', { skip }, conPaginas({ privado: CON_CUENTA }, async p => {
  const panel = await p.pagina('/puente'), asistente = await p.pagina('/asistente', 360, 740);
  await asistente.hastaVer('#aVistaSolo');
  const como = pagina => pagina.evaluate(() => {
    const c = document.querySelector('.modoVista');
    return { nombre: c.querySelector('.modoNombre').textContent, color: getComputedStyle(c).backgroundColor, lista: !!c.querySelector('.renglones').offsetParent,
      reloj: c.querySelector('.dibujoReloj').textContent, entra: document.documentElement.scrollWidth <= innerWidth && c.querySelector('.dibujo').scrollWidth <= c.querySelector('.dibujo').clientWidth };
  });
  const antes = [await como(panel), await como(asistente)];
  for (const c of antes) assert.deepEqual([c.nombre, c.lista, c.entra], ['Participantes y cronómetro', true, true]);
  await asistente.click('#aVistaSolo');
  for (const [i, pagina] of [panel, asistente].entries()) {
    await pagina.hastaDecir('.modoNombre', 'Solo cronómetro');
    const c = await como(pagina);
    assert.deepEqual([c.lista, c.entra, c.color !== antes[i].color, c.reloj], [false, true, true, '00:00']);
  }
  await panel.click('#vistaTodo');
  for (const pagina of [panel, asistente]) await pagina.hastaDecir('.modoNombre', 'Participantes y cronómetro');
  assert.deepEqual([await como(panel), await como(asistente)], antes);
}));

test('participantes ahora, pico y su hora, en el panel y el asistente', { skip }, conPaginas({ privado: CON_CUENTA }, async p => {
  const motor = await motorQueContesta(p), panel = await p.pagina('/puente'), asistente = await p.pagina('/asistente', 360, 740);
  await panel.hastaVer('#formReunion');
  assert.equal(await panel.ve('#conexiones'), false, 'sin reunión no hay nada que contar');
  await panel.fill('#reunion', '123'); await panel.click('#formReunion .boton-principal');
  await panel.hastaVer('#salir');
  for (const n of [12, 8]) motor.mandar({ tipo: 'lista', conectado: true, participantes: gente(n) });
  for (const pagina of [panel, asistente]) {
    await pagina.hastaDecir('#conexiones', 'Participantes: 8');
    assert.match(await pagina.texto('#conexiones'), /^Participantes: 8 · pico: 12 \(\d\d:\d\d\)$/);
    assert.equal(await pagina.ve('#conexiones'), true);
  }
  motor.mandar({ tipo: 'lista', conectado: false, participantes: [] });
  for (const pagina of [panel, asistente]) {
    await pagina.hastaDecir('#conexiones', 'Pico: 12 (');
  }
}));

test('lista del orador: manos primero, en orden de llegada', { skip }, conPaginas({ privado: CON_CUENTA }, async p => {
  const motor = await motorQueContesta(p), orador = await p.pagina('/', 1280, 800), asistente = await p.pagina('/asistente', 400, 860);
  await orador.hastaDecir('#vacio', 'Esperando');
  motor.mandar({ tipo: 'zoomEstado', estado: 'conectado' });
  motor.mandar({ tipo: 'lista', conectado: true, participantes: [
    { id: 1, nombre: 'Zoe', mano: true, manoDesde: 20, mic: 'abierto' }, { id: 2, nombre: 'Ana', mic: 'cerrado' }, { id: 3, nombre: 'Mora', mano: true, manoDesde: 10 },
    { id: 4, nombre: 'Beto', reaccion: 3 }, { id: 5, nombre: '<b>Eva</b>' }] });
  await hasta(async () => await orador.locator('#lista li').count() === 5, 'la lista');
  assert.deepEqual(await orador.locator('#lista li').allTextContents(), ['1. ✋ Mora', '2. ✋ Zoe🎤', 'Beto● reacción', '<b>Eva</b>', 'Ana🔇']);
  assert.equal(await asistente.texto('#aResumen'), '✋ 2');
  assert.match(await asistente.texto('#conexiones'), /^Participantes: 5 · pico: 5 /);
  motor.mandar({ tipo: 'lista', conectado: true, participantes: [] });
  await orador.hastaDecir('#vacio', 'todavía no hay participantes');
}));

test('el asistente maneja el cronómetro, los mensajes y qué se ve', { skip }, conPaginas({}, async p => {
  const orador = await p.pagina('/', 1280, 800), asistente = await p.pagina('/asistente', 400, 860), panel = await p.pagina('/puente');
  await asistente.hastaVer('#vistaAsistente');
  await asistente.check('input[name=modo][value=reg]');
  await asistente.fill('#minutos', '95'); await asistente.dispatchEvent('#minutos', 'change');
  await orador.hastaDecir('#reloj', '1:35:00');
  await asistente.click('#cronoIniciar');
  await orador.hastaDecir('#reloj', '1:34:5');
  await asistente.hastaDecir('#aRelojNota', 'En marcha');
  await asistente.click('#cronoReiniciar');

  await asistente.check('input[name=modo][value=asc]');
  await asistente.fill('#objSeg', '1'); await asistente.dispatchEvent('#objSeg', 'change');
  await asistente.click('#cronoIniciar');
  await orador.hastaDecir('#cronoEstado', 'tiempo excedido');
  await asistente.click('#objQuitar');
  await hasta(async () => await orador.texto('#cronoEstado') === '', 'que se quite el tiempo asignado');

  await asistente.fill('#textoMensaje', 'Hola'); await asistente.press('#textoMensaje', 'Enter');
  await orador.hastaVer('#mensajeFlotante');
  assert.equal(await asistente.texto('.contador'), '0/128');
  await orador.click('#mensajeFlotante');
  await orador.hastaVer('#mensajeFlotante', false);
  assert.equal(await orador.texto('#mensaje'), 'Hola');
  await asistente.click('#quitarMensaje');
  await orador.hastaVer('#mensaje', false);

  await asistente.click('#aVistaSolo');
  await orador.hastaVer('#participantes', false);
  await panel.hastaDecir('#estado', 'Solo cronómetro, sin reunión de Zoom');
  await panel.click('#vistaTodo');
  await orador.hastaVer('#participantes');
}));

test('la pantalla del orador entra completa en cualquier tamaño', { skip }, conPaginas({}, async p => {
  const panel = await p.panel();
  const pantallas = await Promise.all([[1280, 800], [800, 1280], [740, 360]].map(([w, h]) => p.pagina('/', w, h)));
  // Reloj, estado, hora y mensaje: dentro de la pantalla, uno debajo del otro y sin cortarse
  const medir = () => {
    const caja = s => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return e.textContent && r.height ? { s, t: r.top, b: r.bottom, l: r.left, r: r.right } : null; };
    const partes = ['#reloj', '#cronoEstado', '#horaActual', '#mensaje', '#mensajeFlotante'].map(caja).filter(Boolean), quejas = [];
    partes.forEach((x, i) => {
      if (x.t < -1 || x.l < -1 || x.b > innerHeight + 1 || x.r > innerWidth + 1) quejas.push(`${x.s} se sale de la pantalla`);
      if (i && x.t < partes[i - 1].b - 1 && !(x.s === '#mensajeFlotante' && partes[i - 1].s === '#mensaje')) quejas.push(`${x.s} tapa a ${partes[i - 1].s}`);
    });
    for (const [c, t] of [['#mensaje', '#mensaje'], ['#mensajeFlotante', '#mensajeFlotanteTexto']]) {
      const a = document.querySelector(c); if (!a.offsetHeight) continue;
      const x = a.getBoundingClientRect(), y = document.querySelector(t).getBoundingClientRect();
      if (a.scrollHeight > a.clientHeight + 2 || y.top < x.top || y.bottom > x.bottom) quejas.push(`${t} queda cortado`);
    }
    return quejas;
  };
  const entra = async que => {
    await pausa(900); // animaciones y el refresco del reloj (cada 250 ms)
    for (const pantalla of pantallas) assert.deepEqual(await pantalla.evaluate(medir), [], `${que} · ${JSON.stringify(pantalla.viewportSize())}`);
  };
  panel.mandar({ tipo: 'soloCrono', valor: true }); panel.mandar({ tipo: 'horaActual', valor: true });
  await entra('solo cronómetro');
  panel.mandar({ tipo: 'mensaje', texto: 'Mensaje larguísimo para probar que entre: '.padEnd(128, 'palabra ') });
  await entra('mensaje largo destacado');
  for (const pantalla of pantallas) await pantalla.click('#mensajeFlotante');
  await entra('mensaje largo abajo');
  for (let i = 0; i < 10; i++) { panel.mandar({ tipo: 'escala', accion: 'mas' }); panel.mandar({ tipo: 'escala', que: 'crono', accion: 'mas' }); }
  panel.mandar({ tipo: 'crono', accion: 'configurar', modo: 'reg', minutos: 95 });
  await entra('todo al 200% y más de una hora');
}));

test('el cronómetro va arriba o abajo de los participantes, con cualquier pantalla', { skip }, conPaginas({ privado: CON_CUENTA }, async p => {
  const motor = await motorQueContesta(p), panel = await p.pagina('/puente'), asistente = await p.pagina('/asistente', 360, 740);
  const pantallas = await Promise.all([[1280, 800], [800, 1280], [740, 360]].map(([w, h]) => p.pagina('/', w, h)));
  motor.mandar({ tipo: 'zoomEstado', estado: 'conectado' });
  motor.mandar({ tipo: 'lista', conectado: true, participantes: gente(30, 2) });
  // Dónde quedó cada cosa: la lista (l), la franja del cronómetro (c), sus números (r) y el mensaje (m)
  const medir = () => {
    const caja = s => { const r = document.querySelector(s).getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), i: Math.round(r.left), d: Math.round(r.right) }; };
    return { l: caja('#participantes'), c: caja('#lateral'), r: caja('#reloj'), h: caja('#horaActual'), m: caja('#mensaje'), f: caja('#mensajeFlotante'), alto: innerHeight, ancho: innerWidth };
  };
  const revisar = async (donde, que) => {
    await pausa(500);
    for (const pantalla of pantallas) {
      const x = await pantalla.evaluate(medir), nota = `${que}, ${donde} · ${JSON.stringify(x)}`;
      if (donde === 'arriba') assert.ok(x.c.t === 0 && x.c.b <= x.l.t + 1 && x.l.b === x.alto, nota);
      else assert.ok(x.l.t === 0 && x.l.b <= x.c.t + 1 && x.c.b === x.alto, nota);
      assert.ok(x.c.i === 0 && x.c.d === x.ancho, 'de lado a lado · ' + nota);
      assert.ok(x.l.b - x.l.t >= x.alto * .49, 'la lista tiene al menos la mitad · ' + nota);
      assert.ok(x.r.t >= x.c.t && x.r.b <= x.c.b && x.r.i >= 0 && x.r.d <= x.ancho, 'los números entran · ' + nota);
      if (x.h.b) assert.ok(x.h.t >= x.r.b && x.h.b <= x.c.b, 'la hora entra, debajo · ' + nota);
      if (x.m.b) assert.ok(x.m.t >= x.c.t && x.m.b <= x.c.b && x.m.i >= x.r.d, 'el mensaje entra, al lado · ' + nota);
    }
  };
  const ancha = pantallas[0], alLado = async () => { const x = await ancha.evaluate(medir); return x.c.i >= x.l.d - 1; };
  await hasta(async () => await ancha.locator('#lista li').count() === 30, 'la lista');
  assert.equal(await alLado(), true, 'sin elegir nada, como siempre: al costado en una pantalla ancha');
  await panel.click('summary:has-text("Ajustes de la pantalla")');
  await panel.click('[data-posicion=arriba]');
  await revisar('arriba', 'desde el panel');
  await asistente.click('summary:has-text("Ajustes de la pantalla")');
  await hasta(async () => await asistente.getAttribute('[data-posicion=arriba]', 'aria-pressed') === 'true', 'que el asistente lo vea marcado');
  await asistente.click('[data-posicion=abajo]');
  await revisar('abajo', 'desde el asistente');
  assert.equal(await panel.getAttribute('[data-posicion=abajo]', 'aria-pressed'), 'true');

  // Lo más grande que se puede pedir, con hora y un mensaje largo: nada se corta ni se come la lista
  const ws = await p.panel();
  ws.mandar({ tipo: 'horaActual', valor: true });
  for (let i = 0; i < 20; i++) ws.mandar({ tipo: 'escala', que: 'crono', accion: 'mas' });
  ws.mandar({ tipo: 'crono', accion: 'configurar', modo: 'reg', minutos: 95 });
  await revisar('abajo', 'reloj al 300%');
  ws.mandar({ tipo: 'posCrono', valor: 'arriba' });
  await revisar('arriba', 'reloj al 300%');
  ws.mandar({ tipo: 'mensaje', texto: 'Mensaje larguísimo para probar que entre: '.padEnd(128, 'palabra ') });
  await pausa(700);
  for (const pantalla of pantallas) {
    const x = await pantalla.evaluate(medir);
    assert.ok(x.f.t >= x.c.b, 'el mensaje destacado no tapa el reloj de arriba · ' + JSON.stringify(x));
    await pantalla.click('#mensajeFlotante');
  }
  await pausa(700);
  await revisar('arriba', 'con un mensaje largo');

  // "Solo cronómetro" no cambia, y al volver sigue donde estaba
  ws.mandar({ tipo: 'soloCrono', valor: true });
  await hasta(async () => (await ancha.evaluate(medir)).c.b === 800, 'el reloj en toda la pantalla');
  ws.mandar({ tipo: 'soloCrono', valor: false }); ws.mandar({ tipo: 'borrarMensaje' });
  await revisar('arriba', 'al volver de solo cronómetro');
  await panel.click('[data-posicion=auto]');
  await hasta(alLado, 'que vuelva al costado');
}));

// Batería de mentira: la página la lee como la verdadera; __bateria(nivel, cargando) la cambia. Anota lo que se manda al programa
const conBateria = () => {
  window.__enviado = [];
  const mandar = WebSocket.prototype.send;
  WebSocket.prototype.send = function (t) { window.__enviado.push(JSON.parse(t)); return mandar.call(this, t); };
  const b = new EventTarget(); b.level = .8; b.charging = false;
  navigator.getBattery = () => Promise.resolve(b);
  window.__bateria = (nivel, cargando) => {
    const antes = b.charging; b.level = nivel / 100; b.charging = cargando;
    b.dispatchEvent(new Event(antes === cargando ? 'levelchange' : 'chargingchange'));
  };
};
test('cada dispositivo informa su batería al entrar y cuando cambia', { skip }, conPaginas({}, async p => {
  // Puede repetir la misma (por ejemplo, al volver a primer plano): se cuentan los cambios
  const enviadas = pagina => pagina.evaluate(() => window.__enviado.filter(m => m.tipo === 'bateria').map(m => [m.nivel, m.cargando])
    .filter((x, i, l) => !i || String(x) !== String(l[i - 1])));
  for (const ruta of ['/', '/asistente']) {
    const pagina = await p.pagina(ruta, 800, 1280, conBateria);
    await hasta(async () => (await enviadas(pagina)).length === 1, `${ruta}: la batería al entrar`);
    await pagina.evaluate(() => { window.__bateria(79, false); window.__bateria(79, true); });
    assert.deepEqual(await enviadas(pagina), [[80, false], [79, false], [79, true]]);
  }
  // Safari y Firefox no la informan: la página anda igual
  const sin = await p.pagina('/', 800, 1280, () => { delete Navigator.prototype.getBattery; });
  await sin.hastaVer('#reloj');
}));

test('el panel muestra la batería de cada dispositivo, también con la sección plegada', { skip: skip || (!IP_PRIVADA && 'falta una IP privada') }, conPaginas({ privado: { ...CON_CUENTA,
  'dispositivos.json': [['1', 'orador', 'Tablet'], ['2', 'asistente', 'Teléfono'], ['3', 'asistente', 'iPad']].map(([n, rol, nombre]) => ({
    huella: crypto.createHash('sha256').update(n.repeat(64)).digest('hex'), rol, nombre, equipo: 'Prueba', ip: '192.168.77.10', desde: new Date().toISOString(), visto: new Date().toISOString() })) } }, async p => {
  const panel = await p.pagina('/puente');
  const entrar = async n => {
    const ws = await p.conectar('/ws', { origen: p.seguro(IP_PRIVADA), base: `wss://${IP_PRIVADA}:${p.puertoSeguro}`, opciones: { rejectUnauthorized: false } });
    ws.mandar({ tipo: 'hola', id: n.repeat(64), equipo: 'Prueba' });
    await hasta(() => ws.estado, 'que entre');
    return ws;
  };
  const tablet = await entrar('1'), telefono = await entrar('2'); await entrar('3');
  tablet.mandar({ tipo: 'bateria', nivel: 64, cargando: false }); telefono.mandar({ tipo: 'bateria', nivel: 90, cargando: true });
  await panel.hastaDecir('#resumenOrador', 'Oradores: 1 🔋 64% · Asistentes: 2 🔌 90%');
  assert.equal(await panel.getAttribute('#orador', 'open'), null, 'con un orador conectado la sección está plegada');
  assert.equal(await panel.ve('#bateriaOradores .bateria'), true, 'y la batería se ve igual');
  await panel.click('#cuantosOradores');
  assert.deepEqual(await panel.locator('#aprobados .bateria').allTextContents(), ['🔋 sin dato', '🔌 90% cargando', '🔋 64%']);
  assert.equal(await panel.locator('.bateria.poca').count(), 0);
  tablet.mandar({ tipo: 'bateria', nivel: 15, cargando: false });
  await hasta(async () => await panel.locator('.bateria.poca').count() === 2, 'en rojo, arriba y en la lista');
}));

test('motor: una reunión que termina no deja nada duplicado al entrar a otra', { skip }, async () => {
  // El SDK de Zoom, simulado: anota quién escucha y deja disparar los avisos
  const sdk = `window.__escuchas = {}; window.__gente = [{ userId: 1, displayName: 'Panel orador' }, { userId: 2, displayName: 'Ana', bRaiseHand: true, audio: 'computer', muted: true }];
    window.__avisar = (ev, x) => (window.__escuchas[ev] || []).forEach(f => f(x));
    window.ZoomMtgEmbedded = { createClient: () => ({ init: async () => {}, join: async () => {}, stopAudio: async () => {}, leaveMeeting: async () => {},
      getCurrentUser: () => window.__gente[0], getAttendeeslist: () => window.__gente, on: (ev, f) => (window.__escuchas[ev] = window.__escuchas[ev] || []).push(f) }) };`;
  const p = await abrirPrograma({ privado: CON_CUENTA });
  try {
    const contexto = await navegador.newContext(), motor = await contexto.newPage();
    await contexto.route('https://source.zoom.us/**', r => r.fulfill({ contentType: 'text/javascript', body: r.request().url().includes('zoom-meeting-embedded') ? sdk : '' }));
    const panel = await p.panel();
    await motor.goto(p.local + '/motor');
    await hasta(() => panel.estado.motorListo, 'que el motor se conecte');
    const conectar = async () => { panel.mandar({ tipo: 'zoom', accion: 'conectar', cuenta: 'a1', reunion: '123' }); await hasta(() => panel.estado.zoom.estado === 'conectado' && panel.estado.participantes.length === 1, 'que entre'); };
    await conectar();
    const { manoDesde, ...ana } = panel.estado.participantes[0];
    assert.deepEqual([ana, manoDesde > 0], [{ id: 2, nombre: 'Ana', mano: true, reaccion: 0, mic: 'cerrado' }, true], 'la lista no incluye al propio panel');
    await motor.evaluate(() => window.__avisar('connection-change', { state: 'Closed' }));
    await hasta(() => panel.estado.zoom.estado === 'desconectado' && !panel.estado.conectado, 'que se note que terminó');
    assert.equal(panel.estado.zoom.detalle, 'La reunión terminó o el panel fue expulsado.');
    await conectar();
    assert.deepEqual(await motor.evaluate(() => Object.fromEntries(Object.entries(window.__escuchas).map(([ev, f]) => [ev, f.length]))),
      { 'user-added': 1, 'user-removed': 1, 'user-updated': 1, 'active-speaker': 1, 'connection-change': 1 });
  } finally { for (const c of navegador.contexts()) await c.close(); await p.cerrar(); }
});
