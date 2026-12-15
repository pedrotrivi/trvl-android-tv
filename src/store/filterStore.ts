import { create } from "zustand";

/**
 * Selector de filtros para Android TV.
 *
 * Los `<select>` nativos no abren su diálogo en el WebView de la TV, así que los
 * filtros de Buscar (género, orden) abren un panel propio en vez de depender
 * del picker del sistema. El panel vive en una capa aparte (`data-tv-scope="filter"`)
 * para que el mando navegue dentro de él y no por la rejilla de atrás.
 */

export interface FilterOption {
  value: string;
  label: string;
}

export interface FilterPickerConfig {
  title: string;
  /** Valor seleccionado ahora (id de la opción), para marcarlo. */
  value: string;
  options: FilterOption[];
  onSelect: (value: string) => void;
}

interface FilterState {
  picker: FilterPickerConfig | null;
  openPicker: (config: FilterPickerConfig) => void;
  closePicker: () => void;
}

export const useFilterStore = create<FilterState>((set) => ({
  picker: null,
  openPicker: (picker) => set({ picker }),
  closePicker: () => set({ picker: null }),
}));
