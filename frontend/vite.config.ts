import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The React app lives at the frontend root. The older static pages in pages/ (dashboard_v2, _template) are not used by it.
export default defineConfig({
  plugins: [react()],
  server: { port: 5180 }, // 5173 is often taken by other Vite apps on the same machine
});
