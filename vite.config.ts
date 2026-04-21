import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    chunkSizeWarningLimit: 500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react-vendor",
              test: /node_modules[\\/](react|react-dom)\//,
              priority: 30,
            },
            {
              name: "editor-vendor",
              test: /node_modules[\\/]@tiptap\//,
              priority: 25,
            },
            {
              name: "supabase-vendor",
              test: /node_modules[\\/]@supabase\//,
              priority: 20,
            },
            {
              name: "icons-vendor",
              test: /node_modules[\\/]lucide-react\//,
              priority: 15,
            },
            {
              name: "vendor",
              test: /node_modules\//,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
