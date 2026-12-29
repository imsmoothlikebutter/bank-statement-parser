import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The page may only talk to its own origin, so statement data cannot be sent elsewhere.
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "connect-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

export default defineConfig({
  base: './', // works at https://<user>.github.io/<repo>/ and anywhere else
  build: { target: 'es2023' },
  plugins: [
    react(),
    {
      name: 'content-security-policy',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
      ],
    },
  ],
  test: { include: ['tests/**/*.test.ts'] },
});
