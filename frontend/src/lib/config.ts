/** Where signed-out users are sent. */
export const LOGIN_URL = "/login";

/** Backend API root. Override with VITE_API_BASE (see .env.example). */
export const API_BASE: string = import.meta.env.VITE_API_BASE ?? "http://localhost:9000/api";
