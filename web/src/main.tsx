import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { logLevel, logUncaughtErrors, logger } from "./log";
import "./styles.css";

logUncaughtErrors();
logger("app").info("started", { mode: import.meta.env.MODE, log_level: logLevel() });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
