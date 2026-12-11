import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import process from 'node:process';
import { config as loadDotenv } from 'dotenv';

loadDotenv();

export type NodeEnv = 'development' | 'test' | 'production';

export interface AppConfig {
  readonly nodeEnv: NodeEnv;
  readonly port: number;
  readonly apiPrefix: string;
  readonly mongoUri: string;
  readonly mongoTimeoutMs: number;
  /** HMAC key the API signs and verifies bearer tokens with. */
  readonly jwtSecret: string;
  readonly jwtTtlSeconds: number;
  /** Where the built client lives, when one has been built. */
  readonly clientDistDir: string;
}

const DEFAULT_PORT = 3000;
const DEFAULT_MONGO_URI = 'mongodb://127.0.0.1:27017/campushub';
const DEFAULT_MONGO_TIMEOUT_MS = 5000;
const MIN_JWT_SECRET_LENGTH = 32;
const DEFAULT_JWT_TTL_SECONDS = 3600;
const DEFAULT_CLIENT_DIST_DIR = 'client/dist';
const API_PREFIX = '/api/v1';
const NODE_ENVS: readonly NodeEnv[] = ['development', 'test', 'production'];

function parseNodeEnv(raw: string | undefined): NodeEnv {
  if (raw === undefined || raw.trim() === '') {
    return 'development';
  }
  const candidate = raw.trim();
  const match = NODE_ENVS.find(
    (value: NodeEnv): boolean => value === candidate,
  );
  if (match === undefined) {
    throw new Error(
      `Invalid NODE_ENV "${raw}". Expected one of: ${NODE_ENVS.join(', ')}.`,
    );
  }
  return match;
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_PORT;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(
      `Invalid PORT "${raw}". Expected an integer between 1 and 65535.`,
    );
  }
  return parsed;
}

function parseMongoUri(raw: string | undefined): string {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_MONGO_URI;
  }
  const uri = raw.trim();
  if (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://')) {
    throw new Error(
      'Invalid MONGODB_URI. Expected it to start with mongodb:// or mongodb+srv://.',
    );
  }
  return uri;
}

/**
 * The signing key for bearer tokens. A deployment must supply it: a secret
 * that changes on restart would sign tokens the next process cannot verify,
 * and one committed to the repository is no secret at all. Outside production
 * a random key is generated so `npm run dev` and the test suites need no
 * setup — tokens then live only as long as the process does, which is said
 * out loud in docs/security-audit.md rather than left to be discovered.
 */
function parseJwtSecret(raw: string | undefined, nodeEnv: NodeEnv): string {
  const configured = raw?.trim() ?? '';

  if (configured.length === 0) {
    if (nodeEnv === 'production') {
      throw new Error('JWT_SECRET is required when NODE_ENV is production.');
    }
    return randomBytes(MIN_JWT_SECRET_LENGTH).toString('hex');
  }

  if (configured.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be at least ${String(MIN_JWT_SECRET_LENGTH)} characters.`,
    );
  }
  return configured;
}

function loadConfig(): AppConfig {
  const nodeEnv = parseNodeEnv(process.env['NODE_ENV']);
  return {
    nodeEnv,
    port: parsePort(process.env['PORT']),
    apiPrefix: API_PREFIX,
    mongoUri: parseMongoUri(process.env['MONGODB_URI']),
    mongoTimeoutMs: DEFAULT_MONGO_TIMEOUT_MS,
    jwtSecret: parseJwtSecret(process.env['JWT_SECRET'], nodeEnv),
    jwtTtlSeconds: DEFAULT_JWT_TTL_SECONDS,
    // Resolved against the working directory, which is the repository root in
    // development and /app in the container, so one default covers both.
    clientDistDir: resolve(
      process.cwd(),
      process.env['CLIENT_DIST_DIR']?.trim() === undefined ||
        process.env['CLIENT_DIST_DIR']?.trim() === ''
        ? DEFAULT_CLIENT_DIST_DIR
        : process.env['CLIENT_DIST_DIR'].trim(),
    ),
  };
}

export const appConfig: AppConfig = loadConfig();
