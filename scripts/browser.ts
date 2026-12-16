// A browser used only for screenshots and UI checks.
//
// Safety rule: this helper launches one Chromium with its own profile and
// remote-debugging port, records its PID, and closes only that process group.
// It never signals a browser by name, so a Chromium the client is using is
// never touched.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, type CP } from "node:child_process";

const LOCK = path.join(os.tmpdir(), "ordaxis-capture.lock");

export class Browser {
  private ws: WebSocket;
  private chrome: CP;
  private seq = 0;
  private pending = new Map<number, (v: Record<string, unknown>) => void>();
  private profile: string;
  private lockHeld = false;

  private constructor(ws: WebSocket, chrome: CP, profile: string) {
    this.ws = ws;
    this.chrome = chrome;
    this.profile = profile;
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data)) as { id?: number };
      if (typeof m.id === "number" && this.pending.has(m.id)) {
        const fn = this.pending.get(m.id) as (v: Record<string, unknown>) => void;
        this.pending.delete(m.id);
        fn(m);
      }
    };
  }

  static async launch(width = 1600, height = 1000): Promise<Browser> {
    if (fs.existsSync(LOCK)) {
      const old = Number(fs.readFileSync(LOCK, "utf8").trim() || 0);
      let alive = false;
      if (old > 0) {
        try {
          process.kill(old, 0);
          alive = true;
        } catch {
          alive = false;
        }
      }
      if (alive) throw new Error("another screenshot browser is running; close it first");
      fs.rmSync(LOCK, { force: true });
    }
    const port = 9500 + Math.floor(Math.random() * 300);
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-chrome-"));
    const chrome = spawn(
      "chromium",
      [
        "--headless",
        "--disable-gpu",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--hide-scrollbars",
        "--no-first-run",
        "--disable-background-networking",
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${profile}`,
        `--window-size=${width},${height}`,
        "about:blank",
      ],
      { stdio: ["ignore", "ignore", "pipe"], detached: true },
    );
    fs.writeFileSync(LOCK, String(chrome.pid ?? 0));
    let targets: { type: string; url: string; webSocketDebuggerUrl: string }[] = [];
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 150));
      try {
        const r = await fetch(`http://127.0.0.1:${port}/json/list`);
        targets = (await r.json()) as typeof targets;
        if (targets.some((t) => t.type === "page" && t.webSocketDebuggerUrl)) break;
      } catch {
        /* keep waiting */
      }
    }
    const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (!page) {
      try {
        if (chrome.pid !== undefined) process.kill(-chrome.pid, "SIGKILL");
      } catch {
        /* ignore */
      }
      fs.rmSync(profile, { recursive: true, force: true });
      fs.rmSync(LOCK, { force: true });
      throw new Error("chromium did not expose a page");
    }
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error("could not connect to the browser page"));
    });
    const b = new Browser(ws, chrome, profile);
    b.lockHeld = true;
    await b.send("Page.enable");
    await b.send("Runtime.enable");
    await b.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    return b;
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    return new Promise((resolve) => {
      const id = ++this.seq;
      this.pending.set(id, resolve);
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async goto(url: string): Promise<void> {
    await this.send("Page.navigate", { url });
    await new Promise((r) => setTimeout(r, 600));
    await this.waitFor("document.readyState === 'complete'", 15000);
  }

  async evalJs(code: string): Promise<unknown> {
    const r = await this.send("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true });
    const result = r.result as { result?: { value?: unknown }; exceptionDetails?: { text?: string } } | undefined;
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.text ?? "script error");
    return result?.result?.value;
  }

  async waitFor(code: string, timeout = 10000): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        if (await this.evalJs(code)) return;
      } catch {
        /* page loading */
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error("timed out waiting for: " + code);
  }

  async screenshot(file: string): Promise<void> {
    const shot = await this.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    const data = (shot.result as { data?: string } | undefined)?.data;
    if (!data) throw new Error("screenshot failed");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(data, "base64"));
  }

  async close(): Promise<void> {
    try {
      await this.send("Browser.close");
    } catch {
      /* already closing */
    }
    await new Promise((r) => setTimeout(r, 500));
    const pid = this.chrome.pid;
    if (pid !== undefined) {
      try {
        process.kill(-pid, "SIGTERM");
      } catch {
        try {
          this.chrome.kill("SIGTERM");
        } catch {
          /* gone */
        }
      }
    }
    await new Promise((r) => setTimeout(r, 400));
    if (pid !== undefined) {
      try {
        process.kill(-pid, 0);
        process.kill(-pid, "SIGKILL");
      } catch {
        /* already gone */
      }
    }
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
    fs.rmSync(this.profile, { recursive: true, force: true });
    if (this.lockHeld) fs.rmSync(LOCK, { force: true });
  }
}
