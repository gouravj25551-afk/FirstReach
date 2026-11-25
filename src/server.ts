import express, { type Express } from 'express';

export function createServer(): Express {
  const app = express();

  app.use(express.json());
  app.use(express.static('public'));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  return app;
}
