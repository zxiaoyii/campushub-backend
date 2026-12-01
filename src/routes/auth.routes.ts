import { Router } from 'express';
import { handleIssueToken } from '../controllers/auth.controller.ts';

/**
 * Routes for the session endpoint in docs/openapi.yaml. Mounted under /api/v1.
 *
 * This is the development stand-in for the campus identity provider: it hands
 * out a token for whichever student id is asked for, so it establishes an
 * identity without proving it. What the rest of the API relies on is the
 * signature, which only this server can produce. See docs/security-audit.md.
 */
export const authRouter: Router = Router();

// POST /api/v1/auth/token — issueToken
authRouter.post('/auth/token', handleIssueToken);
