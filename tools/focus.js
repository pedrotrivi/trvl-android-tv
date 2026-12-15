(() => {
  const a = document.activeElement;
  return JSON.stringify({
    tag: a && a.tagName,
    ph: a && a.getAttribute("placeholder"),
    label: a && (a.getAttribute("aria-label") || (a.textContent || "").trim().slice(0, 30)),
    row: a && a.getAttribute("data-tv-row"),
    col: a && a.getAttribute("data-tv-col"),
    ime: typeof window.TvIme,
    h: window.innerHeight,
  });
})()
