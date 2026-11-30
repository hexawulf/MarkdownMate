import 'dotenv/config';
import path from "path";
import { fileURLToPath } from "url";
import { attachErrorHandler, createApp } from "./app";
import { serveStatic } from "./static";
import logger from './src/logger';

const DEFAULT_PORT = 5004;

// An unset NODE_ENV must never fall into Express's "development" default:
// the bundled server would dynamically import the Vite dev middleware and
// either crash (dev dependencies not installed) or serve unbuilt client
// source. Default to production; explicit NODE_ENV always wins.
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "production";
}

// server/ in development, dist/ in the production bundle: the parent is the project root either way.
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.resolve(projectRoot, "dist", "public");

function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

function resolvePort(): number {
  const raw = process.env.PORT;
  if (!raw) return DEFAULT_PORT;

  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    logger.warn(`Ignoring invalid PORT "${raw}", using ${DEFAULT_PORT}`);
    return DEFAULT_PORT;
  }
  return port;
}

// Bind loopback by default: the documented deployment fronts this server with
// a reverse proxy on the same host, and a direct connection to a non-loopback
// interface would bypass the proxy's TLS and access logs for no benefit. Set
// HOST (e.g. "0.0.0.0" or a LAN address) to serve on other interfaces.
function resolveHost(): string {
  return process.env.HOST || "127.0.0.1";
}

(async () => {
  const app = createApp({ onApiRequest: log });
  const isDevelopment = app.get("env") === "development";
  const port = resolvePort();
  const host = resolveHost();
  const server = app.listen(port, host);

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      logger.error(`Port ${port} is already in use.`, err);
    } else {
      logger.error('Server error:', err);
    }
    process.exit(1);
  });

  server.on('listening', () => {
    log(`serving on port ${port}`);
    logger.info(`Server started on port ${port}`);
    logger.info(`Environment: ${app.get("env") || 'development'}`);
    logger.info(`Serving: ${isDevelopment ? 'Vite dev server' : `Static files from ${publicDir}`}`);
  });

  // Setup static/vite based on environment
  if (isDevelopment) {
    // Loaded on demand so the production bundle never imports Vite.
    const { setupVite } = await import("./vite");
    await setupVite(app, server, projectRoot);
  } else {
    logger.info('Running in PRODUCTION mode - serving static files');
    serveStatic(app, publicDir);
  }

  // Error handler must be registered AFTER all routes/middleware
  attachErrorHandler(app, (status, message, err) => {
    logger.error(`Server Error ${status}: ${message}`, err);
  });

  // Graceful shutdown handlers
  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down gracefully`);
    // close() waits for every keep-alive connection to end; a single lingering
    // client would stall the exit until the process manager's kill timeout.
    // Drop idle connections first, then force the exit after a grace period.
    server.closeIdleConnections();
    const forceExit = setTimeout(() => {
      logger.warn('Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, 10_000);
    forceExit.unref();
    server.close(() => {
      clearTimeout(forceExit);
      logger.info('Server closed.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
})();
