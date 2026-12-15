import type { CatalogItem } from "../services/tmdb";
import { MediaCard } from "./MediaCard";

interface MediaRowProps {
  title: string;
  subtitle?: string;
  items: CatalogItem[];
  /** Progreso por clave de item, para la fila de “continuar viendo”. */
  progressOf?: (item: CatalogItem) => number | undefined;
  onOpen?: (item: CatalogItem) => void;
  /** Android TV: fila de este carrusel en la navegación vertical. */
  tvRow?: number;
}

export function MediaRow({ title, subtitle, items, progressOf, onOpen, tvRow }: MediaRowProps) {
  if (items.length === 0) return null;

  return (
    <section className="media-row space-y-2.5">
      <div className="px-4">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-white">
          <span className="h-3.5 w-[3px] rounded-full bg-gradient-to-b from-indigo-400 to-purple-500" />
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 truncate pl-[11px] text-[11.5px] text-white/35">{subtitle}</p>}
      </div>

      <div className="no-scrollbar flex gap-3 overflow-x-auto px-4 pb-3 pt-1">
        {items.map((item, index) => (
          <MediaCard
            key={item.key}
            item={item}
            progress={progressOf?.(item)}
            onOpen={onOpen ? () => onOpen(item) : undefined}
            tvRow={tvRow}
            tvCol={index}
            className="w-[104px] shrink-0"
          />
        ))}
      </div>
    </section>
  );
}
