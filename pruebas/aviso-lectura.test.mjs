// Reunión abierta: cuándo salta el panel al frente porque se dejó de leer la lista, y cuándo no.
import test from 'node:test';
import assert from 'node:assert/strict';
import { vigilarLectura } from '../servidor/aviso-lectura.js';

// Lecturas de un segundo cada una, como el lector de verdad (que avisa solo cuando cambia algo)
const conReloj = prueba => t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const x = { avisos: 0, repetidos: 0, mira: true, pasan: s => t.mock.timers.tick(s * 1000) };
  x.v = vigilarLectura({ seMira: () => x.mira, avisar: () => x.avisos++, repetir: () => x.repetidos++ });
  prueba(x);
};

test('se achica la reunión: avisa enseguida, una vez, y lo repite cada minuto', conReloj(x => {
  x.v.lectura('ok'); x.v.lectura('flotante');
  x.pasan(4); assert.equal(x.avisos, 1);
  x.v.lectura('sinPanel'); x.pasan(10); assert.equal(x.avisos, 1, 'otro motivo, mismo problema');
  x.pasan(120); assert.deepEqual([x.avisos, x.repetidos], [1, 2]);
  x.v.lectura('ok'); x.pasan(120); assert.deepEqual([x.avisos, x.repetidos], [1, 2], 'se arregló: silencio');
}));
test('se comparte la pantalla: no avisa en todo ese tiempo', conReloj(x => {
  x.v.lectura('ok');
  x.v.lectura('sinReunion'); x.pasan(1); x.v.lectura('flotante'); x.pasan(1); // Zoom acomoda sus ventanas
  x.v.lectura('compartiendo'); x.pasan(1800);
  x.v.lectura('flotante'); x.pasan(2); x.v.lectura('sinPanel'); x.pasan(3); x.v.lectura('ok'); x.pasan(120);
  assert.deepEqual([x.avisos, x.repetidos], [0, 0]);
}));
test('se terminó de compartir y la lista no volvió: avisa', conReloj(x => {
  x.v.lectura('ok'); x.v.lectura('compartiendo'); x.pasan(600);
  x.v.lectura('sinPanel'); x.pasan(5); assert.equal(x.avisos, 0);
  x.pasan(5); assert.equal(x.avisos, 1);
}));
test('compartir cuando ya se había avisado: deja de insistir', conReloj(x => {
  x.v.lectura('ok'); x.v.lectura('flotante'); x.pasan(4);
  x.v.lectura('compartiendo'); x.pasan(300);
  assert.deepEqual([x.avisos, x.repetidos], [1, 0]);
}));
test('antes de leerla por primera vez, con "solo cronómetro" o al desconectar, no avisa', conReloj(x => {
  x.v.lectura('sinPanel'); x.pasan(60); assert.equal(x.avisos, 0);
  x.v.lectura('ok'); x.mira = false; x.v.vista(); x.v.lectura('flotante'); x.pasan(60); assert.equal(x.avisos, 0);
  x.mira = true; x.v.vista(); x.pasan(0.1); assert.equal(x.avisos, 1, 'al volver a los participantes, sí');
  x.v.olvidar(); x.pasan(120); assert.equal(x.repetidos, 0);
  x.v.lectura('sinPanel'); x.pasan(60); assert.equal(x.avisos, 1);
}));
