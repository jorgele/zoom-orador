// Los archivos de privado/ no se pierden: copia de respaldo y recuperación.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerJSON, guardarJSON } from '../servidor/archivos.js';
import { carpetaNueva } from './ayuda.mjs';

test('guardar, y recuperar un archivo dañado de su copia', () => {
  const carpeta = carpetaNueva(), archivo = path.join(carpeta, 'datos.json'), anotado = [], registro = t => anotado.push(t);
  assert.equal(leerJSON(archivo, registro), null, 'no existe todavía');
  assert.equal(guardarJSON(archivo, { a: 1 }, registro), true);
  assert.deepEqual(leerJSON(archivo, registro), { a: 1 });
  assert.deepEqual(anotado, []);

  fs.writeFileSync(archivo, '{"a": 1, "b'); // se cortó la luz a mitad de camino
  assert.deepEqual(leerJSON(archivo, registro), { a: 1 }, 'se recupera de la copia');
  assert.deepEqual(JSON.parse(fs.readFileSync(archivo, 'utf8')), { a: 1 });
  assert.equal(fs.existsSync(archivo + '.danado'), true, 'el dañado se aparta');
  assert.match(anotado[0], /datos\.json estaba dañado: se recuperó de la copia/);

  fs.writeFileSync(archivo, 'x'); fs.writeFileSync(archivo + '.copia', 'x');
  assert.equal(leerJSON(archivo, registro), null, 'sin copia sana se empieza de nuevo');
  fs.rmSync(carpeta, { recursive: true });
});
