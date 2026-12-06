/**
 * La intro sale una vez por carga completa de la página (abrirla o recargarla). Esta variable vive
 * mientras dure la carga: al volver a Inicio desde el menú, o al llegar desde /presentacion, no se
 * repite; al recargar, el módulo se evalúa de nuevo y vuelve a valer false.
 */
let played = false;

export function introPlayed() {
  return played;
}

export function markIntroPlayed() {
  played = true;
}
