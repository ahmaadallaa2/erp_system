import React from "react";
import ReactDOM from "react-dom/client";
import { Toaster } from "react-hot-toast";
import App from "./App";
import "./lib/i18n";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
    <Toaster
      position="bottom-center"
      toastOptions={{
        duration: 2800,
        style: {
          background: "#0B132B",
          color: "#FFFFFF",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          borderRadius: "10px",
          padding: "11px 16px",
          fontSize: "13.5px",
          fontFamily: "var(--font-arabic)",
        },
        success: {
          iconTheme: {
            primary: "#10B981",
            secondary: "#0B132B",
          },
        },
        error: {
          iconTheme: {
            primary: "#EF4444",
            secondary: "#0B132B",
          },
        },
      }}
    />
  </React.StrictMode>
);
