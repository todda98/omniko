import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  FolderOpen,
  Layers,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wrench,
  Zap,
  AlertTriangle,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { withApiToken } from '../lib/server';

interface CadEngineInfo {
  available: boolean;
  version?: string;
  path?: string;
  role: string;
}

interface CadProjectFile {
  name: string;
  size_bytes: number;
  ext: string;
  url: string;
}

interface CadProject {
  slug: string;
  name: string;
  kind: '3d' | 'pcb' | string;
  updated_at: string;
  material?: string;
  metrics?: Record<string, any>;
  files: CadProjectFile[];
  code?: string;
  spec?: Record<string, any>;
}

interface StlTriangle {
  n: [number, number, number];
  v: [[number, number, number], [number, number, number], [number, number, number]];
}

function parseStlBuffer(buffer: ArrayBuffer): StlTriangle[] {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  // Check binary STL size match first
  if (bytes.byteLength >= 84) {
    const count = view.getUint32(80, true);
    const expected = 84 + count * 50;
    if (count > 0 && count < 400000 && Math.abs(expected - bytes.byteLength) <= 2) {
      const tris: StlTriangle[] = [];
      let off = 84;
      for (let i = 0; i < count; i++) {
        const nx = view.getFloat32(off, true);
        const ny = view.getFloat32(off + 4, true);
        const nz = view.getFloat32(off + 8, true);
        const v1: [number, number, number] = [
          view.getFloat32(off + 12, true),
          view.getFloat32(off + 16, true),
          view.getFloat32(off + 20, true),
        ];
        const v2: [number, number, number] = [
          view.getFloat32(off + 24, true),
          view.getFloat32(off + 28, true),
          view.getFloat32(off + 32, true),
        ];
        const v3: [number, number, number] = [
          view.getFloat32(off + 36, true),
          view.getFloat32(off + 40, true),
          view.getFloat32(off + 44, true),
        ];
        tris.push({ n: [nx, ny, nz], v: [v1, v2, v3] });
        off += 50;
      }
      return tris;
    }
  }
  // ASCII STL fallback
  const text = new TextDecoder().decode(bytes);
  const tris: StlTriangle[] = [];
  const facetRe = /facet\s+normal\s+([\deE.+\-]+)\s+([\deE.+\-]+)\s+([\deE.+\-]+)[\s\S]*?vertex\s+([\deE.+\-]+)\s+([\deE.+\-]+)\s+([\deE.+\-]+)\s+vertex\s+([\deE.+\-]+)\s+([\deE.+\-]+)\s+([\deE.+\-]+)\s+vertex\s+([\deE.+\-]+)\s+([\deE.+\-]+)\s+([\deE.+\-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = facetRe.exec(text)) !== null) {
    tris.push({
      n: [Number(m[1]), Number(m[2]), Number(m[3])],
      v: [
        [Number(m[4]), Number(m[5]), Number(m[6])],
        [Number(m[7]), Number(m[8]), Number(m[9])],
        [Number(m[10]), Number(m[11]), Number(m[12])],
      ],
    });
  }
  return tris;
}

function InteractiveStlViewer({ stlUrl }: { stlUrl: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [triangles, setTriangles] = useState<StlTriangle[]>([]);
  const [loading, setLoading] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [error, setError] = useState('');
  const rotRef = useRef({ yaw: 0.68, pitch: 0.55, zoom: 1.0 });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });
  const [renderTick, setRenderTick] = useState(0);

  useEffect(() => {
    if (!stlUrl) {
      setTriangles([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    fetch(stlUrl, { cache: 'no-store' })
      .then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then(buf => {
        if (cancelled) return;
        const parsed = parseStlBuffer(buf);
        setTriangles(parsed);
        rotRef.current = { yaw: 0.68, pitch: 0.55, zoom: 1.0 };
        setRenderTick(t => t + 1);
      })
      .catch(err => {
        if (!cancelled) setError(String(err?.message || err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stlUrl]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(280, cv.clientWidth || 540);
    const cssH = Math.max(240, cv.clientHeight || 340);
    cv.width = Math.round(cssW * dpr);
    cv.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Sfondo studio engineering dark gradient
    const bg = ctx.createLinearGradient(0, 0, 0, cssH);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(1, '#1e293b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cssW, cssH);

    // Griglia leggera di sfondo
    ctx.strokeStyle = 'rgba(148,163,184,0.08)';
    ctx.lineWidth = 1;
    for (let x = 24; x < cssW; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, cssH);
      ctx.stroke();
    }
    for (let y = 24; y < cssH; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cssW, y);
      ctx.stroke();
    }

    if (triangles.length === 0) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(loading ? 'Loading 3D geometry...' : 'Click "Generate 3D" to preview the model', cssW / 2, cssH / 2);
      return;
    }

    // Calcola centro e scala bounding box
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const tri of triangles) {
      for (const [x, y, z] of tri.v) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const cz = (minZ + maxZ) / 2;
    const maxDim = Math.max(1e-3, maxX - minX, maxY - minY, maxZ - minZ);
    const { yaw, pitch, zoom } = rotRef.current;
    const scale = (Math.min(cssW, cssH) * 0.62 * zoom) / maxDim;

    const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);

    const rotPt = (x: number, y: number, z: number): [number, number, number] => {
      const rx = x * cyaw - y * syaw;
      const ry = x * syaw + y * cyaw;
      const rz = z;
      const y2 = ry * cp - rz * sp;
      const z2 = ry * sp + rz * cp;
      return [rx, y2, z2];
    };

    // Luce direzionale da alto-sinistra + luce di riempimento
    const lx = 0.45, ly = -0.35, lz = 0.82;

    const step = triangles.length > 25000 ? Math.ceil(triangles.length / 25000) : 1;
    const projected: Array<{ pts: [number, number][]; depth: number; shade: number }> = [];

    for (let i = 0; i < triangles.length; i += step) {
      const tri = triangles[i];
      const p0 = rotPt(tri.v[0][0] - cx, tri.v[0][1] - cy, tri.v[0][2] - cz);
      const p1 = rotPt(tri.v[1][0] - cx, tri.v[1][1] - cy, tri.v[1][2] - cz);
      const p2 = rotPt(tri.v[2][0] - cx, tri.v[2][1] - cy, tri.v[2][2] - cz);

      // Calcola normale ruotata per shading Lambertiano
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const nlen = Math.hypot(nx, ny, nz) || 1;
      const dot = Math.abs((nx * lx + ny * ly + nz * lz) / nlen);
      const shade = Math.min(1, 0.25 + dot * 0.75);

      const depth = (p0[2] + p1[2] + p2[2]) / 3;
      const midX = cssW / 2;
      const midY = cssH / 2;
      projected.push({
        pts: [
          [midX + p0[0] * scale, midY - p0[1] * scale],
          [midX + p1[0] * scale, midY - p1[1] * scale],
          [midX + p2[0] * scale, midY - p2[1] * scale],
        ],
        depth,
        shade,
      });
    }

    projected.sort((a, b) => a.depth - b.depth);

    for (const f of projected) {
      ctx.beginPath();
      ctx.moveTo(f.pts[0][0], f.pts[0][1]);
      ctx.lineTo(f.pts[1][0], f.pts[1][1]);
      ctx.lineTo(f.pts[2][0], f.pts[2][1]);
      ctx.closePath();
      if (wireframe) {
        ctx.strokeStyle = `rgba(56, 189, 248, ${(0.25 + f.shade * 0.55).toFixed(2)})`;
        ctx.lineWidth = 0.7;
        ctx.stroke();
      } else {
        const r = Math.round(45 + f.shade * 125);
        const g = Math.round(115 + f.shade * 110);
        const b = Math.round(165 + f.shade * 80);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fill();
        ctx.strokeStyle = 'rgba(15,23,42,0.14)';
        ctx.lineWidth = 0.4;
        ctx.stroke();
      }
    }

    // Triade assi XYZ in basso a sinistra
    const axOx = 36, axOy = cssH - 32;
    const drawAxis = (vec: [number, number, number], col: string, lbl: string) => {
      const rp = rotPt(vec[0], vec[1], vec[2]);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(axOx, axOy);
      ctx.lineTo(axOx + rp[0] * 22, axOy - rp[1] * 22);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.font = 'bold 10px monospace';
      ctx.fillText(lbl, axOx + rp[0] * 28 - 3, axOy - rp[1] * 28 + 3);
    };
    drawAxis([1, 0, 0], '#f87171', 'X');
    drawAxis([0, 1, 0], '#4ade80', 'Y');
    drawAxis([0, 0, 1], '#60a5fa', 'Z');
  }, [triangles, wireframe, loading, renderTick]);

  return (
    <div className="relative rounded-2xl overflow-hidden border border-slate-700/60 bg-slate-900 select-none">
      <canvas
        ref={canvasRef}
        className="w-full h-[320px] sm:h-[380px] block cursor-grab active:cursor-grabbing touch-none"
        onPointerDown={e => {
          dragRef.current = { active: true, x: e.clientX, y: e.clientY };
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={e => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.x;
          const dy = e.clientY - dragRef.current.y;
          dragRef.current = { active: true, x: e.clientX, y: e.clientY };
          rotRef.current.yaw += dx * 0.01;
          rotRef.current.pitch = Math.max(-1.5, Math.min(1.5, rotRef.current.pitch + dy * 0.01));
          setRenderTick(t => t + 1);
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onWheel={e => {
          e.preventDefault();
          rotRef.current.zoom = Math.max(0.4, Math.min(3.0, rotRef.current.zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
          setRenderTick(t => t + 1);
        }}
      />
      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            rotRef.current.zoom = Math.min(3.0, rotRef.current.zoom * 1.18);
            setRenderTick(t => t + 1);
          }}
          className="h-7 w-7 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-600/70 text-xs font-bold text-slate-200 cursor-pointer flex items-center justify-center"
          title="Zoom +"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => {
            rotRef.current.zoom = Math.max(0.4, rotRef.current.zoom * 0.85);
            setRenderTick(t => t + 1);
          }}
          className="h-7 w-7 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-600/70 text-xs font-bold text-slate-200 cursor-pointer flex items-center justify-center"
          title="Zoom −"
        >
          −
        </button>
        <button
          type="button"
          onClick={() => setWireframe(w => !w)}
          className="px-2.5 py-1 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-600/70 text-[11px] font-medium text-slate-200 cursor-pointer"
        >
          {wireframe ? 'Solid' : 'Wireframe'}
        </button>
        <button
          type="button"
          onClick={() => {
            rotRef.current = { yaw: 0.68, pitch: 0.55, zoom: 1.0 };
            setRenderTick(t => t + 1);
          }}
          className="p-1.5 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-600/70 text-slate-200 cursor-pointer"
          title="Reset camera 3D"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="absolute bottom-2 right-3 text-[10px] font-mono text-slate-400">
        {triangles.length > 0 ? `${triangles.length.toLocaleString()} triangles · Drag to orbit` : ''}
      </div>
      {error && (
        <div className="absolute inset-x-3 bottom-8 rounded-xl bg-rose-950/90 border border-rose-700 px-3 py-2 text-xs text-rose-200">
          STL viewer error: {error}
        </div>
      )}
    </div>
  );
}

function PcbBoardPreview({ spec }: { spec: Record<string, any> | null }) {
  if (!spec) return null;
  const board = Array.isArray(spec.board_mm) && spec.board_mm.length === 2 ? spec.board_mm : [50, 35];
  const bw = Math.max(10, Number(board[0]) || 50);
  const bh = Math.max(10, Number(board[1]) || 35);
  const comps: Array<any> = Array.isArray(spec.components) ? spec.components : [];
  const nets: Array<any> = Array.isArray(spec.nets) ? spec.nets : [];
  const compByRef: Record<string, { x: number; y: number }> = {};
  for (const c of comps) {
    if (c?.ref) compByRef[String(c.ref).toUpperCase()] = { x: Number(c.x) || bw / 2, y: Number(c.y) || bh / 2 };
  }

  return (
    <div className="rounded-2xl border border-emerald-900/50 bg-[#071c15] p-3">
      <div className="flex items-center justify-between text-[11px] text-emerald-300 font-mono mb-2">
        <span>2D PCB Preview ({bw} × {bh} mm)</span>
        <span>{comps.length} components · {nets.length} nets</span>
      </div>
      <svg viewBox={`-4 -4 ${bw + 8} ${bh + 8}`} className="w-full max-h-[280px] rounded-xl bg-[#04120e]">
        <rect x={0} y={0} width={bw} height={bh} rx={1.5} fill="#0d4a34" stroke="#34d399" strokeWidth={0.4} />
        {/* Ratsnest nets */}
        {nets.map((n, ni) => {
          const pts = (n.nodes || [])
            .map((node: string) => compByRef[String(node).split('.')[0].toUpperCase()])
            .filter(Boolean);
          if (pts.length < 2) return null;
          const color = String(n.name || '').toLowerCase() === 'gnd' ? '#38bdf8' : '#fbbf24';
          return pts.slice(1).map((pt: { x: number; y: number }, pi: number) => (
            <line
              key={`${ni}-${pi}`}
              x1={pts[pi].x}
              y1={pts[pi].y}
              x2={pt.x}
              y2={pt.y}
              stroke={color}
              strokeWidth={0.28}
              strokeDasharray="0.8 0.5"
              opacity={0.75}
            />
          ));
        })}
        {/* Components */}
        {comps.map((c, idx) => {
          const cx = Number(c.x) || bw / 2;
          const cy = Number(c.y) || bh / 2;
          return (
            <g key={idx}>
              <rect x={cx - 2.4} y={cy - 1.6} width={4.8} height={3.2} rx={0.4} fill="#1f2937" stroke="#e5e7eb" strokeWidth={0.25} />
              <circle cx={cx - 1.6} cy={cy} r={0.55} fill="#fbbf24" />
              <circle cx={cx + 1.6} cy={cy} r={0.55} fill="#fbbf24" />
              <text x={cx} y={cy - 2.2} textAnchor="middle" fill="#f8fafc" fontSize={2.1} fontFamily="monospace" fontWeight="bold">
                {c.ref}
              </text>
              <text x={cx} y={cy + 3.6} textAnchor="middle" fill="#a7f3d0" fontSize={1.6} fontFamily="monospace">
                {c.value}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function CadStudioView({ getApi }: { getApi: (path: string) => string }) {
  const { L } = useI18n();
  const [subTab, setSubTab] = useState<'3d' | 'pcb' | 'calc'>('3d');
  const [engines, setEngines] = useState<Record<string, CadEngineInfo>>({});
  const [materials, setMaterials] = useState<Record<string, number>>({ PLA: 1.24, PETG: 1.27, 'Alluminio 6061': 2.7 });
  const [templates, setTemplates] = useState<any[]>([]);
  const [projects, setProjects] = useState<CadProject[]>([]);

  // 3D state
  const [slug3d, setSlug3d] = useState('case_elettronica');
  const [name3d, setName3d] = useState('Case Elettronica Parametrico');
  const [material3d, setMaterial3d] = useState('PETG');
  const [code3d, setCode3d] = useState('');
  const [exportDxf, setExportDxf] = useState(false);
  const [busy3d, setBusy3d] = useState(false);
  const [result3d, setResult3d] = useState<any>(null);
  const [stlRev, setStlRev] = useState(1);
  const [errorMsg, setErrorMsg] = useState('');
  const hasAutoSelectedRef = useRef(false);

  const openSavedProject = useCallback((p: CadProject) => {
    setErrorMsg('');
    if (p.kind === 'pcb') {
      setSubTab('pcb');
      setSlugPcb(p.slug);
      if (p.spec) setPcbSpecJson(JSON.stringify(p.spec, null, 2));
      setResultPcb(p);
    } else {
      setSubTab('3d');
      setSlug3d(p.slug);
      setName3d(p.name);
      if (p.code) setCode3d(p.code);
      if (p.material) setMaterial3d(p.material);
      const stlF = (p.files || []).find(f => f.ext === '.stl');
      setResult3d({ ...p, stl_url: stlF?.url || '' });
      setStlRev(v => v + 1);
    }
  }, []);

  // PCB state
  const [slugPcb, setSlugPcb] = useState('ldo_3v3_psu');
  const [pcbSpecJson, setPcbSpecJson] = useState('');
  const [busyPcb, setBusyPcb] = useState(false);
  const [resultPcb, setResultPcb] = useState<any>(null);

  // Calc state
  const [calcType, setCalcType] = useState<'rc_filter' | 'voltage_divider' | 'led_resistor' | 'buck_stage'>('buck_stage');
  const [calcParams, setCalcParams] = useState<Record<string, string>>({
    vin: '12', vout: '3.3', iout_a: '1.5', fsw_hz: '500000',
    r_ohm: '10000', c_farad: '0.0000001',
    r1_ohm: '10000', r2_ohm: '10000',
    v_supply: '5', v_forward: '2.0', i_ma: '10',
  });
  const [calcResult, setCalcResult] = useState<any>(null);

  // Fusion 360 MCP Bridge state
  const [fusionStatus, setFusionStatus] = useState<any>(null);
  const [fusionUrlInput, setFusionUrlInput] = useState('http://127.0.0.1:9099');
  const [fusionTokenInput, setFusionTokenInput] = useState('');
  const [fusionBusy, setFusionBusy] = useState('');
  const [fusionNotice, setFusionNotice] = useState('');
  const [fusionScreenshotUrl, setFusionScreenshotUrl] = useState('');
  const [showFusionJson, setShowFusionJson] = useState(false);

  // Universal 3D Slicer & Printer Bridge state
  const [printStatus, setPrintStatus] = useState<any>(null);
  const [printerType, setPrinterType] = useState('slicer_handoff');
  const [printerName, setPrinterName] = useState('My 3D Printer');
  const [printerUrl, setPrinterUrl] = useState('');
  const [printerApiKey, setPrinterApiKey] = useState('');
  const [defaultSlicer, setDefaultSlicer] = useState('anycubic_slicer');
  const [printBusy, setPrintBusy] = useState('');
  const [printNotice, setPrintNotice] = useState('');
  const [renderPreviewUrl, setRenderPreviewUrl] = useState('');
  const [renderBusy, setRenderBusy] = useState('');

  const handleRenderPng = async (mode: 'preview' | 'studio') => {
    if (!result3d?.slug) return;
    setRenderBusy(mode);
    setErrorMsg('');
    try {
      const ep = mode === 'studio' ? '/api/cad/render/studio' : '/api/cad/render/preview';
      const res = await fetch(getApi(ep), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: result3d.slug, samples: 48 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`);
      const u = data.render_url || data.preview_url || '';
      if (u) setRenderPreviewUrl(withApiToken(getApi(`${u}?v=${Date.now()}`)));
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    } finally {
      setRenderBusy('');
    }
  };

  const loadPrintStatus = useCallback(async () => {
    try {
      const res = await fetch(getApi('/api/cad/print/status'));
      if (res.ok) {
        const d = await res.json();
        setPrintStatus(d);
        if (d.config) {
          setPrinterType(d.config.printer_type || 'slicer_handoff');
          setPrinterName(d.config.printer_name || 'My 3D Printer');
          setPrinterUrl(d.config.printer_url || '');
          setDefaultSlicer(d.config.default_slicer || 'anycubic_slicer');
        }
      }
    } catch {
      /* ignore */
    }
  }, [getApi]);

  const handleSavePrinterConfig = async () => {
    setPrintBusy('save');
    setPrintNotice('');
    setErrorMsg('');
    try {
      const res = await fetch(getApi('/api/cad/print/config'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          printer_type: printerType,
          printer_name: printerName,
          printer_url: printerUrl,
          api_key: printerApiKey || undefined,
          default_slicer: defaultSlicer,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setPrintStatus(data);
      setPrinterApiKey('');
      setPrintNotice(L('Configurazione stampante 3D salvata.', '3D printer configuration saved.'));
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    } finally {
      setPrintBusy('');
    }
  };

  const handleSendToPrinterOrSlicer = async (slug: string, action: 'open_slicer' | 'upload') => {
    if (!slug) return;
    setPrintBusy(action);
    setPrintNotice('');
    setErrorMsg('');
    try {
      const res = await fetch(getApi('/api/cad/print/send'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, action, slicer_id: defaultSlicer }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`);
      setPrintNotice(data.message || `Sent '${slug}' (${action}).`);
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    } finally {
      setPrintBusy('');
    }
  };

  const loadFusionStatus = useCallback(async () => {
    try {
      const res = await fetch(getApi('/api/cad/fusion/status'));
      if (res.ok) {
        const d = await res.json();
        setFusionStatus(d);
        if (d.bridge_url) setFusionUrlInput(prev => (prev === 'http://127.0.0.1:9099' || !prev ? d.bridge_url : prev));
        if (d.bridge_token) setFusionTokenInput(prev => prev || d.bridge_token);
      }
    } catch {
      /* ignore */
    }
  }, [getApi]);

  const handleSaveFusionConfig = async () => {
    setFusionBusy('config');
    setFusionNotice('');
    setErrorMsg('');
    try {
      const res = await fetch(getApi('/api/cad/fusion/config'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bridge_url: fusionUrlInput.trim(),
          bridge_token: fusionTokenInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`);
      setFusionStatus(data);
      if (data.bridge_url) setFusionUrlInput(data.bridge_url);
      if (data.bridge_token) setFusionTokenInput(data.bridge_token);
      setFusionNotice(
        data.bridge_online
          ? L(
              `Connesso a Fusion 360 (${data.active_document || 'Design attivo'}) su ${data.bridge_url}!`,
              `Connected to Fusion 360 (${data.active_document || 'Active design'}) on ${data.bridge_url}!`,
            )
          : L(
              `Configurazione salvata (${data.bridge_url}). Apri Fusion 360 con OmniLocalFusionBridge attivo per andare Online.`,
              `Configuration saved (${data.bridge_url}). Open Fusion 360 with OmniLocalFusionBridge running to go Online.`,
            ),
      );
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    } finally {
      setFusionBusy('');
    }
  };

  const handleCaptureFusionViewport = async () => {
    setFusionBusy('shot');
    setErrorMsg('');
    try {
      const res = await fetch(getApi('/api/cad/fusion/screenshot'), { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`);
      if (data.data_url) setFusionScreenshotUrl(data.data_url);
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    } finally {
      setFusionBusy('');
    }
  };

  const handleInstallFusionAddin = async () => {
    setFusionBusy('install');
    setFusionNotice('');
    setErrorMsg('');
    try {
      const res = await fetch(getApi('/api/cad/fusion/install-addin'), { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`);
      setFusionNotice(data.instructions || L('Add-In installato in Fusion 360.', 'Add-In installed in Fusion 360.'));
      await loadFusionStatus();
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    } finally {
      setFusionBusy('');
    }
  };

  const handleRegisterFusionMcp = async () => {
    setFusionBusy('mcp');
    setFusionNotice('');
    setErrorMsg('');
    try {
      const res = await fetch(getApi('/api/cad/fusion/register-mcp'), { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`);
      setFusionNotice(
        L(
          `Server MCP Fusion 360 registrato (${data.tools_count || 0} tool sincronizzati).`,
          `Fusion 360 MCP server registered (${data.tools_count || 0} tools synced).`,
        ),
      );
      await loadFusionStatus();
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    } finally {
      setFusionBusy('');
    }
  };

  const handleSendStepToFusion = async (slug: string) => {
    if (!slug) return;
    setFusionBusy('send');
    setFusionNotice('');
    setErrorMsg('');
    try {
      const res = await fetch(getApi('/api/cad/fusion/send-step'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`);
      setFusionNotice(
        L(
          `Modello '${slug}' importato in Fusion 360 (${data.document_name || 'Design attivo'}).`,
          `Model '${slug}' imported into Fusion 360 (${data.document_name || 'Active design'}).`,
        ),
      );
      await loadFusionStatus();
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    } finally {
      setFusionBusy('');
    }
  };

  const loadAll = useCallback(async () => {
    try {
      const [stRes, prRes] = await Promise.all([
        fetch(getApi('/api/cad/status')),
        fetch(getApi('/api/cad/projects')),
      ]);
      if (stRes.ok) {
        const d = await stRes.json();
        setEngines(d.engines || {});
        if (d.materials) setMaterials(d.materials);
        const tpls = Array.isArray(d.templates) ? d.templates : [];
        setTemplates(tpls);
        setCode3d(prev => {
          if (prev) return prev;
          const first3d = tpls.find((x: any) => x.kind === '3d');
          return first3d?.code || '';
        });
        setPcbSpecJson(prev => {
          if (prev) return prev;
          const firstPcb = tpls.find((x: any) => x.kind === 'pcb');
          return firstPcb?.spec ? JSON.stringify(firstPcb.spec, null, 2) : '';
        });
      }
      if (prRes.ok) {
        const pd = await prRes.json();
        const list: CadProject[] = Array.isArray(pd.projects) ? pd.projects : [];
        setProjects(list);
        if (!hasAutoSelectedRef.current && list.length > 0) {
          hasAutoSelectedRef.current = true;
          openSavedProject(list[0]);
        }
      }
    } catch {
      /* ignore */
    }
  }, [getApi, openSavedProject]);

  useEffect(() => {
    void loadAll();
    void loadFusionStatus();
    void loadPrintStatus();
  }, [loadAll, loadFusionStatus, loadPrintStatus]);

  const runBuild3d = async () => {
    setBusy3d(true);
    setErrorMsg('');
    try {
      const res = await fetch(getApi('/api/cad/build-3d'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: slug3d,
          name: name3d,
          code: code3d,
          material: material3d,
          export_step: true,
          export_stl: true,
          export_dxf: exportDxf,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`);
      hasAutoSelectedRef.current = true;
      setResult3d(data);
      setStlRev(v => v + 1);
      await loadAll();
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    } finally {
      setBusy3d(false);
    }
  };

  const runGeneratePcb = async () => {
    setBusyPcb(true);
    setErrorMsg('');
    try {
      const parsed = JSON.parse(pcbSpecJson);
      const res = await fetch(getApi('/api/cad/pcb/generate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: slugPcb, spec: parsed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`);
      setResultPcb(data);
      await loadAll();
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    } finally {
      setBusyPcb(false);
    }
  };

  const runCalc = async () => {
    setErrorMsg('');
    try {
      const numeric: Record<string, number> = {};
      for (const [k, v] of Object.entries(calcParams)) {
        const n = Number(v);
        if (!Number.isNaN(n)) numeric[k] = n;
      }
      const res = await fetch(getApi('/api/cad/spice/calc'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'calc', calc_type: calcType, params: numeric }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setCalcResult(data);
    } catch (e: any) {
      setErrorMsg(String(e?.message || e));
    }
  };

  const parsedPcbPreview = (() => {
    try {
      return JSON.parse(pcbSpecJson);
    } catch {
      return null;
    }
  })();

  const activeStlUrl = result3d?.stl_url ? withApiToken(getApi(`${result3d.stl_url}?v=${stlRev}`)) : '';

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#FBFAF7] px-3 sm:px-6 py-5 pb-24 md:pb-8">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header + Engine Status */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Box className="h-5 w-5 text-blue-600" />
              <h1 className="text-xl sm:text-2xl font-semibold text-zinc-900">
                {L('CAD 3D & Elettronica Studio', '3D CAD & Electronics Studio')}
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-300/80">
                PRO
              </span>
            </div>
            <p className="text-xs text-zinc-500 mt-0.5">
              {L(
                'Kernel B-Rep reale (Build123d/OpenCASCADE → STEP/STL/DXF), schede KiCad + ERC e calcoli SPICE. Usa anche `/cad` in chat.',
                'Real B-Rep kernel (Build123d/OpenCASCADE → STEP/STL/DXF), KiCad PCB + ERC and SPICE sizing. Also available via `/cad` in chat.',
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {Object.entries(engines).slice(0, 5).map(([k, info]) => (
              <span
                key={k}
                title={info.role}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-mono border ${
                  info.available
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-zinc-100 text-zinc-500 border-zinc-200'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${info.available ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
                {k}
                {info.version ? ` ${info.version}` : ''}
              </span>
            ))}
          </div>
        </div>

        {/* Mode selector */}
        <div className="flex flex-wrap items-center gap-2">
          {([
            ['3d', L('Modelli 3D (STEP / STL)', '3D Models (STEP / STL)'), Box],
            ['pcb', L('Schede PCB (KiCad + ERC)', 'PCB Boards (KiCad + ERC)'), Cpu],
            ['calc', L('Calcolatore Elettronico / SPICE', 'Electronics / SPICE Calculator'), Zap],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => { setSubTab(id); setErrorMsg(''); }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                subTab === id
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-white text-zinc-700 border-[#ECE9E2] hover:bg-[#F3F1EA]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Barra rapida progetti salvati (subito visibile anche su mobile sopra il viewer 3D) */}
        {projects.length > 0 && (
          <div className="rounded-2xl bg-white border border-[#ECE9E2] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 flex items-center gap-1.5">
                <FolderOpen className="h-3.5 w-3.5 text-blue-600" />
                {L(`I tuoi progetti (${projects.length}) — tocca per aprire`, `Your projects (${projects.length}) — tap to open`)}
              </span>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EA] cursor-pointer"
                title={L('Aggiorna lista progetti', 'Refresh project list')}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              {projects.map(p => {
                const isSelected =
                  (p.kind !== 'pcb' && subTab === '3d' && result3d?.slug === p.slug) ||
                  (p.kind === 'pcb' && subTab === 'pcb' && resultPcb?.slug === p.slug);
                return (
                  <button
                    key={p.slug}
                    type="button"
                    onClick={() => openSavedProject(p)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border shrink-0 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                        : 'bg-[#FBFAF7] text-zinc-800 border-[#ECE9E2] hover:bg-[#F3F1EA]'
                    }`}
                  >
                    <span>{p.kind === 'pcb' ? '🔌' : '🧊'}</span>
                    <span className="max-w-[200px] truncate">{p.name}</span>
                    {p.metrics?.mass_g ? (
                      <span className={`text-[10px] font-mono ${isSelected ? 'text-blue-100' : 'text-zinc-500'}`}>
                        · {p.metrics.mass_g}g
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
            <span className="break-words">{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          {/* Main workspace (2 cols) */}
          <div className="lg:col-span-2 space-y-4">
            {subTab === '3d' && (
              <>
                <InteractiveStlViewer stlUrl={activeStlUrl} />

                {result3d?.metrics && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-2xl bg-white border border-[#ECE9E2] p-3">
                      <div className="text-[10px] text-zinc-500">{L('Dimensioni (mm)', 'Dimensions (mm)')}</div>
                      <div className="text-xs font-mono font-semibold text-zinc-900 mt-0.5">
                        {(result3d.metrics.bbox_mm || []).join(' × ')}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-white border border-[#ECE9E2] p-3">
                      <div className="text-[10px] text-zinc-500">{L('Volume / Massa', 'Volume / Mass')} ({result3d.metrics.material})</div>
                      <div className="text-xs font-mono font-semibold text-zinc-900 mt-0.5">
                        {result3d.metrics.volume_cm3} cm³ · {result3d.metrics.mass_g} g
                      </div>
                    </div>
                    <div className="rounded-2xl bg-white border border-[#ECE9E2] p-3">
                      <div className="text-[10px] text-zinc-500">{L('Topologia B-Rep', 'B-Rep Topology')}</div>
                      <div className="text-xs font-mono font-semibold text-zinc-900 mt-0.5">
                        {result3d.metrics.faces} {L('facce', 'faces')} · {result3d.metrics.edges} {L('spigoli', 'edges')}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-white border border-[#ECE9E2] p-3">
                      <div className="text-[10px] text-zinc-500">{L('Validità Solido', 'Solid Validity')}</div>
                      <div className={`text-xs font-semibold mt-0.5 flex items-center gap-1 ${result3d.metrics.is_valid ? 'text-emerald-700' : 'text-rose-700'}`}>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {result3d.metrics.is_valid ? 'Manifold OK' : L('Da verificare', 'Needs check')}
                      </div>
                    </div>
                  </div>
                )}

                {result3d?.files && result3d.files.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {result3d.files.map((f: CadProjectFile) => (
                      <a
                        key={f.name}
                        href={withApiToken(getApi(f.url))}
                        download={f.name}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-[#F3F1EA] border border-[#ECE9E2] text-xs font-medium text-zinc-800"
                      >
                        <Download className="h-3.5 w-3.5 text-blue-600" />
                        {f.name}
                      </a>
                    ))}
                    {result3d?.slug && (
                      <button
                        type="button"
                        disabled={fusionBusy === 'send'}
                        onClick={() => void handleSendStepToFusion(result3d.slug)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                        title={L('Invia direttamente lo STEP ad Autodesk Fusion 360', 'Send STEP directly to Autodesk Fusion 360')}
                      >
                        <Box className="h-3.5 w-3.5" />
                        {fusionBusy === 'send' ? L('Invio a Fusion...', 'Sending to Fusion...') : L('Invia a Fusion 360', 'Send to Fusion 360')}
                      </button>
                    )}
                    {result3d?.slug && (
                      <button
                        type="button"
                        disabled={printBusy === 'open_slicer'}
                        onClick={() => void handleSendToPrinterOrSlicer(result3d.slug, 'open_slicer')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                        title={L('Apri STL/STEP nello slicer 3D configurato', 'Open STL/STEP in configured 3D slicer')}
                      >
                        <Layers className="h-3.5 w-3.5" />
                        {printBusy === 'open_slicer' ? L('Apertura...', 'Opening...') : L('Apri nello Slicer 3D', 'Open in 3D Slicer')}
                      </button>
                    )}
                    {result3d?.slug && (
                      <button
                        type="button"
                        disabled={Boolean(renderBusy)}
                        onClick={() => void handleRenderPng('preview')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-[#F3F1EA] border border-[#ECE9E2] disabled:opacity-50 text-zinc-800 text-xs font-medium cursor-pointer"
                      >
                        {renderBusy === 'preview' ? 'Rendering...' : '4-View PNG'}
                      </button>
                    )}
                    {result3d?.slug && (
                      <button
                        type="button"
                        disabled={Boolean(renderBusy)}
                        onClick={() => void handleRenderPng('studio')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-[#F3F1EA] border border-[#ECE9E2] disabled:opacity-50 text-zinc-800 text-xs font-medium cursor-pointer"
                      >
                        {renderBusy === 'studio' ? 'Blender...' : 'Blender Render'}
                      </button>
                    )}
                  </div>
                )}

                {renderPreviewUrl && (
                  <div className="rounded-2xl overflow-hidden border border-[#ECE9E2] bg-slate-900">
                    <img src={renderPreviewUrl} alt="3D Engineering Preview" className="w-full h-auto block" />
                  </div>
                )}

                <div className="rounded-3xl bg-white border border-[#ECE9E2] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-800 flex items-center gap-1.5">
                      <FileCode2 className="h-4 w-4 text-blue-600" />
                      {L('Script Parametrico Build123d (Python)', 'Parametric Build123d Script (Python)')}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {templates.filter(t => t.kind === '3d').map(tpl => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => {
                            setSlug3d(tpl.id);
                            setName3d(tpl.name);
                            setMaterial3d(tpl.material || 'PLA');
                            setCode3d(tpl.code || '');
                          }}
                          className="px-2.5 py-1 rounded-full bg-[#FBFAF7] hover:bg-[#F3F1EA] border border-[#ECE9E2] text-[11px] text-zinc-700 cursor-pointer"
                        >
                          {tpl.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      value={name3d}
                      onChange={e => {
                        setName3d(e.target.value);
                        setSlug3d(e.target.value.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 40));
                      }}
                      placeholder={L('Nome pezzo 3D', '3D part name')}
                      className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-1.5 text-xs text-zinc-900"
                    />
                    <select
                      value={material3d}
                      onChange={e => setMaterial3d(e.target.value)}
                      className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-1.5 text-xs text-zinc-900"
                    >
                      {Object.keys(materials).map(m => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] text-xs text-zinc-700 cursor-pointer">
                      <input type="checkbox" checked={exportDxf} onChange={e => setExportDxf(e.target.checked)} />
                      {L('Esporta anche 2D .DXF', 'Also export 2D .DXF')}
                    </label>
                  </div>

                  <textarea
                    value={code3d}
                    onChange={e => setCode3d(e.target.value)}
                    rows={13}
                    spellCheck={false}
                    className="w-full rounded-2xl bg-[#18181B] text-zinc-100 font-mono text-xs p-3.5 border border-zinc-800 focus:outline-none"
                  />

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={busy3d}
                      onClick={() => void runBuild3d()}
                      className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      {busy3d ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                      {busy3d ? L('Compilazione B-Rep...', 'Compiling B-Rep...') : L('Genera 3D (.STEP + .STL)', 'Generate 3D (.STEP + .STL)')}
                    </button>
                  </div>
                </div>
              </>
            )}

            {subTab === 'pcb' && (
              <>
                <PcbBoardPreview spec={parsedPcbPreview} />

                {resultPcb?.metrics && (
                  <div className="rounded-2xl bg-white border border-[#ECE9E2] p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-zinc-900 flex items-center gap-1.5">
                        <Layers className="h-4 w-4 text-emerald-600" />
                        {L('Risultato ERC & Export KiCad', 'ERC Results & KiCad Export')}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${resultPcb.metrics.erc_passed ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                        {resultPcb.metrics.erc_passed
                          ? L('ERC OK (0 errori)', 'ERC OK (0 errors)')
                          : L(`${resultPcb.metrics.erc_errors.length} errori ERC`, `${resultPcb.metrics.erc_errors.length} ERC errors`)}
                      </span>
                    </div>
                    {(resultPcb.metrics.erc_warnings || []).map((w: string, i: number) => (
                      <div key={i} className="text-[11px] text-amber-800 bg-amber-50 rounded-lg px-2.5 py-1">{w}</div>
                    ))}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(resultPcb.files || []).map((f: CadProjectFile) => (
                        <a
                          key={f.name}
                          href={withApiToken(getApi(f.url))}
                          download={f.name}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FBFAF7] hover:bg-[#F3F1EA] border border-[#ECE9E2] text-[11px] font-medium text-zinc-800"
                        >
                          <Download className="h-3 w-3 text-emerald-600" />
                          {f.name}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded-3xl bg-white border border-[#ECE9E2] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-800">{L('Specifica Circuito KiCad (JSON)', 'KiCad Circuit Spec (JSON)')}</span>
                    <input
                      value={slugPcb}
                      onChange={e => setSlugPcb(e.target.value)}
                      placeholder={L('slug scheda', 'board slug')}
                      className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-1 text-xs font-mono text-zinc-900"
                    />
                  </div>
                  <textarea
                    value={pcbSpecJson}
                    onChange={e => setPcbSpecJson(e.target.value)}
                    rows={14}
                    spellCheck={false}
                    className="w-full rounded-2xl bg-[#18181B] text-zinc-100 font-mono text-xs p-3.5 border border-zinc-800"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busyPcb}
                      onClick={() => void runGeneratePcb()}
                      className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      {busyPcb ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Cpu className="h-3.5 w-3.5" />}
                      {L('Genera KiCad (.kicad_sch + .kicad_pcb + BOM + SPICE)', 'Generate KiCad (.kicad_sch + .kicad_pcb + BOM + SPICE)')}
                    </button>
                  </div>
                </div>
              </>
            )}

            {subTab === 'calc' && (
              <div className="rounded-3xl bg-white border border-[#ECE9E2] p-5 space-y-4">
                <div className="flex flex-wrap gap-2">
                  {([
                    ['buck_stage', L('Convertitore Buck', 'Buck Converter')],
                    ['rc_filter', L('Filtro RC', 'RC Filter')],
                    ['voltage_divider', L('Partitore Tensione', 'Voltage Divider')],
                    ['led_resistor', L('Resistenza LED', 'LED Resistor')],
                  ] as const).map(([cid, lbl]) => (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => { setCalcType(cid); setCalcResult(null); }}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer ${
                        calcType === cid ? 'bg-blue-600/10 text-blue-700 border-blue-600' : 'bg-[#FBFAF7] text-zinc-700 border-[#ECE9E2]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {calcType === 'buck_stage' && (
                    <>
                      {(['vin', 'vout', 'iout_a', 'fsw_hz'] as const).map(k => (
                        <label key={k} className="space-y-1">
                          <span className="text-[11px] font-mono text-zinc-600">{k}</span>
                          <input value={calcParams[k] || ''} onChange={e => setCalcParams({ ...calcParams, [k]: e.target.value })} className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-2.5 py-1.5 text-xs font-mono" />
                        </label>
                      ))}
                    </>
                  )}
                  {calcType === 'rc_filter' && (
                    <>
                      {(['r_ohm', 'c_farad'] as const).map(k => (
                        <label key={k} className="space-y-1">
                          <span className="text-[11px] font-mono text-zinc-600">{k}</span>
                          <input value={calcParams[k] || ''} onChange={e => setCalcParams({ ...calcParams, [k]: e.target.value })} className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-2.5 py-1.5 text-xs font-mono" />
                        </label>
                      ))}
                    </>
                  )}
                  {calcType === 'voltage_divider' && (
                    <>
                      {(['vin', 'r1_ohm', 'r2_ohm'] as const).map(k => (
                        <label key={k} className="space-y-1">
                          <span className="text-[11px] font-mono text-zinc-600">{k}</span>
                          <input value={calcParams[k] || ''} onChange={e => setCalcParams({ ...calcParams, [k]: e.target.value })} className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-2.5 py-1.5 text-xs font-mono" />
                        </label>
                      ))}
                    </>
                  )}
                  {calcType === 'led_resistor' && (
                    <>
                      {(['v_supply', 'v_forward', 'i_ma'] as const).map(k => (
                        <label key={k} className="space-y-1">
                          <span className="text-[11px] font-mono text-zinc-600">{k}</span>
                          <input value={calcParams[k] || ''} onChange={e => setCalcParams({ ...calcParams, [k]: e.target.value })} className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-2.5 py-1.5 text-xs font-mono" />
                        </label>
                      ))}
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void runCalc()}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  {L('Calcola', 'Calculate')}
                </button>

                {calcResult && (
                  <pre className="rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] p-3.5 text-xs font-mono text-zinc-800 overflow-x-auto">
                    {JSON.stringify(calcResult, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>

          {/* Right sidebar: Fusion 360 MCP Bridge + Saved projects (1 col) */}
          <div className="space-y-4">
            <div className="rounded-3xl bg-white border border-[#ECE9E2] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
                  <Wrench className="h-4 w-4 text-orange-600" />
                  Autodesk Fusion 360 (MCP)
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    fusionStatus?.bridge_online
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : fusionStatus?.addin_installed
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-zinc-100 text-zinc-600 border-zinc-200'
                  }`}
                >
                  {fusionStatus?.bridge_online
                    ? 'Online'
                    : fusionStatus?.addin_installed
                      ? L('Add-In pronto', 'Add-In ready')
                      : L('Da configurare', 'Setup needed')}
                </span>
              </div>

              <p className="text-[11px] text-zinc-600 leading-relaxed">
                {fusionStatus?.bridge_online
                  ? L(
                      `Connesso a Fusion 360 (${fusionStatus.active_document || 'nessun design aperto'}) · ${fusionStatus.bodies_count || 0} corpi · ${fusionStatus.parameters_count || 0} parametri.`,
                      `Connected to Fusion 360 (${fusionStatus.active_document || 'no active design'}) · ${fusionStatus.bodies_count || 0} bodies · ${fusionStatus.parameters_count || 0} parameters.`,
                    )
                  : L(
                      'Comanda Fusion 360 da telefono, browser o chat (locale o su un altro PC via Tailscale/LAN). Scarica lo ZIP sul PC con Fusion, lancia Installa_Su_Questo_PC.bat e incolla qui l’URL.',
                      'Control Fusion 360 from phone, browser, or chat (locally or on another PC via Tailscale/LAN). Download the ZIP on the Fusion PC, run Installa_Su_Questo_PC.bat, and paste the URL here.',
                    )}
              </p>

              {/* URL & Token per controllo locale o remoto via Tailscale/LAN */}
              <div className="space-y-1.5 rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] p-2.5">
                <label className="block space-y-0.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    {L('URL Fusion Bridge (locale o IP Tailscale:9099)', 'Fusion Bridge URL (local or Tailscale IP:9099)')}
                  </span>
                  <input
                    value={fusionUrlInput}
                    onChange={e => setFusionUrlInput(e.target.value)}
                    placeholder="http://100.x.y.z:9099"
                    className="w-full rounded-xl bg-white border border-[#ECE9E2] px-2.5 py-1.5 text-[11px] font-mono text-zinc-900"
                  />
                </label>
                <label className="block space-y-0.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    {L('Token Bridge (già incluso nello ZIP)', 'Bridge Token (included in the ZIP)')}
                  </span>
                  <input
                    value={fusionTokenInput}
                    onChange={e => setFusionTokenInput(e.target.value)}
                    placeholder="olfb_..."
                    className="w-full rounded-xl bg-white border border-[#ECE9E2] px-2.5 py-1.5 text-[11px] font-mono text-zinc-700"
                  />
                </label>
                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    disabled={fusionBusy === 'config'}
                    onClick={() => void handleSaveFusionConfig()}
                    className="px-3 py-1 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    {fusionBusy === 'config' ? L('Test...', 'Testing...') : L('Salva e testa', 'Save & test')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadFusionStatus()}
                    className="p-1.5 rounded-full bg-white hover:bg-[#F3F1EA] border border-[#ECE9E2] text-zinc-600 cursor-pointer"
                    title={L('Ricontrolla stato Fusion 360', 'Refresh Fusion 360 status')}
                  >
                    <RefreshCw className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <a
                  href={withApiToken(getApi('/api/cad/fusion/package.zip'))}
                  download="OmniLocalFusionBridge-Setup.zip"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  {L('Pacchetto .ZIP (altro PC)', '.ZIP Package (other PC)')}
                </a>
                <button
                  type="button"
                  disabled={fusionBusy === 'install'}
                  onClick={() => void handleInstallFusionAddin()}
                  className="px-3 py-1.5 rounded-full bg-[#FBFAF7] hover:bg-[#F3F1EA] border border-[#ECE9E2] disabled:opacity-50 text-zinc-800 text-[11px] font-semibold cursor-pointer"
                >
                  {fusionBusy === 'install'
                    ? L('Installazione...', 'Installing...')
                    : fusionStatus?.addin_installed
                      ? L('Aggiorna su questo PC', 'Update on this PC')
                      : L('Installa su questo PC', 'Install on this PC')}
                </button>
                <button
                  type="button"
                  disabled={fusionBusy === 'mcp'}
                  onClick={() => void handleRegisterFusionMcp()}
                  className="px-3 py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                >
                  {fusionBusy === 'mcp'
                    ? 'Sync MCP...'
                    : fusionStatus?.mcp_registered
                      ? L(`MCP attivo (${fusionStatus.mcp_tools_count || 0} tool)`, `MCP active (${fusionStatus.mcp_tools_count || 0} tools)`)
                      : L('Attiva Server MCP', 'Enable MCP Server')}
                </button>
                {fusionStatus?.bridge_online && (
                  <button
                    type="button"
                    disabled={fusionBusy === 'shot'}
                    onClick={() => void handleCaptureFusionViewport()}
                    className="px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    {fusionBusy === 'shot' ? L('Cattura...', 'Capturing...') : L('Vedi schermo Fusion', 'Capture Fusion viewport')}
                  </button>
                )}
              </div>

              {fusionScreenshotUrl && (
                <div className="rounded-2xl overflow-hidden border border-[#ECE9E2] bg-slate-900">
                  <img
                    src={fusionScreenshotUrl}
                    alt="Viewport live Autodesk Fusion 360"
                    className="w-full h-auto block"
                  />
                </div>
              )}

              {fusionNotice && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-900 leading-snug">
                  {fusionNotice}
                </div>
              )}

              {fusionStatus?.external_mcp_config && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowFusionJson(v => !v)}
                    className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    {showFusionJson
                      ? L('Nascondi JSON MCP esterno', 'Hide external MCP JSON')
                      : L('Mostra JSON MCP (Claude / Antigravity / Cursor)', 'Show MCP JSON (Claude / Antigravity / Cursor)')}
                  </button>
                  {showFusionJson && (
                    <pre className="mt-1.5 rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] p-2.5 text-[10px] font-mono text-zinc-700 overflow-x-auto select-text">
                      {JSON.stringify(fusionStatus.external_mcp_config, null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </div>

            {/* Universal 3D Slicer & Printer Bridge (Anycubic, OrcaSlicer, Bambu, Prusa, Klipper, OctoPrint) */}
            <div className="rounded-3xl bg-white border border-[#ECE9E2] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
                  <Layers className="h-4 w-4 text-emerald-600" />
                  {L('Stampante 3D & Slicer', '3D Printer & Slicer')}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#FBFAF7] text-zinc-600 border border-[#ECE9E2]">
                  {printerType}
                </span>
              </div>
              <div className="space-y-1.5 rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] p-2.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="block space-y-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                      {L('Modalità', 'Mode')}
                    </span>
                    <select
                      value={printerType}
                      onChange={e => setPrinterType(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#ECE9E2] px-2 py-1.5 text-[11px] text-zinc-900"
                    >
                      <option value="slicer_handoff">Local Slicer (Universal)</option>
                      <option value="moonraker">Klipper / Moonraker</option>
                      <option value="octoprint">OctoPrint</option>
                      <option value="prusalink">PrusaLink</option>
                    </select>
                  </label>
                  <label className="block space-y-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                      {L('Slicer', 'Slicer')}
                    </span>
                    <select
                      value={defaultSlicer}
                      onChange={e => setDefaultSlicer(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#ECE9E2] px-2 py-1.5 text-[11px] text-zinc-900"
                    >
                      <option value="anycubic_slicer">Anycubic Slicer Next</option>
                      <option value="orcaslicer">OrcaSlicer</option>
                      <option value="bambu_studio">Bambu Studio</option>
                      <option value="prusaslicer">PrusaSlicer</option>
                      <option value="cura">UltiMaker Cura</option>
                    </select>
                  </label>
                </div>
                <label className="block space-y-0.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    {L('Nome stampante', 'Printer name')}
                  </span>
                  <input
                    value={printerName}
                    onChange={e => setPrinterName(e.target.value)}
                    placeholder="e.g. Anycubic Kobra X / Bambu P1S"
                    className="w-full rounded-xl bg-white border border-[#ECE9E2] px-2.5 py-1.5 text-[11px] text-zinc-900"
                  />
                </label>
                {printerType !== 'slicer_handoff' && (
                  <>
                    <label className="block space-y-0.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                        Printer URL (LAN / Tailscale)
                      </span>
                      <input
                        value={printerUrl}
                        onChange={e => setPrinterUrl(e.target.value)}
                        placeholder="http://192.168.1.50:7125"
                        className="w-full rounded-xl bg-white border border-[#ECE9E2] px-2.5 py-1.5 text-[11px] font-mono text-zinc-900"
                      />
                    </label>
                    <label className="block space-y-0.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                        API Key {printStatus?.config?.has_api_key ? '(saved)' : '(optional)'}
                      </span>
                      <input
                        type="password"
                        value={printerApiKey}
                        onChange={e => setPrinterApiKey(e.target.value)}
                        placeholder="••••••••"
                        className="w-full rounded-xl bg-white border border-[#ECE9E2] px-2.5 py-1.5 text-[11px] font-mono text-zinc-900"
                      />
                    </label>
                  </>
                )}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    disabled={printBusy === 'save'}
                    onClick={() => void handleSavePrinterConfig()}
                    className="px-3 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    {printBusy === 'save' ? L('Salvataggio...', 'Saving...') : L('Salva stampante', 'Save printer')}
                  </button>
                  {result3d?.slug && printerType !== 'slicer_handoff' && (
                    <button
                      type="button"
                      disabled={printBusy === 'upload'}
                      onClick={() => void handleSendToPrinterOrSlicer(result3d.slug, 'upload')}
                      className="px-3 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      {printBusy === 'upload' ? 'Uploading...' : L('Carica su stampante', 'Upload to printer')}
                    </button>
                  )}
                </div>
              </div>
              {printNotice && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-900">
                  {printNotice}
                </div>
              )}
            </div>

          <div className="rounded-3xl bg-white border border-[#ECE9E2] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-800 flex items-center gap-1.5">
                <FolderOpen className="h-4 w-4 text-blue-600" />
                {L(`Progetti CAD / PCB (${projects.length})`, `CAD / PCB Projects (${projects.length})`)}
              </span>
              <button type="button" onClick={() => void loadAll()} className="p-1 text-zinc-400 hover:text-zinc-800 cursor-pointer" title={L('Aggiorna', 'Refresh')}>
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
            {projects.length === 0 ? (
              <p className="text-xs text-zinc-500">
                {L(
                  'Nessun progetto generato ancora. Premi "Genera 3D" oppure chiedi in chat con ',
                  'No projects generated yet. Click "Generate 3D" or ask in chat with ',
                )}
                <code className="font-mono">/cad</code>.
              </p>
            ) : (
              <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                {projects.map(p => (
                  <div key={p.slug} className="rounded-2xl border border-[#ECE9E2] bg-[#FBFAF7] p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openSavedProject(p)}
                        className="text-left text-xs font-semibold text-zinc-900 hover:text-blue-700 truncate cursor-pointer flex-1"
                      >
                        {p.kind === 'pcb' ? '🔌 ' : '🧊 '}{p.name}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(getApi(`/api/cad/projects/${encodeURIComponent(p.slug)}`), { method: 'DELETE' });
                          await loadAll();
                        }}
                        className="p-1 text-zinc-400 hover:text-rose-600 cursor-pointer shrink-0"
                        title={L('Elimina progetto', 'Delete project')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {p.metrics?.bbox_mm && (
                      <div className="text-[10.5px] font-mono text-zinc-500">
                        {p.metrics.bbox_mm.join('×')} mm · {p.metrics.mass_g} g
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1">
                      {p.files.map(f => (
                        <a
                          key={f.name}
                          href={withApiToken(getApi(f.url))}
                          download={f.name}
                          className="px-2 py-0.5 rounded-full bg-white border border-[#ECE9E2] text-[10px] font-mono text-zinc-700 hover:bg-[#F3F1EA]"
                        >
                          {f.ext.replace('.', '').toUpperCase()}
                        </a>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
