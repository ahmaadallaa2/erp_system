/* Opens and gives back the WebGL2 context of a canvas. No three here: a browser without WebGL2 never downloads it. */
export const openContext = (canvas: HTMLCanvasElement): WebGL2RenderingContext | null => canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "high-performance" });
export const releaseContext = (gl: WebGL2RenderingContext): void => void gl.getExtension("WEBGL_lose_context")?.loseContext();
