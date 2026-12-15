import { create } from "zustand";

/**
 * Estado del desplegable de búsqueda. `panelOpen` lo consume `App.tsx` para
 * activar el scope de navegación `search`: mientras está abierto, las flechas
 * del mando recorren sugerencias e historial en vez de la Home.
 */

const STORAGE_KEY = "tv.searchHistory.v1";
const MAX = 6;

function readHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .slice(0, MAX);
  } catch {
    return [];
  }
}

function writeHistory(history: string[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  } catch {
    /* almacenamiento lleno o privado: el historial queda solo en memoria */
  }
}

interface SearchState {
  panelOpen: boolean;
  /** Sube cada vez que «atrás» pide cerrar el desplegable. */
  closeRequest: number;
  /** Búsquedas recientes, la más nueva primero. */
  history: string[];
  setPanelOpen: (open: boolean) => void;
  requestClose: () => void;
  pushHistory: (term: string) => void;
  removeHistory: (term: string) => void;
  clearHistory: () => void;
}

export const useSearchStore = create<SearchState>((set, get) => ({
  panelOpen: false,
  closeRequest: 0,
  history: readHistory(),
  setPanelOpen: (panelOpen) => {
    if (get().panelOpen !== panelOpen) set({ panelOpen });
  },
  requestClose: () => set({ closeRequest: get().closeRequest + 1 }),
  pushHistory: (term) => {
    const clean = term.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    const next = [clean, ...get().history.filter((entry) => entry.toLowerCase() !== key)].slice(0, MAX);
    writeHistory(next);
    set({ history: next });
  },
  removeHistory: (term) => {
    const key = term.trim().toLowerCase();
    const next = get().history.filter((entry) => entry.toLowerCase() !== key);
    writeHistory(next);
    set({ history: next });
  },
  clearHistory: () => {
    writeHistory([]);
    set({ history: [] });
  },
}));
