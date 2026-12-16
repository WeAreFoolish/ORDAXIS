// Structural program diff and impact preview.
//
// This is derived only from the authoritative graph objects; it never feeds
// back into program semantics. It supports project-wide refactoring previews
// and the workspace history comparison.

import { type Program, type Unit, unitById, walkBlocks } from "./ir.ts";
import { canonicalJson } from "./value.ts";

export interface SignatureChange {
  unit: string;
  before: string;
  after: string;
}

export interface ImpactCall {
  unit: string;
  block: string;
  target: string;
  before?: string;
  after?: string;
  reason?: "retargeted" | "signature-changed" | "removed-target" | "added-target" | "removed-call";
}

export interface ProgramDiff {
  units: { added: string[]; removed: string[]; changed: string[] };
  blocks: { added: string[]; removed: string[]; changed: string[] };
  signatures: SignatureChange[];
  impact: ImpactCall[];
  summary: string;
}

function sigOf(u: Unit): string {
  return canonicalJson({ params: u.params, result: u.result });
}

function blockMap(p: Program): Map<string, { unit: string; text: string }> {
  const m = new Map<string, { unit: string; text: string }>();
  for (const u of p.units) {
    walkBlocks(u.body, (b) => {
      m.set(b.id, { unit: u.id, text: canonicalJson(b) });
    });
  }
  return m;
}

export function diffPrograms(a: Program, b: Program): ProgramDiff {
  const ua = new Map(a.units.map((u) => [u.id, canonicalJson(u)]));
  const ub = new Map(b.units.map((u) => [u.id, canonicalJson(u)]));
  const units = { added: [] as string[], removed: [] as string[], changed: [] as string[] };
  for (const id of ub.keys()) {
    if (!ua.has(id)) units.added.push(id);
    else if (ua.get(id) !== ub.get(id)) units.changed.push(id);
  }
  for (const id of ua.keys()) if (!ub.has(id)) units.removed.push(id);

  const ba = blockMap(a);
  const bb = blockMap(b);
  const blocks = { added: [] as string[], removed: [] as string[], changed: [] as string[] };
  for (const [id, v] of bb) {
    const old = ba.get(id);
    if (!old) blocks.added.push(id);
    else if (old.text !== v.text) blocks.changed.push(id);
  }
  for (const id of ba.keys()) if (!bb.has(id)) blocks.removed.push(id);

  const signatures: SignatureChange[] = [];
  for (const id of new Set([...ua.keys(), ...ub.keys()])) {
    const u1 = unitById(a, id);
    const u2 = unitById(b, id);
    if (!u1 || !u2) continue;
    const s1 = sigOf(u1);
    const s2 = sigOf(u2);
    if (s1 !== s2) signatures.push({ unit: id, before: s1, after: s2 });
  }

  const sigChanged = new Set(signatures.map((s) => s.unit));
  const removedUnits = new Set(units.removed);
  const addedUnits = new Set(units.added);
  const callMap = (p: Program): Map<string, { unit: string; target: string }> => {
    const m = new Map<string, { unit: string; target: string }>();
    for (const u of p.units) {
      walkBlocks(u.body, (blk) => {
        if (blk.k === "call") m.set(blk.id, { unit: u.id, target: blk.unit });
      });
    }
    return m;
  };
  const ca = callMap(a);
  const cb = callMap(b);
  const impact: ImpactCall[] = [];
  for (const block of new Set([...ca.keys(), ...cb.keys()])) {
    const oldCall = ca.get(block);
    const newCall = cb.get(block);
    if (oldCall && newCall) {
      if (oldCall.target !== newCall.target) {
        impact.push({ unit: newCall.unit, block, target: newCall.target, before: oldCall.target, after: newCall.target, reason: "retargeted" });
      } else if (sigChanged.has(oldCall.target)) {
        impact.push({ unit: newCall.unit, block, target: newCall.target, before: oldCall.target, after: newCall.target, reason: "signature-changed" });
      } else if (removedUnits.has(oldCall.target)) {
        impact.push({ unit: newCall.unit, block, target: oldCall.target, before: oldCall.target, after: newCall.target, reason: "removed-target" });
      }
    } else if (!oldCall && newCall) {
      if (addedUnits.has(newCall.target)) {
        impact.push({ unit: newCall.unit, block, target: newCall.target, after: newCall.target, reason: "added-target" });
      }
    } else if (oldCall && !newCall) {
      if (removedUnits.has(oldCall.target) || sigChanged.has(oldCall.target) || blocks.changed.includes(block) || blocks.removed.includes(block)) {
        impact.push({ unit: oldCall.unit, block, target: oldCall.target, before: oldCall.target, reason: "removed-call" });
      }
    }
  }
  const parts: string[] = [];
  if (units.added.length) parts.push("units+" + units.added.join(","));
  if (units.removed.length) parts.push("units-" + units.removed.join(","));
  if (units.changed.length) parts.push("units~" + units.changed.join(","));
  if (blocks.added.length) parts.push("blocks+" + blocks.added.join(","));
  if (blocks.removed.length) parts.push("blocks-" + blocks.removed.join(","));
  if (blocks.changed.length) parts.push("blocks~" + blocks.changed.join(","));
  if (signatures.length) parts.push("signatures~" + signatures.map((s) => s.unit).join(","));
  return {
    units: { added: units.added.sort(), removed: units.removed.sort(), changed: units.changed.sort() },
    blocks: { added: blocks.added.sort(), removed: blocks.removed.sort(), changed: blocks.changed.sort() },
    signatures,
    impact: impact.sort((x, y) => x.unit.localeCompare(y.unit) || x.block.localeCompare(y.block)),
    summary: parts.join(" ") || "no structural change",
  };
}
