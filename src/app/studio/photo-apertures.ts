// The four frame openings exported by the V15 review (native 520 × 650 PNGs).
export const photoApertures = [
  [21.53846, 14.15385, 59.03846, 63.23077],
  [22.11538, 14.00000, 57.88462, 63.84615],
  [21.34615, 14.30769, 59.03846, 62.76923],
  [21.92308, 14.15385, 57.50000, 60.15385],
] as const;

export const centeredCrop = { zoom: 1, x: 50, y: 50 };

export function photoCropRect(width: number, height: number, frame: number, crop: typeof centeredCrop) {
  const [, , apertureWidth, apertureHeight] = photoApertures[frame] ?? photoApertures[0];
  const ratio = (520 * apertureWidth) / (650 * apertureHeight);
  const sw = Math.min(width, height * ratio) / crop.zoom;
  const sh = sw / ratio;
  return { sx: (width - sw) * crop.x / 100, sy: (height - sh) * crop.y / 100, sw, sh, ratio };
}
