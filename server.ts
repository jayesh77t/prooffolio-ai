import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { createApp } from './server/app.ts';

const ONE_YEAR_SECONDS = 31_536_000;

function serveBuiltClient(app: express.Express): void {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(distDir)) {
    console.warn('dist/ not found. Run "npm run build" before starting in production mode.');
    return;
  }
  // Vite emits content-hashed filenames under /assets, so they are safe to cache indefinitely.
  app.use(
    '/assets',
    express.static(path.join(distDir, 'assets'), { maxAge: ONE_YEAR_SECONDS * 1000, immutable: true, index: false })
  );
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

async function startServer(): Promise<void> {
  const app = createApp();
  const port = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV === 'production') {
    serveBuiltClient(app);
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`Prooffolio AI server running on http://0.0.0.0:${port}`);
  });

  const shutdown = (): void => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Prooffolio AI server:', err);
  process.exit(1);
});
