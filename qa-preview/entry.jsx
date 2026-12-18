import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import App from "../src/App.jsx";
import "../src/index.css";
import "../src/ui-overrides.css";
import "../src/premium-pro-chat-fix.css";
import "../src/responsive-platform.css";
import "../src/responsive-platform-edge.css";
import "../src/chat-keyboard-viewport.css";
import "../src/chat-viewport-final.css";
import "../src/wavo-ui-refresh.css";
import "../src/chat-polish.css";
import "../src/ui-layout-final.css";
import "../src/ui-mobile-cleanup.css";
import "../src/ui-bottom-nav-fix.css";
import "../src/colour-polish.css";
import "../src/home-fit-polish.css";
import "../src/mobile-layout-reset.css";
import "../src/desktop-chat-rail.css";
import "../src/chat-experience.css";
// UI guard for common mutation controls. The mock client and network CSP are the actual isolation boundary.
const deny = event => { event.preventDefault(); event.stopImmediatePropagation(); };
document.addEventListener("submit", event => {
  if (!event.target.closest(".add-friend-card")) deny(event);
}, true);
document.addEventListener("click", event => {
  const target = event.target.closest("button, a, input, textarea, select");
  if (!target) return;
  if (target.closest(".profile-settings-menu") && !target.closest("summary")) { deny(event); return; }
  if (target.matches(".composer-send,.wavo-file-send,.logout-button,.toggle-row") ||
      target.closest(".composer-plus-grid") ||
      (target.tagName === "A" && target.hasAttribute("href"))) deny(event);
}, true);
document.addEventListener("keydown", event => {
  if (event.target.closest(".profile-settings-menu input,.profile-settings-menu textarea,.profile-settings-menu select") ||
      (event.key === "Enter" && !event.shiftKey && event.target.closest(".restored-composer-wrap"))) deny(event);
}, true);
document.addEventListener("beforeinput", event => {if(event.target.closest(".profile-settings-menu"))deny(event);},true);
document.addEventListener("drop", event => deny(event), true);
createRoot(document.getElementById("root")).render(<MemoryRouter><App /></MemoryRouter>);
