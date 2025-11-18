import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import stickmanUrl from './assets/stickman.jpg'
import { imageUrlToMask } from './ga/prepareTarget'
import { runGA } from './ga/ga'
import type { Program } from './opcodes'
import { simulateProgram } from './sim/engine'
import BlocksComposer from './composer/BlocksComposer'

function App() {
  const [count, setCount] = useState(0)
  const [running, setRunning] = useState(false)
  const [best, setBest] = useState<number | null>(null)
  const [improve, setImprove] = useState<number | null>(null)
  const [gen, setGen] = useState<number>(0)
  const [bestProgram, setBestProgram] = useState<Program | null>(null)
  const [stepCount, setStepCount] = useState<number>(0)
  const [isPlaying, setIsPlaying] = useState<boolean>(false)
  const playTimerRef = useRef<number | null>(null)
  const [cellCount, setCellCount] = useState<number>(0)
  const [hullVertices, setHullVertices] = useState<number>(0)
  const [hullAreaWorld, setHullAreaWorld] = useState<number>(0)
  const [avgRadiusWorld, setAvgRadiusWorld] = useState<number>(0)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  // Background image is rendered as an <img> under the canvas overlay
  const prevBestRef = useRef<number | null>(null)
  const [worldRadius, setWorldRadius] = useState<number>(25)
  const [uiLloydIters, setUiLloydIters] = useState<number>(3)
  const [uiDt, setUiDt] = useState<number>(1)
  const [previewSteps, setPreviewSteps] = useState<number>(20)
  const width = 500, height = 500

  async function runStickmanGA() {
    try {
      setRunning(true)
      setBest(null)
      setImprove(null)
      setGen(0)
      setBestProgram(null)
      prevBestRef.current = null
      const target = await imageUrlToMask(stickmanUrl, width, height, worldRadius, {
        invert: true,
        threshold: 'otsu',
        blur: true,
        trimBorder: 2
      })
      // Ensure canvas matches size
      if (canvasRef.current) {
        canvasRef.current.width = width
        canvasRef.current.height = height
      }
      const seedProgram: Program = [
        { scope: 'CELL', op: 'DIVIDE', orient: { type: 'RANDOM' }, if: 'size>1.0' }
      ]
      const result = runGA(
        seedProgram,
        target,
        { populationSize: 15, generations: 10, mutationRate: 0.3, addRemoveRate: 0.2, maxProgramLength: 16 },
        { sim: { steps: 60, worldRadius }, weightIoU: 1.0 },
        (gen, genBest, genBestProgram) => {
          // draw overlay
          drawOverlay(gen, genBest, genBestProgram, target.width, target.height, worldRadius)
          // improvement percentage vs previous best
          const prev = prevBestRef.current
          if (prev === null) {
            setImprove(null)
          } else {
            const delta = genBest - prev
            setImprove(prev > 0 ? (delta / prev) * 100 : (genBest > 0 ? 100 : 0))
          }
          prevBestRef.current = genBest
          setBest(genBest)
          setGen(gen + 1)
          setBestProgram(genBestProgram)
        }
      )
      console.log('Stickman best program:', result.bestProgram)
    } catch (e) {
      console.error(e)
    } finally {
      setRunning(false)
    }
  }

  function drawOverlay(gen: number, genBest: number, program: Program, w: number, h: number, R: number, steps: number = 60) {
    const cvs = canvasRef.current
    if (!cvs) return
    const ctx = cvs.getContext('2d')
    if (!ctx) return
    // clear
    ctx.clearRect(0, 0, w, h)
    // Background picture is a sibling <img>; only draw overlay here
    // simulate current best and draw per-cell discs; union approximates the hull
    const sim = simulateProgram(program, { steps, worldRadius: R, maxCells: 2000 })
    // update metrics (union computed below)
    setCellCount(sim.cells.length)
    setHullVertices(0)
    setAvgRadiusWorld(sim.cells.length ? sim.cells.reduce((s, c) => s + c.size, 0) / sim.cells.length : 0)
    const mapX = (x: number) => Math.round(((x + R) / (2 * R)) * (w - 1))
    const mapY = (y: number) => Math.round(((y + R) / (2 * R)) * (h - 1))
    // Prepare offscreen canvas to compute union area
    const off = document.createElement('canvas')
    off.width = w
    off.height = h
    const octx = off.getContext('2d')!
    octx.clearRect(0, 0, w, h)
    const pixPerWorld = (w - 1) / (2 * R)
    // Draw discs
    for (const c of sim.cells) {
      const x = mapX(c.pos.x), y = mapY(c.pos.y)
      const rPix = Math.max(1, Math.round(c.size * pixPerWorld))
      // mask
      octx.fillStyle = '#ffffff'
      octx.beginPath()
      octx.arc(x, y, rPix, 0, Math.PI * 2)
      octx.fill()
      // visual
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = c.state === 'MATURE' ? 'rgba(60,255,100,0.22)' : 'rgba(0,255,213,0.18)'
      ctx.beginPath()
      ctx.arc(x, y, rPix, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(x, y, rPix, 0, Math.PI * 2)
      ctx.stroke()
    }
    // Compute union area
    const img = octx.getImageData(0, 0, w, h)
    let count = 0
    for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 0) count++
    const worldAreaPerPixel = Math.pow((2 * R) / (w - 1), 2)
    setHullAreaWorld(count * worldAreaPerPixel)
    // Centers
    for (const c of sim.cells) {
      const x = mapX(c.pos.x), y = mapY(c.pos.y)
      ctx.beginPath()
      ctx.fillStyle = c.state === 'MATURE' ? '#3cff64' : '#ff3333'
      ctx.arc(x, y, 2.5, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Stepper controls
  function stepOnce() {
    if (!bestProgram) return
    const next = stepCount + 1
    setStepCount(next)
    drawOverlay(0, 0, bestProgram, width, height, worldRadius, next)
  }

  function resetSteps() {
    setStepCount(0)
    if (bestProgram) {
      drawOverlay(0, 0, bestProgram, width, height, worldRadius, 0)
    } else {
      const cvs = canvasRef.current
      if (cvs) {
        const ctx = cvs.getContext('2d')
        if (ctx) ctx.clearRect(0, 0, width, height)
      }
    }
  }

  useEffect(() => {
    if (isPlaying) {
      // start interval
      playTimerRef.current = window.setInterval(() => {
        stepOnce()
      }, 150) as unknown as number
    } else if (playTimerRef.current !== null) {
      window.clearInterval(playTimerRef.current)
      playTimerRef.current = null
    }
    return () => {
      if (playTimerRef.current !== null) {
        window.clearInterval(playTimerRef.current)
        playTimerRef.current = null
      }
    }
  }, [isPlaying, bestProgram, stepCount])

  return (
    <>
      <h1>Hox Voronoi Growth — GA Demo</h1>
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        {/* Left: Visualization */}
        <div style={{ flex: '0 0 auto' }}>
          <div style={{ marginBottom: 8, fontWeight: 600 }}>Target + Overlay</div>
          <div style={{ position: 'relative', width, height }}>
            <img
              src={stickmanUrl}
              width={width}
              height={height}
              alt="target"
              style={{ display: 'block', filter: 'brightness(0.8)' }}
            />
            <canvas
              ref={canvasRef}
              width={width}
              height={height}
              style={{ position: 'absolute', left: 0, top: 0, border: '1px solid #333', pointerEvents: 'none', zIndex: 1 }}
            />
          </div>
          <div style={{ marginTop: 8, fontSize: 12, color: '#ddd' }}>
            <div>Cells: {cellCount}</div>
            <div>Union area (world units²): {hullAreaWorld.toFixed(2)}</div>
            <div>Avg radius (world units): {avgRadiusWorld.toFixed(2)}</div>
          </div>
        </div>
        {/* Right: Controls and Metrics */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <section style={{ padding: 12, border: '1px solid #333', borderRadius: 8 }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Controls</div>
            <button onClick={runStickmanGA} disabled={running}>
              {running ? 'Running GA…' : 'Run Stickman GA'}
            </button>
            <button
              style={{ marginLeft: 8 }}
              onClick={() => {
                // Stickman-like staged branching plan:
                // - Early upward/head nib
                // - Trunk (down)
                // - Upper body arms (diagonals) while state==UPPER
                // - Later lower body legs (down-diagonals) while state==LOWER
                const prog: Program = [
                  { scope: 'GLOBAL', op: 'STEP_PARAMS', lloyd_iters: uiLloydIters, dt: uiDt },
                  // Head inflation and tagging
                  { scope: 'CELL', op: 'BLOCK', if: 'age<1.0', children: [
                    { scope: 'CELL', op: 'GROW', rate: 0.035, duration: 12 } as any,
                  ] as any },
                  { scope: 'CELL', op: 'TAG_ADD', tag: 'HEAD', if: 'age<1.2' },
                  // Start trunk: create first TRUNK child from the seed
                  { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0, y: 1 }, child_tag: 'TRUNK', if: '!HAS("HEAD") & age>0.6 & size>1.0 & state!="MATURE"' },

                  // Trunk lineage logic
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("TRUNK")', children: [
                    // Continue extending trunk
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0, y: 1 }, child_tag: 'TRUNK', if: 'age>0.6 & size>1.0 & state!="MATURE"' } as any,
                    // Shoulder/hip broadening
                    { scope: 'CELL', op: 'GROW', rate: 0.02, duration: 8, if: 'age>0.5 & age<=1.5' } as any,
                    // Arms
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: -0.9, y: 0.4 }, child_tag: 'ARM_L_ROOT', if: 'age>1.0 & size>1.0 & state!="MATURE"' } as any,
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0.9, y: 0.4 },  child_tag: 'ARM_R_ROOT', if: 'age>1.0 & size>1.0 & state!="MATURE"' } as any,
                    // Legs
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: -0.5, y: 1.0 }, child_tag: 'LEG_L_ROOT', if: 'age>1.6 & size>1.0 & state!="MATURE"' } as any,
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0.5, y: 1.0 },  child_tag: 'LEG_R_ROOT', if: 'age>1.6 & size>1.0 & state!="MATURE"' } as any,
                  ] as any },

                  // Arm left lineage
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("ARM_L_ROOT")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: -0.9, y: 0.4 }, child_tag: 'FOREARM_L', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("FOREARM_L")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: -0.8, y: 0.2 }, child_tag: 'HAND_L', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("HAND_L")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: -0.8, y: 0.1 }, child_tag: 'FINGER_L', if: 'size>1.0 & state!="MATURE"' } as any,
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: -0.9, y: 0.1 }, child_tag: 'FINGER_L', if: 'size>1.0 & state!="MATURE"' } as any,
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: -1.0, y: 0.1 }, child_tag: 'FINGER_L', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },

                  // Arm right lineage
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("ARM_R_ROOT")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0.9, y: 0.4 }, child_tag: 'FOREARM_R', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("FOREARM_R")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0.8, y: 0.2 }, child_tag: 'HAND_R', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("HAND_R")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0.8, y: 0.1 }, child_tag: 'FINGER_R', if: 'size>1.0 & state!="MATURE"' } as any,
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0.9, y: 0.1 }, child_tag: 'FINGER_R', if: 'size>1.0 & state!="MATURE"' } as any,
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 1.0, y: 0.1 }, child_tag: 'FINGER_R', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },

                  // Leg left lineage
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("LEG_L_ROOT")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: -0.4, y: 1.0 }, child_tag: 'CALF_L', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("CALF_L")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: -0.3, y: 1.0 }, child_tag: 'FOOT_L', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("FOOT_L")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: -0.2, y: 0.2 }, child_tag: 'TOE_L', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },

                  // Leg right lineage
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("LEG_R_ROOT")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0.4, y: 1.0 }, child_tag: 'CALF_R', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("CALF_R")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0.3, y: 1.0 }, child_tag: 'FOOT_R', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },
                  { scope: 'CELL', op: 'BLOCK', if: 'HAS("FOOT_R")', children: [
                    { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0.2, y: 0.2 }, child_tag: 'TOE_R', if: 'size>1.0 & state!="MATURE"' } as any,
                  ] as any },

                  // Maturation: stop replication (but do not die)
                  { scope: 'CELL', op: 'SET_STATE', state: 'MATURE', if: 'age>7' }
                ]
                setBestProgram(prog)
                setBest(null)
                setImprove(null)
                setGen(0)
                setStepCount(0)
                drawOverlay(0, 0, prog, width, height, worldRadius, previewSteps)
              }}
              disabled={running}
            >
              Run Stickman Plan
            </button>
            <button
              style={{ marginLeft: 8 }}
              onClick={() => {
                // Minimal test "DNA" program rendered without GA
                const prog: Program = [
                  { scope: 'GLOBAL', op: 'STEP_PARAMS', lloyd_iters: uiLloydIters, dt: uiDt },
                  { scope: 'GLOBAL', op: 'SIGNAL_DEFINE', name: 'wnt', D: 1.2, decay: 0.015 },
                  { scope: 'CELL', op: 'SECRETE', signal: 'wnt', rate: 0.05, if: 'state=="EPI"' },
                  // main trunk: early downward divisions
                  { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0, y: 1 }, if: 'size>1.05 & age>0.5' },
                  // branching: split left/right after cells mature a bit
                  { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: -0.7, y: 1 }, if: 'size>1.05 & age>2' },
                  { scope: 'CELL', op: 'DIVIDE', orient: { type: 'VECTOR', x: 0.7, y: 1 },  if: 'size>1.05 & age>2' },
                  // light pruning to keep demo responsive
                  { scope: 'CELL', op: 'DIE', if: 'age>20' }
                ]
                setBestProgram(prog)
                setBest(null)
                setImprove(null)
                setGen(0)
                // Draw one-shot overlay for the fixed program
                drawOverlay(0, 0, prog, width, height, worldRadius, previewSteps)
              }}
              disabled={running}
            >
              Run Test Program
            </button>
            <div style={{ marginTop: 12 }}>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>Globals</div>
              <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr 60px', gap: 6, alignItems: 'center' }}>
                <label>World radius</label>
                <input type="range" min={10} max={100} step={1} value={worldRadius} onChange={(e) => setWorldRadius(parseInt(e.target.value, 10))} />
                <span>{worldRadius}</span>

                <label>Relax iters</label>
                <input type="range" min={0} max={10} step={1} value={uiLloydIters} onChange={(e) => setUiLloydIters(parseInt(e.target.value, 10))} />
                <span>{uiLloydIters}</span>

                <label>dt</label>
                <input type="range" min={0.2} max={2} step={0.1} value={uiDt} onChange={(e) => setUiDt(parseFloat(e.target.value))} />
                <span>{uiDt.toFixed(1)}</span>

                <label>Preview steps</label>
                <input type="range" min={5} max={120} step={5} value={previewSteps} onChange={(e) => setPreviewSteps(parseInt(e.target.value, 10))} />
                <span>{previewSteps}</span>
              </div>
            </div>
            <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
              <button onClick={stepOnce} disabled={running || !bestProgram}>Step</button>
              <button
                onClick={() => setIsPlaying((p) => !p)}
                disabled={running || !bestProgram}
              >
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button onClick={resetSteps} disabled={running || !bestProgram}>Reset</button>
              <span style={{ marginLeft: 8, fontSize: 12, color: '#bbb' }}>Steps: {stepCount}</span>
            </div>
          </section>
          <section style={{ padding: 12, border: '1px solid #333', borderRadius: 8 }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Composer (Scratch-like)</div>
            <BlocksComposer
              onUseProgram={(prog) => {
                setBestProgram(prog)
                setBest(null)
                setImprove(null)
                setGen(0)
                setStepCount(0)
                drawOverlay(0, 0, prog, width, height, worldRadius, previewSteps)
              }}
            />
          </section>
          <section style={{ padding: 12, border: '1px solid #333', borderRadius: 8, minWidth: 280 }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Metrics</div>
            <div>Generation: {gen}</div>
            <div>Best IoU: {best !== null ? best.toFixed(4) : '-'}</div>
            <div>Improvement: {improve !== null ? `${improve.toFixed(1)}%` : '-'}</div>
            <div>World radius: {worldRadius}</div>
            <div>Canvas: {width}×{height}</div>
          </section>
          <section style={{ padding: 12, border: '1px solid #333', borderRadius: 8, minWidth: 280, maxWidth: 420 }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Best Program</div>
            <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0, fontSize: 12 }}>
{bestProgram ? JSON.stringify(bestProgram, null, 2) : '// Run GA to see the evolving best program here'}
            </pre>
          </section>
        </div>
      </div>
    </>
  )
}

export default App
