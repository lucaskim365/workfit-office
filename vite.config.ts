import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

/**
 * 파일 서명 API 개발 우회로 — 파일 서버(서명 API)는 허용한 주소(운영 주소·localhost:3000)에서 온 요청만 받는다.
 * 개발 서버는 3050 이라 브라우저가 막히므로, 개발 중에는 이 경로로 보내고 개발 서버가 대신 전달한다.
 * src/shared/lib/storage.ts 의 DEV_SIGN_PROXY 와 같은 값. 운영 빌드에는 쓰이지 않는다.
 */
const DEV_SIGN_PROXY = '/__file-sign';
/** 서명 API 가 받아 주는 개발 주소 — 대신 전달할 때 이 주소에서 온 것으로 보낸다 */
const SIGN_ALLOWED_DEV_ORIGIN = 'http://localhost:3000';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const signUrl = env.VITE_STORAGE_SIGN_URL;
  const sign = signUrl && /^https?:\/\//.test(signUrl) ? new URL(signUrl) : null;

  return {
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
      proxy: sign
        ? {
            [DEV_SIGN_PROXY]: {
              target: sign.origin,
              changeOrigin: true,
              rewrite: () => `${sign.pathname}${sign.search}`,
              headers: { Origin: SIGN_ALLOWED_DEV_ORIGIN },
            },
          }
        : undefined,
    },
  };
});
