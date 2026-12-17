# ORDAXIS V5.4.2 — A Gentle Manual

**For someone who does not write programs.**
No previous experience is needed. You will not be asked to read or write code.

This manual is built for short sessions and for stopping in the middle. There are
markers that say **Stop here**. Use them. Nothing is lost when you stop: the
workspace remembers your place, the files remember your work, and every change can
be revisited.

> **If you read only one page, read Part 0.** It takes about three minutes.

---

## A note before you begin

You do not have to hold the whole system in your head. ORDAXIS is designed so that
you can look at one picture, take one step, and leave. The screen does not count
down, does not send notifications, and does not pressure you to continue.

Some words in this manual are explained where they first appear, and all of them
are collected in **Part 9 — Words**. If a sentence feels dense, skip it and look
at the picture; the pictures carry the same information.

Mistakes are safe here. Changes are saved as numbered **revisions**, and you can
return to an earlier one. Exercises can be attempted again. Closing a tab or the
whole terminal does not delete your work.

---

# Part 0 · Start here (3 minutes)

**Complete beginner?** The most concrete, zero-coding walkthrough is
[docs/ONBOARDING.md](docs/ONBOARDING.md). This manual is the full reference.

ORDAXIS installs in only two supported ways: the curl script or the
precompiled Debian x86_64 binary (see [README.md](README.md)). Both need no
Node.js and no build step.

### Step 1 — Launch the workspace

After installing, double-click the **ORDAXIS** icon in your applications menu,
or run:

```bash
~/.local/bin/ordaxis launch
```

`launch` starts the local engine and opens your browser automatically. If you
downloaded the binary directly, run `./ordaxis-linux-x64 launch`. You should see:

```
ORDAXIS 5.4.2 ready
  workspace  http://127.0.0.1:7787
  ...
```

If your browser did not open, paste that address into the browser.

### Step 2 — Take one step

Click **Next step** once.

*The program advances one icon and the output strip updates. The drawing stays at
your chosen depth (L1 by default); press **L3** when you want the warm running
outline and live values.*

### Step 3 — Stop if you like

You are done with the first session. Close the browser tab. To stop the engine,
click the Terminal where `launch` is running and press **Ctrl+C**, or simply
leave it running.

> **Stop here.** You have seen ORDAXIS run a program. That is the core of the whole
> system.

# Part 1 · What ORDAXIS is (plain language)

ORDAXIS is a **notebook for algorithms** where the algorithm is a picture.

An algorithm is a finite list of unambiguous steps that turns an input into a
result: “add these numbers”, “find the largest”, “sort this list”. In ordinary
programming you describe those steps in text, and one missing bracket can ruin
everything. In ORDAXIS you build the steps out of a small set of shapes.

There are three ideas to hold:

1. **Shapes with a job.** A rectangle does something (“add one to `i`”). A
   hexagonal bar with a question starts a decision. A bar marked with a wedge is
   the start or end of a loop. An arrow means “continue here”.
2. **Lines show order.** Follow a line from top to bottom. A branch opens to the
   side and comes back. A loop repeats the side column and returns.
3. **The machine steps.** A program is not a picture of a program; it *is* the
   program. The machine walks the shapes one at a time. That is why the drawing
   cannot lie: the same structure is what runs.

Everything else in the product serves those three ideas: a checker that finds
structural mistakes, a formal identity for every revision, a self-description,
and a way for an agent or a person to inspect and edit the same graph.

### Why there is no code field

ORDAXIS deliberately has no place to type source code. Each shape names a
**operator** from a fixed, documented list, and its arguments are chosen from
names, literal values, and other operators. This was a response to an earlier
version whose free-wired graph became visually tangled. Here the drawing is
regular by construction.

---

# Part 2 · The screen, one piece at a time

Look at one area at a time. You do not need to understand the others yet.


### Left side — Programs and Exercises

This is the shelf. **Programs** are complete graphs. **Exercises** are graphs with
one deliberately unfilled shape. **System** holds the self-check. Click any title
to open it. The line under a title says how many icons it has and which revision
you are looking at.

### Middle — the drawing

This is the program. You can:

* **select a shape** with a click (it gets a blue outline),
* **drag the background** to move the drawing,
* **scroll** to zoom,
* press **fit** (bottom right) to see the whole picture.

The four buttons **L0 · L1 · L2 · L3** change how much detail is shown, never what
the program means.

### Right side — the Inspector

When a shape is selected, this panel explains it: the rule it follows, its type,
the exact operator and its arguments, and the place to edit them. When nothing is
selected, it shows the program’s identity and history.

### Bottom — the run controls

**Next step** advances one shape. **25 steps** advances in a small batch.
**Finish** runs to the end. **Reset** puts the run back to the beginning. The
output strip shows what the program printed; the variables strip shows the values
it is holding.

### Top — language, focus, help

**English / 中文** switches the interface. **Focus** hides both side panels so only
the drawing remains. **?** opens a short help card. On a narrow window or high
zoom the program list and Inspector move below the drawing instead of disappearing.

> **You cannot break anything by looking.** Selecting shapes and changing depth do
> not edit the program. Editing is a separate, deliberate action in the Inspector.

---

# Part 3 · Your first run (5 minutes)


1. If the workspace just opened, the program **Start here — sum 1..n** is already
   selected. If not, click it on the left.
2. Press **Next step** once. The first print runs and the output appears. Press
   **L3** if you want to watch the running shape and live values.
3. Press **Next step** four more times, slowly. You are watching the machine enter
   the `sum` unit: at L3 the unit name at the top becomes **sum**, the amber
   outline follows the current shape, and the variables show `n` and `total`.
4. Press **Finish**. The output ends with `55`.
5. Press **Reset** to put it back.

*The text “sum(10) = 55” is the program’s actual result. The machine really added
the numbers; nothing is faked for display.*

> **Stop here.** You have run and observed a program.

---

# Part 4 · The four depths (5 minutes)

The depth buttons are the “zoom of meaning”. Try them in order on the same program.

| Button | What you see | When it helps |
| - | - | - |
| **L0** | The program as a map of units (boxes with arrows between them) | Understand the overall shape |
| **L1** | The silhouettes: shapes and short titles | See the algorithm without detail |
| **L2** | Adds arguments, types, rule names, ports and line labels | Check what a shape actually does |
| **L3** | Adds the running position, step counts and live values | Watch and debug a run |

Switch between L1 and L2 a few times. The hash in the bottom bar does **not**
change. This is the promise: depth changes what you see, not what the program is.

> **Stop here.** You can now choose the amount of detail you want.

---

# Part 5 · An exercise (10 minutes)


1. In the left list, click **Exercise 1 — complete the sum**.
2. One shape is dashed and tinted even at L1. Click it.
3. The Inspector says **Fill the blank** and offers a short list. Choose
   `int/add`.
4. The Inspector now shows `int/add` as the primary operator (its rule, type and
   signature are tucked under **Details**). Press **Run the checks** (in the
   Inspector, under Exercise).
5. Three lines appear under “All checks passed”: `[0] → 0`, `[5] → 15`,
   `[100] → 5050`.

If a check fails, choose a different operator and run again. Nothing is
punished, and no attempt is counted. The exercise is graded by actually running
the graph, not by comparing text.

**Exercise 2** uses the same idea for Euclid’s greatest common divisor. The blank
is the remainder step; `int/mod` is the operator that keeps the invariant.

> **Stop here.** You have edited a graph by choosing an operator, and the graph
> proved the answer by running.

---

# Part 5b · Building a program from a blank page

You are not limited to the supplied programs.

1. In the Inspector press **New program**; give it an id and English/Chinese title.
2. In the **Units** section press **New unit** (or edit `main`). Set the title,
   add parameter rows (name + type dropdown) and choose the result type from
   dropdowns (including `List` with an element type).
3. Select an icon and press **Insert a step** / **Insert a step before**. Choose
   Action (common operators first, expandable to all), Call, Return, Question,
   Loop or Case.
4. Select a Question/Loop/Case: its **Branches** section has an **Add icon**
   button for every arm, including arms that are still empty.
5. Arguments are built from literals, names and pure operators. Lists and records
   use visual rows (add/remove item or key) instead of JSON text; integers can
   have any number of digits.
6. Every change is an atomic revision. Run with **Next step** or **Finish**; use
   **Stop** to interrupt a long run without blocking the page. **Ctrl+Z** (or
   **Undo**) reverts the last edit immediately.
7. **Export project** saves a `.ordpkg` package with every program and its
   revision history; **Import project** brings one back (choose skip, rename or
   replace on conflicts). **Embed component** copies another program's units into
   the current graph so you can call them like built-in units. **Delete program**
   removes one program (with confirmation) and its revisions/session references;
   you can optionally keep a recoverable copy in `trash/`.

> **Stop here.** You have created and run a program from a blank page.

---

# Part 6 · Pausing, returning, and not losing your place

ORDAXIS is built for interruptions.

### The note

At the bottom of the Inspector there is **Where I stopped**. Write one line:

> *“Filled the sum exercise. Next: try Exercise 2.”*

Press **Save note**. It is stored with your position.

### The resume card

Close the tab. Open `http://127.0.0.1:7787` again. At the top of the left rail you
should see **Continue where you stopped**, with the step number. Press
**Continue** to return to the same step, or **Start over**.

Continue is offered for pure programs. If you edited the graph after stopping,
the card still appears and says the graph changed; **Continue** starts the
current graph again safely. Programs that call the network, write persistent
state or modify their own graph are not replayed silently; start a new run for
those. Typing in **Where I stopped** also has three one-click quick phrases.

The workspace also remembers the program, the unit, the depth, the language and
the selected shape.

### History and undo

Press **Undo** or **Ctrl+Z** to revert the last edit immediately. Open any
program and click **History** in the Inspector to see every revision with its
number, author and summary; **Revert** copies an earlier revision forward as a
new one. **Aa** toggles larger text. Engine details (rule ids, signatures,
scope) are under **Details** in the Inspector.

### Focus, Calm mode and language

**Focus** removes the side panels; press it again to return. **Calm** in the
header hides hashes, technical tags, rule/signature panels and extra metadata so
only the drawing, the next action and your note remain; press it again to return
to the full workspace. **中文** switches the interface and the notes in the
programs. All three are safe at any time and are remembered.

The resume card also shows the note you left, so you do not have to reconstruct
what you were doing. When a run is paused, **Continue** returns to the exact
step; pure programs can replay, while programs with external effects or live
self-modification are never replayed silently. Time spent away from the
workspace is never charged to a paused run's budget.

### Themes

Choose a theme in the header **Theme** selector, or press `T` to cycle:

* **Minimal** (default) — warm paper, quiet accents, lowest visual load.
* **Dark geek** — deep slate workspace, cyan accents, monospace details, dark
  native controls and scrollbars.
* **Follow system** — automatically matches your desktop light/dark preference.
* **High contrast** — white/black/blue with thicker graph strokes.

The theme is saved with your session. Switching themes never changes a program
or its hash. Native controls and scrollbars follow the theme via
`color-scheme`; graph and canvas colors follow `light-dark()` palette tokens.

### Refactoring and finding things

When no icon is selected, the Inspector offers one-click actions:

* **Simplify constants** — replace constant pure expressions using their
  mathematical laws; the preview lists before → after, and Calm mode hides the
  formal law lines.
* **Search project** — find text across programs, units, icons, operators,
  notes and expressions; click a result to jump there.
* **Rename program** — change the id or bilingual title without losing history.
* On a unit row: **Rename unit** updates calls and component references.
* On an icon: **Duplicate icon** copies it (and its branch structure) so you can
  adapt rather than retype.
* On an embedded component: **Resync component** pulls the current source
  program into the embedded copy.
* In **History**: compare any revision with the current head to see structural
  changes and affected call sites; use **Older revisions** to page through long
  histories.

### If you feel overwhelmed

Press **Focus**, choose **L1**, and take one step. If that is too much, just look.
Then close the tab. The note and the revision are already saved.

> **Stop here.** You can leave at any point and return without reconstructing the
> context in your head.

---

# Part 7 · If something goes wrong

Find the symptom; do only the small action beside it.

| What you see | What to do |
| - | - |
| `command not found` | Use the full path `~/.local/bin/ordaxis launch`, or add `~/.local/bin` to your PATH. For a directly downloaded binary use `./ordaxis-linux-x64 launch`. |
| “port 7787 is already in use” | `launch` automatically tries nearby ports 7788–7817 and prints the workspace address it chose; open that address. `serve --port` reports the conflict without a stack trace—choose another `--port` or stop the old process. |
| The browser page is blank | Wait three seconds and reload. Check that the Terminal still shows “ready”. |
| I closed the Terminal | Start the workspace again. The programs and notes are on disk. |
| I want to undo an edit | Open **History** in the Inspector and press **Revert** on an earlier revision. |
| The drawing is too dense | Press **L1**, then **Focus**. The whole shape fits. |
| I have to stop right now | Type one line in **Where I stopped**, press **Save note**, close the tab. You can continue later. |
| A network program freezes the app briefly | `net/get` is synchronous and can block the process up to about 7 seconds per hop; wait for it to finish or run network programs separately. |

**One rule:** do not delete folders by hand. The app has safe ways to revert
revisions and reset stored state. Deleting a data folder destroys notes and revisions.

---

# Part 8 · Small sessions, low pressure

You do not need a long stretch of concentration. These plans are enough.

### A five-minute session

* Open the workspace.
* Press **Next step** three times.
* Read the output.
* Close. Done.

### A ten-minute session

* Open **Exercise 1**.
* Choose one operator.
* Press **Run the checks**.
* Leave the note “next: try Exercise 2”.

### A twenty-minute session

* Open a program, press **Next step** three times, and read the output.
* Try one exercise or one blank-page step.

### When concentration is low

* Use **L0** or **L1** only; do not edit.
* Use **Focus** to remove the side panels.
* Read one program’s title and one shape’s explanation.
* There is no streak, no score and no timer. Missing a day costs nothing.

---

# Part 9 · Words used in this manual

* **Graph** — a set of shapes connected by lines, used as a program.
* **Icon / shape** — one step in the drawing.
* **Flow / line** — the order in which the machine moves.
* **Unit** — a named part of a program, like a chapter or a function.
* **Operator** — a named, fixed operation (add, compare, fetch a page, save a value).
* **Action** — a shape that performs an operator.
* **Question** — a two-way branch; the answer chooses the path.
* **Loop** — a part that repeats while a test is true.
* **Run** — one execution of a program.
* **Step** — one shape executed by the machine.
* **Depth (L0–L3)** — how much detail is shown; it never changes the program.
* **Revision** — a numbered saved version of a program.
* **Hash** — a short fingerprint of a revision; equal hashes mean the same graph.
* **Inspector** — the right-hand panel that explains and edits a selected shape.

---

# Part 10 · Command card

Installed curl/binary command: `~/.local/bin/ordaxis` (or `./ordaxis-linux-x64`
if downloaded directly).

| Command | What it does |
| - | - |
| `ordaxis launch` | Start workspace and open browser (desktop icon does this) |
| `ordaxis serve` | Start workspace at `http://127.0.0.1:7787` without opening a browser |
| `ordaxis export FILE.ordpkg` | Export all programs with revisions |
| `ordaxis import FILE.ordpkg` | Import a project package (`--conflict skip\|rename\|replace`) |
| `ordaxis optimize ID` | Show traceable constant-folding optimization; add `--apply` to save a revision |
| `ordaxis search TEXT` | Search across all programs |
| `ordaxis delete ID --yes [--trash]` | Delete one program (optional recoverable copy) |
| `ordaxis refactor KIND FROM TO --apply` | Preview/apply project-wide `rename-unit` or `rename-var-all` |
| `ordaxis diff ID --from N --to M` | Structural diff and call-site impact |
| `ordaxis rename ID --new-id NEW` | Rename a program while preserving history |
| `ordaxis doctor` | Check Debian/runtime environment and warn about old installs |

Uninstall the runtime and verified runtime cache (projects/notes are kept):
`curl -fsSL https://github.com/WeAreFoolish/ORDAXIS/raw/main/install.sh | bash -s -- --uninstall`.
`launch` retries ports 7788–7817 when 7787 is occupied; the binary unpacks into
`~/.cache/ordaxis/<version>-<build>/` with 0700/0600 permissions, verifies every
extracted file's SHA-256 on startup and re-extracts a tampered/incomplete cache.
See `THIRD_PARTY_NOTICES.md` for embedded Node.js/V8/ICU/OpenSSL notices.

**Keyboard in the workspace**

| Key | Action |
| - | - |
| `N` | Next step |
| `F` | Finish |
| `R` | Reset |
| `0`–`3` | Observation depth |
| `G` | Focus mode |
| `C` | Calm mode |
| `L` | Switch language |
| `T` | Cycle themes |
| `?` | Help |
| `Esc` | Close help / clear selection |
| `↑` `↓` | Move the selection between shapes |

**Stopping servers:** click the Terminal that is running the server and press
**Ctrl+C**. Closing the Terminal window also stops it. The browser tab can be
closed at any time.

---

# Where things are kept

* **Programs and revisions:** `~/.local/share/ordaxis` (or the folder set by
  `ORDAXIS_DATA`). Do not edit these by hand.
* **This manual:** `MANUAL.md` (and `MANUAL.zh.md` for Chinese).
* **Beginner tutorial:** `docs/ONBOARDING.md`; **how the system works:** `docs/` (optional).

Everything above is local.

---

## A last word

You do not have to become a programmer to use ORDAXIS. The diagrams are the
programs, the machine steps through them, and the app keeps your place. Take one
shape, one step, one session at a time. When you stop, the work waits for you.
