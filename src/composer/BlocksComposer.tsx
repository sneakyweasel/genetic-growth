// @ts-ignore
import * as Blockly from 'blockly/core';
// @ts-ignore
import 'blockly/blocks';
import React, { useEffect, useMemo, useRef } from 'react';
import type { Program } from '../opcodes';

type Props = {
	onUseProgram: (program: Program) => void;
	height?: number | string;
};

let blocksDefined = false;

	function defineBlocks() {
	if (blocksDefined) return;
	blocksDefined = true;

	const jsonBlocks = [
		{
			"type": "step_params",
			"message0": "STEP_PARAMS lloyd_iters %1 dt %2",
			"args0": [
				{ "type": "field_number", "name": "LLOYD", "value": 3, "min": 0 },
				{ "type": "field_number", "name": "DT", "value": 1, "min": 0.01, "precision": 0.01 }
			],
			"previousStatement": null,
			"nextStatement": null,
			"colour": 200
		},
		{
			"type": "grow",
			"message0": "GROW rate %1 duration %2 if %3",
			"args0": [
				{ "type": "field_number", "name": "RATE", "value": 0.03, "precision": 0.01 },
				{ "type": "field_number", "name": "DUR", "value": 10, "min": 1 },
				{ "type": "field_input", "name": "IF", "text": "" }
			],
			"previousStatement": null,
			"nextStatement": null,
			"colour": 120
		},
		{
			"type": "tag_add",
			"message0": "TAG_ADD tag %1 if %2",
			"args0": [
				{ "type": "field_input", "name": "TAG", "text": "ARM" },
				{ "type": "field_input", "name": "IF", "text": "" }
			],
			"previousStatement": null,
			"nextStatement": null,
			"colour": 120
		},
		{
			"type": "divide",
			"message0": "DIVIDE orient %1 x %2 y %3 count %4 child_tag %5 if %6",
			"args0": [
				{
					"type": "field_dropdown",
					"name": "OTYPE",
					"options": [
						["VECTOR", "VECTOR"],
						["RANDOM", "RANDOM"],
						["GRAD", "GRAD"]
					]
				},
				{ "type": "field_number", "name": "OX", "value": 0, "precision": 0.1 },
				{ "type": "field_number", "name": "OY", "value": 1, "precision": 0.1 },
				{ "type": "field_number", "name": "COUNT", "value": 1, "min": 1 },
				{ "type": "field_input", "name": "CHILD_TAG", "text": "" },
				{ "type": "field_input", "name": "IF", "text": "" }
			],
			"previousStatement": null,
			"nextStatement": null,
			"colour": 0
		},
		{
			"type": "set_state",
			"message0": "SET_STATE %1 if %2",
			"args0": [
				{ "type": "field_input", "name": "STATE", "text": "MATURE" },
				{ "type": "field_input", "name": "IF", "text": "" }
			],
			"previousStatement": null,
			"nextStatement": null,
			"colour": 300
		},
		{
			"type": "block_if",
			"message0": "BLOCK if %1 %2",
			"args0": [
				{ "type": "field_input", "name": "IF", "text": "" },
				{ "type": "input_statement", "name": "CHILDREN" }
			],
			"previousStatement": null,
			"nextStatement": null,
			"colour": 260
		}
	];
	// Use the JSON-array API, compatible across builds
	const defineJson =
		(Blockly.common as any)?.defineBlocksWithJsonArray ??
		(Blockly as any).defineBlocksWithJsonArray;
	defineJson(jsonBlocks);
}

function buildToolbox() {
	return {
		"kind": "flyoutToolbox",
		"contents": [
			{ "kind": "block", "type": "step_params" },
			{ "kind": "block", "type": "grow" },
			{ "kind": "block", "type": "tag_add" },
			{ "kind": "block", "type": "divide" },
			{ "kind": "block", "type": "set_state" },
			{ "kind": "block", "type": "block_if" }
		]
	};
}

function programFromWorkspace(workspace: any): Program {
	function instFromBlock(b: any): any {
		switch (b.type) {
			case 'step_params':
				return { scope: 'GLOBAL', op: 'STEP_PARAMS', lloyd_iters: Number(b.getFieldValue('LLOYD')), dt: Number(b.getFieldValue('DT')) };
			case 'grow': {
				const ifs = b.getFieldValue('IF') || undefined;
				return { scope: 'CELL', op: 'GROW', rate: Number(b.getFieldValue('RATE')), duration: Number(b.getFieldValue('DUR')), if: ifs };
			}
			case 'tag_add': {
				const ifs = b.getFieldValue('IF') || undefined;
				return { scope: 'CELL', op: 'TAG_ADD', tag: b.getFieldValue('TAG'), if: ifs };
			}
			case 'divide': {
				const otype = b.getFieldValue('OTYPE');
				const ifs = b.getFieldValue('IF') || undefined;
				const child_tag = b.getFieldValue('CHILD_TAG') || undefined;
				const count = Number(b.getFieldValue('COUNT') || 1);
				let orient: any;
				if (otype === 'RANDOM') orient = { type: 'RANDOM' };
				else if (otype === 'GRAD') orient = { type: 'GRAD', signal: 'sig' };
				else orient = { type: 'VECTOR', x: Number(b.getFieldValue('OX')), y: Number(b.getFieldValue('OY')) };
				const inst: any = { scope: 'CELL', op: 'DIVIDE', orient, if: ifs, count };
				if (child_tag) inst.child_tag = child_tag;
				return inst;
			}
			case 'set_state': {
				const ifs = b.getFieldValue('IF') || undefined;
				return { scope: 'CELL', op: 'SET_STATE', state: b.getFieldValue('STATE'), if: ifs };
			}
			case 'block_if': {
				const ifs = b.getFieldValue('IF') || undefined;
				const children: any[] = [];
				let child = b.getInputTargetBlock('CHILDREN');
				while (child) {
					children.push(instFromBlock(child));
					child = child.getNextBlock();
				}
				return { scope: 'CELL', op: 'BLOCK', if: ifs, children };
			}
		}
		return null;
	}
	const program: any[] = [];
	const tops = workspace.getTopBlocks(true);
	for (const b of tops) {
		const inst = instFromBlock(b);
		if (inst) program.push(inst);
		let next = b.getNextBlock();
		while (next) {
			const inst2 = instFromBlock(next);
			if (inst2) program.push(inst2);
			next = next.getNextBlock();
		}
	}
	return program as Program;
}

export default function BlocksComposer({ onUseProgram, height = 'calc(100vh - 240px)' }: Props) {
	const divRef = useRef<HTMLDivElement | null>(null);
	const workspaceRef = useRef<any>(null);
	const scaleRef = useRef<number>(0.75);
	const debounceRef = useRef<number | null>(null);
	const changeHandlerRef = useRef<any>(null);

	useEffect(() => {
		defineBlocks();
		if (!divRef.current) return;
		const ws = Blockly.inject(divRef.current, {
			toolbox: buildToolbox(),
			trashcan: true,
			theme: Blockly.Themes.Dark,
			zoom: {
				controls: true,
				wheel: true,
				pinch: true,
				startScale: scaleRef.current,
				minScale: 0.5,
				maxScale: 2,
			},
		});
		workspaceRef.current = ws;
		// Try to scale flyout blocks to match start scale
		try {
			const flyout = (ws as any).getFlyout?.();
			const fws = flyout?.getWorkspace?.();
			if (fws && typeof fws.setScale === 'function') {
				fws.setScale(scaleRef.current);
				flyout.reflow?.();
			}
		} catch {}
		// Auto-update preview on changes (debounced)
		const onChange = () => {
			if (debounceRef.current !== null) {
				window.clearTimeout(debounceRef.current);
				debounceRef.current = null;
			}
			debounceRef.current = window.setTimeout(() => {
				try {
					const program = programFromWorkspace(ws);
					if (Array.isArray(program) && program.length > 0) {
						onUseProgram(program);
					}
				} catch {
					// ignore serialization errors
				}
			}, 200) as unknown as number;
		};
		ws.addChangeListener(onChange);
		changeHandlerRef.current = onChange;
		return () => {
			if (debounceRef.current !== null) {
				window.clearTimeout(debounceRef.current);
				debounceRef.current = null;
			}
			try {
				if (changeHandlerRef.current) ws.removeChangeListener(changeHandlerRef.current);
			} catch {}
			try { ws.dispose(); } catch {}
		};
	}, []);

	return (
		<div>
			<div ref={divRef} style={{ width: '100%', height, border: '1px solid #333', borderRadius: 8 }} />
			<div style={{ marginTop: 8 }}>
				<button onClick={() => onUseProgram(programFromWorkspace(workspaceRef.current))}>
					Use in Preview
				</button>
				<button
					style={{ marginLeft: 8 }}
					onClick={() => {
						const ws = workspaceRef.current;
						if (!ws) return;
						// Zoom out slightly
						scaleRef.current = Math.max(0.5, scaleRef.current - 0.1);
						ws.getWorkspace().setScale?.(scaleRef.current);
						(ws as any).resizeContents?.();
						try {
							const flyout = (ws as any).getFlyout?.();
							const fws = flyout?.getWorkspace?.();
							fws?.setScale?.(scaleRef.current);
							flyout?.reflow?.();
						} catch {}
					}}
				>
					Zoom -
				</button>
				<button
					style={{ marginLeft: 4 }}
					onClick={() => {
						const ws = workspaceRef.current;
						if (!ws) return;
						// Zoom in slightly
						scaleRef.current = Math.min(2, scaleRef.current + 0.1);
						ws.getWorkspace().setScale?.(scaleRef.current);
						(ws as any).resizeContents?.();
						try {
							const flyout = (ws as any).getFlyout?.();
							const fws = flyout?.getWorkspace?.();
							fws?.setScale?.(scaleRef.current);
							flyout?.reflow?.();
						} catch {}
					}}
				>
					Zoom +
				</button>
			</div>
		</div>
	);
}


