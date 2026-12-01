import express, { type Express } from 'express';
import { connectDatabase } from './config/database.ts';
import { appConfig } from './config/env.ts';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.ts';
import { rejectInjectedOperators } from './middleware/sanitize.ts';
import { apiV1Router } from './routes/index.ts';

/**
 * Builds the configured Express application without binding a port or opening
 * a connection, so it stays importable by tests.
 */
export function createApp(): Express {
  const app: Express = express();

  // The body limit is stated rather than left to the default, so the bound on
  // what a single request can make the server parse is visible here.
  app.use(express.json({ limit: '100kb' }));

  // Before the routers: every endpoint is covered, including ones added later.
  app.use(rejectInjectedOperators);

  app.use(appConfig.apiPrefix, apiV1Router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

/** Opens the database connection from config, then returns the wired app. */
export async function bootstrapApp(): Promise<Express> {
  await connectDatabase();
  return createApp();
}
