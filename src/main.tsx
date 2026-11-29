import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { IslandApp } from "./island/island-app";
import "./island/island.css";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <IslandApp />
    </StrictMode>,
  );
}
