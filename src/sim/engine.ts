import type { Program, Instruction, Divide, SetState, Secrete, Die, Orient } from '../opcodes';

export type Vec2 = { x: number; y: number };

export type Cell = {
  id: number;
  pos: Vec2;
  size: number;
  age: number;
  state: string;
  pcp: Vec2;
  alive: boolean;
  tags: Set<string>;
  growthTicksRemaining: number;
  growthRate: number;
};

export type SeedConfig = {
  initialState?: string;
  initialPos?: Vec2;
  initialSize?: number;
};

export type SimulationConfig = {
  steps: number;
  seed?: SeedConfig;
  worldRadius?: number; // soft clamp
  maxCells?: number; // safety cap to avoid runaway exponential growth
};

export type SimulationResult = {
  cells: Cell[];
  steps: number;
};

// --- Signal field (grid-based) ------------------------------------------------
type SignalField = {
  name: string;
  D: number;
  decay: number;
  max?: number;
  width: number;
  height: number;
  cellSize: number; // world units per grid cell (maps [-R,R] to [0,W-1]/[0,H-1])
  data: Float32Array;
  tmp: Float32Array;
};

type Signals = Map<string, SignalField>;

function createField(name: string, D: number, decay: number, opts: { width: number; height: number; worldRadius: number; max?: number }): SignalField {
  const { width, height, worldRadius, max } = opts;
  return {
    name,
    D,
    decay,
    max,
    width,
    height,
    cellSize: (2 * worldRadius) / Math.max(width - 1, 1),
    data: new Float32Array(width * height),
    tmp: new Float32Array(width * height)
  };
}

function worldToGrid(p: Vec2, f: SignalField): { x: number; y: number } {
  const R = (f.width - 1) * 0.5 * f.cellSize;
  const gx = ((p.x + R) / (2 * R)) * (f.width - 1);
  const gy = ((p.y + R) / (2 * R)) * (f.height - 1);
  return { x: Math.max(0, Math.min(f.width - 1, gx)), y: Math.max(0, Math.min(f.height - 1, gy)) };
}

function bilinearSample(f: SignalField, x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, f.width - 1), y1 = Math.min(y0 + 1, f.height - 1);
  const tx = x - x0, ty = y - y0;
  const idx = (ix: number, iy: number) => iy * f.width + ix;
  const v00 = f.data[idx(x0, y0)];
  const v10 = f.data[idx(x1, y0)];
  const v01 = f.data[idx(x0, y1)];
  const v11 = f.data[idx(x1, y1)];
  const v0 = v00 * (1 - tx) + v10 * tx;
  const v1 = v01 * (1 - tx) + v11 * tx;
  return v0 * (1 - ty) + v1 * ty;
}

function gradientAt(f: SignalField, x: number, y: number): Vec2 {
  const x0 = Math.max(0, Math.min(f.width - 2, Math.floor(x)));
  const y0 = Math.max(0, Math.min(f.height - 2, Math.floor(y)));
  const idx = (ix: number, iy: number) => iy * f.width + ix;
  const vL = f.data[idx(x0, y0)];
  const vR = f.data[idx(x0 + 1, y0)];
  const vB = f.data[idx(x0, y0 + 1)];
  const vT = f.data[idx(x0, y0)];
  const dx = (vR - vL) / f.cellSize;
  const dy = (vT - vB) / f.cellSize;
  return { x: dx, y: dy };
}

function diffuseFields(signals: Signals, dt: number) {
  for (const f of signals.values()) {
    const { width: W, height: H, D, decay, data, tmp } = f;
    const alpha = (D * dt) / (f.cellSize * f.cellSize);
    const idx = (x: number, y: number) => y * W + x;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const c = data[idx(x, y)];
        const l = data[idx(Math.max(0, x - 1), y)];
        const r = data[idx(Math.min(W - 1, x + 1), y)];
        const u = data[idx(x, Math.max(0, y - 1))];
        const d = data[idx(x, Math.min(H - 1, y + 1))];
        let next = c + alpha * (l + r + u + d - 4 * c) - decay * dt * c;
        if (f.max !== undefined) next = Math.min(next, f.max);
        tmp[idx(x, y)] = Math.max(0, next);
      }
    }
    data.set(tmp);
  }
}

function depositSignalAt(signals: Signals, name: string, p: Vec2, amount: number) {
  const f = signals.get(name);
  if (!f) return;
  const g = worldToGrid(p, f);
  const x = Math.round(g.x);
  const y = Math.round(g.y);
  const idx = y * f.width + x;
  f.data[idx] += amount;
  if (f.max !== undefined) f.data[idx] = Math.min(f.data[idx], f.max);
}

function sampleSignal(signals: Signals, name: string, p: Vec2): number {
  const f = signals.get(name);
  if (!f) return 0;
  const g = worldToGrid(p, f);
  return bilinearSample(f, g.x, g.y);
}

function signalGrad(signals: Signals, name: string, p: Vec2): Vec2 {
  const f = signals.get(name);
  if (!f) return { x: 0, y: 0 };
  const g = worldToGrid(p, f);
  return gradientAt(f, g.x, g.y);
}

// Extremely small and permissive condition evaluator for v0.1
// Supports: state, size, age, S(name), logical &, |, !, comparisons
function evalCondition(expr: string | undefined, c: Cell, S: (name: string) => number): boolean {
  if (!expr) return true;
  // Safe locals
  const state = c.state;
  const size = c.size;
  const age = c.age;
  const HAS = (tag: string) => c.tags.has(tag);
  try {
    // Replace logical operators to JS equivalents
    const jsExpr = expr.replaceAll('&', '&&').replaceAll('|', '||');
    const fn = new Function('state', 'size', 'age', 'S', 'HAS', `return (${jsExpr});`);
    const res = fn(state, size, age, S, HAS);
    return !!res;
  } catch {
    return false;
  }
}

function orientVector(o: Orient, rng: () => number, gradOf: (signal: string) => Vec2): Vec2 {
  if (o.type === 'RANDOM') {
    const a = rng() * Math.PI * 2;
    return { x: Math.cos(a), y: Math.sin(a) };
  }
  if (o.type === 'VECTOR') {
    const n = Math.hypot(o.x, o.y) || 1;
    return { x: o.x / n, y: o.y / n };
  }
  // GRAD(name)
  const g = gradOf(o.signal);
  const n = Math.hypot(g.x, g.y) || 1;
  return { x: g.x / n, y: g.y / n };
}

function defaultRng(): () => number {
  let s = 1234567;
  return () => {
    // xorshift32
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    // Convert to [0,1)
    return ((s >>> 0) % 1000000) / 1000000;
  };
}

export function simulateProgram(program: Program, cfg: SimulationConfig): SimulationResult {
  const steps = Math.max(0, cfg.steps | 0);
  const rng = defaultRng();
  const cells: Cell[] = [];
  let nextId = 1;
  const worldRadius = cfg.worldRadius ?? 25;
  const maxCells = Math.max(1, cfg.maxCells ?? 2000);

  // Seed single cell
  const seed: Cell = {
    id: nextId++,
    pos: cfg.seed?.initialPos ?? { x: 0, y: 0 },
    size: cfg.seed?.initialSize ?? 1.0,
    age: 0,
    state: cfg.seed?.initialState ?? 'EPI',
    pcp: { x: 1, y: 0 },
    alive: true,
    tags: new Set<string>(),
    growthTicksRemaining: 0,
    growthRate: 0
  };
  cells.push(seed);

  // Pre-scan: split instructions into GLOBAL vs CELL for evaluation order
  const cellOpsRaw: any[] = program.filter((i) => i.scope === 'CELL');
  const globalOps: Instruction[] = program.filter((i) => i.scope === 'GLOBAL');

  // Build signal fields from GLOBAL SIGNAL_DEFINE
  const signals: Signals = new Map();
  for (const op of globalOps) {
    if (op.op === 'SIGNAL_DEFINE') {
      signals.set(
        op.name,
        createField(op.name, op.D, op.decay, {
          width: 128,
          height: 128,
          worldRadius,
          max: op.max
        })
      );
    }
  }

  // Time step defaults
  let dt = 1.0;
  let relaxIters = 0;
  for (const op of globalOps) {
    if (op.op === 'STEP_PARAMS') {
      dt = op.dt;
      relaxIters = Math.max(0, op.lloyd_iters | 0);
    }
  }

  // Simple pairwise repulsion to mimic Voronoi-like spacing
  function relaxPositions(repulsionRadius = 1.0, repulsionStrength = 0.05) {
    const rr = repulsionRadius;
    const rr2 = rr * rr;
    for (let i = 0; i < cells.length; i++) {
      const ci = cells[i];
      if (!ci.alive) continue;
      let dxSum = 0;
      let dySum = 0;
      for (let j = 0; j < cells.length; j++) {
        if (i === j) continue;
        const cj = cells[j];
        if (!cj.alive) continue;
        const dx = ci.pos.x - cj.pos.x;
        const dy = ci.pos.y - cj.pos.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0 && d2 < rr2) {
          const d = Math.sqrt(d2);
          const w = (rr - d) / rr; // 1 near zero distance, 0 at rr
          const k = repulsionStrength * w;
          dxSum += (dx / (d || 1)) * k;
          dySum += (dy / (d || 1)) * k;
        }
      }
      // integrate small displacement
      ci.pos.x += dxSum * dt;
      ci.pos.y += dySum * dt;
      // keep inside world
      const r = Math.hypot(ci.pos.x, ci.pos.y);
      if (r > worldRadius) {
        const k = worldRadius / r;
        ci.pos.x *= k;
        ci.pos.y *= k;
      }
    }
  }

  // Resolve overlapping discs by pushing pairs apart along center lines
  function resolveOverlaps(iterations = 4) {
    for (let it = 0; it < iterations; it++) {
      for (let i = 0; i < cells.length; i++) {
        const ci = cells[i];
        if (!ci.alive) continue;
        for (let j = i + 1; j < cells.length; j++) {
          const cj = cells[j];
          if (!cj.alive) continue;
          const dx = cj.pos.x - ci.pos.x;
          const dy = cj.pos.y - ci.pos.y;
          const d2 = dx * dx + dy * dy;
          const minDist = ci.size + cj.size;
          if (d2 < minDist * minDist) {
            const d = Math.max(Math.sqrt(Math.max(d2, 1e-8)), 1e-8);
            const overlap = minDist - d;
            const ux = dx / d;
            const uy = dy / d;
            const push = overlap * 0.5;
            cj.pos.x += ux * push;
            cj.pos.y += uy * push;
            ci.pos.x -= ux * push;
            ci.pos.y -= uy * push;
            // clamp to world
            let r = Math.hypot(ci.pos.x, ci.pos.y);
            if (r > worldRadius) {
              const k = worldRadius / r;
              ci.pos.x *= k;
              ci.pos.y *= k;
            }
            r = Math.hypot(cj.pos.x, cj.pos.y);
            if (r > worldRadius) {
              const k2 = worldRadius / r;
              cj.pos.x *= k2;
              cj.pos.y *= k2;
            }
          }
        }
      }
    }
  }

  for (let t = 0; t < steps; t++) {
    // Age and soft world clamp
    for (const c of cells) {
      if (!c.alive) continue;
      c.age += 1 * dt;
      // Simple growth so DIVIDE(size>...) can trigger
      if (c.state !== 'MATURE') {
        if (c.growthTicksRemaining > 0) {
          c.size += c.growthRate * dt;
          c.growthTicksRemaining -= 1;
        } else {
          c.size = Math.min(1.5, c.size + 0.02 * dt);
        }
      }
      if (worldRadius) {
        const r = Math.hypot(c.pos.x, c.pos.y);
        if (r > worldRadius) {
          const k = worldRadius / r;
          c.pos.x *= k;
          c.pos.y *= k;
        }
      }
    }

    // Diffuse/decay signals first
    diffuseFields(signals, dt);

    // Evaluate cell ops in pass order
    // To avoid interference within same tick, queue structural changes
    const toAdd: Cell[] = [];
    // helper: expand nested BLOCKs for a given cell
    const expandOpsForCell = (c: Cell, ops: any[]): Instruction[] => {
      const out: Instruction[] = [];
      for (const op of ops) {
        if (op.op === 'BLOCK') {
          const pass = evalCondition(op.if, c, (name) => sampleSignal(signals, name, c.pos));
          if (pass) {
            const children = Array.isArray(op.children) ? op.children : [];
            out.push(...expandOpsForCell(c, children));
          }
        } else {
          out.push(op as Instruction);
        }
      }
      return out;
    };

    for (const c of cells) {
      if (!c.alive) continue;
      const cellOps = expandOpsForCell(c, cellOpsRaw);
      for (const op of cellOps) {
        switch (op.op) {
          case 'SECRETE': {
            const o = op as Secrete;
            if (evalCondition((o as Secrete).if, c, (name) => sampleSignal(signals, name, c.pos))) {
              depositSignalAt(signals, o.signal, c.pos, o.rate * dt);
            }
            break;
          }
          case 'SET_STATE': {
            const o = op as SetState;
            if (evalCondition(o.if, c, (name) => sampleSignal(signals, name, c.pos))) {
              c.state = o.state;
              if (c.state === 'MATURE') {
                // cancel any pending growth when becoming mature
                c.growthRate = 0;
                c.growthTicksRemaining = 0;
              }
            }
            break;
          }
          case 'DIVIDE': {
            const o = op as Divide;
            // Mature cells cannot divide
            if (c.state === 'MATURE') break;
            if (!evalCondition(o.if, c, (name) => sampleSignal(signals, name, c.pos))) break;
            // Safety: respect maxCells limit
            if (cells.length + toAdd.length >= maxCells) break;
            // create new cells offset along orientation vector, separated by sum of radii
            const baseX = c.pos.x;
            const baseY = c.pos.y;
            const baseV = orientVector(o.orient, rng, (sig) => signalGrad(signals, sig, c.pos));
            const childSize = Math.max(0.5, c.size * 0.9);
            const desiredSep = (c.size + childSize) * 1.05;
            const halfSep = desiredSep * 0.5;
            const num = Math.max(1, (o as any).count ?? 1);
            for (let k = 0; k < num; k++) {
              // small angular spread to avoid stacking
              const spread = num > 1 ? (k - (num - 1) / 2) * 0.2 : 0;
              const cs = Math.cos(spread), sn = Math.sin(spread);
              const vx = baseV.x * cs - baseV.y * sn;
              const vy = baseV.x * sn + baseV.y * cs;
              const vnorm = Math.hypot(vx, vy) || 1;
              const ux = vx / vnorm, uy = vy / vnorm;
              const child: Cell = {
                id: nextId++,
                pos: { x: baseX + ux * halfSep, y: baseY + uy * halfSep },
                size: childSize,
                age: 0,
                state: c.state,
                pcp: c.pcp,
                alive: true,
                tags: new Set<string>(),
                growthTicksRemaining: 0,
                growthRate: 0
              };
              // inherit parent tags
              for (const tname of c.tags) child.tags.add(tname);
              // optional child tag
              if ((op as any).child_tag) child.tags.add((op as any).child_tag);
              // parent nudged opposite once
              if (k === 0) {
                c.pos.x = baseX - ux * halfSep;
                c.pos.y = baseY - uy * halfSep;
              }
              toAdd.push(child);
              if (cells.length + toAdd.length >= maxCells) break;
            }
            break;
          }
          case 'DIE': {
            const o = op as Die;
            if (evalCondition(o.if, c, (name) => sampleSignal(signals, name, c.pos))) c.alive = false;
            break;
          }
          case 'SET_PCP': {
            // optional mechanics hint
            break;
          }
          case 'TAG_ADD': {
            const o = op as any;
            if (evalCondition(o.if, c, (name) => sampleSignal(signals, name, c.pos))) {
              c.tags.add(o.tag);
            }
            break;
          }
          case 'GROW': {
            const o = op as any;
            // Mature cells cannot grow
            if (c.state === 'MATURE') break;
            if (evalCondition(o.if, c, (name) => sampleSignal(signals, name, c.pos))) {
              c.growthRate = o.rate;
              c.growthTicksRemaining = Math.max(0, o.duration | 0);
            }
            break;
          }
          case 'COUPLE_CLOCK': {
            // placeholder
            break;
          }
          case 'FREEZE_BOUNDARY': {
            // placeholder
            break;
          }
          default:
            break;
        }
      }
    }
    for (const n of toAdd) cells.push(n);

    // First resolve hard overlaps (push apart intersecting discs)
    resolveOverlaps(4);
    // Simple spacing relaxation (Lloyd-like) to reduce clumping
    for (let k = 0; k < relaxIters; k++) {
      relaxPositions(1.0, 0.05);
    }
  }

  return {
    cells: cells.filter((c) => c.alive),
    steps
  };
}

// Simple utility: perimeter via convex hull (Graham scan)
export function convexHull(points: Vec2[]): Vec2[] {
  if (points.length <= 3) return points.slice();
  const pts = points.slice().sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Vec2[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

export function polygonArea(poly: Vec2[]): number {
  if (poly.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    a += poly[i].x * poly[j].y - poly[j].x * poly[i].y;
  }
  return Math.abs(a) * 0.5;
}

