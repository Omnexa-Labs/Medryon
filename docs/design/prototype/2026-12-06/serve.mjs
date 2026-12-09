import http from "node:http";
import { readFileSync } from "node:fs";
const server = http.createServer((req, res) => {
  if (req.url?.split("?")[0] !== "/") {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy":
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  res.end(readFileSync(new URL("./index.html", import.meta.url)));
});
server.listen(4176, "127.0.0.1", () =>
  console.log(
    "Medryon design preview: http://127.0.0.1:4176 (loopback only; expires in 2 hours)",
  ),
);
setTimeout(() => server.close(), 2 * 60 * 60 * 1000).unref();
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.close());
