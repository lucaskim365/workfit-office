import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    // 3000 은 꽃샘(gmes-kkotsaem) 개발 서버가 쓴다 — 인트라넷은 3050, 자리가 없으면 다른 포트로 가지 말고 멈춘다
    port: 3050,
    strictPort: true,
  },
});
