// El programa ya armado (build.mjs), con un PowerShell simulado: ícono junto al reloj y lectura de la
// reunión abierta. Solo en Linux: en Windows existe el PowerShell verdadero y abriría el ícono de veras.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { RAIZ, abrirPrograma, carpetaNueva, hasta, pausa } from './ayuda.mjs';

const skip = process.platform === 'linux' ? false : 'usa un PowerShell simulado, solo en Linux';

// La bandeja (-STA) anota las órdenes que recibe; el lector repite lo que haya en zoom.json
const POWERSHELL = `#!/bin/bash
cd "$SIMULADO"
case "$*" in
  *-STA*) while IFS= read -r l; do echo "$l" >> bandeja.txt; done;;
  *-NonInteractive*-EncodedCommand*) while cat zoom.json 2>/dev/null; do sleep .1; done;;
esac
`;

async function abrirEmpaquetado() {
  const carpeta = path.join(carpetaNueva(), 'ZoomOrador'), simulado = carpetaNueva();
  execFileSync(process.execPath, ['build.mjs'], { cwd: RAIZ, env: { ...process.env, DESTINO: carpeta, VERSION_APP: '9.9.9' } });
  fs.writeFileSync(path.join(simulado, 'powershell.exe'), POWERSHELL, { mode: 0o755 });
  const p = await abrirPrograma({ carpeta, comando: [path.join(carpeta, 'app.cjs')],
    env: { PATH: `${simulado}:${process.env.PATH}`, SIMULADO: simulado, ZO_CONSOLA: 1, SIN_ACCESOS: 1, ZO_ACTUALIZACIONES: 'http://localhost:9/' } });
  p.bandeja = () => { try { return fs.readFileSync(path.join(simulado, 'bandeja.txt'), 'utf8').trim().split('\n'); } catch { return []; } };
  p.alertas = () => p.bandeja().filter(l => l.startsWith('alerta')).length;
  // Lo que "se ve" en la aplicación de Zoom (se reemplaza entero, para que no se lea por la mitad)
  p.zoom = datos => { fs.writeFileSync(path.join(simulado, 'nuevo'), JSON.stringify(datos) + '\n'); fs.renameSync(path.join(simulado, 'nuevo'), path.join(simulado, 'zoom.json')); };
  p.borrar = async () => { await p.cerrar(); fs.rmSync(path.dirname(carpeta), { recursive: true, force: true }); fs.rmSync(simulado, { recursive: true, force: true }); };
  return p;
}
const fila = (n, c = '') => ({ n, c: n + c });

test('reunión abierta: lista, avisos y bandeja', { skip }, async () => {
  const p = await abrirEmpaquetado();
  try {
    const panel = await p.panel();
    assert.deepEqual([panel.estado.actualizacion.actual, panel.estado.actualizacion.empaquetado], ['9.9.9', true]);
    const zoomDice = estado => hasta(() => panel.estado.zoom.estado === estado, `estado ${estado}`);
    p.zoom({ estado: 'ok', filas: [fila('Sala de espera (1)'), fila('Nadie', ', silenciado'), fila('Unido (4)'), fila('PC', ',(Anfitrión, yo), silenciado'),
      fila('iPhone', ', silenciado'), fila('Ana', ', no silenciado'), fila('iPhone', ', silenciado,Mano levantada')] });
    panel.mandar({ tipo: 'zoom', accion: 'conectar', modo: 'app' });
    await zoomDice('conectado');
    assert.deepEqual([panel.estado.zoom.modo, panel.estado.zoom.cuenta], ['app', 'Reunión abierta']);
    await hasta(() => panel.estado.participantes.length === 3, 'la lista');
    assert.deepEqual(panel.estado.participantes.map(x => [x.nombre, x.mano, x.mic]), [['iPhone', true, 'cerrado'], ['iPhone', false, 'cerrado'], ['Ana', false, 'abierto']]);
    assert.equal(new Set(panel.estado.participantes.map(x => x.id)).size, 3, 'dos con el mismo nombre son dos personas');
    await hasta(() => p.bandeja().includes('estado Leyendo la reunión abierta (3 participantes)'), 'el texto de la bandeja');

    // Con "solo cronómetro" nadie mira la lista: se avisa recién al volver a mostrarla
    panel.mandar({ tipo: 'soloCrono', valor: true });
    p.zoom({ estado: 'flotante' });
    await zoomDice('esperando');
    await pausa(200);
    assert.equal(p.alertas(), 0);
    panel.mandar({ tipo: 'soloCrono', valor: false });
    await hasta(() => p.alertas() === 1, 'el aviso al volver a los participantes');
    p.zoom({ estado: 'ok', filas: [fila('Ana')] });
    await zoomDice('conectado');
    p.zoom({ estado: 'sinPanel' });
    await hasta(() => p.alertas() === 2, 'el aviso de siempre');
    assert.equal(panel.estado.zoom.detalle, 'En la reunión de Zoom, abrí "Participantes"');

    // Al compartir la pantalla la lista también se va, pero el panel no tiene que saltar al frente
    p.zoom({ estado: 'ok', filas: [fila('Ana')] });
    await zoomDice('conectado');
    p.zoom({ estado: 'compartiendo', ventanas: 'ZPFloatToolbarClass' });
    await zoomDice('esperando');
    assert.equal(panel.estado.zoom.compartiendo, true);
    await pausa(3500);
    assert.equal(p.alertas(), 2, 'compartiendo no avisa');

    panel.mandar({ tipo: 'zoom', accion: 'salir' });
    await zoomDice('desconectado');
    panel.mandar({ tipo: 'soloCrono', valor: true });
    await hasta(() => p.bandeja().at(-2) === 'estado Solo cronómetro' && p.bandeja().at(-1) === 'reunion 0', 'la bandeja en "Solo cronómetro"');
    assert.equal(p.alertas(), 2, 'desconectado no avisa');
  } finally { await p.borrar(); }
});
