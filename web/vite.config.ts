import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { port: Number(process.env.NEXUS_WEB_PORT ?? 5180), strictPort: true, host: "127.0.0.1", proxy: { "/api": process.env.NEXUS_API ?? "http://127.0.0.1:8800" } },
});
