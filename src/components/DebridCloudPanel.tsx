import { useEffect, useMemo, useState } from "react";
import { playStream } from "../store/catalogStore";
import { useDebridCloudStore } from "../store/debridCloudStore";
import type { CatalogItem } from "../services/tmdb";
import type { CatalogSource } from "../data/catalogSources";
import {
  formatBytes,
  formatSpeed,
  providerLabel,
  resolveDebridCloudItem,
  type DebridCloudFile,
  type DebridDownloadItem,
} from "../services/debridCloud";
import {
  AlertIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloudDownloadIcon,
  PlayIcon,
  RefreshIcon,
  TrashIcon,
} from "./Icons";

const REFRESH_MS = 5000;

type Filter = "all" | "TorBox" | "AllDebrid";

/** Reproduce un archivo de la nube (o el principal) como fuente del reproductor. */
async function playCloudFile(item: DebridDownloadItem, file?: DebridCloudFile): Promise<void> {
  const url = await resolveDebridCloudItem(item.provider, item.kind, item.id, file?.id);
  const name = file?.name || item.name;
  const key = `cloud:${item.provider}:${item.id}:${file?.id ?? "main"}`;
  const catalogItem: CatalogItem = {
    key,
    tmdbId: 0,
    kind: "movie",
    title: name,
    overview: "",
    poster: null,
    backdrop: null,
    year: "",
    rating: 0,
  };
  const source: CatalogSource = {
    id: key,
    label: providerLabel(item),
    quality: "1080p",
    hdr: "SDR",
    audio: "Multi",
    size: formatBytes(item.sizeBytes),
    uri: url,
  };
  useDebridCloudStore.getState().setOpen(false);
  await playStream(catalogItem, source);
}

/**
 * Nube y descargas Debrid en la tele: descargas en curso, listas para
 * reproducir y packs con selector de episodio. Navegación espacial (`cloud`),
 * de modo que el mando recorre filtros, acciones y archivos en el orden visual.
 */
export function DebridCloudPanel() {
  const open = useDebridCloudStore((state) => state.open);
  const setOpen = useDebridCloudStore((state) => state.setOpen);
  const items = useDebridCloudStore((state) => state.items);
  const loading = useDebridCloudStore((state) => state.loading);
  const error = useDebridCloudStore((state) => state.error);
  const busyId = useDebridCloudStore((state) => state.busyId);
  const refresh = useDebridCloudStore((state) => state.refresh);
  const remove = useDebridCloudStore((state) => state.remove);

  const [filter, setFilter] = useState<Filter>("all");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const hasActive = useMemo(() => items.some((item) => item.status === "downloading"), [items]);
  const hasTorBox = useMemo(() => items.some((item) => item.provider === "TorBox"), [items]);
  const hasAllDebrid = useMemo(() => items.some((item) => item.provider === "AllDebrid"), [items]);

  // Carga inicial y refresco automático: solo con el panel abierto y descargas en curso.
  useEffect(() => {
    if (!open) return;
    void refresh();
    if (!hasActive) return;
    const timer = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [open, hasActive, refresh]);

  if (!open) return null;

  const visible = filter === "all" ? items : items.filter((item) => item.provider === filter);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const onPlay = async (item: DebridDownloadItem) => {
    setActionError(null);
    if (item.files.length === 1) {
      setPlayingId(item.id);
      try {
        await playCloudFile(item, item.files[0]);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err));
      } finally {
        setPlayingId(null);
      }
      return;
    }
    toggleExpand(`${item.provider}:${item.id}`);
  };

  const onPlayFile = async (item: DebridDownloadItem, file: DebridCloudFile) => {
    setActionError(null);
    setPlayingId(`${item.id}:${file.id}`);
    try {
      await playCloudFile(item, file);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setPlayingId(null);
    }
  };

  const onDelete = async (item: DebridDownloadItem) => {
    setActionError(null);
    await remove(item);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-[#09090f] text-white"
      data-tv-scope="cloud"
    >
      {/* Cabecera */}
      <header className="safe-top flex shrink-0 items-center gap-3 border-b border-white/5 bg-[#09090f]/95 px-6 py-4 backdrop-blur-xl">
        <div className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-indigo-200">
          <CloudDownloadIcon className="h-5 w-5" />
        </div>
        <div className="leading-tight">
          <p className="text-[16px] font-semibold tracking-tight text-white">Nube y descargas</p>
          <p className="text-[10px] uppercase tracking-[0.18em] text-white/30">
            {items.length} elemento{items.length === 1 ? "" : "s"} · Debrid
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          data-tv-default="true"
          className="ml-auto flex h-10 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-4 text-[12px] font-medium text-white/75 transition active:border-indigo-400/40 active:bg-indigo-500/20 active:text-white disabled:opacity-50"
        >
          <RefreshIcon className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Actualizar
        </button>

        <button
          type="button"
          onClick={() => setOpen(false)}
          className="flex h-10 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-4 text-[12px] font-medium text-white/75 transition active:border-indigo-400/40 active:bg-indigo-500/20 active:text-white"
        >
          Volver
          <span className="rounded border border-white/10 px-1 font-mono text-[9px] text-white/35">Atrás</span>
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col">
        {/* Filtros de proveedor */}
        {(hasTorBox || hasAllDebrid) && (
          <div className="flex shrink-0 items-center gap-1.5 border-b border-white/5 px-6 py-3">
            {(["all", "TorBox", "AllDebrid"] as Filter[]).map((option) => {
              if (option === "TorBox" && !hasTorBox) return null;
              if (option === "AllDebrid" && !hasAllDebrid) return null;
              const active = filter === option;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => setFilter(option)}
                  className={`h-9 rounded-full px-4 text-[12px] font-medium transition ${
                    active
                      ? "bg-gradient-to-r from-indigo-500/90 to-purple-600/90 text-white shadow-[0_4px_14px_rgba(99,102,241,0.4)]"
                      : "text-white/50 active:bg-white/10 active:text-white/85"
                  }`}
                >
                  {option === "all" ? "Todos" : option}
                </button>
              );
            })}
          </div>
        )}

        {/* Mensajes de estado */}
        {(error || actionError) && (
          <div className="flex shrink-0 items-center gap-2 border-b border-red-400/10 bg-red-950/40 px-6 py-2.5 text-[12px] text-red-100">
            <AlertIcon className="h-4 w-4 shrink-0 text-red-300" />
            <span className="truncate">{actionError ?? error}</span>
          </div>
        )}

        {/* Lista */}
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {loading && items.length === 0 ? (
            <p className="pt-10 text-center text-[12.5px] text-white/35">Consultando la nube…</p>
          ) : visible.length === 0 ? (
            <div className="flex flex-col items-center gap-3 pt-16 text-center">
              <CloudDownloadIcon className="h-12 w-12 text-white/15" />
              <p className="text-[14px] text-white/50">
                {items.length === 0 ? "No hay descargas en la nube todavía." : "Nada aquí con este filtro."}
              </p>
              <p className="max-w-md text-[12px] leading-relaxed text-white/30">
                Lo que envíes a TorBox o AllDebrid desde «Reproducir enlace / Magnet» o el buscador de
                fuentes aparecerá aquí con su progreso.
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {visible.map((item) => {
                const key = `${item.provider}:${item.id}`;
                const isExpanded = expanded.has(key);
                const busy = busyId === item.id;
                const playing = playingId === item.id;
                const ready = item.status === "ready";
                const downloadable = ready && item.files.length > 0;
                return (
                  <li key={key} className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
                    <div className="flex items-center gap-3">
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                          item.provider === "TorBox"
                            ? "bg-emerald-500/15 text-emerald-200 ring-1 ring-emerald-400/20"
                            : "bg-sky-500/15 text-sky-200 ring-1 ring-sky-400/20"
                        }`}
                      >
                        {providerLabel(item)}
                      </span>

                      <p className="min-w-0 flex-1 truncate text-[14px] font-medium text-white/90" title={item.name}>
                        {item.name || "Sin nombre"}
                      </p>

                      {downloadable && item.files.length === 1 && (
                        <button
                          type="button"
                          onClick={() => void onPlay(item)}
                          disabled={playing}
                          className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-indigo-500/90 to-purple-600/90 px-4 text-[12px] font-semibold text-white shadow-[0_4px_14px_rgba(99,102,241,0.4)] transition active:brightness-110 disabled:opacity-60"
                        >
                          <PlayIcon className="h-3.5 w-3.5" />
                          {playing ? "Abriendo…" : "Reproducir"}
                        </button>
                      )}
                      {downloadable && item.files.length > 1 && (
                        <button
                          type="button"
                          onClick={() => toggleExpand(key)}
                          className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-indigo-500/90 to-purple-600/90 px-4 text-[12px] font-semibold text-white shadow-[0_4px_14px_rgba(99,102,241,0.4)] transition active:brightness-110"
                        >
                          <PlayIcon className="h-3.5 w-3.5" />
                          Reproducir
                          {isExpanded ? (
                            <ChevronDownIcon className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRightIcon className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void onDelete(item)}
                        disabled={busy}
                        aria-label="Eliminar"
                        title="Eliminar de la nube"
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-white/45 transition active:border-red-400/40 active:bg-red-500/20 active:text-red-200 disabled:opacity-50"
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Progreso / estado */}
                    <div className="mt-3 flex items-center gap-3">
                      {ready ? (
                        <span className="flex items-center gap-1.5 text-[12px] text-emerald-200/80">
                          <CheckIcon className="h-3.5 w-3.5" />
                          Listo · {formatBytes(item.sizeBytes)}
                        </span>
                      ) : (
                        <>
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                              className={`h-full rounded-full transition-all ${
                                item.status === "error"
                                  ? "bg-red-500/70"
                                  : "bg-gradient-to-r from-indigo-500 to-purple-500"
                              }`}
                              style={{ width: `${Math.max(0, Math.min(100, item.progress))}%` }}
                            />
                          </div>
                          <span className="shrink-0 tabular-nums text-[12px] text-white/55">
                            {item.status === "error" ? item.statusLabel : `${item.progress.toFixed(0)}%`}
                          </span>
                          {item.speedBytesSec > 0 && (
                            <span className="shrink-0 tabular-nums text-[12px] text-indigo-200/70">
                              {formatSpeed(item.speedBytesSec)}
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    {/* Selector de episodios (pack) */}
                    {isExpanded && downloadable && item.files.length > 1 && (
                      <ul className="mt-3 flex flex-col gap-1 border-t border-white/5 pt-3">
                        {item.files.map((file) => (
                          <li key={file.id}>
                            <button
                              type="button"
                              onClick={() => void onPlayFile(item, file)}
                              disabled={playingId === `${item.id}:${file.id}`}
                              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition active:bg-white/[0.06] disabled:opacity-60"
                            >
                              <PlayIcon className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
                              <span className="min-w-0 flex-1 truncate text-[12.5px] text-white/80" title={file.name}>
                                {file.name}
                              </span>
                              <span className="shrink-0 text-[11px] text-white/30">{formatBytes(file.size)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
