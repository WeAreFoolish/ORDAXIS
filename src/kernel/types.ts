// Types: the formal sort of every ORDAXIS value.
//
//   T ::= Unit | Int | Bool | Text | List T | Record | Any | α
//
// `Any` is the top of the lattice. `α` is a type variable, instantiated freshly
// per occurrence of an operator. Unification is the only type mechanism; it is
// what the checker uses to decide that a graph is well typed, and the same
// definition is printed to the user in the inspector.

import { isRecordValue, type Value } from "./value.ts";

export type Ty =
  | { k: "Unit" }
  | { k: "Int" }
  | { k: "Bool" }
  | { k: "Text" }
  | { k: "Any" }
  | { k: "Bad" }
  | { k: "List"; of: Ty }
  | { k: "Record" }
  | { k: "Var"; id: number; name: string };

export const UNIT: Ty = { k: "Unit" };
export const INT: Ty = { k: "Int" };
export const BOOL: Ty = { k: "Bool" };
export const TEXT: Ty = { k: "Text" };
export const ANY: Ty = { k: "Any" };
export const BAD: Ty = { k: "Bad" };
export const RECORD: Ty = { k: "Record" };

export function listOfTy(of: Ty): Ty {
  return { k: "List", of };
}

/** Type syntax used in graphs: "Int", "List Text", "List(List Int)", "a". */
export function parseTy(src: string): Ty {
  const s = src.trim();
  if (!s) throw new Error("empty type");
  if (s.startsWith("List")) {
    const rest = s.slice(4).trim();
    if (!rest) throw new Error("List needs an element type: " + src);
    const inner = rest.startsWith("(") && rest.endsWith(")") ? rest.slice(1, -1) : rest;
    return listOfTy(parseTy(inner));
  }
  switch (s) {
    case "Unit":
    case "·":
      return UNIT;
    case "Int":
      return INT;
    case "Bool":
      return BOOL;
    case "Text":
      return TEXT;
    case "Any":
      return ANY;
    case "Record":
      return RECORD;
  }
  if (/^[a-z][a-z0-9]*$/.test(s)) return { k: "Var", id: -1, name: s };
  throw new Error("unknown type: " + src);
}

export function showTy(t: Ty): string {
  switch (t.k) {
    case "List":
      return "List " + (t.of.k === "List" || t.of.k === "Var" ? "(" + showTy(t.of) + ")" : showTy(t.of));
    case "Var":
      return /^[a-z]/.test(t.name) ? t.name : "α" + t.id;
    case "Bad":
      return "Invalid";
    default:
      return t.k;
  }
}

export function tyOfValue(v: Value): Ty {
  if (v === null) return UNIT;
  if (typeof v === "boolean") return BOOL;
  if (typeof v === "bigint") return INT;
  if (typeof v === "string") return TEXT;
  if (isRecordValue(v)) return RECORD;
  if (v.length === 0) return listOfTy(ANY);
  let acc: Ty = tyOfValue(v[0] as Value);
  if (acc.k === "Bad") return BAD;
  for (let i = 1; i < v.length; i++) {
    const next = tyOfValue(v[i] as Value);
    if (next.k === "Bad") return BAD;
    const merged = joinTypes(acc, next);
    if (!merged || merged.k === "Bad") return BAD;
    acc = merged;
  }
  return listOfTy(acc);
}

function joinTypes(a: Ty, b: Ty): Ty | null {
  const s = new Map<number, Ty>();
  return unify(a, b, s) ? resolve(a, s) : null;
}

export type Subst = Map<number, Ty>;

export function resolve(t: Ty, s: Subst): Ty {
  let cur = t;
  while (cur.k === "Var" && s.has(cur.id)) {
    const next = s.get(cur.id) as Ty;
    if (next === cur) break;
    cur = next;
  }
  if (cur.k === "List") return listOfTy(resolve(cur.of, s));
  return cur;
}

let freshCounter = 0;
export function freshVar(name = "?"): Ty {
  freshCounter += 1;
  return { k: "Var", id: freshCounter, name };
}

/** Instantiate the lowercase type variables of a signature. */
export function instantiateAll(ts: Ty[]): Ty[] {
  const map = new Map<string, Ty>();
  const walk = (x: Ty): Ty => {
    switch (x.k) {
      case "Var": {
        if (x.id > 0) return x;
        const found = map.get(x.name);
        if (found) return found;
        const v = freshVar(x.name);
        map.set(x.name, v);
        return v;
      }
      case "List":
        return listOfTy(walk(x.of));
      default:
        return x;
    }
  };
  return ts.map(walk);
}

export function unify(a: Ty, b: Ty, s: Subst): boolean {
  const x = resolve(a, s);
  const y = resolve(b, s);
  if (x.k === "Bad" || y.k === "Bad") return false;
  if (x.k === "Any" || y.k === "Any") return true;
  if (x.k === "Var") return bind(x, y, s);
  if (y.k === "Var") return bind(y, x, s);
  if (x.k === "List" && y.k === "List") return unify(x.of, y.of, s);
  return x.k === y.k;
}

function bind(v: Ty & { k: "Var" }, t: Ty, s: Subst): boolean {
  if (t.k === "Var" && t.id === v.id) return true;
  if (occurs(v.id, t, s)) return false;
  s.set(v.id, t);
  return true;
}

function occurs(id: number, t: Ty, s: Subst): boolean {
  const r = resolve(t, s);
  if (r.k === "Var") return r.id === id;
  if (r.k === "List") return occurs(id, r.of, s);
  return false;
}


/** Turn a signature result into a concrete type for display. */
export function concrete(t: Ty, s: Subst): Ty {
  const r = resolve(t, s);
  if (r.k === "Var") return ANY;
  if (r.k === "List") return listOfTy(concrete(r.of, s));
  return r;
}
