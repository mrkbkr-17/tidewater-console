// Where the console's web app starts: the look and the direction are set before anything is drawn, then the app.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { applyDirection } from "./lib/direction";
import { fullTextOnHover, fullTextOnTouch } from "./lib/full-text";
import { safeTableCopy } from "./lib/table-copy";
import { startTheme } from "./lib/theme";
import "./styles/index.css";

startTheme();
applyDirection();
fullTextOnHover();
fullTextOnTouch();
safeTableCopy();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
