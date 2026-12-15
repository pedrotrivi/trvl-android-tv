import { useFilterStore } from "../store/filterStore";
import { CloseIcon } from "./Icons";

/**
 * Panel de selección de filtros (género, orden…). Se abre desde los botones de
 * la barra de filtros y navega con el mando dentro de `data-tv-scope="filter"`.
 */
export function FilterPicker() {
  const picker = useFilterStore((state) => state.picker);
  const closePicker = useFilterStore((state) => state.closePicker);

  if (!picker) return null;

  // El foco inicial cae en la opción seleccionada (o la primera si no coincide).
  const activeIndex = picker.options.findIndex((option) => option.value === picker.value);
  const defaultIndex = activeIndex >= 0 ? activeIndex : 0;

  return (
    <div
      data-tv-scope="filter"
      className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-black/75 px-6"
    >
      <button
        type="button"
        aria-label="Cerrar"
        tabIndex={-1}
        onClick={closePicker}
        className="absolute inset-0 -z-10"
      />
      <div className="w-full max-w-3xl overflow-hidden rounded-2xl border border-white/10 bg-[#0d0d16] shadow-[0_24px_80px_rgba(0,0,0,0.7)]">
        <div className="flex items-center justify-between border-b border-white/5 px-5 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">
            {picker.title}
          </p>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={closePicker}
            className="grid h-7 w-7 place-items-center rounded-lg text-white/45 transition active:bg-white/10 active:text-white"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="no-scrollbar max-h-[60vh] overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap gap-2">
            {picker.options.map((option, index) => {
              const active = option.value === picker.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  data-tv-default={index === defaultIndex ? "true" : undefined}
                  onClick={() => {
                    picker.onSelect(option.value);
                    closePicker();
                  }}
                  className={`h-9 rounded-full border px-4 text-[12.5px] font-medium transition ${
                    active
                      ? "border-indigo-400/50 bg-indigo-500/25 text-indigo-100"
                      : "border-white/10 bg-white/[0.04] text-white/70 hover:border-white/20 hover:text-white"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
