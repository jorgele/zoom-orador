// La batería de los dispositivos: qué se acepta y cómo se calcula cuánto baja por hora.
import test from 'node:test';
import assert from 'node:assert/strict';
import { anotarBateria, bateriaDe } from '../servidor/baterias.js';

const MIN = 60000;
// Anota [minuto, nivel, cargando] y devuelve lo que ve el panel
let n = 0;
const con = (...lecturas) => {
  const huella = `h${++n}`;
  for (const [minuto, nivel, cargando = false] of lecturas) anotarBateria(huella, { nivel, cargando }, minuto * MIN);
  return bateriaDe(huella);
};

test('lo que no sirve no se anota', () => {
  for (const mal of [{}, { nivel: '50', cargando: false }, { nivel: 101, cargando: false }, { nivel: -1, cargando: false }, { nivel: 50.5, cargando: false }, { nivel: null, cargando: false }, { nivel: 50 }]) {
    assert.equal(anotarBateria('x', mal), '', JSON.stringify(mal));
  }
  assert.equal(bateriaDe('x'), null);
});
test('avisa solo si algo cambió', () => {
  assert.deepEqual([[50, false], [50, false], [49, false], [49, true]].map(([nivel, cargando]) => anotarBateria('y', { nivel, cargando })), ['carga', '', 'nivel', 'carga']);
});
test('cuánto baja por hora y cuánto le queda', () => {
  assert.deepEqual(con([0, 80]), { nivel: 80, cargando: false, porHora: null, minutos: null, poca: false });
  assert.equal(con([0, 80], [1, 79]).porHora, null, 'con una sola bajada no se sabe');
  assert.equal(con([0, 80], [1, 79], [3, 78]).porHora, null, 'con muy poco tiempo, tampoco');
  // La primera lectura no cuenta: pudo haber estado casi una hora en 80
  assert.deepEqual(con([0, 80], [1, 79], [7, 78], [13, 77]), { nivel: 77, cargando: false, porHora: 10, minutos: 462, poca: false });
  assert.equal(con([0, 90], [10, 89], [70, 88], [100, 78]).porHora, 20, 'cuenta la última hora: el ritmo cambia');
});
test('en rojo: queda poca, o se gasta tan rápido que no llega a una hora', () => {
  assert.deepEqual([con([0, 21]).poca, con([0, 20]).poca, con([0, 20, true]).poca], [false, true, false]);
  const rapida = con([0, 60], [1, 59], [6, 50]);
  assert.deepEqual([rapida.porHora, rapida.minutos, rapida.poca], [108, 28, true]);
});
test('al cargarla se empieza a medir de nuevo', () => {
  assert.equal(con([0, 80], [1, 79], [13, 77], [14, 77, true]).porHora, null);
  assert.equal(con([0, 80], [1, 79], [13, 77], [14, 77, true], [20, 80], [21, 79]).porHora, null);
  assert.equal(con([0, 80], [1, 79], [13, 77], [20, 85]).porHora, null, 'subió: se cargó mientras no estaba conectada');
});
