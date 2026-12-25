// Serves a finished build on 127.0.0.1 with the headers netlify.toml sets, so
// the browser tests run under the real Content-Security-Policy.
//   node scripts/serve-dist.mjs [--dir dist] [--port 4173]
// netlify.toml has no redirects, so an unknown path is a 404 here too.
import { readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const NETLIFY_DEFAULT_CACHE = "public, max-age=0, must-revalidate";
const CONTENT_TYPES = {
  ".css": "text/css; charset=UTF-8",
  ".html": "text/html; charset=UTF-8",
  ".js": "application/javascript; charset=UTF-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  // Netlify answers application/octet-stream for this one.
  ".webmanifest": "application/octet-stream",
};

/**
 * [{ for, values }] from the text of netlify.toml. Reads only the TOML this
 * file uses (tables and one-line strings) and throws on anything else, so a
 * new rule is never ignored in silence.
 */
export function parseNetlifyHeaders(text) {
  const rules = [];
  let table = "";

  text.split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.trim();
    const fail = (reason) => {
      throw new Error(`netlify.toml line ${index + 1}: ${reason}`);
    };

    if (!line || line.startsWith("#")) {
      return;
    }

    if (line.startsWith("[")) {
      table = line;

      if (table === "[[headers]]") {
        rules.push({ for: "", values: {} });
      } else if (!["[build]", "[build.environment]", "[headers.values]"].includes(table)) {
        fail(`${line} is not supported by scripts/serve-dist.mjs`);
      }

      return;
    }

    const pair = line.match(/^([\w-]+)\s*=\s*("(?:[^"\\]|\\.)*")$/);

    if (!pair) {
      fail('expected key = "value"');
    }

    const key = pair[1];
    const value = JSON.parse(pair[2]);

    if (table === "[[headers]]") {
      if (key !== "for" || !/^\/([^*:]*\/)?([^*:/]*|\*)$/.test(value)) {
        fail('a header rule needs for = "/path" or "/path/*"');
      }

      rules.at(-1).for = value;
    } else if (table === "[headers.values]") {
      rules.at(-1).values[key] = value;
    }
  });

  return rules;
}

/** The headers of one path; throws when two rules set the same header. */
export function headersForPath(rules, pathname) {
  const headers = {};
  const seen = new Set();

  for (const rule of rules) {
    const isMatch = rule.for.endsWith("*") ? pathname.startsWith(rule.for.slice(0, -1)) : pathname === rule.for;

    for (const [name, value] of isMatch ? Object.entries(rule.values) : []) {
      if (seen.has(name.toLowerCase())) {
        throw new Error(`netlify.toml sets ${name} twice for ${pathname}`);
      }

      seen.add(name.toLowerCase());
      headers[name] = value;
    }
  }

  return headers;
}

function resolveFile(dir, pathname) {
  const file = path.resolve(dir, `.${pathname.endsWith("/") ? `${pathname}index.html` : pathname}`);

  if (!file.startsWith(dir + path.sep)) {
    return null;
  }

  return statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
}

/** Starts the server; `port` 0 picks a free one. Returns { url, close }. */
export async function startDistServer({ dir = "dist", port = 0 } = {}) {
  const root = path.resolve(projectRoot, dir);
  const rules = parseNetlifyHeaders(readFileSync(path.join(projectRoot, "netlify.toml"), "utf8"));

  if (!resolveFile(root, "/")) {
    throw new Error(`No build in ${root}. Run npm run build first.`);
  }

  const server = createServer((request, response) => {
    let pathname;

    try {
      pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    } catch {
      response.writeHead(400).end();
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }

    const isHead = request.method === "HEAD";
    const file = pathname.includes("\0") ? null : resolveFile(root, pathname);
    const headers = { "Cache-Control": NETLIFY_DEFAULT_CACHE, ...headersForPath(rules, pathname) };

    if (!file) {
      response.writeHead(404, { ...headers, "Content-Type": CONTENT_TYPES[".html"] });
      response.end(isHead ? undefined : "<!doctype html><title>Page not found</title>");
      return;
    }

    const body = readFileSync(file);

    response.writeHead(200, {
      ...headers,
      "Content-Type": CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream",
      "Content-Length": body.length,
    });
    response.end(isHead ? undefined : body);
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const readFlag = (name, fallback) => {
    const index = process.argv.indexOf(name);

    return index >= 0 ? process.argv[index + 1] : fallback;
  };
  const { url } = await startDistServer({ dir: readFlag("--dir", "dist"), port: Number(readFlag("--port", 4173)) });

  console.log(`Serving the build with the netlify.toml headers: ${url}`);
}
