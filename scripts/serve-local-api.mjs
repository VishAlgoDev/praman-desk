#!/usr/bin/env node
/**
 * Serves src/handlers.mjs over HTTP so the endpoint checks can run against the working
 * tree instead of the deployed site.
 *
 * The deployed Vercel build only changes after a merge and a deploy, so a fix cannot be
 * verified against it. This runs the same handleApiRequest the deployment runs, which
 * makes "before" and "after" measurable on a branch.
 *
 * Usage: node scripts/serve-local-api.mjs [--port 3499]
 */
import http from 'node:http';
import { handleApiRequest } from '../src/handlers.mjs';

const portArg = process.argv.indexOf('--port');
const PORT = portArg > -1 ? Number(process.argv[portArg + 1]) : 3499;

const server = http.createServer(async (req, res) => {
  try {
    await handleApiRequest(req, res);
  } catch (err) {
    if (!res.headersSent) res.statusCode = 500;
    res.end(JSON.stringify({ error: String(err && err.message ? err.message : err) }));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`local api on http://127.0.0.1:${PORT}`);
});
