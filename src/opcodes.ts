/* TypeScript types for the minimal opcode instruction set (v0.1).
   Mirrors src/schema/opcodes.schema.json. */

export type Scope = 'GLOBAL' | 'CELL';

export type Identifier = string;

export type Condition = string; // Mini-language, evaluated by engine; see README

export type Orient =
  | { type: 'GRAD'; signal: Identifier }
  | { type: 'RANDOM' }
  | { type: 'VECTOR'; x: number; y: number };

export type SignalDefine = {
  scope: 'GLOBAL';
  op: 'SIGNAL_DEFINE';
  name: Identifier;
  D: number;
  decay: number;
  max?: number;
};

export type AdhesionDefine = {
  scope: 'GLOBAL';
  op: 'ADHESION_DEFINE';
  a: Identifier;
  b: Identifier;
  J: number;
};

export type TensionSet = {
  scope: 'GLOBAL';
  op: 'TENSION_SET';
  value: number;
};

export type ClockDefine = {
  scope: 'GLOBAL';
  op: 'CLOCK_DEFINE';
  name: Identifier;
  freq: number;
  couple: number;
  noise?: number;
};

export type StepParams = {
  scope: 'GLOBAL';
  op: 'STEP_PARAMS';
  lloyd_iters: number;
  dt: number;
};

export type Secrete = {
  scope: 'CELL';
  op: 'SECRETE';
  signal: Identifier;
  rate: number;
  if?: Condition;
};

export type SetState = {
  scope: 'CELL';
  op: 'SET_STATE';
  state: Identifier;
  if?: Condition;
};

export type Divide = {
  scope: 'CELL';
  op: 'DIVIDE';
  orient: Orient;
  asym?: boolean;
  child_tag?: Identifier;
  count?: number;
  if?: Condition;
};

export type Die = {
  scope: 'CELL';
  op: 'DIE';
  if?: Condition;
};

export type SetPCP = {
  scope: 'CELL';
  op: 'SET_PCP';
  vx: number;
  vy: number;
};

export type CoupleClock = {
  scope: 'CELL';
  op: 'COUPLE_CLOCK';
  name: Identifier;
  k?: number;
};

export type FreezeBoundary = {
  scope: 'CELL';
  op: 'FREEZE_BOUNDARY';
  if?: Condition;
};

// New: Simple growth and tagging
export type Grow = {
  scope: 'CELL';
  op: 'GROW';
  rate: number;        // size increment per step (scaled by dt internally)
  duration: number;    // number of simulation steps to apply growth
  if?: Condition;
};

export type TagAdd = {
  scope: 'CELL';
  op: 'TAG_ADD';
  tag: Identifier;
  if?: Condition;
};

export type Instruction =
  | SignalDefine
  | AdhesionDefine
  | TensionSet
  | ClockDefine
  | StepParams
  | Secrete
  | SetState
  | Divide
  | Die
  | SetPCP
  | CoupleClock
  | FreezeBoundary
  | Grow
  | TagAdd;

export type Block = {
  scope: 'CELL';
  op: 'BLOCK';
  if?: Condition;
  children: Instruction[];
};

export type AnyInstruction = Instruction | Block;

export type Program = AnyInstruction[];

export function isInstruction(u: unknown): u is any {
  if (typeof u !== 'object' || u === null) return false;
  // Shallow discriminators
  const scope = (u as any).scope;
  const op = (u as any).op;
  if (scope !== 'GLOBAL' && scope !== 'CELL') return false;
  const validOps =
    scope === 'GLOBAL'
      ? ['SIGNAL_DEFINE', 'ADHESION_DEFINE', 'TENSION_SET', 'CLOCK_DEFINE', 'STEP_PARAMS']
      : ['SECRETE', 'SET_STATE', 'DIVIDE', 'DIE', 'SET_PCP', 'COUPLE_CLOCK', 'FREEZE_BOUNDARY', 'GROW', 'TAG_ADD', 'BLOCK'];
  if (!validOps.includes(op)) return false;
  return true;
}

export function parseProgram(json: unknown): Program {
  if (!Array.isArray(json)) throw new Error('Program must be a JSON array.');
  const out: AnyInstruction[] = [];
  for (const item of json) {
    if (!isInstruction(item)) {
      throw new Error('Invalid instruction (missing scope/op or wrong values).');
    }
    out.push(item as AnyInstruction);
  }
  return out;
}

export function cloneProgram(p: Program): Program {
  return JSON.parse(JSON.stringify(p)) as Program;
}

