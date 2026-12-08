const WORKER = "https://apexanime-backup.seachat-defnojae.workers.dev";

export async function onRequest(context) {
  const req = context.request;
  const url = new URL(req.url);
  const target = WORKER + url.pathname + url.search;
  const headers = new Headers(req.headers);
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", url.protocol.replace(":", ""));
  const init = {
    method: req.method,
    headers,
    redirect: "manual",
  };
  if (!["GET", "HEAD"].includes(req.method)) init.body = req.body;
  return fetch(target, init);
}