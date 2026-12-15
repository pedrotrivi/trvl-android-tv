import type { CatalogSource } from "../data/catalogSources";
import type { SourceCandidate } from "../services/discover";

export type AutoplayHit =
  | { kind: "catalog"; source: CatalogSource }
  | { kind: "remote"; candidate: SourceCandidate };

function isHd(quality: string): boolean {
  const text = quality.toLowerCase();
  return text.includes("2160") || text.includes("1080") || text.includes("4k");
}

function qualityRank(quality: string): number {
  const text = quality.toLowerCase();
  if (text.includes("2160") || text.includes("4k")) return 2;
  if (text.includes("1080")) return 1;
  return 0;
}

function isCastellano(audio: string): boolean {
  return audio.toLowerCase().includes("castellano");
}

function isCloud(candidate: SourceCandidate): boolean {
  return (candidate.origin ?? "").toLowerCase().includes("cloud");
}

/**
 * Mejor fuente para reproducción rápida.
 *
 * Orden: catálogo propio, luego nube personal, luego debrid. Dentro de cada
 * grupo solo entra audio ES ya en caché, en 1080p o 2160p.
 */
export function pickAutoplay(input: {
  catalog: CatalogSource[];
  candidates: SourceCandidate[];
  season?: number;
  episode?: number;
}): AutoplayHit | null {
  const catalog = input.catalog.filter((source) => {
    if (source.uri.startsWith("demo:")) return false;
    if (!isCastellano(source.audio) || !isHd(source.quality)) return false;
    if (input.season && input.episode) {
      return source.season === input.season && source.episode === input.episode;
    }
    return true;
  });
  catalog.sort((a, b) => qualityRank(b.quality) - qualityRank(a.quality));
  if (catalog[0]) return { kind: "catalog", source: catalog[0] };

  const match = (cloud: boolean) =>
    input.candidates.find(
      (candidate) =>
        candidate.audio === "ES" &&
        candidate.cached &&
        isHd(candidate.quality) &&
        isCloud(candidate) === cloud,
    );
  const fromCloud = match(true);
  if (fromCloud) return { kind: "remote", candidate: fromCloud };
  const fromDebrid = match(false);
  if (fromDebrid) return { kind: "remote", candidate: fromDebrid };
  return null;
}
