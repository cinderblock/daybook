import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [reactRouter()],
  resolve: { tsconfigPaths: true },
  // host: true also listens on the LAN. Passkeys still need localhost or https.
  server: { port: Number(process.env.PORT), strictPort: true, host: true },
  ssr: { external: ['bun:sqlite'] },
});
