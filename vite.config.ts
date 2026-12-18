import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { dialkit } from "dialkit/vite";

export default defineConfig({
  // dialkit(): lets the DialKit panel's Save write tuned values back to source.
  // It only runs in development.
  plugins: [react(), dialkit()],
});
