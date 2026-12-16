// One fetch, no redirects. Launched by the kernel as a short-lived child so the
// graph machine can stay synchronous. Outputs one JSON line; never reads stdin.

const url = process.argv[2];
const LIMIT = 2_000_000;

async function main(): Promise<void> {
  if (!url) {
    process.stdout.write(JSON.stringify({ ok: false, error: "missing url" }));
    return;
  }
  try {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(7000),
      headers: { "user-agent": "ORDAXIS/5.4 (graph-native; local)" },
    });
    const type = res.headers.get("content-type") ?? "";
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > LIMIT) {
      process.stdout.write(JSON.stringify({ ok: false, error: "response too large" }));
      return;
    }
    let body = "";
    const decoder = new TextDecoder("utf-8");
    if (res.body) {
      const reader = res.body.getReader();
      let total = 0;
      let tooLarge = false;
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        const chunk = part.value as Uint8Array;
        total += chunk.length;
        if (total > LIMIT) {
          tooLarge = true;
          try { await reader.cancel(); } catch { /* already closed */ }
          break;
        }
        body += decoder.decode(chunk, { stream: true });
      }
      if (tooLarge) {
        process.stdout.write(JSON.stringify({ ok: false, error: "response too large" }));
        return;
      }
      body += decoder.decode();
    } else {
      body = (await res.text()).slice(0, LIMIT);
    }
    const location = res.headers.get("location");
    process.stdout.write(JSON.stringify({ ok: true, status: res.status, body, type, location }));
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, error: (e as Error).message }));
  }
}

void main();
