/** Opens the WebGL2 context of the page. No three here: a browser without WebGL2 never downloads it. */
export const openContext = (canvas: HTMLCanvasElement): WebGL2RenderingContext | null => canvas.getContext("webgl2", { alpha: false, antialias: true, stencil: false, powerPreference: "high-performance" });

/** A browser keeps only a few contexts alive, so the one of a page that was left is given back at once. */
export const releaseContext = (gl: WebGL2RenderingContext): void => gl.getExtension("WEBGL_lose_context")?.loseContext();
