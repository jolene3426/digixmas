export function exportViewport() {
  const viewport = window.visualViewport;
  const width = Math.round(viewport?.width ?? window.innerWidth);
  const height = Math.round(viewport?.height ?? window.innerHeight);
  return width <= 600 && width < height ? { width, height } : { width: 393, height: 852 };
}
