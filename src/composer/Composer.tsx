import React, { useCallback, useMemo, useState } from 'react';
import type { Program, Instruction, Orient } from '../opcodes';

type Props = {
	onUseProgram: (program: Program) => void;
};

const paletteOps = [
	'STEP_PARAMS',
	'SIGNAL_DEFINE',
	'SECRETE',
	'SET_STATE',
	'DIVIDE',
	'DIE',
	'GROW',
	'TAG_ADD',
	'BLOCK',
] as const;

function defaultFor(op: string): Instruction {
	switch (op) {
		case 'STEP_PARAMS':
			return { scope: 'GLOBAL', op: 'STEP_PARAMS', lloyd_iters: 3, dt: 1 };
		case 'SIGNAL_DEFINE':
			return { scope: 'GLOBAL', op: 'SIGNAL_DEFINE', name: 'sig', D: 1, decay: 0.01 };
		case 'SECRETE':
			return { scope: 'CELL', op: 'SECRETE', signal: 'sig', rate: 0.05 };
		case 'SET_STATE':
			return { scope: 'CELL', op: 'SET_STATE', state: 'STATE' };
		case 'DIVIDE':
			return {
				scope: 'CELL',
				op: 'DIVIDE',
				orient: { type: 'VECTOR', x: 0, y: 1 },
				if: 'size>1.0',
			};
		case 'DIE':
			return { scope: 'CELL', op: 'DIE' };
		case 'GROW':
			return { scope: 'CELL', op: 'GROW', rate: 0.03, duration: 10 };
		case 'TAG_ADD':
			return { scope: 'CELL', op: 'TAG_ADD', tag: 'TAG' };
		default:
			return { scope: 'CELL', op: 'DIE' };
	}
}

export default function Composer({ onUseProgram }: Props) {
	const [program, setProgram] = useState<Program>([]);

	const onDragStart = useCallback((op: string, e: React.DragEvent) => {
		e.dataTransfer.setData('text/plain', op);
	}, []);

	const onDropAdd = useCallback((e: React.DragEvent) => {
		e.preventDefault();
		const op = e.dataTransfer.getData('text/plain');
		if (!op) return;
		setProgram((p) => [...p, defaultFor(op)]);
	}, []);

	const onDragOver = useCallback((e: React.DragEvent) => {
		e.preventDefault();
	}, []);

	function updateInstruction(index: number, newInst: Instruction) {
		setProgram((p) => p.map((it, i) => (i === index ? (newInst as any) : it)));
	}

	function removeInstruction(index: number) {
		setProgram((p) => p.filter((_, i) => i !== index));
	}

	function moveInstruction(index: number, delta: number) {
		setProgram((p) => {
			const i2 = index + delta;
			if (i2 < 0 || i2 >= p.length) return p;
			const copy = p.slice();
			const [item] = copy.splice(index, 1);
			copy.splice(i2, 0, item);
			return copy;
		});
	}

	return (
		<div style={{ display: 'flex', gap: 12 }}>
			<div style={{ minWidth: 160 }}>
				<div style={{ fontWeight: 600, marginBottom: 6 }}>Palette</div>
				<div style={{ display: 'grid', gap: 6 }}>
					{paletteOps.map((op) => (
						<div
							key={op}
							draggable
							onDragStart={(e) => onDragStart(op, e)}
							style={{
								padding: 8,
								background: '#2a2a2a',
								border: '1px solid #444',
								borderRadius: 6,
								cursor: 'grab',
								textAlign: 'center',
								userSelect: 'none',
							}}
							title="Drag onto the Program area"
						>
							{op}
						</div>
					))}
				</div>
			</div>
			<div style={{ flex: 1 }}>
				<div style={{ fontWeight: 600, marginBottom: 6 }}>Program (drop here)</div>
				<div
					onDrop={onDropAdd}
					onDragOver={onDragOver}
					style={{
						minHeight: 180,
						padding: 8,
						border: '1px dashed #666',
						borderRadius: 8,
						background: '#1c1c1c',
					}}
				>
					{program.length === 0 && <div style={{ color: '#888' }}>Drag items here to compose</div>}
					{program.map((inst, idx) => (
						<ItemEditor
							key={idx}
							inst={inst}
							onChange={(ni) => updateInstruction(idx, ni)}
							onRemove={() => removeInstruction(idx)}
							onMoveUp={() => moveInstruction(idx, -1)}
							onMoveDown={() => moveInstruction(idx, +1)}
						/>
					))}
				</div>
				<div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
					<button onClick={() => onUseProgram(program)} disabled={program.length === 0}>
						Use in Preview
					</button>
					<button onClick={() => setProgram([])} disabled={program.length === 0}>
						Clear
					</button>
				</div>
			</div>
		</div>
	);
}

function ItemEditor({
	inst,
	onChange,
	onRemove,
	onMoveUp,
	onMoveDown,
}: {
	inst: Instruction;
	onChange: (i: Instruction) => void;
	onRemove: () => void;
	onMoveUp: () => void;
	onMoveDown: () => void;
}) {
	const fields = useMemo(() => {
		switch (inst.op) {
			case 'STEP_PARAMS':
				return (
					<>
						<Num label="lloyd_iters" value={inst.lloyd_iters} onChange={(v) => onChange({ ...inst, lloyd_iters: v })} />
						<Num label="dt" value={inst.dt} step={0.1} onChange={(v) => onChange({ ...inst, dt: v })} />
					</>
				);
			case 'SIGNAL_DEFINE':
				return (
					<>
						<Text label="name" value={inst.name} onChange={(v) => onChange({ ...inst, name: v })} />
						<Num label="D" value={inst.D} step={0.1} onChange={(v) => onChange({ ...inst, D: v })} />
						<Num label="decay" value={inst.decay} step={0.01} onChange={(v) => onChange({ ...inst, decay: v })} />
					</>
				);
			case 'SECRETE':
				return (
					<>
						<Text label="signal" value={inst.signal} onChange={(v) => onChange({ ...inst, signal: v })} />
						<Num label="rate" value={inst.rate} step={0.01} onChange={(v) => onChange({ ...inst, rate: v })} />
						<Text label="if" value={inst.if ?? ''} onChange={(v) => onChange({ ...inst, if: v || undefined })} />
					</>
				);
			case 'SET_STATE':
				return (
					<>
						<Text label="state" value={inst.state} onChange={(v) => onChange({ ...inst, state: v })} />
						<Text label="if" value={inst.if ?? ''} onChange={(v) => onChange({ ...inst, if: v || undefined })} />
					</>
				);
			case 'DIVIDE':
				return (
					<>
						<OrientEditor
							orient={inst.orient}
							onChange={(o) => onChange({ ...inst, orient: o })}
						/>
						<Text label="child_tag" value={(inst as any).child_tag ?? ''} onChange={(v) => onChange({ ...(inst as any), child_tag: v || undefined } as any)} />
						<Text label="if" value={inst.if ?? ''} onChange={(v) => onChange({ ...inst, if: v || undefined })} />
					</>
				);
			case 'DIE':
				return <Text label="if" value={inst.if ?? ''} onChange={(v) => onChange({ ...inst, if: v || undefined })} />;
			case 'GROW':
				return (
					<>
						<Num label="rate" value={inst.rate} step={0.01} onChange={(v) => onChange({ ...inst, rate: v })} />
						<Int label="duration" value={inst.duration} onChange={(v) => onChange({ ...inst, duration: v })} />
						<Text label="if" value={inst.if ?? ''} onChange={(v) => onChange({ ...inst, if: v || undefined })} />
					</>
				);
			case 'TAG_ADD':
				return (
					<>
						<Text label="tag" value={inst.tag} onChange={(v) => onChange({ ...inst, tag: v })} />
						<Text label="if" value={inst.if ?? ''} onChange={(v) => onChange({ ...inst, if: v || undefined })} />
					</>
				);
			case 'BLOCK': {
				const children = (inst as any).children as Instruction[] || [];
				const setChildren = (next: Instruction[]) => onChange({ ...(inst as any), children: next } as any);
				return (
					<div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
						<Text label="if" value={(inst as any).if ?? ''} onChange={(v) => onChange({ ...(inst as any), if: v || undefined } as any)} />
						<div style={{ background: '#1a1a1a', border: '1px dashed #555', borderRadius: 6, padding: 6 }}>
							<div style={{ color: '#aaa', marginBottom: 4 }}>Children</div>
							{children.length === 0 && <div style={{ color: '#666' }}>No children</div>}
							{children.map((child, i) => (
								<ItemEditor
									key={i}
									inst={child}
									onChange={(ni) => setChildren(children.map((c, ci) => (ci === i ? ni : c)))}
									onRemove={() => setChildren(children.filter((_, ci) => ci !== i))}
									onMoveUp={() => {
										if (i <= 0) return;
										const copy = children.slice();
										const [it] = copy.splice(i, 1);
										copy.splice(i - 1, 0, it);
										setChildren(copy);
									}}
									onMoveDown={() => {
										if (i >= children.length - 1) return;
										const copy = children.slice();
										const [it] = copy.splice(i, 1);
										copy.splice(i + 1, 0, it);
										setChildren(copy);
									}}
								/>
							))}
							<div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
								<AddChildButton label="GROW" onAdd={() => setChildren([...children, defaultFor('GROW') as any])} />
								<AddChildButton label="DIVIDE" onAdd={() => setChildren([...children, defaultFor('DIVIDE') as any])} />
								<AddChildButton label="TAG_ADD" onAdd={() => setChildren([...children, defaultFor('TAG_ADD') as any])} />
								<AddChildButton label="SET_STATE" onAdd={() => setChildren([...children, defaultFor('SET_STATE') as any])} />
								<AddChildButton label="DIE" onAdd={() => setChildren([...children, defaultFor('DIE') as any])} />
								<AddChildButton label="BLOCK" onAdd={() => setChildren([...children, { scope: 'CELL', op: 'BLOCK', children: [] } as any])} />
							</div>
						</div>
					</div>
				);
			}
			default:
				return null;
		}
	}, [inst, onChange]);

	return (
		<div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 8, marginBottom: 6, background: '#222', border: '1px solid #444', borderRadius: 6 }}>
			<div style={{ minWidth: 90, fontWeight: 600 }}>{inst.scope} {inst.op}</div>
			<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
				{fields}
			</div>
			<div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
				<button onClick={onMoveUp} title="Move up">↑</button>
				<button onClick={onMoveDown} title="Move down">↓</button>
				<button onClick={onRemove} title="Remove">✕</button>
			</div>
		</div>
	);
}

function Text({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
	return (
		<label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
			<span style={{ color: '#aaa' }}>{label}</span>
			<input value={value} onChange={(e) => onChange(e.target.value)} style={{ width: 160 }} />
		</label>
	);
}
function Num({ label, value, onChange, step = 1 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
	return (
		<label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
			<span style={{ color: '#aaa' }}>{label}</span>
			<input type="number" step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} style={{ width: 100 }} />
		</label>
	);
}
function Int({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
	return (
		<label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
			<span style={{ color: '#aaa' }}>{label}</span>
			<input type="number" step={1} value={value} onChange={(e) => onChange(parseInt(e.target.value, 10))} style={{ width: 80 }} />
		</label>
	);
}

function OrientEditor({ orient, onChange }: { orient: Orient; onChange: (o: Orient) => void }) {
	return (
		<div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
			<label style={{ color: '#aaa' }}>orient</label>
			<select
				value={orient.type}
				onChange={(e) => {
					const t = e.target.value as Orient['type'];
					if (t === 'RANDOM') onChange({ type: 'RANDOM' });
					else if (t === 'GRAD') onChange({ type: 'GRAD', signal: 'sig' });
					else onChange({ type: 'VECTOR', x: 0, y: 1 });
				}}
			>
				<option value="VECTOR">VECTOR</option>
				<option value="RANDOM">RANDOM</option>
				<option value="GRAD">GRAD</option>
			</select>
			{orient.type === 'VECTOR' && (
				<>
					<Num label="x" value={orient.x} step={0.1} onChange={(v) => onChange({ type: 'VECTOR', x: v, y: orient.y })} />
					<Num label="y" value={orient.y} step={0.1} onChange={(v) => onChange({ type: 'VECTOR', x: orient.x, y: v })} />
				</>
			)}
			{orient.type === 'GRAD' && (
				<Text label="signal" value={orient.signal} onChange={(v) => onChange({ type: 'GRAD', signal: v })} />
			)}
		</div>
	);
}


