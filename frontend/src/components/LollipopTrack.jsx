import React, { useState, useMemo, useEffect } from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { scoreColor, formatScore, getAfkTierMeta, CELLULAR_PROCESSES, PROCESS_MAP } from '../api';

const DOMAIN_PALETTE = [
  '#CBD5E1',
  '#BAE6FD',
  '#A7F3D0',
  '#FDE68A',
  '#DDD6FE',
  '#FECDD3',
];

const DOMAIN_STROKE = [
  '#64748B',
  '#0284C7',
  '#059669',
  '#D97706',
  '#6D28D9',
  '#E11D48',
];

const LAYERS = [
  { id: 'func', label: 'Functional Score', axisLabel: 'Functional Score' },
  { id: 'evidence', label: 'Evidence Breadth (0–6)', axisLabel: 'Modalities (0–6)' },
  { id: 'cellfunc', label: 'Cellular Function', axisLabel: 'Max Cell Func Score' },
  { id: 'ppi', label: 'PPI |β|', axisLabel: 'PPI |β|' },
  { id: 'kinase', label: 'Kinase ETD@10', axisLabel: 'Kinase ETD@10' },
  { id: 'qptm', label: 'qPTM Events', axisLabel: 'qPTM Events' },
];

function evidenceBreadthColor(count) {
  if (count >= 5) return '#B91C1C';
  if (count >= 3) return '#D97706';
  if (count >= 2) return '#0F766E';
  if (count === 1) return '#0369A1';
  return '#94A3B8';
}

export default function LollipopTrack({
  protein,
  sites = [],
  variants = [],
  selectedSite,
  onSelectSite,
}) {
  const [layer, setLayer] = useState('func'); // func | evidence | cellfunc | ppi | kinase | qptm
  const [filterMode, setFilterMode] = useState('all'); // all | high | cf | ppi | variant
  const [zoomWindow, setZoomWindow] = useState(null); // [start, end] or null
  const [hovered, setHovered] = useState(null); // { site, x, y }

  // Reset zoom window whenever the protein changes
  useEffect(() => {
    setZoomWindow(null);
    setHovered(null);
  }, [protein?.uniprot]);

  const seqLen = Math.max(
    protein?.length || 0,
    ...sites.map((s) => s.position || 0),
    100
  );

  // Auto-pan active zoomWindow if selectedSite moves outside it
  useEffect(() => {
    if (!selectedSite || selectedSite.position === null || selectedSite.position === undefined) {
      return;
    }
    setZoomWindow((prev) => {
      if (!prev) return prev;
      const [start, end] = prev;
      const pos = Number(selectedSite.position);
      if (pos >= start && pos <= end) return prev;
      const curSpan = Math.max(10, end - start);
      let nextStart = Math.max(1, Math.round(pos - curSpan / 2));
      let nextEnd = Math.min(seqLen, nextStart + curSpan);
      nextStart = Math.max(1, nextEnd - curSpan);
      return [nextStart, nextEnd];
    });
  }, [selectedSite?.site_id, selectedSite?.position, seqLen]);

  const [winStart, winEnd] = zoomWindow || [1, seqLen];
  const span = Math.max(10, winEnd - winStart);

  const domains = useMemo(() => {
    const raw = protein?.domains || [];
    if (!Array.isArray(raw)) return [];
    return raw.filter((d) => d && d.start && d.end && d.end >= d.start);
  }, [protein]);

  const filteredSites = useMemo(() => {
    return sites.filter((s) => {
      if (s.position < winStart || s.position > winEnd) return false;
      if (filterMode === 'high') return (s.functional_score ?? -1) >= 0.5;
      if (filterMode === 'cf')
        return Boolean(s.evidenceFlags?.cellFunc || s.has_hc_cell_func || s.has_cell_func);
      if (filterMode === 'ppi')
        return Boolean(s.evidenceFlags?.ppi || (s.ppi_reg_count || 0) > 0);
      if (filterMode === 'variant')
        return Boolean(s.evidenceFlags?.variant || (s.nearby_pathogenic_variants || 0) > 0);
      return true;
    });
  }, [sites, filterMode, winStart, winEnd]);

  // Dynamic Y-axis scaling per active layer
  const yConfig = useMemo(() => {
    if (layer === 'func') {
      return {
        max: 1.0,
        ticks: [0, 0.25, 0.5, 0.75, 1.0],
        refLine: 0.5,
        formatTick: (v) => v.toFixed(2),
        getValue: (s) =>
          s.functional_score !== null && s.functional_score !== undefined
            ? Math.max(0, Math.min(1, Number(s.functional_score)))
            : 0,
        getColor: (s) => scoreColor(s.functional_score),
        formatVal: (s) =>
          s.functional_score !== null && s.functional_score !== undefined
            ? `Score ${formatScore(s.functional_score, 3)}`
            : 'Unscored',
      };
    }
    if (layer === 'evidence') {
      return {
        max: 6,
        ticks: [0, 2, 4, 6],
        refLine: 3,
        formatTick: (v) => `${v}`,
        getValue: (s) => s.evidenceCount ?? 0,
        getColor: (s) => evidenceBreadthColor(s.evidenceCount ?? 0),
        formatVal: (s) => `${s.evidenceCount ?? 0}/6 modalities`,
      };
    }
    if (layer === 'cellfunc') {
      return {
        max: 1.0,
        ticks: [0, 0.25, 0.5, 0.75, 1.0],
        refLine: 0.5,
        formatTick: (v) => v.toFixed(2),
        getValue: (s) =>
          s.maxCellFuncScore !== null && s.maxCellFuncScore !== undefined
            ? Math.max(0, Math.min(1, Number(s.maxCellFuncScore)))
            : 0,
        getColor: (s) => {
          const slug = s.topCellFunc?.process_slug;
          if (slug && PROCESS_MAP[slug]) return PROCESS_MAP[slug].color;
          return s.maxCellFuncScore ? '#0F766E' : '#CBD5E1';
        },
        formatVal: (s) =>
          s.maxCellFuncScore !== null && s.maxCellFuncScore !== undefined
            ? `Cell Func ${Number(s.maxCellFuncScore).toFixed(3)} (${PROCESS_MAP[s.topCellFunc?.process_slug]?.short || ''})`
            : 'No Cell Func score',
      };
    }
    if (layer === 'ppi') {
      const maxBeta = Math.max(1.0, ...sites.map((s) => Number(s.ppiMaxAbsBeta || 0)));
      const niceMax = Math.ceil(maxBeta * 2) / 2;
      return {
        max: niceMax,
        ticks: [0, niceMax * 0.25, niceMax * 0.5, niceMax * 0.75, niceMax],
        refLine: null,
        formatTick: (v) => v.toFixed(1),
        getValue: (s) => Number(s.ppiMaxAbsBeta || 0),
        getColor: (s) => {
          if (!s.ppiMaxAbsBeta) return '#CBD5E1';
          if (s.ppiDirection === 'stabilizing') return '#0F766E';
          if (s.ppiDirection === 'destabilizing') return '#B91C1C';
          return '#4338CA';
        },
        formatVal: (s) =>
          s.ppiMaxAbsBeta
            ? `PPI |β| = ${Number(s.ppiMaxAbsBeta).toFixed(3)} (${s.ppiDirection || 'regulated'})`
            : 'No PPI regulation',
      };
    }
    if (layer === 'kinase') {
      const maxEtd = Math.max(3.5, ...sites.map((s) => Number(s.afkPrediction?.etd10 || 0)));
      const niceMax = Math.ceil(maxEtd * 2) / 2;
      return {
        max: niceMax,
        ticks: [0, 1.25, 2.25, 2.75, niceMax].filter((v, i, arr) => v <= niceMax && arr.indexOf(v) === i),
        refLine: 2.25,
        formatTick: (v) => v.toFixed(2),
        getValue: (s) => Number(s.afkPrediction?.etd10 || 0),
        getColor: (s) =>
          s.afkPrediction ? getAfkTierMeta(s.afkPrediction.tier).color : '#CBD5E1',
        formatVal: (s) =>
          s.afkPrediction
            ? `ETD@10 ${s.afkPrediction.etd10.toFixed(2)} (${s.afkPrediction.topKinase?.kinase_name || 'AFK'})`
            : s.residue === 'Y'
            ? 'pY (AFK S/T only)'
            : 'No AFK prediction',
      };
    }
    // qptm
    const maxEv = Math.max(5, ...sites.map((s) => Number(s.qptmEventsCount || 0)));
    const niceMax = maxEv <= 10 ? 10 : Math.ceil(maxEv / 10) * 10;
    return {
      max: niceMax,
      ticks: [0, Math.round(niceMax * 0.25), Math.round(niceMax * 0.5), Math.round(niceMax * 0.75), niceMax],
      refLine: null,
      formatTick: (v) => `${v}`,
      getValue: (s) => Number(s.qptmEventsCount || 0),
      getColor: (s) => {
        const c = Number(s.qptmEventsCount || 0);
        if (c >= 10) return '#0F766E';
        if (c >= 3) return '#0369A1';
        if (c > 0) return '#64748B';
        return '#CBD5E1';
      },
      formatVal: (s) =>
        s.qptmEventsCount > 0 ? `${s.qptmEventsCount} qPTM events` : '0 qPTM events',
    };
  }, [layer, sites]);

  // 3-Lane Cross-Modal Evidence Rug positions within current zoom window
  const rugLanes = useMemo(() => {
    const varPosSet = new Set();
    (variants || []).forEach((v) => {
      const sig = String(v.clinical_significance || '').toLowerCase();
      if (
        (sig === 'lp/p' || (sig.includes('pathogenic') && !sig.includes('benign'))) &&
        v.position >= winStart &&
        v.position <= winEnd
      ) {
        varPosSet.add(Number(v.position));
      }
    });

    const ppiPosSet = new Set();
    const kinRegPosSet = new Set();
    sites.forEach((s) => {
      const pos = Number(s.position);
      if (pos < winStart || pos > winEnd) return;
      if (s.evidenceFlags?.ppi || (s.ppi_reg_count || 0) > 0) ppiPosSet.add(pos);
      if (s.evidenceFlags?.kinase || s.evidenceFlags?.reg) kinRegPosSet.add(pos);
    });

    return {
      variants: Array.from(varPosSet),
      ppi: Array.from(ppiPosSet),
      kinReg: Array.from(kinRegPosSet),
    };
  }, [variants, sites, winStart, winEnd]);

  // SVG coordinate system (expanded slightly for 3-lane evidence rug)
  const width = 760;
  const height = 296;
  const padL = 48;
  const padR = 24;
  const plotW = width - padL - padR;
  const topY = 28;
  const trackY = 178;
  const stemMaxH = trackY - topY - 12;
  const rugTopY = trackY + 21;
  const axisY = trackY + 60;

  const xScale = (pos) => padL + ((pos - winStart) / span) * plotW;

  const handleZoomIn = () => {
    const center = selectedSite ? selectedSite.position : Math.round((winStart + winEnd) / 2);
    const nextSpan = Math.max(30, Math.round(span * 0.55));
    let s = Math.max(1, Math.round(center - nextSpan / 2));
    let e = Math.min(seqLen, s + nextSpan);
    s = Math.max(1, e - nextSpan);
    setZoomWindow([s, e]);
  };

  const handleZoomOut = () => {
    if (!zoomWindow) return;
    const center = Math.round((winStart + winEnd) / 2);
    const nextSpan = Math.min(seqLen, Math.round(span * 1.8));
    if (nextSpan >= seqLen - 2) {
      setZoomWindow(null);
      return;
    }
    let s = Math.max(1, Math.round(center - nextSpan / 2));
    let e = Math.min(seqLen, s + nextSpan);
    s = Math.max(1, e - nextSpan);
    setZoomWindow([s, e]);
  };

  const tickCount = 6;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) =>
    Math.round(winStart + (span * i) / tickCount)
  );

  const activeLayerMeta = LAYERS.find((l) => l.id === layer) || LAYERS[0];

  return (
    <div className="panel" style={{ display: 'flex', flexDirection: 'column' }}>
      <div className="panel-header" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
        <div className="flex-between flex-wrap" style={{ gap: 10 }}>
          <div>
            <div className="panel-title">1D Sequence &amp; Multi-Modal Lollipop Track</div>
            <div className="panel-subtitle">
              Click any phosphosite to inspect its cross-modal dossier and focus the 3D AlphaFold
              model (<span className="mono">{filteredSites.length}</span>/{sites.length} sites shown)
            </div>
          </div>

          <div className="lollipop-controls">
            {[
              { id: 'all', label: 'All' },
              { id: 'high', label: 'Score ≥ 0.5' },
              { id: 'cf', label: 'Cell Func' },
              { id: 'ppi', label: 'PPI Reg' },
              { id: 'variant', label: 'Variant' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                className={`btn btn-sm ${filterMode === f.id ? 'btn-active' : ''}`}
                onClick={() => setFilterMode(f.id)}
              >
                {f.label}
              </button>
            ))}
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleZoomIn}
              title="Zoom in around selected site"
            >
              <ZoomIn size={13} />
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleZoomOut}
              disabled={!zoomWindow}
              title="Zoom out"
            >
              <ZoomOut size={13} />
            </button>
            {zoomWindow && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setZoomWindow(null)}
                title="Reset zoom"
              >
                <RotateCcw size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Layer / Y-Axis Switcher */}
        <div className="flex-row flex-wrap" style={{ gap: 8 }}>
          <span
            className="text-xs text-subtle"
            style={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}
          >
            Y-Axis Layer
          </span>
          <div className="segmented-control lollipop-layer-switcher" role="tablist" aria-label="Lollipop Y-axis layer">
            {LAYERS.map((l) => (
              <button
                key={l.id}
                type="button"
                role="tab"
                aria-selected={layer === l.id}
                className={`segmented-btn ${layer === l.id ? 'active' : ''}`}
                onClick={() => setLayer(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="lollipop-container" style={{ flex: 1, padding: '8px 10px 4px' }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', minWidth: 520 }}
          role="img"
          aria-label={`1D phosphosite lollipop track for ${protein?.gene_name || protein?.uniprot}`}
        >
          {/* Y-axis horizontal gridlines */}
          {yConfig.ticks.map((val) => {
            const frac = yConfig.max > 0 ? val / yConfig.max : 0;
            const y = trackY - frac * stemMaxH;
            const isRef = yConfig.refLine !== null && Math.abs(val - yConfig.refLine) < 1e-6;
            return (
              <g key={val}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke={isRef ? '#CBD5E1' : '#EEF2F6'}
                  strokeDasharray={isRef ? '4 3' : undefined}
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9.5"
                  fontFamily="var(--font-mono)"
                  fill="#64748B"
                >
                  {yConfig.formatTick(val)}
                </text>
              </g>
            );
          })}

          {/* Y-axis label */}
          <text
            x={12}
            y={(topY + trackY) / 2}
            textAnchor="middle"
            fontSize="10"
            fill="#64748B"
            transform={`rotate(-90 12 ${(topY + trackY) / 2})`}
          >
            {activeLayerMeta.axisLabel}
          </text>

          {/* Selected site vertical guide */}
          {selectedSite &&
            selectedSite.position >= winStart &&
            selectedSite.position <= winEnd && (
              <line
                x1={xScale(selectedSite.position)}
                x2={xScale(selectedSite.position)}
                y1={topY - 10}
                y2={axisY - 2}
                stroke="#0F766E"
                strokeWidth={1.5}
                strokeDasharray="3 3"
              />
            )}

          {/* Protein sequence backbone bar */}
          <rect
            x={padL}
            y={trackY}
            width={plotW}
            height={16}
            rx={3}
            fill="#E2E8F0"
            stroke="#CBD5E1"
            strokeWidth={1}
          />

          {/* UniProt Domains & Regions */}
          {domains.map((dom, i) => {
            const ds = Math.max(winStart, dom.start);
            const de = Math.min(winEnd, dom.end);
            if (de <= ds) return null;
            const x1 = xScale(ds);
            const w = Math.max(4, xScale(de) - x1);
            const fill = DOMAIN_PALETTE[i % DOMAIN_PALETTE.length];
            const stroke = DOMAIN_STROKE[i % DOMAIN_STROKE.length];
            return (
              <g key={`${dom.description}-${dom.start}-${i}`}>
                <rect
                  x={x1}
                  y={trackY - 1}
                  width={w}
                  height={18}
                  rx={3}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={1}
                  opacity={0.9}
                >
                  <title>{`${dom.description || dom.type} (${dom.start}–${dom.end})`}</title>
                </rect>
                {w > 46 && (
                  <text
                    x={x1 + w / 2}
                    y={trackY + 11.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="600"
                    fill="#1E293B"
                    style={{ pointerEvents: 'none' }}
                  >
                    {(dom.description || dom.type || '').slice(0, Math.floor(w / 6.2))}
                  </text>
                )}
              </g>
            );
          })}

          {/* 3-Lane Cross-Modal Evidence Rug below backbone */}
          <g className="lollipop-rug">
            {/* Lane backgrounds */}
            {[
              { label: 'Var', y: rugTopY, color: '#B91C1C', positions: rugLanes.variants, titlePrefix: 'Pathogenic variant at residue' },
              { label: 'PPI', y: rugTopY + 11, color: '#1D4ED8', positions: rugLanes.ppi, titlePrefix: 'PPI-regulated phosphosite at residue' },
              { label: 'Kin/Reg', y: rugTopY + 22, color: '#0F766E', positions: rugLanes.kinReg, titlePrefix: 'Kinase or qPTM/PTMsigDB-regulated site at residue' },
            ].map((lane) => (
              <g key={lane.label}>
                <text
                  x={padL - 6}
                  y={lane.y + 7.5}
                  textAnchor="end"
                  fontSize="8.2"
                  fontFamily="var(--font-mono)"
                  fill="#64748B"
                >
                  {lane.label}
                </text>
                <rect
                  x={padL}
                  y={lane.y}
                  width={plotW}
                  height={8.5}
                  rx={1.5}
                  fill="#F8FAFC"
                  stroke="#EEF2F6"
                  strokeWidth={0.75}
                />
                {lane.positions.map((pos) => (
                  <line
                    key={`${lane.label}-${pos}`}
                    x1={xScale(pos)}
                    x2={xScale(pos)}
                    y1={lane.y + 1}
                    y2={lane.y + 7.5}
                    stroke={lane.color}
                    strokeWidth={2}
                    opacity={0.85}
                  >
                    <title>{`${lane.titlePrefix} ${pos}`}</title>
                  </line>
                ))}
              </g>
            ))}
          </g>

          {/* Phosphosite Lollipops */}
          {filteredSites.map((s) => {
            const x = xScale(s.position);
            const isUnscored =
              layer === 'func' &&
              (s.functional_score === null || s.functional_score === undefined);
            const rawVal = yConfig.getValue(s);
            const frac = yConfig.max > 0 ? Math.max(0, Math.min(1, rawVal / yConfig.max)) : 0;
            const y = isUnscored ? trackY : trackY - frac * stemMaxH;
            const color = yConfig.getColor(s);
            const isSelected = selectedSite && selectedSite.site_id === s.site_id;
            const hasMulti = (s.evidenceCount ?? 0) >= 3;
            const r = isSelected
              ? 6.5
              : s.has_hc_cell_func || (s.ppi_reg_count || 0) > 0 || hasMulti
              ? 4.8
              : 3.8;

            return (
              <g
                key={s.site_id}
                style={{ cursor: 'pointer' }}
                onClick={() => onSelectSite && onSelectSite(s)}
                onMouseEnter={() => setHovered({ site: s, x, y })}
                onMouseLeave={() => setHovered(null)}
              >
                {/* Stem */}
                {!isUnscored && (
                  <line
                    x1={x}
                    x2={x}
                    y1={trackY}
                    y2={y}
                    stroke={isSelected ? '#0F766E' : color}
                    strokeWidth={isSelected ? 2 : 1.15}
                    opacity={isSelected ? 1 : rawVal > 0 ? 0.72 : 0.35}
                  />
                )}

                {/* High-confidence cellular function outer halo */}
                {Boolean(s.has_hc_cell_func) && (
                  <circle
                    cx={x}
                    cy={y}
                    r={r + 2.8}
                    fill="none"
                    stroke="#0F766E"
                    strokeWidth={1.3}
                    opacity={0.9}
                  />
                )}

                {/* Lollipop head (hollow dashed circle at baseline for unscored sites) */}
                <circle
                  cx={x}
                  cy={y}
                  r={r}
                  fill={isUnscored ? '#FFFFFF' : color}
                  stroke={isSelected ? '#0F172A' : isUnscored ? '#64748B' : '#FFFFFF'}
                  strokeWidth={isSelected ? 2 : isUnscored ? 1.35 : 1}
                  strokeDasharray={isUnscored && !isSelected ? '2.2 1.6' : undefined}
                />

                {/* PPI regulation diamond marker above head */}
                {(s.ppi_reg_count || 0) > 0 && (
                  <polygon
                    points={`${x},${y - r - 7} ${x + 3.2},${y - r - 3.8} ${x},${y - r - 0.6} ${x - 3.2},${y - r - 3.8}`}
                    fill="#1D4ED8"
                  />
                )}

                {/* Selected site label */}
                {isSelected && (
                  <g>
                    <rect
                      x={Math.min(width - padR - 46, Math.max(padL, x - 22))}
                      y={5}
                      width={46}
                      height={17}
                      rx={3}
                      fill="#0F766E"
                    />
                    <text
                      x={Math.min(width - padR - 23, Math.max(padL + 23, x))}
                      y={17}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      fontFamily="var(--font-mono)"
                      fill="#FFFFFF"
                    >
                      {s.residue}
                      {s.position}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Sequence Axis Ticks */}
          <line
            x1={padL}
            x2={width - padR}
            y1={axisY}
            y2={axisY}
            stroke="#CBD5E1"
            strokeWidth={1}
          />
          {ticks.map((t, idx) => {
            const x = xScale(t);
            return (
              <g key={`${t}-${idx}`}>
                <line x1={x} x2={x} y1={axisY} y2={axisY + 5} stroke="#94A3B8" />
                <text
                  x={x}
                  y={axisY + 18}
                  textAnchor="middle"
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                  fill="#64748B"
                >
                  {t}
                </text>
              </g>
            );
          })}
          <text
            x={width / 2}
            y={height - 6}
            textAnchor="middle"
            fontSize="10.5"
            fill="#64748B"
          >
            Amino Acid Position ({winStart}–{winEnd} of {seqLen} aa)
          </text>
        </svg>

        {hovered && (
          <div
            className="svg-tooltip"
            style={{
              left: `${Math.min(72, Math.max(4, (hovered.x / width) * 100))}%`,
              top: `${Math.max(4, (hovered.y / height) * 100 - 18)}%`,
            }}
          >
            <div className="mono" style={{ fontWeight: 700, fontSize: '0.82rem' }}>
              {hovered.site.residue}
              {hovered.site.position} — {yConfig.formatVal(hovered.site)}
            </div>
            <div style={{ color: '#CBD5E1', marginTop: 2 }}>
              {hovered.site.evidenceCount !== undefined && (
                <div>Evidence Breadth: {hovered.site.evidenceCount}/6 modalities</div>
              )}
              {layer !== 'func' && (
                <div>Functional Score: {formatScore(hovered.site.functional_score, 3)}</div>
              )}
              {hovered.site.has_hc_cell_func && (
                <div>HC Cell Func: {hovered.site.hc_cell_funcs || 'Yes'}</div>
              )}
              {(hovered.site.ppi_reg_count || 0) > 0 && (
                <div>PPI Regulations: {hovered.site.ppi_reg_count}</div>
              )}
              {hovered.site.afkPrediction?.topKinase && (
                <div>
                  Top AFK Kinase: {hovered.site.afkPrediction.topKinase.kinase_name} (ETD@10{' '}
                  {hovered.site.afkPrediction.etd10.toFixed(2)})
                </div>
              )}
              {(hovered.site.nearby_pathogenic_variants || 0) > 0 && (
                <div>Pathogenic Variants (±7 aa): {hovered.site.nearby_pathogenic_variants}</div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="lollipop-legend">
        {layer === 'func' && (
          <>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#94A3B8' }} /> &lt;0.25
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#0D9488' }} /> 0.25–0.49
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#D97706' }} /> 0.50–0.74
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#B91C1C' }} /> ≥0.75
            </span>
            <span className="legend-item" title="Site without Ochoa 2020 functional score">
              <span
                className="legend-dot"
                style={{ background: '#FFFFFF', border: '1.5px dashed #64748B' }}
              />{' '}
              Unscored
            </span>
          </>
        )}
        {layer === 'evidence' && (
          <>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#94A3B8' }} /> 0
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#0369A1' }} /> 1
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#0F766E' }} /> 2
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#D97706' }} /> 3–4
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#B91C1C' }} /> 5–6
            </span>
          </>
        )}
        {layer === 'cellfunc' && (
          <>
            {CELLULAR_PROCESSES.map((proc) => (
              <span key={proc.slug} className="legend-item">
                <span className="legend-dot" style={{ background: proc.color }} /> {proc.short}
              </span>
            ))}
          </>
        )}
        {layer === 'ppi' && (
          <>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#0F766E' }} /> Stabilizing (β &gt; 0)
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#B91C1C' }} /> Destabilizing (β &lt; 0)
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#4338CA' }} /> Mixed
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#CBD5E1' }} /> None
            </span>
          </>
        )}
        {layer === 'kinase' && (
          <>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#0F766E' }} /> Very High (≥2.75)
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#0369A1' }} /> High (2.25–2.75)
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#B45309' }} /> Med (1.75–2.25)
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#C2410C' }} /> Low (1.25–1.75)
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#64748B' }} /> Very Low (&lt;1.25)
            </span>
          </>
        )}
        {layer === 'qptm' && (
          <>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#0F766E' }} /> ≥10 events
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#0369A1' }} /> 3–9
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#64748B' }} /> 1–2
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: '#CBD5E1' }} /> 0
            </span>
          </>
        )}
        <span className="legend-item">
          <span
            className="legend-dot"
            style={{ background: 'transparent', border: '1.5px solid #0F766E' }}
          />{' '}
          HC Cell Func
        </span>
        <span className="legend-item">
          <span style={{ color: '#1D4ED8', fontWeight: 700 }}>◆</span> PPI Reg
        </span>
        <span className="legend-item" style={{ marginLeft: 'auto' }}>
          Rug: <span style={{ color: '#B91C1C', fontWeight: 700 }}>|</span> Pathogenic Var ·{' '}
          <span style={{ color: '#1D4ED8', fontWeight: 700 }}>|</span> PPI ·{' '}
          <span style={{ color: '#0F766E', fontWeight: 700 }}>|</span> Kinase/qPTM
        </span>
      </div>
    </div>
  );
}
