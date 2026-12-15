import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { cachedSuggest, suggestSearch, type SuggestHit } from "../services/tmdb";
import { useCatalogStore } from "../store/catalogStore";
import { useSearchStore } from "../store/searchStore";
import { ClockIcon, CloseIcon, SearchIcon } from "./Icons";
import { PersonAvatar } from "./PersonFilmography";

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/**
 * Buscador de la Home con autocompletado e historial, navegable con el mando.
 *
 * Con el campo enfocado y sin texto salen las búsquedas recientes; al escribir
 * dos letras, sugerencias de películas, series y personas. Todo el desplegable
 * vive en el scope `search` (filas/columnas propias) para que `App.tsx` mueva
 * el foco con el D-pad y devuelva el foco al campo al cerrarlo.
 */
export function SearchSuggest() {
  const query = useCatalogStore((state) => state.query);
  const setQuery = useCatalogStore((state) => state.setQuery);
  const openDetail = useCatalogStore((state) => state.openDetail);
  const openPerson = useCatalogStore((state) => state.openPerson);

  const history = useSearchStore((state) => state.history);
  const pushHistory = useSearchStore((state) => state.pushHistory);
  const clearHistory = useSearchStore((state) => state.clearHistory);
  const setPanelOpen = useSearchStore((state) => state.setPanelOpen);
  const closeRequest = useSearchStore((state) => state.closeRequest);

  const [hits, setHits] = useState<SuggestHit[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const dismissed = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const term = query.trim();
  const showHistory = open && term.length === 0 && history.length > 0;
  const showHits = open && term.length >= 2;
  const visible = showHistory || showHits;

  // Sugerencias con debounce y cancelación de la petición anterior.
  useEffect(() => {
    if (term.length < 2) {
      setHits([]);
      setLoading(false);
      // Sin texto vuelven las recientes; con una sola letra no hay nada que enseñar.
      if (term.length === 0 && history.length > 0 && !dismissed.current) setOpen(true);
      else if (term.length > 0) setOpen(false);
      return;
    }

    const cached = cachedSuggest(term);
    if (cached) {
      setHits(cached);
      setLoading(false);
      if (!dismissed.current) setOpen(true);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      suggestSearch(term, controller.signal)
        .then((found) => {
          if (controller.signal.aborted) return;
          setHits(found);
          setLoading(false);
          if (!dismissed.current) setOpen(true);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted || isAbort(error)) return;
          setHits([]);
          setLoading(false);
        });
    }, 250);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [term, history.length]);

  // El scope `search` existe en App.tsx solo mientras el panel está abierto.
  useEffect(() => {
    setPanelOpen(visible);
  }, [visible, setPanelOpen]);
  useEffect(() => () => setPanelOpen(false), [setPanelOpen]);

  // «Atrás» del mando (App.tsx) pide cerrar: se descarta y el foco vuelve al campo.
  useEffect(() => {
    if (closeRequest === 0) return;
    dismissed.current = true;
    setOpen(false);
    inputRef.current?.focus();
  }, [closeRequest]);

  // Un toque fuera cierra el panel; elegir una sugerencia también.
  useEffect(() => {
    const onPointer = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) {
        dismissed.current = true;
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointer);
    return () => window.removeEventListener("mousedown", onPointer);
  }, []);

  const choose = (hit: SuggestHit) => {
    dismissed.current = true;
    setOpen(false);
    pushHistory(term);
    if (hit.kind === "person") openPerson(hit.id);
    else openDetail(hit.item);
  };

  const chooseRecent = (value: string) => {
    dismissed.current = true;
    setOpen(false);
    pushHistory(value);
    setQuery(value);
  };

  const clear = () => {
    dismissed.current = true;
    setOpen(false);
    setQuery("");
    inputRef.current?.focus();
  };

  // Teclado físico: Enter fija la búsqueda en el historial y muestra resultados.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    pushHistory(query);
    dismissed.current = true;
    setOpen(false);
  };

  return (
    <div ref={boxRef} className="relative">
      <SearchIcon className="pointer-events-none absolute left-3 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 text-white/35" />
      <input
        ref={inputRef}
        id="home-search"
        value={query}
        onChange={(event) => {
          dismissed.current = false;
          setQuery(event.target.value);
        }}
        onFocus={() => {
          if (dismissed.current) return;
          if (term.length >= 2 || history.length > 0) setOpen(true);
        }}
        onKeyDown={onKeyDown}
        placeholder="Buscar películas, series, actores…"
        enterKeyHint="search"
        spellCheck={false}
        autoComplete="off"
        role="combobox"
        aria-expanded={visible}
        aria-controls="search-suggest"
        data-tv-scope="home"
        data-tv-row={2}
        data-tv-col={0}
        className="h-10 w-full rounded-full border border-white/10 bg-white/[0.04] pl-8 pr-8 text-[12px] text-white outline-none transition placeholder:text-white/25 focus:border-indigo-400/50 focus:bg-white/[0.07] focus:ring-2 focus:ring-indigo-500/15"
      />
      {query && (
        <button
          type="button"
          aria-label="Limpiar búsqueda"
          onClick={clear}
          data-tv-scope="home"
          data-tv-row={2}
          data-tv-col={1}
          className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-white/40 transition hover:bg-white/10 hover:text-white"
        >
          <CloseIcon className="h-3 w-3" />
        </button>
      )}

      {visible && (
        <div
          id="search-suggest"
          role="listbox"
          data-tv-scope="search"
          className="no-scrollbar absolute left-0 right-0 top-[calc(100%+8px)] z-50 max-h-[22rem] overflow-y-auto rounded-xl border border-white/10 bg-[#12121b]/95 py-1 shadow-[0_18px_50px_rgba(0,0,0,0.55)] backdrop-blur-xl"
        >
          {showHistory ? (
            <>
              <div className="flex items-center justify-between px-3 pb-1 pt-1.5">
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">
                  <ClockIcon className="h-3 w-3" />
                  Búsquedas recientes
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearHistory();
                    setOpen(false);
                    inputRef.current?.focus();
                  }}
                  data-tv-scope="search"
                  data-tv-row={0}
                  data-tv-col={history.length}
                  className="rounded-full px-2 py-0.5 text-[10.5px] text-white/35 transition hover:bg-white/10 hover:text-white/80"
                >
                  Borrar
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 px-3 pb-2 pt-1">
                {history.map((entry, index) => (
                  <button
                    key={entry}
                    type="button"
                    onClick={() => chooseRecent(entry)}
                    data-tv-scope="search"
                    data-tv-row={0}
                    data-tv-col={index}
                    data-tv-default={index === 0 ? "true" : undefined}
                    className="max-w-[14rem] shrink-0 truncate rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11.5px] text-white/70 transition active:border-indigo-400/40 active:bg-indigo-500/20 active:text-white"
                  >
                    {entry}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              {loading && hits.length === 0 && (
                <p className="px-3 py-2.5 text-[11.5px] text-white/40">Buscando…</p>
              )}
              {!loading && hits.length === 0 && (
                <p className="px-3 py-2.5 text-[11.5px] text-white/40">Sin coincidencias</p>
              )}
              {hits.map((hit, index) => (
                <button
                  key={hit.kind === "person" ? `person-${hit.id}` : hit.item.key}
                  type="button"
                  role="option"
                  onClick={() => choose(hit)}
                  data-tv-scope="search"
                  data-tv-row={index + 1}
                  data-tv-col={0}
                  data-tv-default={index === 0 ? "true" : undefined}
                  className="flex w-full items-center gap-2.5 px-2.5 py-1.5 text-left transition active:bg-white/10"
                >
                  {hit.kind === "person" ? (
                    <PersonAvatar name={hit.name} profile={hit.profile} className="h-9 w-9" />
                  ) : hit.thumb ? (
                    <img src={hit.thumb} alt="" className="h-11 w-8 shrink-0 rounded-md object-cover" />
                  ) : (
                    <span className="grid h-11 w-8 shrink-0 place-items-center rounded-md bg-white/[0.06] text-[9px] text-white/30">
                      {hit.item.title.slice(0, 1)}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-1.5">
                      <span className="truncate text-[12.5px] text-white/90">
                        {hit.kind === "person" ? hit.name : hit.item.title}
                      </span>
                      {hit.kind !== "person" && hit.item.year && (
                        <span className="shrink-0 text-[10.5px] text-white/35">{hit.item.year}</span>
                      )}
                    </span>
                    {hit.kind === "person" && hit.knownFor && (
                      <span className="mt-0.5 block truncate text-[10.5px] text-white/40">{hit.knownFor}</span>
                    )}
                  </span>
                  <span className="shrink-0 rounded-full border border-white/10 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-indigo-200/75">
                    {hit.kind === "person" ? "Persona" : hit.kind === "tv" ? "Serie" : "Película"}
                  </span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
