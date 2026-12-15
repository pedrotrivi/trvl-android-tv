import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Oculta la UI tras `delay` ms sin actividad táctil o del ratón.
 * Si `enabled` es false (pausa, diálogo…) no arranca la cuenta atrás.
 * `dismiss()` la oculta igualmente: es el primer «atrás» del mando en el vídeo.
 *
 * `delay` se lee de un ref a propósito: así cambiar el margen (p. ej. al abrir
 * un panel) no recrea `wake` ni reinicia la visibilidad; solo afecta a la
 * próxima cuenta atrás.
 */
export function useIdleHide(enabled: boolean, delay = 3000) {
  const [idle, setIdle] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const delayRef = useRef(delay);
  delayRef.current = delay;

  const wake = useCallback(() => {
    setIdle(false);
    window.clearTimeout(timer.current);
    if (!enabled) return;
    timer.current = window.setTimeout(() => setIdle(true), delayRef.current);
  }, [enabled]);

  /** Oculta el OSD ya, sin esperar a la cuenta atrás (botón atrás del mando). */
  const dismiss = useCallback(() => {
    window.clearTimeout(timer.current);
    setIdle(true);
  }, []);

  useEffect(() => {
    wake();
  }, [wake]);

  useEffect(() => {
    const events: Array<keyof WindowEventMap> = ["mousemove", "mousedown", "wheel", "touchstart", "keydown"];
    const handler = () => wake();
    events.forEach((name) => window.addEventListener(name, handler, { passive: true }));
    return () => {
      events.forEach((name) => window.removeEventListener(name, handler));
      window.clearTimeout(timer.current);
    };
  }, [wake]);

  // `dismiss` oculta la barra aunque el auto-ocultado esté parado (vídeo en pausa).
  return { idle: idle, wake, dismiss };
}
