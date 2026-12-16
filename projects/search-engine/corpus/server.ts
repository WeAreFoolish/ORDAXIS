// Local acceptance corpus server (test fixture, not engine logic).
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const argv = process.argv.slice(2);
const port = Number(argv[argv.indexOf("--port") + 1] || 8500);
const role = argv.includes("rogue") ? "rogue" : "main";

const long = (topic: string, body: string): string => `<!doctype html><html><head><meta charset="utf-8"><title>${topic}</title></head><body><header><h1>${topic}</h1></header><main><p>${body}</p><p>${body}</p><p>${body}</p><p>${body}</p></main><footer>ORDAXIS whitelisted search corpus · ${role}</footer></body></html>`;

const pages: Record<string, { title: string; body: string }> = {
  "/drakon": {
    title: "DRAKON Visual Programming",
    body: "DRAKON is a visual programming language built around algorithm graph silhouettes. Visual programming makes control flow readable as a graph, and this page explains DRAKON notation, loops, branches, and algorithm graph editing without verbose text syntax. Programming with structured icons keeps algorithm graphs reviewable and interruption friendly.",
  },
  "/graph": {
    title: "Graph-Native Refactoring and Search",
    body: "Project refactoring is safer when the authoritative representation is a graph. This page covers graph-native search, rename-unit, diff impact, and component resync for software projects at small and large scale. Project planning and algorithm graph maintenance are simplified when search and refactoring share one graph representation and clear quality filters.",
  },
  "/syntax": {
    title: "Full Search Query Syntax",
    body: "The query language supports boolean AND OR NOT, quoted phrase search, exclusion with minus, grouped parentheses, site domain filters, intitle and intext field filters, and wildcard prefix matching such as prog*. Quality filtering removes low quality spam and duplicate documents before ranking results for agents and people.",
  },
  "/quality": {
    title: "High Quality Content Filtering",
    body: "High quality content filtering combines a quality score, duplicate detection, live whitelist enforcement, and relevance ranking. Ranking favors title matches and term frequency, while spam pages with many links and little text are discarded. Efficient agent access returns only high quality results with snippets and structured metadata.",
  },
  "/spam": {
    title: "Cheap Links",
    body: "buy cheap links now click here",
  },
  "/low": {
    title: "Stub",
    body: "tiny stub",
  },
  "/secret": {
    title: "SECRET Rogue Page",
    body: "This secret rogue page must never be crawled because its host is not on the whitelist. It contains hidden confidential information and must be blocked by every hop check.",
  },
};

function send(res: ServerResponse, status: number, body: string, type = "text/html; charset=utf-8"): void {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(body);
}

const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/health") return send(res, 200, "ok", "text/plain");
  if (role === "rogue") {
    if (url.pathname === "/secret") return send(res, 200, long("SECRET Rogue Page", pages["/secret"]?.body ?? ""));
    return send(res, 404, "not found", "text/plain");
  }
  if (url.pathname === "/redirect") {
    res.writeHead(302, { location: "http://127.0.0.1:8501/secret" });
    res.end();
    return;
  }
  if (url.pathname === "/") {
    const links = ["/drakon", "/graph", "/syntax", "/quality", "/spam", "/low", "/duplicate", "/redirect"]
      .map((p) => `<a href="${p}">${p}</a>`).join(" ");
    const home = `<!doctype html><html><head><title>ORDAXIS Search Engine Home</title></head><body><h1>ORDAXIS Search Engine Home</h1><p>This is the whitelisted local corpus home page for the graph-native search engine. The search engine crawls only whitelisted domains, indexes high quality pages, removes duplicates, and supports full query syntax for agents and people building software projects.</p><p>Follow the links to DRAKON visual programming, graph native refactoring, search query syntax, quality filtering, and deliberately low quality or blocked examples.</p><nav>${links}</nav></body></html>`;
    return send(res, 200, home);
  }
  if (url.pathname === "/spam") {
    const spam = `<!doctype html><html><head><title>Cheap Links</title></head><body><h1>Cheap Links</h1><p>buy cheap links now click here</p>${'<a href="/">buy</a> '.repeat(12)}</body></html>`;
    return send(res, 200, spam);
  }
  if (url.pathname === "/low" || url.pathname.startsWith("/low?")) {
    return send(res, 200, `<!doctype html><html><head><title>Stub</title></head><body><p>tiny stub</p></body></html>`);
  }
  const route = url.pathname === "/duplicate" ? "/drakon" : url.pathname;
  const p = pages[route];
  if (!p) return send(res, 404, "not found", "text/plain");
  const links = `<nav><a href="/">home</a> <a href="/graph">graph</a> <a href="/syntax">syntax</a> <a href="/quality">quality</a></nav>`;
  const html = `<!doctype html><html><head><title>${p.title}</title></head><body><h1>${p.title}</h1><main><p>${p.body}</p><p>${p.body}</p><p>${p.body}</p><p>${p.body}</p></main>${links}</body></html>`;
  send(res, 200, html);
});
server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`corpus ${role} on ${port}\n`);
});
