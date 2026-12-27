import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The React app lives at the frontend root. The older static pages in pages/ (dashboard_v2, _template) are not used by it.
export default defineConfig({
  plugins: [react()],
  // The backend accepts http://localhost:5173 by default (settings.py, .env.example, the shared server).
  // strictPort: on another port the browser would block every API call (CORS), so stop with a clear message instead.
  server: { port: 5173, strictPort: true },
  test: { environment: "jsdom", setupFiles: "tests/setup.ts" },
});
