(() => {
  window.__trace = [];
  const log = (msg) => window.__trace.push(`${Math.round(performance.now())} ${msg}`);
  const desc = (el) =>
    el ? `${el.tagName}${el.getAttribute && el.getAttribute("placeholder") ? "[search]" : ""}${el.getAttribute && el.getAttribute("tabindex") !== null ? `(tabindex=${el.getAttribute("tabindex")})` : ""} ${el.className ? String(el.className).slice(0, 50) : ""}` : "null";
  document.addEventListener("focusin", (e) => log(`focusin ${desc(e.target)}`), true);
  document.addEventListener("focusout", (e) => log(`focusout ${desc(e.target)} -> ${desc(e.relatedTarget)}`), true);
  window.addEventListener("keydown", (e) => log(`keydown ${e.key} active=${desc(document.activeElement)}`), true);
  window.addEventListener("resize", () => log(`resize ${innerWidth}x${innerHeight}`));
  const ime = window.TvIme;
  window.TvIme = {
    show: () => { log("TvIme.show"); ime.show(); },
    hide: () => { log(`TvIme.hide ${new Error().stack.split("\n").slice(2, 4).join(" | ")}`); ime.hide(); },
  };
  const origBlur = HTMLElement.prototype.blur;
  HTMLElement.prototype.blur = function () { log(`blur() ${desc(this)} ${new Error().stack.split("\n").slice(2, 4).join(" | ")}`); return origBlur.call(this); };
  return "trace on";
})()
