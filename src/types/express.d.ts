import type { AuthenticatedUser } from './auth.ts';

/**
 * `req.auth` is set by src/middleware/auth.ts once a bearer token has been
 * verified. Declared here rather than cast at each use: a cast would let a
 * handler claim an identity the request never carried.
 */
declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthenticatedUser;
  }
}
