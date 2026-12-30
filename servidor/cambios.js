// Quien cambia algo que se ve en las pantallas lo avisa acá; reparto.js escucha y manda el estado nuevo.
// Así ningún archivo necesita saber quién está mirando.
import { EventEmitter } from 'node:events';

export const cambios = new EventEmitter();
export const repartir = () => cambios.emit('todos');     // cambió lo que ven todos
export const avisarPuente = () => cambios.emit('panel'); // cambió algo que solo ve el panel del anfitrión
