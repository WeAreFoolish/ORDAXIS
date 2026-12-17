// Headless workspace smoke test.
//
// Drives the real page in Chromium over CDP: renders, steps the machine, changes
// depth and language, edits an icon, completes an exercise, receives an agent
// revision over SSE, and restores its position after a reload.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, type CP } from "node:child_process";
import { fileURLToPath } from "node:url";

// A browser used only for screenshots and UI checks.
//
// Safety rule: this helper launches one Chromium with its own profile and
// remote-debugging port, records its PID, and closes only that process group.
// It never signals a browser by name, so a Chromium the client is using is
// never touched.


const LOCK = path.join(os.tmpdir(), "ordaxis-capture.lock");

class Browser {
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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

interface Check {
  id: string;
  pass: boolean;
  detail: string;
}

const checks: Check[] = [];
const add = (id: string, pass: boolean, detail: string): void => {
  checks.push({ id, pass, detail });
  process.stdout.write(`${pass ? "PASS" : "FAIL"}  ${id.padEnd(18)} ${detail}\n`);
};

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function startServer(): Promise<{ child: CP; port: number; dir: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ordaxis-ui-"));
  for (let port = 8231; port < 8269; port++) {
    const child = spawn(process.execPath, ["--no-warnings", "src/main.ts", "serve", "--port", String(port), "--data", dir], {
      cwd: ROOT,
      stdio: ["ignore", "ignore", "ignore"],
      detached: true,
    });
    for (let i = 0; i < 50; i++) {
      await sleep(120);
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        if (res.ok) return { child, port, dir };
      } catch {
        /* wait */
      }
    }
    child.kill("SIGKILL");
  }
  throw new Error("server did not start");
}

async function openPage(url: string): Promise<Browser> {
  const b = await Browser.launch(1500, 950);
  await b.goto(url);
  return b;
}

async function api(base: string, method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await fetch(base + "/api/call", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ method, params }) });
  return (await r.json()) as Record<string, unknown>;
}

async function buildFromBlank(page: Browser, base: string): Promise<void> {
  await page.goto(`${base}/?noevents=0&program=start&depth=2&lang=en`);
  await page.waitFor("document.querySelectorAll('.node').length > 3");
  await page.evalJs("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  await sleep(400);
  await page.evalJs("(()=>{const btn=[...document.querySelectorAll('#inspector button')].find(x=>x.textContent.trim()==='New program'); if(!btn) return false; btn.click(); return true;})()");
  await page.waitFor("!document.querySelector('#modal').hidden", 5000);
  await page.evalJs("(()=>{const ins=[...document.querySelectorAll('#modalBody input')]; ins[0].value='ui-blank'; ins[1].value='UI Blank'; ins[2].value='界面空白'; return true;})()");
  await page.evalJs("(()=>{const btn=[...document.querySelectorAll('#modalBody button')].find(x=>x.textContent.trim()==='Create'); btn.click(); return true;})()");
  await page.waitFor("document.querySelector('#progTitle').textContent.includes('UI Blank')", 8000);
  await sleep(600);
  // add a helper unit with a parameter and result
  await page.evalJs("(()=>{const btn=[...document.querySelectorAll('#inspector button')].find(x=>x.textContent.trim()==='New unit'); btn.click(); return true;})()");
  await page.waitFor("!document.querySelector('#modal').hidden", 5000);
  await page.evalJs("(()=>{const ins=[...document.querySelectorAll('#modalBody input')]; ins[0].value='double'; ins[1].value='Double'; ins[2].value='加倍'; const rs=document.querySelector('#modalBody .type-host select'); rs.value='Int'; rs.dispatchEvent(new Event('change',{bubbles:true})); const add=[...document.querySelectorAll('#modalBody button')].find(x=>x.textContent.trim()==='Add parameter'); add.click(); return true;})()");
  await sleep(200);
  await page.evalJs("(()=>{const ri=document.querySelector('#modalBody .param-edit-row input'); ri.value='n'; ri.dispatchEvent(new Event('change',{bubbles:true})); const ts=document.querySelector('#modalBody .param-edit-row .type-editor select'); ts.value='Int'; ts.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await page.evalJs("(()=>{const btn=[...document.querySelectorAll('#modalBody button')].find(x=>x.textContent.trim()==='Create'); btn.click(); return true;})()");
  await sleep(1200);
  await page.waitFor("[...document.querySelectorAll('#units button')].some(x=>x.textContent==='double')", 8000);
  await page.waitFor("document.querySelectorAll('.node').length >= 2", 8000);
  // return n + n through the expression editor
  await page.evalJs("(()=>{const ns=[...document.querySelectorAll('.node')]; ns[ns.length-1].dispatchEvent(new MouseEvent('click',{bubbles:true})); return true;})()");
  await page.waitFor("document.querySelector('#inspector').textContent.includes('Expression')", 8000);
  await page.evalJs("(()=>{const s=document.querySelector('#inspector .expr select'); s.value='op'; s.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await sleep(800);
  await page.evalJs("(()=>{const sels=[...document.querySelectorAll('#inspector .expr select')]; const s=sels[1]; s.value='int/add'; s.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await sleep(800);
  await page.evalJs("(()=>{const e=document.querySelectorAll('#inspector .expr')[1]; const s=e.querySelector('select'); s.value='var'; s.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await sleep(800);
  await page.evalJs("(()=>{const e=document.querySelectorAll('#inspector .expr')[1]; const vs=[...e.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='n')); if(!vs) return false; vs.value='n'; vs.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await sleep(800);
  await page.evalJs("(()=>{const e=document.querySelectorAll('#inspector .expr')[2]; const s=e.querySelector('select'); s.value='var'; s.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await sleep(800);
  await page.evalJs("(()=>{const e=document.querySelectorAll('#inspector .expr')[2]; const vs=[...e.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='n')); if(!vs) return false; vs.value='n'; vs.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await sleep(800);
  // main: insert a call to double, set n=21, then print its result
  await page.evalJs("(()=>{const u=[...document.querySelectorAll('#units button')].find(x=>x.textContent==='main'); u.click(); return true;})()");
  await sleep(700);
  await page.waitFor("document.querySelectorAll('.node').length >= 2", 8000);
  await page.evalJs("(()=>{const ns=[...document.querySelectorAll('.node')]; ns[ns.length-1].dispatchEvent(new MouseEvent('click',{bubbles:true})); return true;})()");
  await page.waitFor("document.querySelector('#inspector').textContent.includes('Expression')", 6000);
  await page.evalJs("(()=>{const btn=[...document.querySelectorAll('#inspector button')].find(x=>x.textContent.includes('Insert a step')); btn.click(); return true;})()");
  await page.waitFor("!document.querySelector('#modal').hidden", 5000);
  await page.evalJs("(()=>{const s=document.querySelector('#modalBody select'); s.value='call'; s.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await sleep(250);
  await page.evalJs("(()=>{const btn=[...document.querySelectorAll('#modalBody .op-item')].find(x=>x.textContent.includes('double(')); btn.click(); return true;})()");
  await sleep(1000);
  await page.evalJs("(()=>{const inp=[...document.querySelectorAll('#inspector input')].find(i=>i.value==='0'); if(!inp) return false; inp.value='21'; inp.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await sleep(800);
  await page.evalJs("(()=>{const ns=[...document.querySelectorAll('.node')]; const n=ns.find(x=>x.getAttribute('aria-label')?.startsWith('call'))||ns[1]; n.dispatchEvent(new MouseEvent('click',{bubbles:true})); return true;})()");
  await sleep(600);
  await page.evalJs("(()=>{const btn=[...document.querySelectorAll('#inspector button')].find(x=>x.textContent.trim()==='Insert a step'); btn.click(); return true;})()");
  await page.waitFor("!document.querySelector('#modal').hidden", 5000);
  await page.evalJs("(()=>{const inp=document.querySelector('#modalBody input'); inp.value='core/print'; inp.dispatchEvent(new Event('input',{bubbles:true})); return true;})()");
  await sleep(250);
  await page.evalJs("(()=>{const btn=[...document.querySelectorAll('#modalBody .op-item')].find(x=>x.textContent.includes('core/print')); btn.click(); return true;})()");
  await sleep(900);
  await page.evalJs("(()=>{const s=document.querySelector('#inspector .expr select'); s.value='var'; s.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await sleep(800);
  await page.evalJs("(()=>{const e=document.querySelector('#inspector .expr'); const vs=[...e.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='r')); if(!vs) return false; vs.value='r'; vs.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await sleep(800);
  await page.evalJs("document.querySelector('#finish').click()");
  await page.waitFor("document.querySelector('#output').textContent.includes('42') && !document.querySelector('#finish').disabled", 12000);
  const out = await page.evalJs("document.querySelector('#output').textContent");
  add("blank-authoring", typeof out === "string" && out.includes("42"), "created program, unit, parameter, expression, call and action through the UI; ran 42");
}

async function main(): Promise<void> {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.port}`;
  let page: Browser | null = null;
  try {
    page = await openPage(`${base}/?noevents=0&program=start&depth=1&lang=en`);
    await page.waitFor("document.querySelectorAll('.node').length > 3");
    const title = await page.evalJs("document.querySelector('#progTitle').textContent");
    add("render", typeof title === "string" && title.includes("Start here"), `title: ${String(title)}`);

    for (let i = 0; i < 6; i++) {
      await page.evalJs("document.querySelector('#next').click()");
      await sleep(350);
    }
    await page.waitFor("document.querySelector('#runSteps').textContent.length > 0");
    const runInfo = await page.evalJs("document.querySelector('#runSteps').textContent + '|' + document.querySelector('#output').textContent");
    add("step", typeof runInfo === "string" && /[1-9]\d* steps/.test(runInfo) && runInfo.includes("ORDAXIS"), String(runInfo).slice(0, 90));
    const calm = await page.evalJs("document.querySelectorAll('.node .obs').length + '|' + document.querySelector('#depth button.on').textContent");
    add("next-stays-calm", calm === "0|L1", `Next step at L1 keeps L1 and draws no live-detail overlay: ${String(calm)}`);
    await page.evalJs("document.querySelector('#depth button[data-depth=\"3\"]').click()");
    await sleep(800);
    const live = await page.evalJs("document.querySelectorAll('.node .obs').length");
    add("live-values", typeof live === "number" && live > 0, `L3 values drawn on icons: ${String(live)}`);
    const stepCount = Number((/([0-9]+) steps/.exec(String(runInfo)) ?? [])[1] ?? 0);

    await page.evalJs("document.querySelector('#depth button[data-depth=\"2\"]').click()");
    await sleep(900);
    const subs = await page.evalJs("document.querySelectorAll('.node .sub').length");
    const calmL2 = await page.evalJs("document.querySelectorAll('.node .tag').length === 0 && document.querySelectorAll('.node .port').length === 0");
    add("depth", typeof subs === "number" && subs > 0 && calmL2 === true, `L2 sub-labels: ${String(subs)} · no rule tags/ports on canvas at L2`);

    await page.evalJs("(()=>{const s=document.querySelector('#lang'); s.value='zh'; s.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
    await sleep(900);
    const zh = await page.evalJs("document.querySelector('#programsTitle').textContent");
    add("language", zh === "程序", `programs title: ${String(zh)}`);
    await page.evalJs("(()=>{const s=document.querySelector('#lang'); s.value='en'; s.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
    await sleep(800);

    // theme switching: Minimal default -> Dark geek -> persisted; System + High contrast
    await page.evalJs("(()=>{const t=document.querySelector('#theme'); t.value='dark'; t.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
    await sleep(700);
    const darkState = await page.evalJs("(()=>{const b=getComputedStyle(document.body); const root=getComputedStyle(document.documentElement); const box=document.querySelector('.node .box'); return {theme:document.documentElement.dataset.theme, scheme:root.colorScheme, bg:b.backgroundColor, ink:b.color, fill:box?getComputedStyle(box).fill:''};})()");
    const darkSession = await api(base, "session.get", {});
    await page.goto(`${base}/?noevents=0&program=start&depth=1&lang=en`);
    await page.waitFor("document.documentElement.dataset.theme === 'dark'", 8000);
    const darkReload = await page.evalJs("document.documentElement.dataset.theme");
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    await page.evalJs("(()=>{const t=document.querySelector('#theme'); t.value='system'; t.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
    await sleep(800);
    const systemDark = await page.evalJs("(()=>{const b=getComputedStyle(document.body); return {theme:document.documentElement.dataset.theme, media:matchMedia('(prefers-color-scheme: dark)').matches, bg:b.backgroundColor};})()");
    await page.send("Emulation.setEmulatedMedia", { features: [] });
    await page.evalJs("(()=>{const t=document.querySelector('#theme'); t.value='contrast'; t.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
    await sleep(700);
    const contrast = await page.evalJs("(()=>{const b=getComputedStyle(document.body); return {theme:document.documentElement.dataset.theme, bg:b.backgroundColor, ink:b.color, scheme:getComputedStyle(document.documentElement).colorScheme};})()");
    await page.evalJs("(()=>{const t=document.querySelector('#theme'); t.value='minimal'; t.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
    await sleep(700);
    const d = darkState as { theme?: string; scheme?: string; bg?: string; ink?: string; fill?: string };
    const sd = systemDark as { theme?: string; media?: boolean; bg?: string };
    const ct = contrast as { theme?: string; bg?: string; ink?: string; scheme?: string };
    add(
      "themes",
      d.theme === "dark" && String(d.scheme).includes("dark") && d.bg === "rgb(11, 16, 23)" && d.ink === "rgb(230, 237, 243)" && d.fill === "rgb(22, 35, 50)" &&
        (darkSession.result as { theme?: string } | undefined)?.theme === "dark" && darkReload === "dark" &&
        sd.theme === "system" && sd.media === true && sd.bg === "rgb(11, 16, 23)" &&
        ct.theme === "contrast" && ct.bg === "rgb(255, 255, 255)" && ct.ink === "rgb(0, 0, 0)" && String(ct.scheme).includes("light"),
      `Minimal default · Dark geek ${JSON.stringify(darkState).slice(0, 95)} · persisted=${darkReload} · System dark=${sd.bg} · Contrast=${ct.bg}/${ct.ink}`,
    );

    await page.evalJs("document.querySelectorAll('.node')[2].dispatchEvent(new MouseEvent('click',{bubbles:true}))");
    await sleep(900);
    const insp = await page.evalJs("document.querySelector('#inspector').textContent");
    add("icon-explain", typeof insp === "string" && insp.includes("Rule") && insp.includes("Signature"), String(insp).slice(0, 80));

    // operator picker geometry and short human labels
    const opGeom = await page.evalJs("(()=>{const ins=document.querySelector('#inspectorPanel').getBoundingClientRect(); const sel=document.querySelector('#inspector .operator-row select')||document.querySelector('#inspector select'); if(!sel) return {ok:false, reason:'no select'}; const r=sel.getBoundingClientRect(); const opts=[...sel.options].map(o=>o.textContent); return {ok:r.right<=ins.right+1 && sel.scrollWidth<=sel.clientWidth+1 && opts.every(x=>!x.includes('→')), right:Math.round(r.right), insRight:Math.round(ins.right), first:opts.find(o=>!o.startsWith('—'))||''};})()");
    add("operator-picker", !!(opGeom && typeof opGeom === "object" && (opGeom as { ok?: boolean }).ok), `select stays inside the inspector with short labels: ${JSON.stringify(opGeom).slice(0, 120)}`);

    // focus mode keeps the drawing visible and exit restores panels
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
    await page.evalJs("document.querySelector('#focus').click()");
    await sleep(500);
    const focusGeom = await page.evalJs("(()=>{const s=document.querySelector('#stage').getBoundingClientRect(); const c=document.querySelector('#canvas').getBoundingClientRect(); return {stage:s.width, canvas:c.width, rail:getComputedStyle(document.querySelector('.rail')).display, err:document.body.dataset.error||''};})()");
    await page.evalJs("document.querySelector('#focus').click()");
    await sleep(400);
    const exitFocus = await page.evalJs("getComputedStyle(document.querySelector('.rail')).display !== 'none' && document.querySelector('.rail').getBoundingClientRect().width > 100");
    add("focus-mode", !!(focusGeom && typeof focusGeom === "object" && (focusGeom as { stage?: number }).stage! > 300 && (focusGeom as { canvas?: number }).canvas! > 300 && (focusGeom as { rail?: string }).rail === "none" && exitFocus === true), `focus keeps stage/canvas ${JSON.stringify(focusGeom).slice(0, 110)} · exit restores rail`);

    // resume card after an interruption, carrying the saved note
    await sleep(1200);
    await api(base, "session.put", { note: "resume context note" });
    await page.goto(`${base}/?noevents=0`);
    await page.waitFor("document.querySelector('#resumeBox') && !document.querySelector('#resumeBox').hidden", 10000);
    const resumeText = await page.evalJs("document.querySelector('#resumeBox').textContent");
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#resumeBox button')].find(x=>x.textContent.trim()==='Continue'); if(b) b.click(); return !!b;})()");
    await sleep(1400);
    const resumedSteps = await page.evalJs("document.querySelector('#runSteps').textContent");
    add("resume-card", typeof resumeText === "string" && resumeText.includes("step") && resumeText.includes("resume context note") && String(resumedSteps).includes(stepCount + " steps"), `offered: ${String(resumeText).replace(/\s+/g, " ").slice(0, 80)} · ${String(resumedSteps)}`);

    // agent revision arrives through SSE
    const before = await page.evalJs("document.querySelector('#progMeta').textContent");
    await api(base, "graph.patch", {
      id: "start",
      author: "agent",
      note: "ui smoke",
      ops: [{ op: "insert", unit: "sum", after: "s2", block: { k: "act", id: "smoke1", op: "core/print", args: { value: { lit: "agent was here" } } } }],
    });
    await page.waitFor("document.querySelector('#progMeta').textContent.includes('revision 2')");
    const after = await page.evalJs("document.querySelector('#progMeta').textContent");
    add("sse-agent", String(before) !== String(after), `${String(before).slice(0, 30)} → ${String(after).slice(0, 40)}`);

    // exercise: blank visible at L1, fill, chosen operator stays primary, grade through the page
    await page.goto(`${base}/?noevents=0&program=lesson-sum&depth=1&lang=en`);
    await page.waitFor("document.querySelectorAll('.node.blank').length === 1");
    const blankL1 = await page.evalJs("document.querySelectorAll('.node.blank').length");
    await page.evalJs("document.querySelector('.node.blank').dispatchEvent(new MouseEvent('click',{bubbles:true}))");
    await sleep(700);
    await page.evalJs("(()=>{const s=document.querySelector('#inspector select'); s.value='int/add'; s.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
    await page.waitFor("document.querySelectorAll('.node.blank').length === 0");
    await sleep(800);
    const chosen = await page.evalJs("(()=>{const i=document.querySelector('#inspector'); return i.textContent.includes('int/add(left: Int, right: Int) → Int') && [...i.querySelectorAll('select')].some(s=>s.value==='int/add');})()");
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#inspector button')].find(x=>x.textContent.includes('Run the checks')); if(b) b.click(); return !!b;})()");
    await page.waitFor("document.querySelector('#inspector').textContent.includes('All checks passed')", 12000);
    add("exercise-ui", blankL1 === 1 && chosen === true, "blank visible at L1, filled; int/add is the primary operator; 3 checks passed");
    // The zero-coding onboarding guide quotes this exact picker label.
    await page.evalJs("(()=>{const sels=[...document.querySelectorAll('#inspector select')]; const s=sels.find(x=>[...x.options].some(o=>o.value==='int/add')); return true;})()");
    const onboardingOpt = await page.evalJs("(()=>{const opts=[...document.querySelectorAll('#inspector option')]; const o=opts.find(x=>x.value==='int/add'); return o?o.textContent:'';})()");
    add("onboarding-label", typeof onboardingOpt === "string" && onboardingOpt.includes("add · int/add"), `picker shows actual step-5 label: ${String(onboardingOpt)}`);

    // interruption: note and position survive a reload
    await page.evalJs("(()=>{const n=document.querySelector('#pauseNote'); n.value='smoke note · inner loop next'; n.dispatchEvent(new Event('blur',{bubbles:true})); const b=document.querySelector('#saveNote'); b.click(); return true;})()");
    await sleep(1600);
    await page.goto(`${base}/?noevents=0`);
    await page.waitFor("document.querySelector('#progTitle').textContent.includes('Exercise 1')", 10000);
    const note = await page.evalJs("document.querySelector('#pauseNote').value");
    add("resume", note === "smoke note · inner loop next", `program and note restored: ${String(note)}`);

    // depth and language identity, observed through the page header hash
    const hash1 = await page.evalJs("document.querySelector('#hashMeta').textContent");
    await page.evalJs("document.querySelector('#depth button[data-depth=\"3\"]').click()");
    await sleep(700);
    const hash2 = await page.evalJs("document.querySelector('#hashMeta').textContent");
    add("identity-ui", String(hash1).slice(0, 30) === String(hash2).slice(0, 30), "hash unchanged when depth changes");

    // narrow viewport: rail and inspector remain reachable (stacked, not hidden)
    await page.send("Emulation.setDeviceMetricsOverride", { width: 700, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
    const narrow = await page.evalJs("(()=>{const r=document.querySelector('.rail').getBoundingClientRect(); const i=document.querySelector('.inspector').getBoundingClientRect(); const u=document.querySelector('#units').getBoundingClientRect(); const t=document.querySelector('#progTitle').getBoundingClientRect(); const st=document.querySelector('.stage').getBoundingClientRect(); const overlap=(a,b)=>!(a.right<=b.left+1||b.right<=a.left+1||a.bottom<=b.top+1||b.bottom<=a.top+1); return r.width>300 && r.height>50 && i.width>300 && i.height>50 && getComputedStyle(document.querySelector('.rail')).display!=='none' && getComputedStyle(document.querySelector('.inspector')).display!=='none' && !overlap(u,t) && !overlap(u,st);})()");
    add("narrow-layout", narrow === true, "at 700px rail/inspector remain visible and the header does not overlap the title/stage");
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
    await sleep(300);

    await buildFromBlank(page, base);

    // visual list/record editor and arbitrary-precision integer literal
    await api(base, "graph.create", { id: "lits", title: { en: "Literals", zh: "字面量" } });
    const big = "123456789012345678901234567890";
    await api(base, "graph.patch", {
      id: "lits",
      ops: [
        { op: "set-result", unit: "main", result: "Record" },
        { op: "set-ret", block: "b1", expr: { lit: { nums: [1, 2], big: { $int: big } } } },
      ],
    });
    await page.goto(`${base}/?noevents=0&program=lits&unit=main&depth=2&lang=en`);
    await page.waitFor("document.querySelector('#progTitle').textContent.includes('Literals') && document.querySelectorAll('.node').length >= 2", 10000);
    await sleep(400);
    await page.evalJs("(()=>{const ns=[...document.querySelectorAll('.node')]; ns[ns.length-1].dispatchEvent(new MouseEvent('click',{bubbles:true})); return true;})()");
    await page.waitFor("document.querySelectorAll('#inspector .val-record > .val-row').length === 2", 8000);
    const litUi = await page.evalJs("(()=>{const inp=[...document.querySelectorAll('#inspector input')].find(i=>i.value==='123456789012345678901234567890'); const listRows=document.querySelectorAll('#inspector .val-list .val-row').length; return {hasBig: !!inp, listRows, jsonLabel: document.querySelector('#inspector').textContent.includes('JSON')};})()");
    if (litUi && typeof litUi === "object" && (litUi as { hasBig?: boolean }).hasBig) {
      await page.evalJs("(()=>{const inp=[...document.querySelectorAll('#inspector input')].find(i=>i.value==='123456789012345678901234567890'); inp.value='999999999999999999999999999999'; inp.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
      await sleep(900);
    }
    const readBack = await api(base, "graph.read", { id: "lits", lang: "en" }) as { result?: { program?: { units?: { body?: { value?: { lit?: { big?: { $int?: string } } } }[] }[] } } };
    const body0 = readBack.result?.program?.units?.[0]?.body?.[0];
    const savedBig = body0?.value?.lit?.big?.$int;
    add(
      "literal-ui",
      !!litUi && typeof litUi === "object" && (litUi as { hasBig?: boolean }).hasBig === true && (litUi as { listRows?: number }).listRows === 2 && (litUi as { jsonLabel?: boolean }).jsonLabel === false && savedBig === "999999999999999999999999999999",
      "record/list rendered as visual rows (no JSON box); 30-digit integer edited and saved exactly",
    );

    // run parameters for lists use the visual editor, not JSON text
    await api(base, "graph.create", { id: "paramlit", title: { en: "Param test", zh: "参数测试" } });
    await api(base, "graph.patch", {
      id: "paramlit",
      ops: [
        { op: "set-params", unit: "main", params: [{ name: "items", ty: "List Int" }] },
        { op: "set-result", unit: "main", result: "Int" },
        { op: "set-ret", block: "b1", expr: { op: "list/len", args: [{ var: "items" }] } },
      ],
    });
    await page.goto(`${base}/?noevents=0&program=paramlit&unit=main&depth=2&lang=en`);
    await page.waitFor("document.querySelector('#progTitle').textContent.includes('Param test')", 10000);
    await page.waitFor("document.querySelectorAll('#params .val-list').length === 1", 8000);
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#params button')].find(x=>x.textContent.trim()==='Add item'); b.click(); return true;})()");
    await sleep(700);
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#params button')].find(x=>x.textContent.trim()==='Add item'); b.click(); return true;})()");
    await sleep(700);
    const paramUi = await page.evalJs("({rows:document.querySelectorAll('#params .val-list > .val-row').length, hasJsonInput:[...document.querySelectorAll('#params input')].some(i=>i.value.startsWith('['))})");
    await page.evalJs("document.querySelector('#finish').click()");
    await page.waitFor("document.querySelector('#result').textContent.includes('2') || document.querySelector('#output').textContent.includes('2')", 10000);
    const paramResult = await page.evalJs("document.querySelector('#result').textContent + '|' + document.querySelector('#output').textContent");
    add("run-params", !!(paramUi && typeof paramUi === "object" && (paramUi as { rows?: number }).rows === 2 && (paramUi as { hasJsonInput?: boolean }).hasJsonInput === false) && String(paramResult).includes("2"), "list run parameter uses visual rows and runs (0,0 → 2? list length 2)");

    // quick note phrases, font toggle, Ctrl+Z undo
    await page.goto(`${base}/?noevents=0&program=start&unit=main&depth=2&lang=en`);
    await page.waitFor("document.querySelector('#progTitle').textContent.includes('Start here')", 10000);
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#noteQuick button')][0]; b.click(); return true;})()");
    const noteQuick = await page.evalJs("document.querySelector('#pauseNote').value");
    await page.evalJs("document.querySelector('#fontToggle').click()");
    const fontOn = await page.evalJs("document.body.classList.contains('big-text')");
    await page.evalJs("document.querySelector('#fontToggle').click()");
    await api(base, "graph.patch", { id: "start", author: "agent", ops: [{ op: "insert", unit: "sum", after: "s2", block: { k: "act", id: "undome1", op: "core/print", args: { value: { lit: "undo" } } } }] });
    await page.waitFor("document.querySelector('#progMeta').textContent.includes('3')", 8000);
    await page.evalJs("document.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true}))");
    await sleep(1000);
    const afterUndo = await page.evalJs("document.querySelector('#progMeta').textContent");
    add("quick-note-font-undo", typeof noteQuick === "string" && noteQuick.length > 2 && fontOn === true && String(afterUndo).includes("4"), `note quick filled; Aa toggled; Ctrl+Z created revision back to prior state`);

    // calm mode hides technical detail, drops to L1, and persists with the session
    await page.goto(`${base}/?noevents=0&program=start&unit=main&depth=2&lang=en`);
    await page.waitFor("document.querySelector('#progTitle').textContent.includes('Start here')", 10000);
    await page.evalJs("document.querySelector('#calmToggle').click()");
    await page.waitFor("document.body.classList.contains('gentle')", 5000);
    await page.waitFor("document.querySelector('#depth button.on')?.textContent === 'L1'", 6000);
    const calmNow = await page.evalJs("(()=>{const m=getComputedStyle(document.querySelector('#progMeta')).display; const adv=document.querySelector('#inspector details.adv'); return {gentle:document.body.classList.contains('gentle'), l1:document.querySelector('#depth button.on')?.textContent, meta:m, adv:adv?getComputedStyle(adv).display:'none', label:document.querySelector('#calmToggle').textContent};})()");
    await sleep(600);
    await page.goto(`${base}/?noevents=0&program=start&unit=main&lang=en`);
    await page.waitFor("document.querySelector('#progTitle').textContent.includes('Start here')", 10000);
    await page.waitFor("document.body.classList.contains('gentle')", 6000);
    const calmPersisted = await page.evalJs("document.body.classList.contains('gentle') + '|' + document.querySelector('#depth button.on')?.textContent");
    await page.evalJs("document.querySelector('#calmToggle').click()");
    await sleep(400);
    const calmOff = await page.evalJs("document.body.classList.contains('gentle')");
    add("calm-mode", !!(calmNow && typeof calmNow === "object" && (calmNow as { gentle?: boolean }).gentle === true && (calmNow as { l1?: string }).l1 === "L1" && (calmNow as { meta?: string }).meta === "none" && (calmNow as { adv?: string }).adv === "none" && String((calmNow as { label?: string }).label).includes("✓")) && calmPersisted === "true|L1" && calmOff === false, `Calm hides metadata/details, drops to L1, persists across reload: ${JSON.stringify(calmNow)}`);

    // degraded resume after a graph edit offers Continue instead of hiding
    await page.goto(`${base}/?noevents=0&program=start&unit=main&depth=1&lang=en`);
    await page.waitFor("document.querySelector('#progTitle').textContent.includes('Start here')", 10000);
    await page.evalJs("document.querySelector('#next').click()");
    await sleep(500);
    await page.evalJs("document.querySelector('#next').click()");
    await sleep(700);
    await api(base, "graph.patch", { id: "start", author: "agent", ops: [{ op: "insert", unit: "main", after: null, block: { k: "act", id: "degrade1", op: "core/print", args: { value: { lit: "changed" } } } }] });
    await sleep(500);
    await page.goto(`${base}/?noevents=0&program=start&unit=main&depth=1&lang=en`);
    await page.waitFor("document.querySelector('#progTitle').textContent.includes('Start here')", 10000);
    await page.waitFor("document.querySelector('#resumeBox') && !document.querySelector('#resumeBox').hidden", 8000);
    const degradedText = await page.evalJs("document.querySelector('#resumeBox').textContent");
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#resumeBox button')].find(x=>x.textContent.trim()==='Continue'); if(b) b.click(); return !!b;})()");
    await sleep(1000);
    const degradedHidden = await page.evalJs("document.querySelector('#resumeBox').hidden");
    add("resume-degraded", typeof degradedText === "string" && (degradedText.includes("graph changed") || degradedText.includes("Graph changed") || degradedText.includes("changed since")) && degradedHidden === true, `after an edit the resume card offered Continue: ${String(degradedText).replace(/\s+/g," ").slice(0,80)}`);

    // export/import and embed component buttons exist; API round-trip checked elsewhere
    await api(base, "graph.create", { id: "libsrc", title: { en: "Lib", zh: "库" } });
    await api(base, "graph.patch", { id: "libsrc", ops: [
      { op: "insert", unit: "main", after: null, block: { k: "act", id: "lp", op: "core/print", args: { value: { lit: "lib" } } } },
    ] });
    await page.goto(`${base}/?noevents=0&program=paramlit&unit=main&depth=2&lang=en`);
    await page.waitFor("document.querySelector('#progTitle').textContent.includes('Param test')", 10000);
    await page.evalJs("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await sleep(500);
    const pkgBtns = await page.evalJs("['Import project','Export project','Embed component'].map(n=>[...document.querySelectorAll('#inspector button')].some(b=>b.textContent.trim()===n))");
    add("project-ui-buttons", Array.isArray(pkgBtns) && pkgBtns.every(Boolean), `import/export/embed buttons present: ${JSON.stringify(pkgBtns)}`);

    // delete program through the workspace requires an explicit modal and removes it
    await api(base, "graph.create", { id: "delui", title: { en: "Delete UI", zh: "删除界面" } });
    await page.goto(`${base}/?noevents=0&program=delui&depth=1&lang=en`);
    await page.waitFor("document.querySelector('#progTitle').textContent.includes('Delete UI')", 10000);
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#inspector button')].find(x=>x.textContent.trim()==='Delete program'); if(!b) return false; b.click(); return true;})()");
    await page.waitFor("!document.querySelector('#modal').hidden && document.querySelector('#modalBody').textContent.includes('Delete delui')", 6000);
    const delHint = await page.evalJs("document.querySelector('#modalBody').textContent");
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#modalBody button')].find(x=>x.textContent.trim()==='Delete program'); if(!b) return false; b.click(); return true;})()");
    await sleep(1400);
    const listAfterDelete = await api(base, "graph.list", {});
    const delGone = !JSON.stringify(listAfterDelete).includes('"id":"delui"');
    add("delete-ui", typeof delHint === "string" && delHint.includes("Delete delui") && delGone && (await page.evalJs("document.querySelector('#modal').hidden")) === true, `confirmation modal shown; delui removed=${delGone}`);

    // visual optimizer + project search/refactor buttons
    await api(base, "graph.create", { id: "optui", title: { en: "Optimize UI", zh: "优化界面" } });
    await api(base, "graph.patch", { id: "optui", ops: [
      { op: "set-result", unit: "main", result: "Int" },
      { op: "set-ret", block: "b1", expr: { op: "int/add", args: [{ lit: 2 }, { lit: 3 }] } },
    ] });
    await page.goto(`${base}/?noevents=0&program=optui&depth=1&lang=en`);
    await page.waitFor("document.querySelector('#progTitle').textContent.includes('Optimize UI')", 10000);
    const refButtons = await page.evalJs("['Simplify constants','Search project','Rename program'].map(n=>[...document.querySelectorAll('#inspector button')].some(b=>b.textContent.trim()===n))");
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#inspector button')].find(x=>x.textContent.trim()==='Simplify constants'); if(!b) return false; b.click(); return true;})()");
    await page.waitFor("!document.querySelector('#modal').hidden && document.querySelector('#modalBody').textContent.includes('int/add(2, 3)')", 8000);
    const optModal = await page.evalJs("document.querySelector('#modalBody').textContent");
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#modalBody button')].find(x=>x.textContent.trim()==='Apply simplification'); if(!b) return false; b.click(); return true;})()");
    await sleep(1200);
    await page.waitFor("document.querySelector('#modal').hidden", 5000);
    const optRead = await api(base, "graph.read", { id: "optui" }) as { result?: { program?: { units?: { body?: { value?: { lit?: unknown } }[] }[] } } };
    const optLit = optRead.result?.program?.units?.[0]?.body?.[0]?.value?.lit;
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#inspector button')].find(x=>x.textContent.trim()==='Search project'); if(!b) return false; b.click(); return true;})()");
    await page.waitFor("!document.querySelector('#modal').hidden", 5000);
    await page.evalJs("(()=>{const inp=document.querySelector('#modalBody input'); inp.value='sum'; const b=[...document.querySelectorAll('#modalBody button')].find(x=>x.textContent.trim()==='Search project'); if(!b) return false; b.click(); return true;})()");
    await page.waitFor("document.querySelectorAll('#modalBody .search-hit').length > 0", 8000);
    const searchHits = await page.evalJs("document.querySelectorAll('#modalBody .search-hit').length");
    await page.evalJs("(()=>{const b=[...document.querySelectorAll('#modalBody button')].find(x=>x.textContent.trim()==='Cancel'); if(b) b.click(); return true;})()");
    add("optimize-refactor-ui", Array.isArray(refButtons) && refButtons.every(Boolean) && typeof optModal === "string" && optModal.includes("n + m") && optLit === 5 && typeof searchHits === "number" && searchHits > 0, `optimizer preview/apply → ${String(optLit)} · buttons ${JSON.stringify(refButtons)} · project search hits ${String(searchHits)}`);
  } finally {
    if (page) await page.close();
    server.child.kill("SIGKILL");
    fs.rmSync(server.dir, { recursive: true, force: true });
  }

  const passed = checks.filter((c) => c.pass).length;
  process.stdout.write(`\n${passed}/${checks.length} workspace checks passed\n`);
  if (passed !== checks.length) process.exit(1);
}

main().catch((e) => {
  process.stderr.write("ui smoke failed: " + (e as Error).stack + "\n");
  process.exit(1);
});
