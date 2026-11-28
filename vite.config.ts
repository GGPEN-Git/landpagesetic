import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// A API (server/) corre em :3001; em dev/preview o Vite reencaminha /api.
const proxy = { "/api": { target: "http://127.0.0.1:3001", changeOrigin: false } };

export default defineConfig({
    plugins: [react()],
    server: { proxy },
    preview: { proxy },
    build: { chunkSizeWarningLimit: 2000 },
});
