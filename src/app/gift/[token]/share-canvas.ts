import { toCanvas } from "html-to-image";

function layoutOffset(element: HTMLElement) {
  let x = 0, y = 0;
  for (let node: HTMLElement | null = element; node; node = node.offsetParent as HTMLElement | null) {
    x += node.offsetLeft;
    y += node.offsetTop;
  }
  return { x, y };
}

export async function toShareCanvas(source: HTMLElement, options: Parameters<typeof toCanvas>[1]) {
  const webkit = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent);
  if (!webkit) return toCanvas(source, options);

  const origin = layoutOffset(source);
  const images = [...source.querySelectorAll("img")].map(image => {
    const offset = layoutOffset(image), style = getComputedStyle(image);
    let opacity = 1;
    for (let node: HTMLElement | null = image; node; node = node.parentElement) {
      opacity *= Number(getComputedStyle(node).opacity);
      if (node === source) break;
    }
    return { url: image.currentSrc || image.src, x: offset.x - origin.x, y: offset.y - origin.y,
      width: parseFloat(style.width), height: parseFloat(style.height), fit: style.objectFit, opacity };
  });
  // WebKit can omit embedded <img>s from an SVG even after repeated decodes.
  // Capture text/layout once, then paint decoded bitmaps directly underneath.
  const canvas = await toCanvas(source, { ...options, filter: node => !(node instanceof HTMLImageElement) && (options?.filter?.(node) ?? true) });
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Share canvas unavailable");
  ctx.scale(canvas.width / source.offsetWidth, canvas.height / source.offsetHeight);
  ctx.globalCompositeOperation = "destination-over";
  for (const box of images.reverse()) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = box.url;
    await image.decode();
    const scale = box.fit === "cover" ? Math.max(box.width / image.naturalWidth, box.height / image.naturalHeight)
      : Math.min(box.width / image.naturalWidth, box.height / image.naturalHeight);
    const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
    ctx.save();
    ctx.beginPath(); ctx.rect(box.x, box.y, box.width, box.height); ctx.clip();
    ctx.globalAlpha = box.opacity;
    ctx.drawImage(image, box.x + (box.width - width) / 2, box.y + (box.height - height) / 2, width, height);
    ctx.restore();
  }
  return canvas;
}
