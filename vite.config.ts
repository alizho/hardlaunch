import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    // Two pages of one app: /holidays gets its own title and link preview,
    // which crawlers read from the HTML before any script runs.
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        holidays: resolve(__dirname, "holidays.html"),
      },
    },
  },
});
