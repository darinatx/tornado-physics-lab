/**
 * Runs the small part of GLSL that our ground's road drawing is written in, so that a test can ask the shader's own text for a pixel's color
 * without a graphics card. Whole numbers are BigInt, so that they divide as the shader's do; a vector is an array, a matrix its columns.
 */
type V = number | bigint | boolean | V[];
type Env = Map<string, V>;
type Ex = (e: Env) => V;
type St = (e: Env) => { done: V } | "break" | "continue" | undefined;
interface Fn {
  params: { name: string; out: boolean }[];
  body: St;
}
const TYPES = new Set(["void", "float", "int", "bool", "vec2", "vec3", "vec4", "ivec2", "ivec4", "mat2"]);
const SIZE: Record<string, number> = { vec2: 2, vec3: 3, vec4: 4, ivec2: 2, ivec4: 4 };
const SWIZZLE: Record<string, number> = { x: 0, y: 1, z: 2, w: 3, r: 0, g: 1, b: 2, a: 3 };
const LEVELS = [["||"], ["&&"], ["=="], ["!="], ["<", ">", "<=", ">="], ["&"], [">>"], ["+", "-"], ["*", "/", "%"]];

const each = (f: (...v: number[]) => number) => (...a: V[]): V => {
  const n = a.find(Array.isArray)?.length;
  return n === undefined ? f(...(a as number[])) : Array.from({ length: n }, (_, k) => f(...a.map((v) => (Array.isArray(v) ? v[k] : v) as number)));
};
const dot = (a: V, b: V) => (a as number[]).reduce((s, v, k) => s + v * (b as number[])[k]!, 0);
const BUILT: Record<string, (...a: V[]) => V> = {
  abs: each(Math.abs), floor: each(Math.floor), fract: each((v) => v - Math.floor(v)), sin: each(Math.sin), sqrt: each(Math.sqrt),
  step: each((e, v) => (v < e ? 0 : 1)), clamp: each((v, a, b) => Math.min(Math.max(v, a), b)), mix: each((a, b, t) => a + (b - a) * t),
  smoothstep: each((a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }),
  min: (a, b) => (typeof a === "bigint" ? (a < (b as bigint) ? a : b) : typeof (a as V[])[0] === "bigint" ? (a as bigint[]).map((v, k) => (v < (b as bigint[])[k]! ? v : (b as bigint[])[k]!)) : each(Math.min)(a, b)),
  max: each(Math.max), dot, length: (a) => Math.sqrt(dot(a, a)),
  determinant: (m) => { const [a, b] = m as number[][]; return a![0]! * b![1]! - a![1]! * b![0]!; },
};
const make = (type: string, a: V[]): V => {
  const num = (v: V) => (typeof v === "boolean" ? Number(v) : Number(v as number));
  if (type === "float") return num(a[0]!);
  if (type === "int") return BigInt(Math.trunc(num(a[0]!)));
  if (type === "mat2") return a;
  const flat = a.flat() as V[];
  const all = flat.length === 1 ? Array<V>(SIZE[type]!).fill(flat[0]!) : flat.slice(0, SIZE[type]);
  return all.map((v) => (type[0] === "i" ? BigInt(Math.trunc(num(v))) : num(v)));
};
const math = (op: string, a: V, b: V): V => {
  if (Array.isArray(a) || Array.isArray(b)) return Array.from({ length: ((Array.isArray(a) ? a : b) as V[]).length }, (_, k) => math(op, Array.isArray(a) ? a[k]! : a, Array.isArray(b) ? b[k]! : b));
  if (typeof a !== typeof b) throw new Error(`${typeof a} ${op} ${typeof b}`);
  const [x, y] = [a as number, b as number];
  switch (op) {
    case "+": return x + y;
    case "-": return x - y;
    case "*": return x * y;
    case "/": return x / y;
    case "%": return x % y;
    case "&": return x & y;
    case ">>": return x >> y;
    case "<": return x < y;
    case ">": return x > y;
    case "<=": return x <= y;
    case ">=": return x >= y;
    case "==": return x === y;
    default: return x !== y;
  }
};

/** The shader's functions by name; `host`: what it reads from outside (uniforms by value, `texelFetch`). */
export function glsl(source: string, host: { values: Record<string, V>; texelFetch(texture: V, at: number[]): number[] }): (name: string, ...args: V[]) => V {
  const tokens = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, " ").match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|\w+|[-+*/]=|\+\+|&&|\|\||[<>=!]=|>>|\S/g)!;
  const globals: Env = new Map(Object.entries(host.values));
  const fns = new Map<string, Fn>();
  let at = 0;
  const is = (t: string) => tokens[at] === t && !!++at;
  const need = (t: string) => {
    if (!is(t)) throw new Error(`"${t}" expected at: ${tokens.slice(at, at + 12).join(" ")}`);
  };
  const call = (name: string, args: V[]): { value: V; env: Env } => {
    const f = fns.get(name)!;
    const env: Env = new Map(f.params.map((p, k) => [p.name, args[k]!]));
    const r = f.body(env);
    return { value: r && typeof r === "object" ? r.done : 0, env };
  };
  const get = (e: Env, n: string): V => {
    const v = e.get(n) ?? globals.get(n);
    if (v === undefined) throw new Error(`no ${n}`);
    return v;
  };
  const set = (e: Env, n: string, v: V) => (e.has(n) || !globals.has(n) ? e : globals).set(n, v);

  function unary(): Ex {
    if (is("-")) { const a = unary(); return (e) => { const v = a(e); return Array.isArray(v) ? v.map((q) => -(q as number)) : -(v as number); }; }
    if (is("!")) { const a = unary(); return (e) => !a(e); }
    const t = tokens[at++]!;
    let ex: Ex;
    if (t === "(") { ex = expression(); need(")"); }
    else if (/^[\d.]/.test(t)) { const v: V = /[.e]/.test(t) ? Number(t) : BigInt(t); ex = () => v; }
    else if (t === "true" || t === "false") ex = () => t === "true";
    else if (is("(")) {
      const args: Ex[] = [];
      const names: string[] = [];
      while (!is(")")) { names.push(tokens[at]!); args.push(expression()); is(","); }
      ex = (e) => {
        const v = args.map((a, k) => (fns.get(t)?.params[k]?.out ? 0 : a(e)));
        if (TYPES.has(t)) return make(t, v);
        if (t === "texelFetch") return host.texelFetch(v[0]!, (v[1] as bigint[]).map(Number));
        if (!fns.has(t)) return BUILT[t]!(...v);
        const r = call(t, v);
        fns.get(t)!.params.forEach((p, k) => p.out && set(e, names[k]!, r.env.get(p.name)!));
        return r.value;
      };
    } else ex = (e) => get(e, t);
    for (;;) {
      const a = ex;
      if (is(".")) { const ks = [...tokens[at++]!].map((c) => SWIZZLE[c]!); ex = (e) => { const v = a(e) as V[]; return ks.length === 1 ? v[ks[0]!]! : ks.map((k) => v[k]!); }; }
      else if (is("[")) { const k = expression(); need("]"); ex = (e) => (a(e) as V[])[Number(k(e))]!; }
      else return ex;
    }
  }
  function binary(level: number): Ex {
    if (level === LEVELS.length) return unary();
    let a = binary(level + 1);
    while (LEVELS[level]!.includes(tokens[at]!)) {
      const op = tokens[at++]!;
      const [l, r] = [a, binary(level + 1)];
      a = op === "&&" ? (e) => l(e) && r(e) : op === "||" ? (e) => l(e) || r(e) : (e) => math(op, l(e), r(e));
    }
    return a;
  }
  function expression(): Ex {
    const c = binary(0);
    if (!is("?")) return c;
    const a = expression();
    need(":");
    const b = expression();
    return (e) => (c(e) ? a(e) : b(e));
  }
  /** A declaration, an assignment or a count up, without its semicolon. */
  function simple(): St {
    is("const");
    if (TYPES.has(tokens[at]!)) {
      at++;
      const n = tokens[at++]!;
      const v = is("=") ? expression() : () => 0;
      return (e) => void e.set(n, v(e));
    }
    const n = tokens[at++]!;
    const op = tokens[at++]!;
    if (op === "++") return (e) => void set(e, n, (get(e, n) as bigint) + 1n);
    const v = expression();
    return (e) => void set(e, n, op === "=" ? v(e) : math(op[0]!, get(e, n), v(e)));
  }
  function statement(): St {
    if (is("{")) {
      const all: St[] = [];
      while (!is("}")) all.push(statement());
      return (e) => { for (const s of all) { const r = s(e); if (r) return r; } return undefined; };
    }
    if (is("if")) {
      need("(");
      const c = expression();
      need(")");
      const a = statement();
      const b = is("else") ? statement() : null;
      return (e) => (c(e) ? a(e) : b?.(e));
    }
    if (is("for")) {
      need("(");
      const first = simple();
      need(";");
      const c = expression();
      need(";");
      const next = simple();
      need(")");
      const body = statement();
      return (e) => {
        for (first(e); c(e); next(e)) { const r = body(e); if (r === "break") break; if (r && r !== "continue") return r; }
        return undefined;
      };
    }
    if (is("return")) { const v = expression(); need(";"); return (e) => ({ done: v(e) }); }
    if (is("continue")) { need(";"); return () => "continue"; }
    const s = simple();
    need(";");
    return s;
  }
  while (at < tokens.length) {
    if (is("uniform")) { at += 2; need(";"); continue; }
    if (tokens[at] === "const") { const s = simple(); need(";"); s(globals); continue; }
    at++;
    const name = tokens[at++]!;
    if (is(";")) { globals.set(name, 0); continue; }
    need("(");
    const params: Fn["params"] = [];
    while (!is(")")) { const out = is("out"); at++; params.push({ name: tokens[at++]!, out }); is(","); }
    fns.set(name, { params, body: statement() });
  }
  return (name, ...args) => call(name, args).value;
}
