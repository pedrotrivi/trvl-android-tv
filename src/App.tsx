import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import { FilterPicker } from "./components/FilterPicker";
import { DebridCloudPanel } from "./components/DebridCloudPanel";
import { HomeView } from "./components/HomeView";
import { Onboarding } from "./components/Onboarding";
import { PairQrModal } from "./components/PairQrModal";
import { PersonFilmography } from "./components/PersonFilmography";
import { PlayerOSD } from "./components/PlayerOSD";
import { SettingsPanel } from "./components/settings/SettingsPanel";
import { SourceDialog } from "./components/SourceDialog";
import { Splash } from "./components/Splash";
import { usePlaybackSession } from "./hooks/usePlaybackSession";
import { useIdleHide } from "./hooks/useIdleHide";
import { clearFocus, focusElement, homeFocusSpot, noteHomeSpot, openKeyboard, startFocusRing } from "./lib/focusRing";
import { focusById, focusFirst, groupOf, isRangeInput, moveFocus } from "./lib/tvFocus";
import { activeInScope, focusDefault, focusFirstFocusable, isTextEntry, move, moveSpatial, watchTvNav, type TvDir } from "./lib/tvNav";
import { cancelUpNext, useUpNextStore } from "./lib/upNext";
import { backToHome, useCatalogStore } from "./store/catalogStore";
import { useDebridCloudStore } from "./store/debridCloudStore";
import { useFilterStore } from "./store/filterStore";
import { usePairStore } from "./store/pairStore";
import { useSearchStore } from "./store/searchStore";
import { useSettingsStore } from "./store/settingsStore";
import {
  nudgeVolume,
  seekBy,
  tauriAvailable,
  togglePause,
  usePlayerStore,
  type MediaTrack,
  type PlayerTick,
} from "./store/playerStore";

export default function App() {
  usePlaybackSession();
  const activeView = useCatalogStore((state) => state.activeView);
  const hydrate = useCatalogStore((state) => state.hydrate);

  const error = usePlayerStore((state) => state.error);
  const setError = usePlayerStore((state) => state.setError);
  const setStatus = usePlayerStore((state) => state.setStatus);
  const applyTick = usePlayerStore((state) => state.applyTick);
  const applyTracks = usePlayerStore((state) => state.applyTracks);
  const inputOpen = usePlayerStore((state) => state.inputOpen);
  const trackMenuOpen = usePlayerStore((state) => state.trackMenuOpen);
  const statsOpen = usePlayerStore((state) => state.statsOpen);
  const speedMenuOpen = usePlayerStore((state) => state.speedMenuOpen);
  const paused = usePlayerStore((state) => state.paused);
  const duration = usePlayerStore((state) => state.duration);

  const detail = useCatalogStore((state) => state.detail);
  const personId = useCatalogStore((state) => state.personId);
  const searchOpen = useSearchStore((state) => state.panelOpen);
  const cloudOpen = useDebridCloudStore((state) => state.open);
  const settingsOpen = useSettingsStore((state) => state.open);
  const settingsLoaded = useSettingsStore((state) => state.loaded);
  const firstRun = useSettingsStore((state) => state.settings.firstRun);

  const playerView = activeView === "player";
  const pairOpen = usePairStore((state) => state.open);
  const picker = useFilterStore((state) => state.picker);
  // Android TV: capa activa de navegación. `home`, `detail`, `cloud` y `person`
  // tienen nodos espaciales (`data-tv-scope`); el desplegable del buscador usa
  // la rejilla `search`; onboarding, ajustes, el diálogo de fuente, el selector
  // de filtros y el emparejamiento QR usan navegación espacial geométrica.
  const navScope =
    pairOpen ? "pair"
      : picker ? "filter"
        : cloudOpen ? "cloud"
          : personId !== null ? "person"
            : searchOpen ? "search"
              : detail ? "detail"
                : settingsLoaded && firstRun ? "onboard"
                  : settingsOpen ? "settings"
                    : inputOpen ? "source"
                      : "home";

  // Con el reproductor nativo, el vídeo se dibuja **detrás** de la WebView: el
  // documento entero debe ser transparente para que se vea.
  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    root.classList.toggle("player-mode", playerView);
    body.classList.toggle("player-mode", playerView);
    return () => {
      root.classList.remove("player-mode");
      body.classList.remove("player-mode");
    };
  }, [playerView]);

  // Anillo de foco para el mando: como la WebView no pinta `:focus`, un overlay
  // flotante marca en todo momento el elemento activo (navegación por D-pad).
  useEffect(() => startFocusRing(), []);
  useEffect(() => watchTvNav(), []);
  useEffect(() => {
    const onPointer = (event: Event) => {
      const target = event.target;
      if (target instanceof Element) noteHomeSpot(target.closest("[data-tv-scope='home'][data-tv-row]"));
    };
    window.addEventListener("pointerdown", onPointer, true);
    return () => window.removeEventListener("pointerdown", onPointer, true);
  }, []);

  // Auto-ocultado: en el reproductor, reproduciendo y sin el diálogo de fuente.
  // Los paneles NO frenan el auto-ocultado: al quedar inactiva la pantalla se
  // cierran ellos solos, así desaparecen a la vez barra, reloj y paneles.
  // Con un panel abierto se da algo más de margen para poder leerlo.
  const playing = !paused && duration > 0;
  const panelsOpen = trackMenuOpen || statsOpen || speedMenuOpen;
  const { idle, wake, dismiss } = useIdleHide(
    playerView && playing && !inputOpen,
    panelsOpen ? 6000 : 3000,
  );

  // Al abrir un panel se reinicia la cuenta atrás con el margen nuevo. No se
  // hace al cerrarlo: si el cierre viene del propio auto-ocultado, despertar
  // aquí volvería a mostrar la barra justo después de esconderse.
  const panelsWereOpen = useRef(false);
  useEffect(() => {
    if (playerView && panelsOpen && !panelsWereOpen.current) wake();
    panelsWereOpen.current = panelsOpen;
  }, [panelsOpen, playerView, wake]);

  // Barra oculta ⇒ ningún panel queda flotando sobre el vídeo, y el foco se
  // suelta para que al despertar empiece de nuevo en el botón de Play.
  const idleRef = useRef(idle);
  idleRef.current = idle;
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;
  useEffect(() => {
    if (!idle) return;
    usePlayerStore.getState().closePanels();
    clearFocus();
  }, [idle]);

  // Al despertar el OSD, el mando tiene un punto de partida: el botón Play.
  // Si ya hay foco en la barra o en un panel, se respeta.
  useEffect(() => {
    if (!playerView || idle) return;
    const active = document.activeElement;
    if (active === document.body || active === document.documentElement || !groupOf(active)) {
      focusFirst("bar");
    }
  }, [playerView, idle]);

  // Catálogo + continuar viendo desde localStorage. Esperamos a que los ajustes
  // estén cargados para que la Home sepa si TMDB está conectado.
  useEffect(() => {
    if (settingsLoaded) hydrate();
  }, [settingsLoaded, hydrate]);

  // Ajustes, secretos del almacenamiento privado y migración desde localStorage.
  const loadSettings = useSettingsStore((state) => state.load);
  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  // Android TV: pila de navegación para el botón atrás del mando. `MainActivity`
  // llama a `window.__tvBack()`; si devuelve `false` (home) la manda a segundo
  // plano. El orden replica el cierre por capas: paneles → diálogos → ficha →
  // reproductor. Al cerrar un panel se devuelve el foco a su disparador.
  useEffect(() => {
    const tvBack = (): boolean => {
      const player = usePlayerStore.getState();
      const catalog = useCatalogStore.getState();
      const settings = useSettingsStore.getState();
      const pair = usePairStore.getState();
      const filter = useFilterStore.getState();
      const cloud = useDebridCloudStore.getState();
      const search = useSearchStore.getState();

      // Aviso «A continuación» visible (capítulo en pausa): el botón atrás lo
      // descarta antes de esconder el OSD o volver al catálogo.
      const cue = useUpNextStore.getState().cue;
      if (cue && !cue.busy) {
        cancelUpNext();
        return true;
      }

      if (filter.picker) {
        filter.closePicker();
        return true;
      }
      if (pair.open) {
        pair.closePair();
        return true;
      }
      // La nube es una capa a pantalla completa encima de la Home.
      if (cloud.open) {
        cloud.setOpen(false);
        return true;
      }
      // Desplegable del buscador abierto: atrás lo cierra y devuelve el foco al campo.
      if (search.panelOpen) {
        search.requestClose();
        return true;
      }
      if (player.trackMenuOpen) {
        player.closePanels();
        focusById("tracks");
        return true;
      }
      if (player.statsOpen) {
        player.closePanels();
        focusById("stats");
        return true;
      }
      if (player.speedMenuOpen) {
        player.closePanels();
        focusById("speed");
        return true;
      }
      if (player.inputOpen) {
        player.setInputOpen(false);
        return true;
      }
      if (settings.open) {
        settings.setOpen(false);
        return true;
      }
      // Filmografía encima de la ficha: atrás vuelve a la ficha.
      if (catalog.personId !== null) {
        catalog.closePerson();
        return true;
      }
      if (catalog.detail) {
        catalog.closeDetail();
        return true;
      }
      if (catalog.activeView === "player") {
        // Primera pulsación: solo se quita el OSD. La siguiente vuelve al inicio.
        if (!idleRef.current) {
          dismissRef.current();
          return true;
        }
        void backToHome();
        return true;
      }
      return false;
    };
    window.__tvBack = tvBack;
    return () => {
      window.__tvBack = undefined;
    };
  }, []);

  // Android TV: `MainActivity` intercepta las teclas del mando (D-pad) antes de
  // que lleguen al WebView y las reenvía aquí. Se reinyectan como `keydown`
  // sintéticos para reutilizar los manejadores de navegación existentes. La
  // excepción es Enter dentro de un campo de texto, que abre el diálogo nativo
  // de escritura (o envía el formulario si no hay puente `TvIme`).
  useEffect(() => {
    window.__tvKey = (key: string) => {
      const active = document.activeElement;
      const typing =
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLInputElement &&
          active.type !== "range" &&
          active.type !== "checkbox" &&
          active.type !== "radio");
      if (typing && key === "Enter") {
        if (openKeyboard(active)) return;
        const form = active.closest("form");
        if (form instanceof HTMLFormElement) form.requestSubmit();
        return;
      }
      window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    };
    return () => {
      window.__tvKey = undefined;
    };
  }, []);

  // Android TV: mando (D-pad) dentro del reproductor.
  //
  // Dos modos, según dónde esté el foco:
  //  · Foco en la barra/panel (`data-tv-group`): las flechas mueven el foco y
  //    el botón central activa el control. Es la navegación estándar de TV.
  //  · Foco en el body: transporte rápido (←/→ ±10 s, ↑/↓ volumen, Enter pausa).
  useEffect(() => {
    if (!playerView) return;

    const onKey = (event: KeyboardEvent) => {
      const key = event.key;

      // OSD oculto: esta tecla solo lo despierta; el efecto de `idle` enfoca Play.
      if (idleRef.current) return;

      const active = document.activeElement as HTMLElement | null;
      const group = groupOf(active);
      const onRange = isRangeInput(active);
      const horiz = key === "ArrowLeft" || key === "ArrowRight";
      const vert = key === "ArrowUp" || key === "ArrowDown";

      if (key === "Escape") {
        // Mismo cierre por capas que el botón atrás del mando.
        event.preventDefault();
        window.__tvBack?.();
        return;
      }

      if (key === "Enter" || key === " ") {
        if (group && !onRange) {
          event.preventDefault();
          active?.click();
        } else if (!group && !onRange) {
          event.preventDefault();
          void togglePause();
        }
        return;
      }

      if (group) {
        const delta = horiz ? (key === "ArrowRight" ? 1 : -1) : key === "ArrowDown" ? 1 : -1;
        // La barra de tiempo es su propia fila: ←/→ saltan ±10 s, ↑ va al
        // título y ↓ baja a los botones (estadísticas, pistas, velocidad).
        if (onRange) {
          event.preventDefault();
          if (key === "ArrowLeft" || key === "ArrowRight") {
            void seekBy(key === "ArrowRight" ? 10 : -10);
          } else if (key === "ArrowUp") {
            focusFirst("top");
          } else if (key === "ArrowDown") {
            focusById("play");
          }
          return;
        }
        if (group === "bar" || group === "top") {
          if (horiz) {
            event.preventDefault();
            moveFocus(group, delta, group === "bar");
          } else if (group === "bar" && key === "ArrowUp") {
            event.preventDefault();
            if (!focusById("seekbar")) focusFirst("top");
          } else if (group === "top" && key === "ArrowDown") {
            event.preventDefault();
            if (!focusById("seekbar")) focusFirst("bar");
          }
        } else if (group === "cue") {
          // Aviso «A continuación»: solo horizontal (Reproducir ahora ↔ Cancelar).
          if (horiz) {
            event.preventDefault();
            moveFocus(group, delta);
          }
        } else if (horiz || vert) {
          event.preventDefault();
          moveFocus(group, delta);
        }
        return;
      }

      // Foco en el body: transporte rápido.
      if (horiz) {
        event.preventDefault();
        void seekBy(key === "ArrowRight" ? 10 : -10);
        return;
      }
      if (vert) {
        event.preventDefault();
        void nudgeVolume(key === "ArrowUp" ? 5 : -5);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playerView]);

  // Android TV: navegación fuera del reproductor.
  // · Capas con rejilla manual (`home`, `detail`): ←/→ dentro de la fila, ↑/↓ entre filas.
  // · Capas sin rejilla (onboarding, ajustes, fuente): espacial geométrica
  //   (se mueve al vecino más razonable por posición real en pantalla).
  // Enter activa el control; en un campo de texto, ←/→ mueven el cursor.
  const gridScope =
    navScope === "home" ||
    navScope === "detail" ||
    navScope === "person" ||
    navScope === "search";
  useEffect(() => {
    if (playerView) return;

    const onKey = (event: KeyboardEvent) => {
      const key = event.key;

      if (key === "Escape") {
        event.preventDefault();
        window.__tvBack?.();
        return;
      }

      if (key === "Enter" || key === " ") {
        if (isTextEntry()) return;
        const active = document.activeElement;
        noteHomeSpot(active);
        if (active instanceof HTMLElement) {
          const inGrid = active.closest(`[data-tv-scope="${navScope}"]`);
          if (inGrid || !gridScope) {
            event.preventDefault();
            active.click();
          }
        }
        return;
      }

      if (key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown") {
        const dir = key.slice(5).toLowerCase() as TvDir;
        // En un campo de texto, ←/→ mueven el cursor salvo en el borde: al
        // llegar al extremo, la flecha navega al control contiguo (p. ej. de
        // «Año» a «Populares»). ↑/↓ siempre navegan.
        if (isTextEntry() && (dir === "left" || dir === "right")) {
          const el = document.activeElement;
          if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
            const start = el.selectionStart ?? 0;
            const end = el.selectionEnd ?? start;
            const atStart = start === 0;
            const atEnd = end === el.value.length;
            if ((dir === "left" && !atStart) || (dir === "right" && !atEnd)) return;
          }
        }
        event.preventDefault();
        if (gridScope) {
          if (activeInScope(navScope)) {
            const before = document.activeElement;
            move(navScope, dir);
            // En el desplegable del buscador, ↑ desde la primera fila vuelve al campo.
            if (dir === "up" && navScope === "search" && document.activeElement === before) {
              document.getElementById("home-search")?.focus();
            }
          } else {
            focusDefault(navScope);
          }
        } else {
          moveSpatial(navScope, dir);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playerView, navScope, gridScope]);

  // Punto de entrada y restauración de foco al cambiar de capa.
  const lastHomeFocus = useRef<HTMLElement | null>(null);
  const firstHomeFocus = useRef(true);
  const lastScope = useRef<string>(navScope);
  useEffect(() => {
    const previous = lastScope.current;
    lastScope.current = navScope;
    if (playerView) return;
    if (navScope === "person") {
      // Filmografía: el primer título (o la primera píldora) es el punto de entrada.
      if (!activeInScope("person")) focusDefault("person");
      return;
    }
    if (navScope === "search") {
      // El desplegable se abre sin robar el foco al campo; la primera flecha
      // baja a la primera sugerencia (ver el manejador de D-pad).
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.id === "home-search") return;
      if (!activeInScope("search")) focusDefault("search");
      return;
    }
    if (navScope === "detail") {
      // Recuerda desde dónde se abrió la ficha para volver al cerrarla.
      if (!lastHomeFocus.current) {
        const active = document.activeElement;
        if (active instanceof HTMLElement && active.getAttribute("data-tv-scope") === "home") {
          lastHomeFocus.current = active;
        }
      }
      if (!activeInScope("detail")) focusDefault("detail");
      return;
    }
    if (navScope === "home") {
      if (previous === "search") {
        // Al cerrar el desplegable, el foco vuelve al buscador.
        const input = document.getElementById("home-search");
        if (input instanceof HTMLElement) {
          focusElement(input);
          lastHomeFocus.current = null;
          return;
        }
      }
      if (previous === "person") {
        // Al cerrar una filmografía se vuelve al inicio de la Home, no al
        // buscador (reapertura del desplegable sin pretenderlo).
        focusDefault("home");
        lastHomeFocus.current = null;
        return;
      }
      const saved = lastHomeFocus.current;
      const spot = homeFocusSpot();
      const restored =
        spot &&
        document.querySelector<HTMLElement>(
          `[data-tv-scope="home"][data-tv-row="${spot.row}"][data-tv-col="${spot.col}"]`,
        );
      if (saved?.isConnected && saved.getAttribute("data-tv-scope") === "home") {
        focusElement(saved);
      } else if (restored) {
        focusElement(restored);
      } else if (firstHomeFocus.current) {
        // Primer arranque: el WebView puede dejar enfocado el buscador (el único
        // input de la home). Se fuerza el punto de entrada por defecto.
        firstHomeFocus.current = false;
        focusDefault("home");
      } else if (!activeInScope("home")) {
        focusDefault("home");
      }
      lastHomeFocus.current = null;
      return;
    }
    // Capas lineales: dar un punto de partida al mando al abrirse. Si el foco
    // quedó en una capa anterior (p. ej. un nodo de home detrás del onboarding),
    // se reubica dentro de la capa activa.
    const active = document.activeElement;
    const inScope =
      active instanceof HTMLElement && !!active.closest(`[data-tv-scope="${navScope}"]`);
    if (!inScope) focusFirstFocusable(navScope);
  }, [playerView, navScope]);
  useEffect(() => {
    if (!tauriAvailable()) return;

    const unlisten: Promise<UnlistenFn>[] = [
      listen<PlayerTick>("player://tick", (event) => applyTick(event.payload)),
      listen<MediaTrack[]>("player://tracks", (event) => applyTracks(event.payload)),
      listen<string>("player://error", (event) => setError(event.payload)),
      listen<string>("player://status", (event) => setStatus(event.payload)),
    ];

    return () => {
      void Promise.all(unlisten).then((stops) => stops.forEach((stop) => stop()));
    };
  }, [applyTick, applyTracks, setError, setStatus]);

  return (
    <main
      className={`relative h-screen w-screen overflow-hidden ${
        playerView ? "bg-transparent" : "bg-[#09090f]"
      }`}
    >
      {playerView ? (
        <>
          {/* Capa de toque: un toque muestra/oculta el OSD. */}
          <div
            className="absolute inset-0 z-0"
            onClick={wake}
            onTouchStart={wake}
          />

          <PlayerOSD hidden={idle} onWake={wake} />

          {/* Solo errores: durante la reproducción no se anuncia la fuente. */}
          {!inputOpen && error && (
            <div
              className="pointer-events-none absolute left-1/2 top-0 z-30 w-[min(34rem,calc(100vw-3rem))] -translate-x-1/2 pt-4"
              style={{ paddingTop: "calc(var(--inset-top, 0px) + 1rem)" }}
            >
              <p
                className="truncate rounded-full border border-red-400/20 bg-red-950/90 px-4 py-2 text-center text-xs text-red-100"
                title={error}
              >
                {error}
              </p>
            </div>
          )}
        </>
      ) : (
        <HomeView />
      )}

      <SourceDialog />
      <FilterPicker />
      <DebridCloudPanel />
      <PersonFilmography />
      <SettingsPanel />
      <Onboarding />
      <PairQrModal />
      <Splash ready={settingsLoaded} />

      {/* Anillo de foco del mando (posicionado por focusRing.ts). */}
      <div id="tv-focus-ring" aria-hidden="true" className="tv-focus-ring" />
    </main>
  );
}
