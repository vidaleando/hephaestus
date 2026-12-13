import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  resolve: {
    alias: Object.fromEntries(
      ["html2canvas", "canvg", "dompurify"].map((m) => [m, fileURLToPath(new URL("src/lib/emptyModule.ts", import.meta.url))]),
    ),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.ico", "logo.svg", "apple-touch-icon-180x180.png"],
      manifest: {
        name: "Hephaestus",
        short_name: "Hephaestus",
        description: "A simple gym log for you and your friends.",
        theme_color: "#1f4fd1",
        background_color: "#eef1f5",
        display: "standalone",
        // Keeps the app's identity fixed now that start_url carries a query string
        id: "/",
        // Lets the app tell a home-screen launch from a browser tab (see useBackButton.ts)
        start_url: "/?source=pwa",
        icons: [
          { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          { src: "maskable-icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // The report fonts too, so cycle reports can be made offline
        globPatterns: ["**/*.{js,css,html,ttf}"],
        // File downloads (see vercel.json) must reach the network, not get the app's page
        navigateFallbackDenylist: [/^\/exports\//],
        runtimeCaching: [
          {
            // Last-loaded log, maxes and weigh-ins, so the app shows your data with no signal.
            // Network first: online you always get fresh data. Cleared on sign-out.
            urlPattern: ({ url, request }) =>
              request.method === "GET" && url.hostname.endsWith(".supabase.co") && url.pathname.startsWith("/rest/v1/"),
            handler: "NetworkFirst",
            options: {
              cacheName: "supabase-data",
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts",
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
});
