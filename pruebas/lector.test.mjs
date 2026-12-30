// Cómo se interpreta cada fila de la lista de participantes de la app de Zoom (español e inglés).
import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretarFila } from '../servidor/lector-zoom.js';

const leer = (n, resto) => { const { nombre, mano, mic, yo, seccion } = interpretarFila({ n, c: n + resto }); return { nombre, mano, mic, yo, seccion }; };
const persona = (nombre, mas = {}) => ({ nombre, mano: false, mic: 'sin', yo: false, seccion: null, ...mas });

test('filas en español', () => {
  assert.deepEqual(leer('Familia Ejemplo', ',(Invitado), Audio de la computadora silenciado,Vídeo desactivado,Mano levantada, Press tab for more options'),
    persona('Familia Ejemplo', { mano: true, mic: 'cerrado' }));
  assert.deepEqual(leer('Ana', ', Audio de la computadora no silenciado'), persona('Ana', { mic: 'abierto' }));
  assert.deepEqual(leer('Beto', ', Sin audio'), persona('Beto'));
  assert.deepEqual(leer('PC', ',(Anfitrión, yo), silenciado'), persona('PC', { mic: 'cerrado', yo: true }));
});
test('filas en inglés', () => {
  assert.deepEqual(leer('Ann', ', Computer audio unmuted, Video off, Raised hand'), persona('Ann', { mic: 'abierto', mano: true }));
  assert.deepEqual(leer('PC', ',(Host, me), Computer audio muted'), persona('PC', { mic: 'cerrado', yo: true }));
  assert.deepEqual(leer('Bob', ', Audio not connected'), persona('Bob'));
});
test('los títulos de la lista no son personas', () => {
  assert.equal(leer('Sala de espera (2)', '').seccion, 'espera');
  assert.equal(leer('Waiting Room (1)', '').seccion, 'espera');
  assert.equal(leer('Unido (13)', '').seccion, 'reunion');
  assert.equal(leer('Familia Ejemplo (4)', ', Audio silenciado').seccion, null);
});
test('un nombre no se confunde con un estado', () => {
  assert.deepEqual(leer('Mano levantada', ', silenciado'), persona('Mano levantada', { mic: 'cerrado' }));
});
