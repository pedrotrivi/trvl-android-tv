import { useEffect } from "react";
import { BrandLogo, BrandWordmark } from "./Brand";
import { SearchSuggest } from "./SearchSuggest";
import { useCatalogStore, type HomeTab } from "../store/catalogStore";
import { openSettings } from "../store/settingsStore";
import { usePlayerStore } from "../store/playerStore";
import { useDebridCloudStore } from "../store/debridCloudStore";
import { activeCount } from "../services/debridCloud";
import { CloudDownloadIcon, LinkIcon, SettingsIcon } from "./Icons";

const TABS: Array<{ id: HomeTab; label: string }> = [
  { id: "home", label: "Inicio" },
  { id: "movies", label: "Películas" },
  { id: "series", label: "Series" },
  { id: "collections", label: "Colecciones" },
  { id: "watchlist", label: "Mi Lista" },
];

/** Cada cuánto se refresca la insignia de descargas con la Home abierta. */
const BADGE_MS = 60000;

export function HomeNavbar() {
  const tab = useCatalogStore((state) => state.tab);
  const setTab = useCatalogStore((state) => state.setTab);
  const setInputOpen = usePlayerStore((state) => state.setInputOpen);
  const cloudItems = useDebridCloudStore((state) => state.items);
  const cloudOpen = useDebridCloudStore((state) => state.open);
  const setCloudOpen = useDebridCloudStore((state) => state.setOpen);
  const active = activeCount(cloudItems);

  // Insignia de descargas activas sin abrir el panel. Si no hay proveedor
  // conectado, Rust responde vacío (sin avisos) y no cuesta nada.
  useEffect(() => {
    const refresh = () => {
      if (!cloudOpen) void useDebridCloudStore.getState().refresh();
    };
    refresh();
    const timer = window.setInterval(refresh, BADGE_MS);
    return () => window.clearInterval(timer);
  }, [cloudOpen]);

  return (
    <header className="safe-top sticky top-0 z-40 shrink-0 border-b border-white/5 bg-[#09090f]">
      {/* Marca + acciones */}
      <div className="flex items-center gap-2.5 px-4 pt-2.5">
        <BrandLogo />
        <BrandWordmark />

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setInputOpen(true)}
            aria-label="Reproducir enlace o magnet"
            data-tv-scope="home"
            data-tv-row={0}
            data-tv-col={0}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.05] text-white/70 transition hover:border-indigo-400/40 hover:bg-indigo-500/15 hover:text-white"
          >
            <LinkIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => openSettings()}
            aria-label="Ajustes"
            data-tv-scope="home"
            data-tv-row={0}
            data-tv-col={1}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.05] text-white/60 transition hover:border-indigo-400/40 hover:bg-indigo-500/15 hover:text-white"
          >
            <SettingsIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setCloudOpen(true)}
            aria-label={
              active > 0 ? `Nube y descargas (${active} en curso)` : "Nube y descargas"
            }
            data-tv-scope="home"
            data-tv-row={0}
            data-tv-col={2}
            className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.05] text-white/65 transition hover:border-indigo-400/40 hover:bg-indigo-500/15 hover:text-white"
          >
            <CloudDownloadIcon className="h-4 w-4" />
            {active > 0 && (
              <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-gradient-to-r from-indigo-500 to-purple-600 px-1 text-[9px] font-bold tabular-nums text-white shadow-[0_2px_8px_rgba(99,102,241,0.6)]">
                {active > 9 ? "9+" : active}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Filtros (desplazables) */}
      <nav className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto px-4 py-2">
        {TABS.map((item, index) => {
          const isActive = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-pressed={isActive}
              data-tv-scope="home"
              data-tv-row={1}
              data-tv-col={index}
              data-tv-default={index === 0 ? "true" : undefined}
              className={`flex h-10 shrink-0 items-center rounded-full px-3 text-[12px] font-medium transition ${
                isActive
                  ? "bg-gradient-to-r from-indigo-500/90 to-purple-600/90 text-white shadow-[0_4px_14px_rgba(99,102,241,0.4)]"
                  : "text-white/50 hover:bg-white/5 hover:text-white/85"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Búsqueda con autocompletado e historial */}
      <div className="px-4 pb-2.5">
        <SearchSuggest />
      </div>
    </header>
  );
}
