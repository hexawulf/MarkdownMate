import express, { type Express } from "express";
import fs from "fs";
import path from "path";

/**
 * Routes the client-side router knows about (see client/src/App.tsx).
 * Every other path still gets the app shell, so the client can render its own
 * "not found" page, but with a 404 status instead of 200.
 */
export const CLIENT_ROUTES = ["/", "/editor"] as const;

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export function isClientRoute(requestPath: string): boolean {
  // Strip trailing slashes with a loop, not /\/+$/: that regex is retried at
  // every slash, so a long run of them cost O(n^2) per request (INJECTION-002).
  // Same result as before: a path longer than "/" loses every trailing slash.
  let end = requestPath.length;
  if (end > 1) {
    while (end > 0 && requestPath.charCodeAt(end - 1) === 47 /* "/" */) end--;
  }
  const normalized = requestPath.slice(0, end);
  return (CLIENT_ROUTES as readonly string[]).includes(normalized);
}

/**
 * Serve the built client from `publicDir` (the Vite output, never the directory
 * that holds the server bundle).
 */
export function serveStatic(app: Express, publicDir: string) {
  const indexPath = path.join(publicDir, "index.html");

  if (!fs.existsSync(indexPath)) {
    throw new Error(
      `Could not find the client build at ${indexPath}, run "npm run build" first`,
    );
  }

  // Content-hashed files: safe to cache forever.
  app.use(
    "/assets",
    express.static(path.join(publicDir, "assets"), {
      index: false,
      immutable: true,
      maxAge: ONE_YEAR_SECONDS * 1000,
    }),
  );

  // A missing hashed file must be a real 404, not the HTML shell: a browser
  // asking for a chunk from a previous deploy cannot do anything with HTML.
  app.use("/assets", (_req, res) => {
    res.status(404).type("text/plain").send("Not found");
  });

  // Everything else in the build output (icons, robots.txt, sitemap.xml, ...).
  app.use(
    express.static(publicDir, {
      index: false,
      maxAge: 60 * 60 * 1000,
      setHeaders(res, filePath) {
        if (filePath.endsWith(".html")) res.setHeader("Cache-Control", "no-cache");
      },
    }),
  );

  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (req.path.startsWith("/api/")) return next();

    res.status(isClientRoute(req.path) ? 200 : 404);
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(indexPath, (err) => {
      if (!err) return;
      // The client went away mid-send (closed tab, dropped connection). That
      // is not a server error: do not log it as a 500 (LOGGING-001).
      if ((err as NodeJS.ErrnoException).code === "ECONNABORTED" || req.destroyed) return;
      next(err);
    });
  });
}
