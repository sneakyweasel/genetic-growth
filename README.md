### Hox Voronoi Growth — Minimal Opcode Schema (v0.1)

This project encodes embryology-inspired growth as a compact “DNA” program made of simple opcodes. The simulator runs these opcodes each tick to update a 2D tissue represented as a Voronoi/centroidal tiling.

The goal is to cover the smallest set of patterns that shape embryos:
- **Signals** (morphogen-like diffusion and secretion)
- **Sensing → fate** (cells read signals, change state)
- **Growth** (division with orientation)
- **Pruning** (apoptosis)
- **Mechanics** (adhesion/tension parameters that drive packing)
- Optional: **oscillation + wavefront** (for segmentation-like stripes)

You can step, pause, and replay growth by running the same program deterministically.

---

### File format
- Plain text, one opcode per line.
- Comments start with `#`.
- Keys use `key=value` pairs separated by spaces.
- Numbers are floats; booleans are `true|false`.
- Units are arbitrary simulator units.

Example:

```txt
# a single global gradient, cells secrete and decide fates
GLOBAL SIGNAL_DEFINE name=bmp D=1.5 decay=0.02
CELL   SECRETE signal=bmp rate=0.05 if="state==EPI"
CELL   SET_STATE state=ECTO if="S(bmp)>0.6 & age>2"
CELL   DIVIDE if="size>1.2" orient="GRAD(bmp)"
CELL   DIE if="S(bmp)<0.05 & age>8"
GLOBAL ADHESION_DEFINE a=ECTO b=ECTO J=0.9
GLOBAL ADHESION_DEFINE a=ECTO b=EPI  J=0.6
```

---

### Execution model (per tick)
1) Diffuse and decay all defined signals.
2) For each cell, evaluate `SECRETE`, `SET_STATE`, `DIVIDE`, `DIE` in that order.
3) Apply mechanics/packing with the current adhesion/tension settings; remesh Voronoi.
4) If oscillators are used, update phases and apply wavefront rules.

---

### Condition language
- `S(name)` is the sensed concentration of signal `name` at the cell.
- Cell attributes: `state`, `size`, `age`, `phase(clock)`.
- Comparisons: `> < >= <= == !=`
- Logical ops: `&` (and), `|` (or), `!` (not)
- Gradients: `GRAD(name)` is a unit vector towards increasing `name` (usable for division orientation).

Examples:
- `if="S(nodal)>0.3 & state==MESO"`
- `if="size>1.1 | age>6"`
- `orient="GRAD(shh)"` or `orient="RANDOM"`

---

### Opcodes

Global opcodes (apply to the whole simulation):
- **GLOBAL SIGNAL_DEFINE name=<id> D=<diffusivity> decay=<rate> [max=<cap>]**
  - Declares a diffusible signal. Each tick it spreads (D) and decays.
- **GLOBAL ADHESION_DEFINE a=<state> b=<state> J=<strength>**
  - Sets pairwise adhesion/cortical tension between states `a` and `b`. Higher `J` = stronger cohesion/boundary energy.
- **GLOBAL TENSION_SET value=<number>**
  - Sets a baseline cortical tension used by the packer (simple global control).
- **GLOBAL CLOCK_DEFINE name=<id> freq=<hz> couple=<k> [noise=<σ>]**
  - Defines a tissue clock for oscillatory rules (optional).
- **GLOBAL STEP_PARAMS lloyd_iters=<int> dt=<number>**
  - Controls relaxation iterations and integration step.

Cell opcodes (evaluated for each cell, each tick in the order listed here):
- **CELL SECRETE signal=<id> rate=<number> [if="<cond>"]**
  - Adds to the signal field near the cell (isotropic source).
- **CELL SET_STATE state=<label> [if="<cond>"]**
  - Changes the cell’s discrete fate label (e.g., `EPI`, `ECTO`, `MESO`, `ENDO`).
- **CELL DIVIDE [if="<cond>"] orient=<GRAD(name)|RANDOM|VECTOR(x,y)> [asym=<true|false>]**
  - Splits the cell into two; orientation sets the division axis.
- **CELL DIE [if="<cond>"]**
  - Removes the cell.
- **CELL SET_PCP vx=<number> vy=<number>**
  - Sets planar cell polarity vector (usable by mechanics or custom rules).
- **CELL COUPLE_CLOCK name=<id> [k=<number>]**
  - Couples the cell to a global/neighbor-coupled oscillator (optional).

Wavefront/segmentation helpers (optional):
- **CELL FREEZE_BOUNDARY [if="<cond>"]**
  - Marks a transient edge as a stable boundary when the clock phase and a gradient threshold meet.

Notes:
- Omitted `if="..."` means the action always runs.
- Unknown states in `ADHESION_DEFINE` are allowed; they become active once any cell adopts that state.

---

### Minimal examples

1) Positional-information fate split:

```txt
GLOBAL SIGNAL_DEFINE name=wnt D=1.2 decay=0.015
CELL   SET_STATE state=POST if="S(wnt)>0.5"
CELL   SET_STATE state=ANT  if="S(wnt)<=0.5"
GLOBAL ADHESION_DEFINE a=ANT  b=ANT  J=0.9
GLOBAL ADHESION_DEFINE a=POST b=POST J=0.9
GLOBAL ADHESION_DEFINE a=ANT  b=POST J=0.6
```

2) Growth with oriented divisions and pruning:

```txt
GLOBAL SIGNAL_DEFINE name=bmp D=1.5 decay=0.02
CELL   SECRETE signal=bmp rate=0.04 if="state==EPI"
CELL   DIVIDE if="size>1.25" orient="GRAD(bmp)"
CELL   DIE    if="S(bmp)<0.05 & age>8"
```

3) Simple segmentation-like stripes (optional features enabled):

```txt
GLOBAL SIGNAL_DEFINE name=fgf D=1.0 decay=0.03
GLOBAL CLOCK_DEFINE name=seg freq=0.5 couple=0.2
CELL   COUPLE_CLOCK name=seg k=0.2
CELL   FREEZE_BOUNDARY if="phase(seg) in [1.0,1.2] & S(fgf)<0.3"
```

---

### Design goals and constraints
- Keep the instruction set small and readable.
- Deterministic stepping for reproducibility.
- Useful defaults; arguments are required only when needed.
- Extensible: new mechanics opcodes (e.g., `APICAL_CONSTRICT`) can be added without breaking v0.1.

---

### Getting started
- Place your program lines (the “DNA”) in a text area or file the app loads.
- Step or run the simulation; adjust `STEP_PARAMS` for speed/stability.
- Start with one signal and one fate split, then add division and adhesion differences.

---

### JSON schema
- Path: `src/schema/opcodes.schema.json` (Draft 2020-12)
- Represents the program as a JSON array of instruction objects with `scope` and `op` fields.

Minimal JSON example equivalent to the text example above:

```json
[
  { "scope": "GLOBAL", "op": "SIGNAL_DEFINE", "name": "bmp", "D": 1.5, "decay": 0.02 },
  { "scope": "CELL", "op": "SECRETE", "signal": "bmp", "rate": 0.05, "if": "state==EPI" },
  { "scope": "CELL", "op": "SET_STATE", "state": "ECTO", "if": "S(bmp)>0.6 & age>2" },
  { "scope": "CELL", "op": "DIVIDE", "orient": { "type": "GRAD", "signal": "bmp" }, "if": "size>1.2" },
  { "scope": "CELL", "op": "DIE", "if": "S(bmp)<0.05 & age>8" },
  { "scope": "GLOBAL", "op": "ADHESION_DEFINE", "a": "ECTO", "b": "ECTO", "J": 0.9 },
  { "scope": "GLOBAL", "op": "ADHESION_DEFINE", "a": "ECTO", "b": "EPI",  "J": 0.6 }
]
```

You can validate your program using any JSON Schema validator that supports Draft 2020-12.

---

### Simpler instruction set (for quick shape building)

For a very simple, “stickman”-style workflow, you can stick to two key per-cell instructions in addition to `DIVIDE`:

- `CELL GROW rate=<number> duration=<steps> [if]`
  - Increases a cell’s size every tick by `rate` for `duration` steps. This lets you “inflate” a region before branching.
- `CELL TAG_ADD tag=<label> [if]`
  - Adds a label to the cell. You can then condition with `HAS("label")` in `if="..."` to branch based on tags.

Supported condition helpers now include `S("name")` and `HAS("tag")` alongside `state/size/age` and logical ops.

Example (hand-wave stickman sketch):

```txt
GLOBAL STEP_PARAMS lloyd_iters=3 dt=1

# Grow the initial cell to form the head bulb
CELL   GROW rate=0.03 duration=15 if="age<1.0"
CELL   DIVIDE orient=VECTOR(0,1) if="age>0.8 & size>1.05"        # start trunk

# Mark upper vs lower regions, then branch based on tags
CELL   TAG_ADD tag=UPPER if="age>1.5 & age<3.0"
CELL   TAG_ADD tag=LOWER if="age>=3.0"

# Arms from upper tag
CELL   DIVIDE orient=VECTOR(-0.9,0.5) if='HAS("UPPER") & size>1.05'
CELL   DIVIDE orient=VECTOR(0.9,0.5)  if='HAS("UPPER") & size>1.05'

# Legs from lower tag
CELL   DIVIDE orient=VECTOR(-0.5,1.0) if='HAS("LOWER") & size>1.05'
CELL   DIVIDE orient=VECTOR(0.5,1.0)  if='HAS("LOWER") & size>1.05'

# Mature cells stop replicating (no death)
CELL   SET_STATE state=MATURE if="age>7"
```

This minimal set keeps the mental model small: “inflate” parts with GROW, “mark” regions with TAG_ADD, and `DIVIDE` where needed. `HAS("tag")` makes it easy to encode nested branching (e.g., tags `ARM`, then later `FINGER`).

---

### Evolutionary search (single cell → target shape)

The simulation starts from a single seed cell by default. A simple genetic algorithm (GA) is provided to evolve opcode programs that grow toward a target shape proxy.

- Engine (minimal placeholder, deterministic): `src/sim/engine.ts`
- GA scaffold: `src/ga/ga.ts`
- TS opcode types: `src/opcodes.ts`

Programmatic usage example (TypeScript):

```ts
import { runGA, evaluateFitness } from './src/ga/ga';
import type { Program } from './src/opcodes';

// Seed program: divide randomly if size>1 (placeholder condition)
const seedProgram: Program = [
  { scope: 'CELL', op: 'DIVIDE', orient: { type: 'RANDOM' }, if: 'size>1.0' }
];

const result = runGA(
  seedProgram,
  { type: 'area', area: 150 }, // target proxy (area), replace with hull points to improve
  { populationSize: 30, generations: 40, mutationRate: 0.3, addRemoveRate: 0.25, maxProgramLength: 32 },
  { sim: { steps: 50, worldRadius: 25 }, weightArea: 1.0 }
);

console.log('Best fitness:', result.bestFitness);
console.log('Best program:', result.bestProgram);
```

Notes:
- Signals are active: `SIGNAL_DEFINE` fields diffuse/decay on a grid; `CELL SECRETE` deposits locally; conditions can use `S(name)`; `GRAD(name)` orients division along increasing signal.
- The engine is still minimal for mechanics (no adhesion-based packing yet). It supports single-cell seeding, `DIVIDE`/`DIE`/`SET_STATE`, size growth per tick (so size-based division triggers), and returns the final cell positions.
- Fitness options:
  - Area proxy: convex-hull area vs target value
  - Hull proxy: compares areas (placeholder until polygon similarity is added)
  - Mask IoU: rasterizes simulated cells to a binary mask and computes IoU vs a target silhouette mask
- Next steps to increase fidelity:
  - Implement signal diffusion and sensing (so `S(name)` is meaningful).
  - Add simple packing (centroidal Voronoi or disk repulsion) and adhesion-based clustering.
  - Add better fitness (Chamfer/DTW of boundaries, multi-objective).
  - Parallelize evaluation (Web Workers or server/CUDA backend).

