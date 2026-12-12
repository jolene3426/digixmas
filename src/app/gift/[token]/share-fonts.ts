// Embed only fonts actually used by the gift, rather than scanning every
// page stylesheet and downloading unrelated display fonts during a click.
const cache = new Map<string, Promise<string>>();
export function shareFontCss(source: HTMLElement): Promise<string> {
  const families = new Set<string>();
  for (const node of [source, ...source.querySelectorAll("*")]) {
    for (const name of getComputedStyle(node).fontFamily.split(",")) families.add(name.trim().replace(/^["']|["']$/g, ""));
  }
  const tasks = [...families].map(name => {
    const file = /Huninn/.test(name) ? "Huninn.woff2" : /Marker/.test(name) ? "LXGWMarkerGothic.woff2"
      : /Manrope/.test(name) ? "Manrope.woff2" : /Comic/.test(name) ? "Comic_CAT.otf" : null;
    if (!file) return Promise.resolve("");
    let pending = cache.get(name);
    if (!pending) {
      pending = fetch("/fonts/" + file, { signal: AbortSignal.timeout(10000) }).then(response => {
        if (!response.ok) throw new Error("font unavailable");
        return response.blob();
      }).then(blob => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(`@font-face{font-family:"${name}";src:url("${reader.result}")}`);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      })).catch(error => { cache.delete(name); throw error; });
      cache.set(name, pending);
    }
    return pending;
  });
  return Promise.all(tasks).then(css => css.join("\n"));
}
