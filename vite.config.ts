import { defineConfig } from 'vite'

// /mp is the multiplayer server (server/index.js): proxied so phones on the LAN only need the page's address
const mp = { '/mp': { target: `ws://localhost:${process.env.MP_PORT || 8787}`, ws: true, rewrite: (p: string) => p.replace(/^\/mp/, '') } }

export default defineConfig({
  server: { proxy: mp },
  preview: { proxy: mp },
})
