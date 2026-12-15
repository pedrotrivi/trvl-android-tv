/**
 * Navegación espacial por mando (D-pad) para Android TV — pantallas no-reproductor.
 *
 * Modelo: cada elemento enfocable se marca con tres atributos:
 *   · `data-tv-scope` = zona a la que pertenece (`home`, `detail`…). Al abrir
 *     una capa (ficha, ajustes…) solo se navega dentro de ella.
 *   · `data-tv-row`  = orden vertical (fila).
 *   · `data-tv-col`  = orden horizontal (columna dentro de la fila).
 *   · `data-tv-default` (opcional) = punto de entrada del scope.
 *
 * ←/→ se mueven dentro de la fila actual (con clamp, sin vuelta circular);
 * ↑/↓ saltan a la fila adyacente que exista, eligiendo la columna más cercana.
 * Al enfocar se hace `scrollIntoView` para que carruseles y scrolls revelen el
 * elemento (centrado en horizontal, mínimo en vertical).
 */

import { focusElement, placeRing, withoutScrollDirty, type RingBox } from "./focusRing";

export type TvDir = "left" | "right" | "up" | "down";

const ROW = "data-tv-row";
const COL = "data-tv-col";
const SCOPE = "data-tv-scope";
const DEFAULT = "data-tv-default";

interface TvNode {
  el: HTMLElement;
  row: number;
  col: number;
}

interface ScopeCache {
  nodes: TvNode[];
  rows: Map<number, TvNode[]>;
  rowNumbers: number[];
}

const scopeCache = new Map<string, ScopeCache>();

function collect(scope: string): TvNode[] {
  const els = document.querySelectorAll<HTMLElement>(`[${ROW}][${SCOPE}="${scope}"]`);
  const nodes: TvNode[] = [];
  els.forEach((el) => {
    nodes.push({
      el,
      row: Number(el.getAttribute(ROW)) || 0,
      col: Number(el.getAttribute(COL)) || 0,
    });
  });
  return nodes;
}

function byRow(nodes: TvNode[]): Map<number, TvNode[]> {
  const map = new Map<number, TvNode[]>();
  for (const node of nodes) {
    const list = map.get(node.row) ?? [];
    list.push(node);
    map.set(node.row, list);
  }
  for (const list of map.values()) list.sort((a, b) => a.col - b.col);
  return map;
}

function cachedScope(scope: string): ScopeCache {
  const hit = scopeCache.get(scope);
  if (hit) return hit;
  const nodes = collect(scope);
  const rows = byRow(nodes);
  const entry = { nodes, rows, rowNumbers: [...rows.keys()].sort((a, b) => a - b) };
  scopeCache.set(scope, entry);
  return entry;
}

/**
 * Invalida la rejilla solo cuando cambia algo relevante para la navegación:
 * un atributo de rejilla (`data-tv-row/col/scope` o `disabled`) o nodos de
 * rejilla añadidos/quitados. Los cambios de clase, texto o estilo no tocan el
 * mapa y dejan de pagar un barrido `querySelectorAll` en cada render.
 * No observa `data-tv-focus`: mover el anillo no debe reconstruir el mapa.
 */
export function watchTvNav(): () => void {
  const isGridNode = (node: Node): boolean =>
    node instanceof HTMLElement &&
    (node.hasAttribute(ROW) || node.querySelector(`[${ROW}]`) !== null);

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "attributes") {
        if (
          mutation.attributeName === ROW ||
          mutation.attributeName === COL ||
          mutation.attributeName === SCOPE ||
          mutation.attributeName === "disabled"
        ) {
          scopeCache.clear();
          return;
        }
        continue;
      }
      // childList: solo importa si se añadió o quitó un nodo de rejilla.
      const added = Array.from(mutation.addedNodes).some(isGridNode);
      const removed = Array.from(mutation.removedNodes).some(isGridNode);
      if (added || removed) {
        scopeCache.clear();
        return;
      }
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [ROW, COL, SCOPE, "disabled"],
  });
  return () => observer.disconnect();
}

function clamp(value: number, max: number): number {
  if (value < 0) return 0;
  if (value > max) return max;
  return value;
}

/** Margen inferior al revelar en vertical: que la carátula no quede pegada al borde. */
const BOTTOM_PAD = 20;

/**
 * Alto del header sticky clavado en el borde superior del scroller (p. ej. la
 * barra de filtros de Buscar). `reveal()` lo descuenta para no dejar las
 * carátulas ocultas debajo de la barra al volver a subir.
 */
function stickyTopInset(scroller: HTMLElement): number {
  let inset = 0;
  const topEdge = scroller.getBoundingClientRect().top;
  scroller.querySelectorAll<HTMLElement>(".sticky").forEach((el) => {
    const style = getComputedStyle(el);
    if (style.position !== "sticky") return;
    const top = parseFloat(style.top);
    if (!Number.isFinite(top) || top > 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.top <= topEdge + 1) inset = Math.max(inset, rect.height);
  });
  return inset;
}

/**
 * Centra en el carrusel horizontal y revela en vertical, a partir de una sola
 * lectura del elemento. El anillo se coloca con el rectángulo ya corregido.
 */
function reveal(el: HTMLElement, known?: RingBox): void {
  const rect = known ?? el.getBoundingClientRect();
  const scrollers: HTMLElement[] = [];
  let node: HTMLElement | null = el.parentElement;
  while (node && node !== document.body) {
    if (node.classList.contains("no-scrollbar") || node.classList.contains("home-scroll")) {
      scrollers.push(node);
    }
    node = node.parentElement;
  }
  const plans = scrollers.map((scroller) => ({
    scroller,
    bounds: scroller.getBoundingClientRect(),
    maxX: scroller.scrollWidth - scroller.clientWidth,
    maxY: scroller.scrollHeight - scroller.clientHeight,
  }));

  let dx = 0;
  let dy = 0;
  withoutScrollDirty(() => {
    for (const plan of plans) {
      if (plan.maxX > 1) {
        const center = rect.left + rect.width / 2 - dx;
        const view = plan.bounds.left + plan.bounds.width / 2;
        const next = clamp(plan.scroller.scrollLeft + (center - view), plan.maxX);
        dx += next - plan.scroller.scrollLeft;
        plan.scroller.scrollLeft = next;
      }
      if (plan.maxY > 1) {
        const top = rect.top - dy;
        const bottom = top + rect.height;
        const safeTop = plan.bounds.top + stickyTopInset(plan.scroller);
        const safeBottom = plan.bounds.bottom - BOTTOM_PAD;
        let delta = 0;
        if (top < safeTop) delta = top - safeTop;
        else if (bottom > safeBottom) delta = bottom - safeBottom;
        const next = clamp(plan.scroller.scrollTop + delta, plan.maxY);
        dy += next - plan.scroller.scrollTop;
        plan.scroller.scrollTop = next;
      }
    }
    placeRing(
      { left: rect.left - dx, top: rect.top - dy, width: rect.width, height: rect.height },
      el,
    );
  });
}

function focusNode(node: TvNode): void {
  focusElement(node.el);
  reveal(node.el);
}

/** Enfoca el punto de entrada del scope (o el primer elemento). */
export function focusDefault(scope: string): boolean {
  const nodes = cachedScope(scope).nodes;
  if (nodes.length === 0) return false;
  const target = nodes.find((node) => node.el.hasAttribute(DEFAULT)) ?? nodes[0];
  focusNode(target);
  return true;
}

/** `true` si el elemento activo pertenece al scope. */
export function activeInScope(scope: string): boolean {
  const active = document.activeElement;
  return !!active && active instanceof HTMLElement && !!active.closest(`[${SCOPE}="${scope}"]`);
}

/** Mueve el foco dentro de un scope. Devuelve `false` si no hay a dónde ir. */
export function move(scope: string, dir: TvDir): boolean {
  const cached = cachedScope(scope);
  const nodes = cached.nodes;
  if (nodes.length === 0) return false;

  const active = document.activeElement as HTMLElement | null;
  const activeNode = nodes.find((node) => node.el === active);
  if (!activeNode) {
    return focusDefault(scope);
  }

  const rows = cached.rows;
  const rowNumbers = cached.rowNumbers;

  if (dir === "left" || dir === "right") {
    const list = rows.get(activeNode.row) ?? [];
    const index = list.indexOf(activeNode);
    const delta = dir === "right" ? 1 : -1;
    const next = index < 0 ? 0 : Math.max(0, Math.min(list.length - 1, index + delta));
    const target = list[next];
    if (!target || target === activeNode) return true; // extremo: no se mueve
    focusNode(target);
    return true;
  }

  // Vertical: fila adyacente (la que exista), columna más cercana.
  const delta = dir === "down" ? 1 : -1;
  const index = rowNumbers.indexOf(activeNode.row);
  const nextRow = rowNumbers[index + delta];
  if (nextRow === undefined) return true; // borde: no se mueve
  const candidates = rows.get(nextRow) ?? [];
  if (candidates.length === 0) return true;

  let best = candidates[0];
  let bestDistance = Math.abs(best.col - activeNode.col);
  for (const candidate of candidates) {
    const distance = Math.abs(candidate.col - activeNode.col);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  focusNode(best);
  return true;
}

/** `true` si el elemento activo es un campo de texto (búsqueda, etc.). */
export function isTextEntry(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
}

/**
 * Elementos enfocables visibles dentro de un scope. Base de la navegación
 * espacial geométrica (`moveSpatial`) y del punto de entrada por defecto.
 */

interface Measured {
  el: HTMLElement;
  rect: DOMRect;
}

/** Una lectura de geometría por elemento. El tamaño cero cuenta como oculto. */
function measureFocusables(scope?: string): Measured[] {
  const all = document.querySelectorAll<HTMLElement>(
    'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])',
  );
  const list: Measured[] = [];
  all.forEach((el) => {
    if (scope && !el.closest(`[data-tv-scope="${scope}"]`)) return;
    if (el.hasAttribute("disabled") || el.getAttribute("tabindex") === "-1") return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    list.push({ el, rect });
  });
  return list;
}

/** Enfoca el primer elemento enfocable visible del scope (o el `data-tv-default`). */
export function focusFirstFocusable(scope: string): boolean {
  const list = measureFocusables(scope);
  if (list.length === 0) return false;
  const target = list.find((item) => item.el.hasAttribute("data-tv-default")) ?? list[0];
  focusElement(target.el);
  reveal(target.el, target.rect);
  return true;
}

/**
 * Navegación espacial geométrica (capas sin rejilla manual: onboarding, ajustes
 * y el diálogo de fuente).
 *
 * En vez de exigir `data-tv-row`/`data-tv-col` en cada control, se calcula el
 * vecino más razonable a partir de las posiciones reales en pantalla.
 *
 * Criterio jerárquico, en orden de prioridad:
 *   1. El candidato debe quedar por delante en el eje de movimiento.
 *   2. Se prefieren los que solapan en el eje perpendicular (misma fila/columna).
 *   3. Entre iguales, gana el más cercano en el eje de avance (desempate por
 *      desalineación perpendicular).
 * Así el D-pad sigue el layout visual (nav horizontal, listas verticales,
 * grids de 2 columnas) y atraviesa el contenido con scroll sin saltos raros.
 */

function spatialBest(current: Measured, list: Measured[], dir: TvDir): Measured | null {
  const curRect = current.rect;
  const c = { x: curRect.left + curRect.width / 2, y: curRect.top + curRect.height / 2 };
  const horizontal = dir === "left" || dir === "right";
  const forward = dir === "right" || dir === "down" ? 1 : -1;

  let best: Measured | null = null;
  let bestHasOverlap = false;
  let bestPrimary = Infinity;
  let bestSecondary = Infinity;

  // Tolerancia de "misma banda": un pequeño hueco (p. ej. entre el botón del
  // header y el nav que tiene debajo) no debe romper la alineación al preferir
  // el candidato. Solo se usa para el orden de preferencia, no para descartar.
  const perpSize = horizontal ? curRect.height : curRect.width;
  const tolerance = Math.min(20, perpSize / 2);

  // Asimetría: en horizontal solo se avanza dentro de la misma fila (exige
  // solapamiento real en el eje vertical, para no saltar a controles de otra
  // fila); en vertical, si no hay nada en la misma columna, se cae al más
  // cercano (las listas verticales lo exigen).
  const requireOverlap = horizontal;

  // "Snap" al eje: un candidato alineado (misma columna/fila) se prefiere a uno
  // desalineado solo si queda dentro de esta distancia extra en el eje de
  // avance. Evita que un control a lo ancho (p. ej. un input que abarca toda la
  // tarjeta y "solapa" con todo lo de arriba) se lleve el foco por encima de un
  // vecino mucho más cercano que está un poco desplazado.
  const forwardSize = horizontal ? curRect.width : curRect.height;
  const snap = Math.min(60, Math.max(24, forwardSize));

  for (const item of list) {
    if (item.el === current.el) continue;
    const rect = item.rect;
    const e = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };

    // Proyección en el eje de movimiento: debe quedar por delante.
    const primary = horizontal ? (e.x - c.x) * forward : (e.y - c.y) * forward;
    if (primary <= 0) continue;

    // Desalineación en el eje perpendicular.
    const secondary = horizontal ? Math.abs(e.y - c.y) : Math.abs(e.x - c.x);

    // Solapamiento en el eje perpendicular: define "misma banda".
    let overlap = 0;
    if (horizontal) {
      overlap = Math.min(curRect.bottom, rect.bottom) - Math.max(curRect.top, rect.top);
    } else {
      overlap = Math.min(curRect.right, rect.right) - Math.max(curRect.left, rect.left);
    }
    // Misma fila (horizontal) exige solapamiento real: un hueco de unos pocos
    // píxeles entre el input y la fila de botones que tiene debajo no debe
    // hacer que → salte de vuelta al input.
    if (requireOverlap && overlap <= 0) continue;
    // Para preferir alineados se admite un pequeño hueco.
    const hasOverlap = overlap > -tolerance;

    // Orden de preferencia: 1) el candidato claramente más cercano en el eje de
    // avance; 2) dentro de `snap`, el que solapa (misma banda); 3) el más
    // cercano; 4) el más alineado (menor desalineación).
    const better =
      primary < bestPrimary - snap ? true :
        primary > bestPrimary + snap ? false :
          hasOverlap && !bestHasOverlap ? true :
            !hasOverlap && bestHasOverlap ? false :
              primary < bestPrimary ? true :
                primary > bestPrimary ? false :
                  secondary < bestSecondary;

    if (better) {
      best = item;
      bestHasOverlap = hasOverlap;
      bestPrimary = primary;
      bestSecondary = secondary;
    }
  }
  return best;
}

/** Mueve el foco según la geometría real de los elementos del scope. */
export function moveSpatial(scope: string, dir: TvDir): boolean {
  const list = measureFocusables(scope);
  if (list.length === 0) return false;
  const active = document.activeElement as HTMLElement | null;
  const current = active ? list.find((item) => item.el === active) : undefined;
  if (!current) return focusFirstFocusable(scope);
  const target = spatialBest(current, list, dir);
  if (!target || target.el === current.el) return true;
  focusElement(target.el);
  reveal(target.el, target.rect);
  return true;
}
