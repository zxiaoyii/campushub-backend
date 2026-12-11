import { join } from 'node:path';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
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

  mountClient(app);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

/**
 * Serves the built client from the same origin as the API, which is how the
 * container and the deployed service run: one process, one URL, no CORS.
 *
 * Nothing here asks the filesystem whether the client was built. When it was
 * not — in development, where the Vite dev server owns the page —
 * `express.static` matches nothing and `sendFile` calls back with an error,
 * so the request falls through to the API's own 404. The alternative, an
 * `existsSync` on a path that comes from configuration, is the shape
 * `eslint-plugin-security` warns about, and it would be read once at startup
 * and then be wrong for the rest of the process's life.
 *
 * The fallback is a plain middleware rather than a wildcard route: Express 5
 * requires a named parameter inside a wildcard pattern, and a mistyped one is
 * a startup crash rather than a type error.
 */
function mountClient(app: Express): void {
  const indexHtml = join(appConfig.clientDistDir, 'index.html');

  app.use(express.static(appConfig.clientDistDir, { index: false }));

  app.use((req: Request, res: Response, next: NextFunction): void => {
    // Anything under the API prefix, and anything that is not a page load,
    // belongs to the router and its 404 — not to the single-page app.
    if (req.method !== 'GET' || req.path.startsWith(appConfig.apiPrefix)) {
      next();
      return;
    }
    res.sendFile(indexHtml, (error: unknown): void => {
      if (error !== undefined && error !== null) {
        next();
      }
    });
  });
}

/** Opens the database connection from config, then returns the wired app. */
export async function bootstrapApp(): Promise<Express> {
  await connectDatabase();
  return createApp();
}
