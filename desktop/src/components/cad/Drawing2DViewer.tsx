import type { CadPreviewResponse } from '@conveyoriq/shared';

export type DrawingViewMode = 'top' | 'front' | 'side' | 'ga';

export function Drawing2DViewer({
  preview,
  mode,
}: {
  preview: CadPreviewResponse;
  mode: DrawingViewMode;
}) {
  const g = preview.measurements.geometry;
  const eng = preview.measurements.engineering;
  const inp = preview.measurements.inputs;

  const length = Number(g.horizontal_run_mm ?? 5000);
  const nominalL = Number(g.length_mm ?? 5000);
  const width = Number(g.nominal_width_mm ?? 600);
  const overallW = Number(g.overall_width_mm ?? 700);
  const hIn = Number(g.infeed_height_mm ?? 900);
  const hOut = Number(g.discharge_height_mm ?? 900);
  const frameDepth = Number(g.frame_depth_mm ?? 150);
  const supportCount = Number(g.support_count ?? 3);
  const supportSpacing = Number(g.support_spacing_mm ?? 2500);
  const rollerCount = Number(g.roller_count ?? 10);

  const svgW = 920;
  const svgH = 540;

  const renderTopView = (ox: number, oy: number, maxW: number, maxH: number) => {
    const scale = Math.min(maxW / Math.max(1000, length), maxH / Math.max(400, overallW));
    const drawL = length * scale;
    const drawOW = overallW * scale;
    const drawW = width * scale;
    const flangeOffset = (drawOW - drawW) / 2;

    return (
      <g>
        <text x={ox} y={oy - 22} className="fill-navy-900 text-[11px] font-bold">
          TOP VIEW (PLAN) — Scale NTS (mm)
        </text>
        <rect x={ox} y={oy} width={drawL} height={drawOW} fill="#E2E8F0" stroke="#0F172A" strokeWidth={1.5} />
        <rect
          x={ox}
          y={oy + flangeOffset}
          width={drawL}
          height={drawW}
          fill="#CBD5E1"
          stroke="#1E293B"
          strokeWidth={1.2}
        />
        {/* Drive motor envelope */}
        <rect
          x={ox + drawL - Math.min(45, drawL * 0.12)}
          y={oy + drawOW + 4}
          width={Math.min(42, drawL * 0.1)}
          height={22}
          fill="#2563EB"
          stroke="#0F172A"
        />
        {/* Dimension lines */}
        <line x1={ox} y1={oy - 8} x2={ox + drawL} y2={oy - 8} stroke="#2563EB" strokeWidth={1} />
        <text x={ox + drawL / 2} y={oy - 11} textAnchor="middle" className="fill-accent-700 text-[10px] font-mono">
          L = {nominalL.toFixed(0)} mm (Horiz {length.toFixed(0)} mm)
        </text>
        <line x1={ox + drawL + 14} y1={oy} x2={ox + drawL + 14} y2={oy + drawOW} stroke="#2563EB" strokeWidth={1} />
        <text x={ox + drawL + 20} y={oy + drawOW / 2} className="fill-accent-700 text-[10px] font-mono">
          W={width.toFixed(0)} / Overall {overallW.toFixed(0)} mm
        </text>
      </g>
    );
  };

  const renderFrontView = (ox: number, oy: number, maxW: number, maxH: number) => {
    const hMax = Math.max(hIn, hOut, 400);
    const scale = Math.min(maxW / Math.max(1000, length), maxH / hMax);
    const drawL = length * scale;
    const drawHIn = hIn * scale;
    const drawHOut = hOut * scale;
    const drawFD = frameDepth * scale;
    const floorY = oy + maxH;

    const legPositions = Array.from({ length: supportCount }, (_, idx) => {
      const t = supportCount === 1 ? 0.5 : 0.05 + 0.9 * (idx / (supportCount - 1));
      const lx = ox + t * drawL;
      const topH = drawHIn + t * (drawHOut - drawHIn) - drawFD;
      return { lx, topY: floorY - Math.max(12, topH) };
    });

    return (
      <g>
        <text x={ox} y={floorY - Math.max(drawHIn, drawHOut) - 24} className="fill-navy-900 text-[11px] font-bold">
          FRONT VIEW (ELEVATION) — {supportCount} Support Stands @ {supportSpacing.toFixed(0)} mm
        </text>
        {/* Floor line */}
        <line x1={ox - 20} y1={floorY} x2={ox + drawL + 30} y2={floorY} stroke="#64748B" strokeDasharray="6 3" />
        {/* Support legs */}
        {legPositions.map((leg, i) => (
          <line
            key={i}
            x1={leg.lx}
            y1={leg.topY}
            x2={leg.lx}
            y2={floorY}
            stroke="#334155"
            strokeWidth={3}
          />
        ))}
        {/* Frame top & bottom rails */}
        <polygon
          points={`${ox},${floorY - drawHIn} ${ox + drawL},${floorY - drawHOut} ${ox + drawL},${floorY - drawHOut + drawFD} ${ox},${floorY - drawHIn + drawFD}`}
          fill="#CBD5E1"
          stroke="#0F172A"
          strokeWidth={1.5}
        />
        {/* Height dimension callouts */}
        <line x1={ox - 12} y1={floorY} x2={ox - 12} y2={floorY - drawHIn} stroke="#2563EB" />
        <text x={ox - 16} y={floorY - drawHIn / 2} textAnchor="end" className="fill-accent-700 text-[10px] font-mono">
          H_in={hIn.toFixed(0)}mm
        </text>
        <line x1={ox + drawL + 12} y1={floorY} x2={ox + drawL + 12} y2={floorY - drawHOut} stroke="#2563EB" />
        <text x={ox + drawL + 16} y={floorY - drawHOut / 2} className="fill-accent-700 text-[10px] font-mono">
          H_out={hOut.toFixed(0)}mm
        </text>
        <text x={ox + drawL / 2} y={floorY + 16} textAnchor="middle" className="fill-steel-700 text-[10px] font-mono">
          Incline: {inp.incline_deg.toFixed(1)} deg • Rollers: {rollerCount} • Speed: {inp.speed_m_per_min} m/min
        </text>
      </g>
    );
  };

  const renderSideView = (ox: number, oy: number, maxW: number, maxH: number) => {
    const scale = Math.min(maxW / Math.max(400, overallW), maxH / Math.max(400, hIn));
    const drawOW = overallW * scale;
    const drawW = width * scale;
    const drawH = hIn * scale;
    const drawFD = frameDepth * scale;
    const floorY = oy + maxH;
    const flangeOffset = (drawOW - drawW) / 2;

    return (
      <g>
        <text x={ox} y={floorY - drawH - 22} className="fill-navy-900 text-[11px] font-bold">
          SIDE VIEW (END PROFILE)
        </text>
        <line x1={ox - 15} y1={floorY} x2={ox + drawOW + 25} y2={floorY} stroke="#64748B" strokeDasharray="6 3" />
        <rect x={ox + 4} y={floorY - drawH + drawFD} width={6} height={Math.max(10, drawH - drawFD)} fill="#475569" />
        <rect x={ox + drawOW - 10} y={floorY - drawH + drawFD} width={6} height={Math.max(10, drawH - drawFD)} fill="#475569" />
        <rect x={ox} y={floorY - drawH} width={drawOW} height={drawFD} fill="#CBD5E1" stroke="#0F172A" strokeWidth={1.5} />
        <rect x={ox + flangeOffset} y={floorY - drawH - 6} width={drawW} height={6} fill="#1E293B" />
        <text x={ox + drawOW / 2} y={floorY + 16} textAnchor="middle" className="fill-accent-700 text-[10px] font-mono">
          Overall W = {overallW.toFixed(0)} mm (Belt {width.toFixed(0)} mm)
        </text>
      </g>
    );
  };

  return (
    <div className="h-full w-full overflow-auto rounded border border-steel-300 bg-white p-2">
      <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-full w-full min-h-[380px]">
        <rect x={8} y={8} width={svgW - 16} height={svgH - 16} fill="#FFFFFF" stroke="#0F172A" strokeWidth={1.5} />

        {mode === 'top' && renderTopView(90, 140, 640, 220)}
        {mode === 'front' && renderFrontView(110, 90, 660, 320)}
        {mode === 'side' && renderSideView(340, 90, 260, 320)}
        {mode === 'ga' && (
          <>
            {renderTopView(85, 58, 520, 115)}
            {renderFrontView(95, 225, 510, 185)}
            {renderSideView(700, 110, 160, 220)}
          </>
        )}

        {/* Engineering Title Block */}
        <g transform={`translate(${svgW - 335}, ${svgH - 94})`}>
          <rect width={327} height={86} fill="#F8FAFC" stroke="#0F172A" strokeWidth={1.2} />
          <line x1={0} y1={26} x2={327} y2={26} stroke="#0F172A" />
          <line x1={0} y1={56} x2={327} y2={56} stroke="#0F172A" />
          <text x={10} y={17} className="fill-navy-900 text-[11px] font-bold">
            CONVEYORIQ — {mode.toUpperCase()} ENGINEERING DRAWING
          </text>
          <text x={10} y={44} className="fill-steel-800 text-[10px] font-mono">
            {preview.configuration.project_code} | {preview.configuration.tag_number || preview.configuration.name} | Rev R{preview.configuration.revision_number}
          </text>
          <text x={10} y={74} className="fill-steel-700 text-[10px] font-mono">
            Motor: {eng.selected_motor_kw} kW | Torque: {eng.drive_torque_nm} Nm | Force: {eng.effective_tension_n} N
          </text>
        </g>
      </svg>
    </div>
  );
}
