import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Bank } from "./Bank";
import "./bank.css";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Bank />
    </StrictMode>,
  );
}
