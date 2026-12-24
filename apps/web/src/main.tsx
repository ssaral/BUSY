import "@distro/ui/styles.css";
import "./app.css";
import { createClient } from "@distro/api";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("The page has no root");
const client = createClient((url, init) => fetch(url, { ...init, credentials: "same-origin" }));
createRoot(root).render(
  <StrictMode>
    <App client={client} />
  </StrictMode>,
);
