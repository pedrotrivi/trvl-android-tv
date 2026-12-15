/**
 * Anillo de foco para Android TV.
 *
 * La WebView de la TV no pinta `:focus` ni dispara `focusin`/`focusout`
 * (`document.hasFocus()` es `false` y solo cambia `document.activeElement`).
 * Por eso el "dónde estoy" se dibuja con un overlay flotante (`#tv-focus-ring`)
 * que se posiciona a mano sobre el elemento enfocado.
 *
 * Un bucle `requestAnimationFrame` compara `document.activeElement` con el
 * último elemento marcado: así se detecta cualquier cambio de foco (nuestro o
 * nativo) sin depender de eventos. Solo se lee la geometría cuando algo cambió
 * (foco, scroll o resize), para no forzar layout en cada frame.
 */

const RING_ID = "tv-focus-ring";
/** Lado base del anillo en CSS. El tamaño real sale de `scale()`, no de width/height. */
const RING_BASE = 100;
/** Margen extra (px) alrededor del elemento para que el anillo no lo tape. */
const PAD = 6;
/** Radio por defecto (px) cuando el elemento no define esquinas redondeadas. */
const DEFAULT_RADIUS = 12;

let current: HTMLElement | null = null;
let dirty = false;
let running = false;
let rafId = 0;
let ignoreScroll = false;
let onScroll: (() => void) | null = null;
let onResize: (() => void) | null = null;
/** Última tarjeta o botón de la home, para devolver el foco si las filas se desmontan. */
let homeSpot: { row: string; col: string } | null = null;
const radiusCache = new WeakMap<Element, number>();

function ringEl(): HTMLElement | null {
  return document.getElementById(RING_ID);
}

/** Ajusta `current` a lo que realmente tiene el foco y marca el elemento. */
function syncCurrent(): boolean {
  const active = document.activeElement;
  const asEl = active instanceof HTMLElement ? active : null;
  const target =
    asEl && asEl !== document.body && asEl !== document.documentElement ? asEl : null;
  if (target === current) return false;
  if (current) current.removeAttribute("data-tv-focus");
  restoreInputMode(current);
  muteKeyboard(target);
  current = target;
  if (current) current.setAttribute("data-tv-focus", "true");
  return true;
}

/** Radio del elemento en px. `Infinity` = píldora. Se lee una vez por nodo. */
function radiusOf(el: HTMLElement): number {
  const cached = radiusCache.get(el);
  if (cached !== undefined) return cached;
  const value = parseFloat(getComputedStyle(el).borderTopLeftRadius);
  const radius = !Number.isFinite(value) ? DEFAULT_RADIUS : value >= 100 ? Infinity : value > 0 ? value : DEFAULT_RADIUS;
  radiusCache.set(el, radius);
  return radius;
}

export interface RingBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Coloca el anillo solo con `translate3d` + `scale`. No lee layout. */
export function placeRing(rect: RingBox, el: HTMLElement | null): void {
  const ring = ringEl();
  if (!ring) return;
  if (!el || rect.width <= 0 || rect.height <= 0) {
    ring.style.opacity = "0";
    return;
  }
  const width = rect.width + PAD * 2;
  const height = rect.height + PAD * 2;
  const sx = width / RING_BASE;
  const sy = height / RING_BASE;
  ring.style.transform = `translate3d(${rect.left - PAD}px, ${rect.top - PAD}px, 0) scale(${sx}, ${sy})`;
  // Un `border-radius: 9999px` uniforme, al escalarse distinto en X y en Y,
  // se vuelve una elipse y no sigue las píldoras anchas (búsqueda, Reanudar,
  // Volver). El radio se calcula ya en pantalla y se deshace el scale.
  const raw = radiusOf(el);
  const pill = !Number.isFinite(raw) || raw >= Math.min(rect.width, rect.height) / 2 - 0.5;
  const visual = pill
    ? Math.min(width, height) / 2
    : Math.min(raw + PAD, Math.min(width, height) / 2);
  ring.style.borderRadius = `${visual / sx}px / ${visual / sy}px`;
  ring.style.borderLeftWidth = `${3 / sx}px`;
  ring.style.borderRightWidth = `${3 / sx}px`;
  ring.style.borderTopWidth = `${3 / sy}px`;
  ring.style.borderBottomWidth = `${3 / sy}px`;
  ring.style.opacity = "1";
  dirty = false;
}

function position(): void {
  if (!current) {
    placeRing({ left: 0, top: 0, width: 0, height: 0 }, null);
    return;
  }
  const rect = current.getBoundingClientRect();
  placeRing(rect, current);
}

/** Recuerda el control de la home para restaurarlo si su fila se desmonta. */
export function noteHomeSpot(el: Element | null): void {
  if (!(el instanceof HTMLElement)) return;
  if (el.getAttribute("data-tv-scope") !== "home" || !el.hasAttribute("data-tv-row")) return;
  homeSpot = {
    row: el.getAttribute("data-tv-row") ?? "",
    col: el.getAttribute("data-tv-col") ?? "0",
  };
}

export function homeFocusSpot(): { row: string; col: string } | null {
  return homeSpot;
}

/** El scroll que provoca la propia navegación no debe volver a medir el anillo. */
export function withoutScrollDirty(run: () => void): void {
  ignoreScroll = true;
  try {
    run();
  } finally {
    ignoreScroll = false;
  }
}

function tick(): void {
  if (!running) return;
  if (syncCurrent()) dirty = true;
  if (dirty) {
    dirty = false;
    position();
  }
  rafId = requestAnimationFrame(tick);
}

/** Arranca el anillo. Devuelve la función de limpieza. */
export function startFocusRing(): () => void {
  onScroll = () => {
    if (!ignoreScroll) dirty = true;
  };
  onResize = () => {
    dirty = true;
  };
  // `capture` captura también los scrolls de los contenedores internos
  // (carruseles, la columna de la home), que no burbujean.
  window.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onResize);
  running = true;
  rafId = requestAnimationFrame(tick);
  return () => {
    running = false;
    cancelAnimationFrame(rafId);
    if (onScroll) window.removeEventListener("scroll", onScroll, true);
    if (onResize) window.removeEventListener("resize", onResize);
    onScroll = null;
    onResize = null;
  };
}

/** Campo en el que hay que escribir (no un slider ni un checkbox). */
function isTextField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return true;
  if (!(el instanceof HTMLInputElement)) return false;
  return el.type !== "range" && el.type !== "checkbox" && el.type !== "radio" && el.type !== "button";
}

/**
 * Android abre su teclado sobre la WebView cuando la ventana recupera el foco
 * con un campo de texto enfocado (p. ej. al cerrar el diálogo de escritura), y
 * ese teclado se queda las flechas del mando. Con `inputmode="none"` no sale.
 */
function muteKeyboard(el: Element | null): void {
  if (!window.TvIme || !isTextField(el) || el.dataset.tvInputMode !== undefined) return;
  el.dataset.tvInputMode = el.inputMode;
  el.inputMode = "none";
}

function restoreInputMode(el: Element | null): void {
  if (!isTextField(el) || el.dataset.tvInputMode === undefined) return;
  el.inputMode = el.dataset.tvInputMode;
  delete el.dataset.tvInputMode;
}

/** Escribe en un input controlado por React como si lo hubiera hecho el usuario. */
function setFieldValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * OK sobre un campo de texto: abre el diálogo nativo de escritura (`TvIme`,
 * de MainActivity). Cada cambio se copia al campo, así la búsqueda va en vivo.
 * Devuelve `false` si no hay puente (fuera de la app de TV).
 */
export function openKeyboard(el: HTMLInputElement | HTMLTextAreaElement): boolean {
  if (!window.TvIme) return false;
  window.__tvTextInput = (text) => {
    if (el.isConnected) setFieldValue(el, text);
  };
  window.__tvTextDone = () => {
    window.__tvTextInput = undefined;
    window.__tvTextDone = undefined;
    if (el.isConnected) el.focus();
  };
  window.TvIme.edit(el.value, el.placeholder, el instanceof HTMLInputElement && el.type === "password");
  return true;
}

/** Enfoca un elemento (navegación por mando). El bucle reconcilia el anillo. */
export function focusElement(el: HTMLElement | null): void {
  noteHomeSpot(el);
  muteKeyboard(el);
  // `preventScroll`: el scroll lo hace `reveal()` con la geometría leída antes
  // de mover el foco. Si dejamos que `focus()` haga su scroll nativo, el
  // contenedor se desplaza dos veces (nativo + `reveal`) y el foco acaba en
  // posiciones erráticas dentro de Ajustes.
  el?.focus({ preventScroll: true });
  dirty = true;
}

/** Suelta el foco actual y oculta el anillo. */
export function clearFocus(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement) active.blur();
  dirty = true;
}
