/**
 * Opens and releases the WebGL2 context of a canvas. No three here: a browser without WebGL2 never downloads it.
 * A browser keeps only a few contexts alive and drops the oldest, so the one of a page that was left is given back at once.
 */
export function openContext(canvas: HTMLCanvasElement): WebGL2RenderingContext | null {
  return canvas.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "high-performance" });
}

export function releaseContext(gl: WebGL2RenderingContext): void {
  gl.getExtension("WEBGL_lose_context")?.loseContext();
}
