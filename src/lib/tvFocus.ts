/**
 * Navegación por mando (D-pad) para Android TV.
 *
 * El reproductor nativo (Media3) dibuja el vídeo detrás de la WebView, así que
 * el OSD es un DOM normal. En lugar de depender de la navegación espacial del
 * WebView (API oculta e inconsistente), se mueve el foco a mano entre los
 * elementos marcados con `data-tv-group` / `data-tv-index` / `data-tv-id`.
 *
 * Convenio:
 * - `data-tv-group` = zona de navegación (`bar`, `top`, `track`, `speed`).
 * - `data-tv-index` = orden dentro de la zona (0, 1, 2…).
 * - `data-tv-id`    = id estable para devolver el foco a un disparador.
 *
 * `bar`, `top` y `cue` son horizontales (←/→); `track` y `speed` son verticales (↑/↓).
 */

import { focusElement } from "./focusRing";

export type TvGroup = "bar" | "top" | "track" | "speed" | "cue";

function nodesOf(group: TvGroup): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(`[data-tv-group="${group}"]`),
  ).sort(
    (a, b) => (Number(a.dataset.tvIndex) || 0) - (Number(b.dataset.tvIndex) || 0),
  );
}

export function groupOf(el: Element | null): TvGroup | null {
  if (!el || !(el instanceof Element)) return null;
  const node = el.closest<HTMLElement>("[data-tv-group]");
  return (node?.dataset.tvGroup as TvGroup | undefined) ?? null;
}

/**
 * Los paneles del OSD (pistas, velocidad, estadísticas) viven en contenedores
 * con `overflow`. `focusElement` enfoca con `preventScroll`, así que hay que
 * revelar el elemento a mano: si no, al bajar por una lista larga de pistas el
 * foco se sale de la zona visible y el anillo queda recortado (parece que "no
 * desplaza").
 */
function reveal(el: HTMLElement): void {
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function focusAt(group: TvGroup, index: number): boolean {
  const nodes = nodesOf(group);
  if (nodes.length === 0) return false;
  const wrapped = ((index % nodes.length) + nodes.length) % nodes.length;
  focusElement(nodes[wrapped]);
  reveal(nodes[wrapped]);
  return true;
}

/** Devuelve el foco al primer elemento de una zona. */
export function focusFirst(group: TvGroup): boolean {
  return focusAt(group, 0);
}

/**
 * Mueve el foco `delta` posiciones dentro de una zona (con vuelta circular).
 *
 * `skipRange` deja fuera la barra de tiempo: ←/→ recorren los botones
 * (play, estadísticas, pistas…) y la SeekBar se alcanza solo con ↑/↓.
 */
export function moveFocus(group: TvGroup, delta: number, skipRange = false): boolean {
  const nodes = nodesOf(group).filter((node) => !skipRange || !isRangeInput(node));
  if (nodes.length === 0) return false;
  const active = document.activeElement as HTMLElement | null;
  const index = active ? nodes.indexOf(active) : -1;
  const next = index < 0 ? (delta > 0 ? 0 : nodes.length - 1) : index + delta;
  const wrapped = ((next % nodes.length) + nodes.length) % nodes.length;
  focusElement(nodes[wrapped]);
  reveal(nodes[wrapped]);
  return true;
}

/** Enfoca un elemento concreto por su `data-tv-id`. */
export function focusById(id: string): boolean {
  const el = document.querySelector<HTMLElement>(`[data-tv-id="${id}"]`);
  if (!el) return false;
  focusElement(el);
  reveal(el);
  return true;
}

/** `true` si el elemento es un `<input type="range">` (la SeekBar). */
export function isRangeInput(el: Element | null): boolean {
  return el instanceof HTMLInputElement && el.type === "range";
}
