import React, { useState, useMemo } from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { scoreColor, formatScore } from '../api';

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

export default function LollipopTrack({
  protein,
  sites = [],
  variants = [],
  selectedSite,
  onSelectSite,
}) {
  const [filterMode, setFilterMode] = useState('all'); // all | high | cf | ppi | variant
  const [zoomWindow, setZoomWindow] = useState(null); // [start, end] or null
  const [hovered, setHovered] = useState(null); // { site, x, y }

  const seqLen = Math.max(
    protein?.length || 0,
    ...sites.map((s) => s.position || 0),
    100
  );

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
      if (filterMode === 'cf') return Boolean(s.has_hc_cell_func || s.has_cell_func);
      if (filterMode === 'ppi') return (s.ppi_reg_count || 0) > 0;
      if (filterMode === 'variant') return (s.nearby_pathogenic_variants || 0) > 0;
      return true;
    });
  }, [sites, filterMode, winStart, winEnd]);

  const pathogenicPositions = useMemo(() => {
    const set = new Set();
    (variants || []).forEach((v) => {
      if (v.clinical_significance === 'LP/P' && v.position >= winStart && v.position <= winEnd) {
        set.add(v.position);
      }
    });
    return Array.from(set);
  }, [variants, winStart, winEnd]);

  // SVG coordinate system
  const width = 760;
  const height = 270;
  const padL = 44;
  const padR = 24;
  const plotW = width - padL - padR;
  const topY = 30;
  const trackY = 186;
  const stemMaxH = trackY - topY - 12;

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

  // Axis ticks
  const tickCount = 6;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) =>
    Math.round(winStart + (span * i) / tickCount)
  );

  return (
    <div className="panel" style={{ display: 'flex', flexDirection: 'column' }}>
      <div className="panel-header">
        <div>
          <div className="panel-title">1D Sequence &amp; Functional Score Track</div>
          <div className="panel-subtitle">
            Click any phosphosite lollipop to inspect features and focus the 3D AlphaFold model (
            <span className="mono">{filteredSites.length}</span>/{sites.length} sites shown)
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

      <div className="lollipop-container" style={{ flex: 1, padding: '8px 10px 4px' }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', minWidth: 520 }}
          role="img"
          aria-label={`1D phosphosite lollipop track for ${protein?.gene_name || protein?.uniprot}`}
        >
          {/* Y-axis horizontal gridlines (Functional Score 0.0 - 1.0) */}
          {[0, 0.25, 0.5, 0.75, 1.0].map((val) => {
            const y = trackY - val * stemMaxH;
            return (
              <g key={val}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke={val === 0.5 ? '#CBD5E1' : '#EEF2F6'}
                  strokeDasharray={val === 0.5 ? '4 3' : undefined}
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                  fill="#64748B"
                >
                  {val.toFixed(2)}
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
            Functional Score
          </text>

          {/* Selected site vertical guide */}
          {selectedSite &&
            selectedSite.position >= winStart &&
            selectedSite.position <= winEnd && (
              <line
                x1={xScale(selectedSite.position)}
                x2={xScale(selectedSite.position)}
                y1={topY - 12}
                y2={trackY + 26}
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

          {/* Pathogenic disease variant ticks below backbone */}
          {pathogenicPositions.map((pos) => (
            <line
              key={`var-${pos}`}
              x1={xScale(pos)}
              x2={xScale(pos)}
              y1={trackY + 18}
              y2={trackY + 26}
              stroke="#B91C1C"
              strokeWidth={1.8}
              opacity={0.85}
            >
              <title>{`Pathogenic / Likely Pathogenic variant at residue ${pos}`}</title>
            </line>
          ))}

          {/* Phosphosite Lollipops */}
          {filteredSites.map((s) => {
            const x = xScale(s.position);
            const score = s.functional_score !== null && s.functional_score !== undefined
              ? Math.max(0, Math.min(1, Number(s.functional_score)))
              : 0.08;
            const y = trackY - score * stemMaxH;
            const color = scoreColor(s.functional_score);
            const isSelected = selectedSite && selectedSite.site_id === s.site_id;
            const r = isSelected ? 6.5 : s.has_hc_cell_func || (s.ppi_reg_count || 0) > 0 ? 4.8 : 3.8;

            return (
              <g
                key={s.site_id}
                style={{ cursor: 'pointer' }}
                onClick={() => onSelectSite && onSelectSite(s)}
                onMouseEnter={() => setHovered({ site: s, x, y })}
                onMouseLeave={() => setHovered(null)}
              >
                {/* Stem */}
                <line
                  x1={x}
                  x2={x}
                  y1={trackY}
                  y2={y}
                  stroke={isSelected ? '#0F766E' : color}
                  strokeWidth={isSelected ? 2 : 1.15}
                  opacity={isSelected ? 1 : 0.72}
                />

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

                {/* Lollipop head */}
                <circle
                  cx={x}
                  cy={y}
                  r={r}
                  fill={color}
                  stroke={isSelected ? '#0F172A' : '#FFFFFF'}
                  strokeWidth={isSelected ? 2 : 1}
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
                      y={6}
                      width={46}
                      height={17}
                      rx={3}
                      fill="#0F766E"
                    />
                    <text
                      x={Math.min(width - padR - 23, Math.max(padL + 23, x))}
                      y={18}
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
            y1={trackY + 34}
            y2={trackY + 34}
            stroke="#CBD5E1"
            strokeWidth={1}
          />
          {ticks.map((t, idx) => {
            const x = xScale(t);
            return (
              <g key={`${t}-${idx}`}>
                <line x1={x} x2={x} y1={trackY + 34} y2={trackY + 39} stroke="#94A3B8" />
                <text
                  x={x}
                  y={trackY + 52}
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
              {hovered.site.position} — Score {formatScore(hovered.site.functional_score, 3)}
            </div>
            <div style={{ color: '#CBD5E1', marginTop: 2 }}>
              {hovered.site.has_hc_cell_func && (
                <div>HC Cell Func: {hovered.site.hc_cell_funcs || 'Yes'}</div>
              )}
              {(hovered.site.ppi_reg_count || 0) > 0 && (
                <div>PPI Regulations: {hovered.site.ppi_reg_count}</div>
              )}
              {Boolean(hovered.site.is_hotspot) && <div>Structural Hotspot</div>}
              {(hovered.site.nearby_pathogenic_variants || 0) > 0 && (
                <div>Pathogenic Variants (±7 aa): {hovered.site.nearby_pathogenic_variants}</div>
              )}
              {hovered.site.w0_mya ? <div>Conservation: {Math.round(hovered.site.w0_mya)} MYA</div> : null}
            </div>
          </div>
        )}
      </div>

      <div className="lollipop-legend">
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
        <span className="legend-item">
          <span
            className="legend-dot"
            style={{ background: 'transparent', border: '1.5px solid #0F766E' }}
          />{' '}
          HC Cellular Function
        </span>
        <span className="legend-item">
          <span style={{ color: '#1D4ED8', fontWeight: 700 }}>◆</span> PPI Regulation
        </span>
        <span className="legend-item">
          <span style={{ color: '#B91C1C', fontWeight: 700 }}>|</span> Pathogenic Variant
        </span>
      </div>
    </div>
  );
}
