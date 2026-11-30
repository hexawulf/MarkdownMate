import express, { type Express, type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";

export interface CreateAppOptions {
  /** Called for `/api` requests once the response has been sent. */
  onApiRequest?: (line: string) => void;
}

/**
 * Build the Express app without starting it: security headers and the API.
 * Static files (production) or the Vite dev server (development) are attached
 * by the caller, followed by `attachErrorHandler`.
 */
export function createApp({ onApiRequest }: CreateAppOptions = {}): Express {
  const app = express();

  app.disable("x-powered-by");

  // Dev only: @vitejs/plugin-react injects an inline react-refresh preamble
  // that the strict `script-src 'self'` blocks, so the app will not boot under
  // `npm run dev`. Allow exactly that one inline script by its sha256 hash
  // (tighter than 'unsafe-inline'), and ONLY when NODE_ENV is exactly
  // "development" — any other value (including unset) FAILS CLOSED to the strict
  // production policy the e2e header tests assert. Production is never affected.
  //
  // The hash is the preamble @vitejs/plugin-react emits; it is stable for a
  // given plugin version. If a plugin upgrade changes the preamble, the dev
  // console prints the new expected sha256 in the CSP-violation message — copy
  // it here. This list is dev-only, so it cannot weaken production.
  const isDev = process.env.NODE_ENV === "development";
  const devScriptSrc = isDev
    ? ["'self'", "'sha256-Z2/iFzh9VMlVkEOar1f/oSHWwQk3ve1qk/C2WdsC4Xk='"]
    : ["'self'"];

  // Security headers with helmet - strict local-only CSP
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: devScriptSrc,                  // prod: no remote scripts, no eval
        styleSrc: ["'self'", "'unsafe-inline'"],  // allow inline for Monaco/print CSS
        imgSrc: ["'self'", "data:", "blob:", "https:"], // MM-03: allow remote images over https (http stays blocked)
        fontSrc: ["'self'", "data:"],             // allow data URLs for fonts
        connectSrc: ["'self'"],                   // no external connections
        workerSrc: ["'self'", "blob:"],           // Monaco workers
        childSrc: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"]
      }
    },
    crossOriginEmbedderPolicy: false,  // Monaco compatibility
    crossOriginResourcePolicy: { policy: "same-origin" }
  }));

  if (onApiRequest) {
    app.use("/api", (req, res, next) => {
      const start = Date.now();
      res.on("finish", () => {
        onApiRequest(`${req.method} ${req.originalUrl} ${res.statusCode} in ${Date.now() - start}ms`);
      });
      next();
    });
  }

  // Health check endpoint
  app.get("/api/health", (_req: Request, res: Response) => {
    // A monitoring client behind a caching proxy must see the live response,
    // not a heuristically cached one with a stale timestamp.
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
      status: "ok",
      timestamp: new Date().toISOString(),
      service: "MarkdownMate",
    });
  });

  // Unknown /api paths get a JSON 404 (the app's error shape), not Express's
  // default HTML "Cannot GET /api/..." page.
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ message: "Not found" });
  });

  return app;
}

type HttpError = Error & { status?: number; statusCode?: number };

/** Must be registered after all routes and middleware. */
export function attachErrorHandler(
  app: Express,
  onError?: (status: number, message: string, err: unknown) => void,
) {
  app.use((err: HttpError, _req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    onError?.(status, message, err);
    if (res.headersSent) {
      // A response is already on the wire; only Express's default handler can
      // destroy the socket cleanly. Doing nothing here would leave the client
      // hanging until timeout.
      next(err);
      return;
    }
    // 5xx messages are internal (Node fs/IO errors echo absolute paths, for
    // example) and must not reach the client; the log still gets the real
    // message via onError. 4xx messages are this app's own wording.
    res
      .status(status)
      .json({ message: status >= 500 ? "Internal Server Error" : message });
  });
}
