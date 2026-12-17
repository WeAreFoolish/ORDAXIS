# ORDAXIS — Zero-Coding Onboarding

This guide assumes **no programming experience at all**. You do not need to
know what a variable, function, compiler, terminal or repository is. Follow the
steps in order; each step tells you exactly what to click and what you should
see. If something looks different, check the troubleshooting table at the end.

## What is ORDAXIS?

ORDAXIS is a visual notebook where you build algorithms by connecting **icons**
in a drawing instead of typing code. A drawing is called a **graph**. Each icon
does one small thing (for example, add two numbers or print a line). You press
**Next step** to watch the machine move through your drawing one icon at a time.

There are two friendly built-in starting points:

* **Start here — sum 1..n** — an example you can step through immediately.
* **Exercise 1** — a small puzzle with one blank icon to fill in.

You cannot break anything by experimenting: every change is a revision you can
undo, and nothing runs on a timer.

## Step 1 — Install ORDAXIS (choose one method)

ORDAXIS runs on Debian GNU/Linux on a 64-bit computer (`x86_64`, glibc 2.28+;
built and verified on Debian sid/forky). You only need one of the two methods
below.

### Method A — curl installer (easiest)

1. Open a terminal (your application menu usually has **Terminal**).
2. Copy this whole line, paste it into the terminal, and press Enter:

   ```bash
   curl -fsSL https://github.com/WeAreFoolish/ORDAXIS/raw/main/install.sh | bash
   ```

3. Wait for the message `ORDAXIS installed to ...`.
4. **Expected result:** an **ORDAXIS** icon appears in your applications menu.

The installer takes care of downloading the precompiled binary, checking its
SHA-256 checksum, and creating the menu entry. It does not need Node.js.
The binary keeps its temporary runtime files in a verified cache under
`~/.cache/ordaxis/` and your projects in `~/.local/share/ordaxis/`; the
uninstall command removes only the program and cache, never your projects.

> **Trouble downloading?** The public repository and releases live at
> `https://github.com/WeAreFoolish/ORDAXIS`. If your network blocks GitHub,
> retry on another connection or build the same binary from source with
> `CONTRIBUTING.md`.

### Method B — precompiled binary (no installer)

1. In a terminal, download the binary:

   ```bash
   curl -fsSLO https://github.com/WeAreFoolish/ORDAXIS/releases/latest/download/ordaxis-linux-x64
   ```

2. Make it runnable and start ORDAXIS:

   ```bash
   chmod +x ordaxis-linux-x64
   ./ordaxis-linux-x64 launch
   ```

3. Your browser opens the ORDAXIS workspace automatically.

If you use the curl installer and the menu icon is not visible yet, log out and
back in (or run `~/.local/bin/ordaxis launch` in a terminal).

## Step 2 — Open the workspace and look around

After launching, your browser opens `http://127.0.0.1:7787`. If that port is
already busy, `launch` automatically tries the next free port in the range
7788–7817, prints the address it chose, and opens that address in your browser.
You should see:

* **Top bar:** ORDAXIS, the program title, `L0 L1 L2 L3`, language, theme
  selector, **Calm**, **Aa**, **Focus**, and `?`.
* **Left column:** Programs, Exercises, and a collapsed System section.
* **Middle:** the drawing of the current program (first time: **Start here —
  sum 1..n**).
* **Right column:** Inspector (details of a selected icon) and **Where I
  stopped** note box.
* **Bottom:** **Next step**, **Finish**, **Reset**, and the Output area.

Take a breath. Nothing is running yet. The workspace is waiting for you.

## Step 3 — Your first click: run one icon

1. Find the big **Next step** button at the bottom.
2. Click **Next step** once.
3. **What happens:** the highlighted icon moves forward by one step, the
   **Output** area starts filling, and the status chip changes from `idle` to
   `running` or `done`.

Try these buttons:

* **Finish** runs the rest of the program in one go.
* **Reset** clears the run so you can start again from the beginning.
* **L1** (the default) shows the simple silhouette; **L2** adds types and
  arguments; **L3** shows live values while running; **L0** shows the overview
  of all units.
* **Calm** hides hashes, technical tags and rule panels. Press it again to
  restore the full detail.
* **Focus** hides the side columns so only the drawing and run controls remain.
* **Aa** makes text larger.

You can close the browser tab at any time. When you come back, ORDAXIS offers a
**Continue** card showing where you stopped and your note.

## Step 4 — Switch to a theme you like

Look at the **Theme** selector in the top bar (it starts on **Minimal**):

| Theme | What it looks like |
| - | - |
| **Minimal** (default) | Warm paper background, quiet blue-grey accents, minimal visual noise |
| **Dark geek** | Deep slate workspace, cyan accents, monospace details, dark native controls |
| **Follow system** | Automatically uses light or dark to match your desktop setting |
| **High contrast** | Pure white/black with blue accents and thicker graph lines |

Pick **Dark geek** now. The whole page — drawing, panels, inputs, scrollbars —
should turn dark immediately. You can also press `T` on the keyboard to cycle
themes. Your choice is remembered the next time you open ORDAXIS.

Themes never change your programs or make new revisions; they only change how
the workspace looks.

## Step 5 — Complete Exercise 1 (no coding needed)

1. In the left column under **Exercises**, click **Exercise 1**.
2. You will see one dashed **blank** icon in the drawing. Click it.
3. In the right-hand Inspector, find the **Fill the blank** operator list.
4. Choose **`add · int/add`** (addition). After you choose it, the Inspector
   also shows the full signature `int/add(left: Int, right: Int) → Int`.
5. The blank becomes a normal addition icon.
6. Click **Run the checks** (in the Inspector).
7. **Expected result:** a green message **All checks passed**. The output area
   shows the results of the three built-in test runs.

You can retry as many times as you like. There is no score, no timer, and no
penalty for mistakes. Press **Ctrl+Z** (or click **Undo** in a program card) to
undo your last change.

## Step 6 — Make your own tiny program

This creates a program that prints a greeting. It takes about two minutes.

1. In the right-hand Inspector, scroll to the top and click **New program**.
2. Fill in:
   * **id:** `hello`
   * **English title:** `Hello`
   * **Chinese title:** `你好` (any Chinese text is fine; the app is bilingual)
3. Click **Create**. Your new empty program opens with one main unit containing
   a Return icon.
4. Click the last icon in the drawing (the one with the return arrow) so it is
   selected.
5. In the Inspector, click **Insert a step**.
6. In the operator picker, type `core/print` and click the **`print line · core/print`** item.
7. In the Inspector, set the **value** expression:
   * choose **literal**,
   * choose **text**,
   * type `Hello from ORDAXIS` in the box.
8. Click **Finish** at the bottom.

**Expected result:** the Output area shows `Hello from ORDAXIS`, and the status
chip says `done`.

If you make a mistake, click **Undo** or use **History** to go back. You can
also click **Export project** to save a backup file (`.ordpkg`) and **Import
project** to bring it back later.

## Step 7 — Pause, note, and return

1. In the right column, type a short line in **Where I stopped**, for example:
   `I finished the hello program; next I want to try a loop.`
2. Click **Save note**.
3. Close the browser tab.
4. Open ORDAXIS again (menu icon or `ordaxis launch`).
5. You will see a card **Continue where you stopped** with your note.

Click **Continue** to pick up exactly where you left off. There is no streak to
lose, no notification pressure, and idle time between sessions does not count
against any run limit.

## Step 8 — What the words mean (plain glossary)

| Word | Plain meaning |
| - | - |
| **Graph / program** | Your drawing of icons and arrows. This is the real program. |
| **Unit** | One named box of steps, like a small chapter. `main` is where a program starts. |
| **Icon** | One step: add, print, ask a question, repeat, call another unit, or return. |
| **Blank** | An unfinished icon in an exercise. Fill it from the Inspector. |
| **Operator** | The action inside an icon (for example `int/add` or `core/print`). |
| **Inspector** | The right panel that explains and edits the selected icon. |
| **Revision** | A saved snapshot of your drawing. Old revisions are never lost. |
| **L0 / L1 / L2 / L3** | Four ways to look at the same graph: overview, silhouette, details, live run. |
| **Calm mode** | Hides technical extras so the drawing and next action stay clear. |
| **Theme** | How the workspace looks; it never changes the program. |

You do **not** need to write code or learn a syntax. All actions are chosen from
menus and buttons.

## Optional — keyboard shortcuts

| Key | Action |
| - | - |
| `N` | Next step |
| `F` | Finish |
| `R` | Reset run |
| `0`–`3` | Observation depth L0–L3 |
| `G` | Focus mode |
| `C` | Calm mode |
| `L` | Switch language (English/中文) |
| `T` | Cycle theme |
| `Ctrl+Z` | Undo last edit |
| `?` | Help |
| `Esc` | Close a dialog / deselect |

## Troubleshooting

| What you see | What to do |
| - | - |
| Installer says “Could not download” | Check your network connection to GitHub and retry; if GitHub is blocked, use the binary method or build locally with `CONTRIBUTING.md`. |
| Installer says “Debian GNU/Linux only” | This build currently supports Debian x86_64 only. |
| Browser does not open after `launch` | Read the terminal output for the `workspace http://127.0.0.1:...` address (it may be a nearby port if 7787 was busy) and paste it into your browser. |
| “command not found” for `ordaxis` | Use the full path: `~/.local/bin/ordaxis launch`, or add `~/.local/bin` to your PATH. |
| The page is blank or shows an error | Reload the page. If it persists, run `~/.local/bin/ordaxis doctor` and include its output in a report. |
| I want to start over | Use **History** / **Undo** inside a program, or **Reset** for runs. Deleting a program asks for confirmation and can keep a recoverable copy in `trash/`. |
| I want to remove the app | Run the curl installer with `--uninstall` (see README); the program and its runtime cache are removed, while your projects and notes stay in `~/.local/share/ordaxis`. |
| Text is too small | Press **Aa** to enlarge, **Focus** to hide side panels, or switch to **High contrast**. |
| Too much on screen | Press **Calm**. It hides metadata and advanced panels; press again to restore. |

## Where to go next

* [README.md](../README.md) — project overview and the two installation methods.
* [MANUAL.md](../MANUAL.md) — full workspace reference, refactoring, CLI and MCP.
* [docs/VISION.md](VISION.md) — scope, design rationale, target-user study status and limits.
* [docs/PRIVACY.md](PRIVACY.md) — where your data lives and how to delete it.
* [CONTRIBUTING.md](../CONTRIBUTING.md) — for developers who want to build from source.
