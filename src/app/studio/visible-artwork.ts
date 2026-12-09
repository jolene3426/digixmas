/** Fit a visible PNG hull measured in units of its square rendering box. */
export function fitVisibleArtwork(points: readonly number[][], tilt: number, targetHeight: number, maxWidth: number) {
  const radians = tilt * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const xs = points.map(([x, y]) => x * cos - y * sin);
  const ys = points.map(([x, y]) => x * sin + y * cos);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const scale = Math.min(targetHeight / (bottom - top), maxWidth / (right - left));
  const x = -(right + left) * scale * 50;
  const y = -(bottom + top) * scale * 50;
  return `translate(${x}%, ${y}%) rotate(${tilt}deg) scale(${scale})`;
}
