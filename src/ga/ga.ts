import { cloneProgram, type Instruction, type Program } from '../opcodes';
import { simulateProgram, convexHull, polygonArea, type SimulationConfig } from '../sim/engine';

export type TargetShape =
  | { type: 'area'; area: number }
  | { type: 'hull'; points: { x: number; y: number }[] } // use convex hull similarity later
  | { type: 'mask'; width: number; height: number; data: Uint8Array; worldRadius: number }; // binary silhouette

export type FitnessConfig = {
  sim: Omit<SimulationConfig, 'steps'> & { steps: number };
  weightArea?: number;
  weightIoU?: number;
};

export type GAConfig = {
  populationSize: number;
  generations: number;
  mutationRate: number; // per instruction mutation probability
  addRemoveRate?: number; // chance to add/remove an instruction
  maxProgramLength?: number;
  tournamentSize?: number;
};

export type GAResult = {
  bestProgram: Program;
  bestFitness: number;
  history: number[];
};

export type GAObserver = (gen: number, bestFitness: number, bestProgram: Program) => void;

export function evaluateFitness(program: Program, target: TargetShape, cfg: FitnessConfig): number {
  const sim = simulateProgram(program, { ...cfg.sim });
  const hull = convexHull(sim.cells.map((c) => c.pos));
  const area = polygonArea(hull);
  let fitness = 0;
  const wA = cfg.weightArea ?? 1.0;
  if (target.type === 'area') {
    // smaller is better; GA maximizes fitness, so invert error
    const err = Math.abs((target.area || 0) - area);
    fitness += Math.max(0, 1 / (1 + err)) * wA;
  } else if (target.type === 'hull') {
    // placeholder: compare areas for now; future: polygon similarity / Chamfer distance
    const tArea = polygonArea(target.points);
    const err = Math.abs(tArea - area);
    fitness += Math.max(0, 1 / (1 + err)) * wA;
  } else if (target.type === 'mask') {
    const wI = cfg.weightIoU ?? 1.0;
    const iou = maskIoU(sim, target);
    fitness += iou * wI;
  }
  return fitness;
}

function maskIoU(
  sim: ReturnType<typeof simulateProgram>,
  target: Extract<TargetShape, { type: 'mask' }>
): number {
  const W = target.width, H = target.height;
  const simMask = new Uint8Array(W * H);
  // rasterize cells as disks of radius r pixels
  const R = target.worldRadius;
  const rPix = Math.max(1, Math.round((W / (2 * R)) * 0.6)); // heuristic radius
  const mapX = (x: number) => Math.round(((x + R) / (2 * R)) * (W - 1));
  const mapY = (y: number) => Math.round(((y + R) / (2 * R)) * (H - 1));
  for (const c of sim.cells) {
    const cx = mapX(c.pos.x);
    const cy = mapY(c.pos.y);
    for (let dy = -rPix; dy <= rPix; dy++) {
      for (let dx = -rPix; dx <= rPix; dx++) {
        if (dx * dx + dy * dy > rPix * rPix) continue;
        const x = cx + dx, y = cy + dy;
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        simMask[y * W + x] = 1;
      }
    }
  }
  let inter = 0, union = 0;
  for (let i = 0; i < W * H; i++) {
    const a = simMask[i];
    const b = target.data[i] ? 1 : 0;
    if (a & b) inter++;
    if (a | b) union++;
  }
  if (union === 0) return 0;
  return inter / union;
}

function randomChoice<T>(arr: T[], rnd: () => number): T {
  return arr[Math.floor(rnd() * arr.length)];
}

function defaultRng(): () => number {
  let s = 987654321;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1000000) / 1000000;
  };
}

function mutateInstruction(inst: Instruction, rnd: () => number): Instruction {
  const m = cloneProgram([inst])[0];
  // Very light param jitters
  if (m.scope === 'GLOBAL') {
    switch (m.op) {
      case 'SIGNAL_DEFINE':
        if (rnd() < 0.5) m.D = Math.max(0, m.D * (0.8 + rnd() * 0.4));
        else m.decay = Math.max(0, m.decay * (0.8 + rnd() * 0.4));
        return m;
      case 'ADHESION_DEFINE':
        m.J = Math.max(0, m.J * (0.8 + rnd() * 0.4));
        return m;
      case 'TENSION_SET':
        m.value = Math.max(0, m.value * (0.8 + rnd() * 0.4));
        return m;
      case 'CLOCK_DEFINE':
        m.freq = Math.max(1e-3, m.freq * (0.8 + rnd() * 0.4));
        m.couple = Math.max(0, m.couple * (0.8 + rnd() * 0.4));
        return m;
      case 'STEP_PARAMS':
        m.lloyd_iters = Math.max(0, Math.round(m.lloyd_iters * (0.8 + rnd() * 0.4)));
        m.dt = Math.max(1e-3, m.dt * (0.8 + rnd() * 0.4));
        return m;
    }
  } else {
    switch (m.op) {
      case 'SECRETE':
        m.rate = Math.max(0, m.rate * (0.8 + rnd() * 0.4));
        return m;
      case 'SET_STATE':
        // no change
        return m;
      case 'DIVIDE': {
        if (m.orient.type === 'VECTOR') {
          m.orient.x += (rnd() - 0.5) * 0.5;
          m.orient.y += (rnd() - 0.5) * 0.5;
        }
        return m;
      }
      case 'DIE':
        return m;
      case 'SET_PCP':
        m.vx += (rnd() - 0.5) * 0.5;
        m.vy += (rnd() - 0.5) * 0.5;
        return m;
      case 'COUPLE_CLOCK':
        if (m.k !== undefined) m.k = Math.max(0, m.k * (0.8 + rnd() * 0.4));
        return m;
      case 'FREEZE_BOUNDARY':
        return m;
    }
  }
  return m;
}

function crossover(a: Program, b: Program, rnd: () => number): Program {
  if (a.length === 0) return cloneProgram(b);
  if (b.length === 0) return cloneProgram(a);
  const cutA = Math.floor(rnd() * a.length);
  const cutB = Math.floor(rnd() * b.length);
  return a.slice(0, cutA).concat(b.slice(cutB));
}

export function runGA(
  seedProgram: Program,
  target: TargetShape,
  gaCfg: GAConfig,
  fitCfg: FitnessConfig,
  onUpdate?: GAObserver
): GAResult {
  const rnd = defaultRng();
  const pop: Program[] = [];
  const history: number[] = [];
  const addRemoveRate = gaCfg.addRemoveRate ?? 0.2;
  const maxLen = gaCfg.maxProgramLength ?? 64;
  const tournamentSize = gaCfg.tournamentSize ?? 3;

  // Initialize population by mutating seed
  for (let i = 0; i < gaCfg.populationSize; i++) {
    let p = cloneProgram(seedProgram);
    // small random perturb
    p = p.map((inst) => (rnd() < 0.5 ? mutateInstruction(inst, rnd) : inst));
    pop.push(p);
  }

  let bestProgram = cloneProgram(pop[0]);
  let bestFitness = -Infinity;

  const fitnessCache = new Map<Program, number>();
  const fitnessOf = (p: Program) => {
    const f = evaluateFitness(p, target, fitCfg);
    return f;
  };

  function tournament(): Program {
    let best: Program | null = null;
    let bestF = -Infinity;
    for (let i = 0; i < tournamentSize; i++) {
      const cand = randomChoice(pop, rnd);
      const f = fitnessOf(cand);
      if (f > bestF) {
        best = cand;
        bestF = f;
      }
    }
    return cloneProgram(best!);
  }

  for (let gen = 0; gen < gaCfg.generations; gen++) {
    const newPop: Program[] = [];
    // Elitism: carry best
    let genBest = -Infinity;
    let genBestProgram = bestProgram;

    for (let i = 0; i < gaCfg.populationSize; i++) {
      // Selection
      const parentA = tournament();
      const parentB = tournament();
      // Crossover
      let child = crossover(parentA, parentB, rnd);
      // Mutation
      child = child.map((inst) => (rnd() < gaCfg.mutationRate ? mutateInstruction(inst, rnd) : inst));
      // Structural mutation
      if (rnd() < addRemoveRate) {
        if (rnd() < 0.5 && child.length > 0) {
          child.splice(Math.floor(rnd() * child.length), 1);
        } else if (child.length < maxLen && child.length > 0) {
          // duplicate a random instruction and mutate
          const dup = mutateInstruction(randomChoice(child, rnd), rnd);
          child.splice(Math.floor(rnd() * (child.length + 1)), 0, dup);
        }
      }
      newPop.push(child);
      const f = fitnessOf(child);
      if (f > genBest) {
        genBest = f;
        genBestProgram = cloneProgram(child);
      }
    }
    pop.splice(0, pop.length, ...newPop);
    history.push(genBest);
    if (genBest > bestFitness) {
      bestFitness = genBest;
      bestProgram = genBestProgram;
    }
    if (onUpdate) onUpdate(gen, genBest, genBestProgram);
  }

  return { bestProgram, bestFitness, history };
}

