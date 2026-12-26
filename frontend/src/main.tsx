import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../shared/css/fonts.css";
import "../shared/css/tokens.css";
import "../shared/css/base.css";
import "./styles/dashboard.css";
import "./styles/arrival.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
