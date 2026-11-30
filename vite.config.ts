import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));
const api = process.env.WASTEOFF_API ?? 'http://127.0.0.1:8787';

// 화면은 실험 서버(server/index.ts)가 같은 주소에서 API와 함께 제공합니다.
// 개발 중에는 Vite가 /api 요청(실시간 스트림 포함)을 실험 서버로 넘깁니다.
export default defineConfig({
  base: '/',
  plugins: [react()],
  server: { proxy: { '/api': { target: api, changeOrigin: false } } },
  preview: { proxy: { '/api': { target: api, changeOrigin: false } } },
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: { input: { main: page('./index.html'), operator: page('./operator.html') } },
  },
});
