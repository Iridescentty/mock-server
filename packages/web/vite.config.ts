import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const admin = "http://127.0.0.1:" + (process.env.ADMIN_PORT ?? "3000");

export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/admin-api": admin } },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 900 },
});
