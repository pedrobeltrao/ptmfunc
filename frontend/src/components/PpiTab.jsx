import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Box, ArrowUpDown } from 'lucide-react';
import { formatSci, formatScore } from '../api';
import { parseRowInterfaceResidues } from '../hooks/useProteinData';
import SiteContextBanner from './SiteContextBanner';

export default function PpiTab({
  geneName = '',
  ppiRegulations = [],
  partnerInPpi = [],
  sites = [],
  selectedSite,
  onSelectSite,
  onShowIn3D,
}) {
  const [sortKey, setSortKey] = useState('fdr');
  const [sortDir, setSortDir] = useState('asc');
  const [hovered, setHovered] = useState(null);

  const siteLookup = useMemo(() => new Map(sites.map((s) => [s.site_id, s])), [sites]);

  const sorted = useMemo(() => {
    const arr = [...(ppiRegulations || [])];
    arr.sort((a, b) => {
      const av = Number(a[sortKey] ?? 0);
      const bv = Number(b[sortKey] ?? 0);
      return sortDir === 'asc' ? av - bv : bv - av;
    });
    return arr;
  }, [ppiRegulations, sortKey, sortDir]);

  const selectedSitePpiCount = useMemo(() => {
    if (!selectedSite) return 0;
    return (ppiRegulations || []).filter(
      (p) =>
        p.site_id === selectedSite.site_id || Number(p.position) === Number(selectedSite.position)
    ).length;
  }, [ppiRegulations, selectedSite]);

  const ppiJumpSites = useMemo(() => {
    const withPpi = (sites || []).filter(
      (s) => (s.ppis?.length || 0) > 0 && (!selectedSite || s.site_id !== selectedSite.site_id)
    );
    withPpi.sort(
      (a, b) =>
        (b.ppis?.length || 0) - (a.ppis?.length || 0) ||
        (b.ppiMaxAbsBeta || 0) - (a.ppiMaxAbsBeta || 0)
    );
    return withPpi.slice(0, 4).map((s) => ({
      site: s,
      label: `${s.residue}${s.position}`,
      detail: `(${s.ppis.length})`,
    }));
  }, [sites, selectedSite]);

  const toggleSort = (key) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'fdr' ? 'asc' : 'desc');
    }
  };

  // Volcano plot coordinate calculation
  const plotStats = useMemo(() => {
    if (sorted.length === 0) return null;
    const pts = sorted.map((p) => {
      const fdrVal = Math.max(1e-12, Number(p.fdr || 1));
      const yVal = -Math.log10(fdrVal);
      const xVal = Number(p.beta || 0);
      return { p, xVal, yVal };
    });
    const maxAbsX = Math.max(1, ...pts.map((d) => Math.abs(d.xVal))) * 1.12;
    const maxY = Math.max(2, ...pts.map((d) => d.yVal)) * 1.12;
    return { pts, maxAbsX, maxY };
  }, [sorted]);

  if (ppiRegulations.length === 0 && partnerInPpi.length === 0) {
    return (
      <div className="panel">
        <div className="state-box">
          <div className="state-box-title">No Phosphorylation-Dependent PPI Regulations</div>
          No significant phosphorylation–interaction associations were reported for this protein in
          Ogata et al. (2026).
        </div>
      </div>
    );
  }

  const totalProtAssoc = ppiRegulations.length + partnerInPpi.length;
  const genePrefix = geneName ? `${geneName} ` : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {selectedSite && selectedSitePpiCount === 0 && totalProtAssoc > 0 && (
        <SiteContextBanner
          message={
            <>
              No Ogata 2026 PPI regulation data for{' '}
              <strong className="mono">
                {genePrefix}
                {selectedSite.residue}
                {selectedSite.position}
              </strong>{' '}
              — showing <strong>{totalProtAssoc}</strong> protein-level association
              {totalProtAssoc === 1 ? '' : 's'} on other sites below.
            </>
          }
          jumpSites={ppiJumpSites}
          onSelectSite={onSelectSite}
        />
      )}

      {/* Interactive SVG Volcano / Effect Plot */}
      {plotStats && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                Phosphorylation–Interaction Effect Plot (Ogata et al. 2026)
              </div>
              <div className="panel-subtitle">
                CPTAC multi-cancer tumor phosphoproteomics &amp; proteomics co-variation —
                regression effect size (<span className="mono">β</span>: stabilizing &gt; 0 vs.
                destabilizing &lt; 0) plotted against <span className="mono">-log10(FDR)</span>.
                Click any point to focus its phosphosite.
              </div>
            </div>
            <div className="flex-row text-xs text-muted">
              <span className="legend-item">
                <span className="legend-dot" style={{ background: '#0F766E' }} /> Stabilizing (β
                &gt; 0)
              </span>
              <span className="legend-item">
                <span className="legend-dot" style={{ background: '#B91C1C' }} /> Destabilizing (β
                &lt; 0)
              </span>
              <span className="legend-item">
                <span
                  className="legend-dot"
                  style={{ background: 'transparent', border: '2px solid #0F172A' }}
                />{' '}
                Direct Interface
              </span>
            </div>
          </div>

          <div className="panel-body" style={{ position: 'relative' }}>
            <svg
              viewBox="0 0 740 240"
              style={{ width: '100%', height: 'auto', display: 'block' }}
              role="img"
              aria-label="Volcano plot of phosphorylation-dependent PPI regulations"
            >
              {(() => {
                const padL = 54;
                const padR = 24;
                const padT = 18;
                const padB = 38;
                const pw = 740 - padL - padR;
                const ph = 240 - padT - padB;
                const xScale = (x) =>
                  padL + ((x + plotStats.maxAbsX) / (2 * plotStats.maxAbsX)) * pw;
                const yScale = (y) => padT + ph - (y / plotStats.maxY) * ph;
                const zeroX = xScale(0);
                const fdr05Y = yScale(-Math.log10(0.05));

                return (
                  <>
                    <line
                      x1={padL}
                      x2={740 - padR}
                      y1={padT + ph}
                      y2={padT + ph}
                      stroke="#CBD5E1"
                    />
                    <line x1={padL} x2={padL} y1={padT} y2={padT + ph} stroke="#CBD5E1" />
                    <line
                      x1={zeroX}
                      x2={zeroX}
                      y1={padT}
                      y2={padT + ph}
                      stroke="#94A3B8"
                      strokeDasharray="4 3"
                    />
                    {fdr05Y >= padT && fdr05Y <= padT + ph && (
                      <>
                        <line
                          x1={padL}
                          x2={740 - padR}
                          y1={fdr05Y}
                          y2={fdr05Y}
                          stroke="#CBD5E1"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={740 - padR - 4}
                          y={fdr05Y - 4}
                          textAnchor="end"
                          fontSize="9"
                          fontFamily="var(--font-mono)"
                          fill="#64748B"
                        >
                          FDR = 0.05
                        </text>
                      </>
                    )}

                    {[-1, -0.5, 0, 0.5, 1].map((frac) => {
                      const val = frac * plotStats.maxAbsX;
                      const cx = xScale(val);
                      return (
                        <text
                          key={frac}
                          x={cx}
                          y={padT + ph + 16}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontFamily="var(--font-mono)"
                          fill="#64748B"
                        >
                          {val.toFixed(2)}
                        </text>
                      );
                    })}

                    <text
                      x={padL + pw / 2}
                      y={234}
                      textAnchor="middle"
                      fontSize="10.5"
                      fill="#475569"
                    >
                      Interaction Effect Size (β)
                    </text>
                    <text
                      x={15}
                      y={padT + ph / 2}
                      textAnchor="middle"
                      fontSize="10.5"
                      fill="#475569"
                      transform={`rotate(-90 15 ${padT + ph / 2})`}
                    >
                      -log10(FDR)
                    </text>

                    {plotStats.pts.map(({ p, xVal, yVal }, idx) => {
                      const cx = xScale(xVal);
                      const cy = yScale(yVal);
                      const isStab = xVal >= 0;
                      const isSel = selectedSite && selectedSite.site_id === p.site_id;
                      const isDirect = Boolean(p.is_direct_interface || p.is_interface_psite);

                      return (
                        <g
                          key={p.id || `${p.site_id}-${p.gene_y}-${idx}`}
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            const sObj = siteLookup.get(p.site_id);
                            if (sObj && onSelectSite) onSelectSite(sObj);
                          }}
                          onMouseEnter={() => setHovered({ p, cx, cy })}
                          onMouseLeave={() => setHovered(null)}
                        >
                          <circle
                            cx={cx}
                            cy={cy}
                            r={isSel ? 6.5 : isDirect ? 5.2 : 4.2}
                            fill={isStab ? '#0F766E' : '#B91C1C'}
                            fillOpacity={0.85}
                            stroke={isDirect || isSel ? '#0F172A' : '#FFFFFF'}
                            strokeWidth={isSel ? 2 : isDirect ? 1.5 : 0.8}
                          />
                        </g>
                      );
                    })}
                  </>
                );
              })()}
            </svg>

            {hovered && (
              <div
                className="svg-tooltip"
                style={{
                  left: `${Math.min(72, Math.max(4, (hovered.cx / 740) * 100))}%`,
                  top: `${Math.max(4, (hovered.cy / 240) * 100 - 15)}%`,
                }}
              >
                <div className="mono" style={{ fontWeight: 700 }}>
                  {hovered.p.residue}
                  {hovered.p.position} → {hovered.p.gene_y}
                </div>
                <div style={{ color: '#CBD5E1', marginTop: 2 }}>
                  β = {Number(hovered.p.beta).toFixed(3)} (
                  {hovered.p.beta >= 0 ? 'Stabilizing' : 'Destabilizing'})
                  <br />
                  FDR = {formatSci(hovered.p.fdr)}
                  {hovered.p.pdockq ? ` · pDockQ ${formatScore(hovered.p.pdockq, 2)}` : ''}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sortable PPI Regulations Table */}
      {sorted.length > 0 && (
        <div className="panel">
          <div className="panel-header">
            <div className="panel-title">Regulated Protein Interactions ({sorted.length})</div>
            <span className="text-xs text-muted">
              Click partner gene to open its PPI tab · Click 3D to highlight that partner&apos;s
              interface
            </span>
          </div>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="sortable" onClick={() => toggleSort('position')}>
                    Site <ArrowUpDown size={11} />
                  </th>
                  <th>Partner Protein</th>
                  <th>Direction</th>
                  <th className="sortable" onClick={() => toggleSort('beta')}>
                    Effect (<span style={{ textTransform: 'none' }}>β</span>){' '}
                    <ArrowUpDown size={11} />
                  </th>
                  <th className="sortable" onClick={() => toggleSort('fdr')}>
                    FDR <ArrowUpDown size={11} />
                  </th>
                  <th
                    className="sortable"
                    onClick={() => toggleSort('pdockq')}
                    title="AlphaFold-Multimer interface quality score: > 0.23 acceptable, > 0.50 high confidence"
                  >
                    pDockQ <ArrowUpDown size={11} />
                  </th>
                  <th>Structural / Loc Evidence</th>
                  <th>PSP Annotation</th>
                  <th>3D</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p, idx) => {
                  const isStab = Number(p.beta) >= 0;
                  const isSel = selectedSite && selectedSite.site_id === p.site_id;
                  const sObj = siteLookup.get(p.site_id);
                  const rowResidues = parseRowInterfaceResidues(p);
                  return (
                    <tr
                      key={p.id || `${p.site_id}-${p.gene_y}-${idx}`}
                      className={isSel ? 'row-selected' : ''}
                    >
                      <td
                        className="mono"
                        style={{ fontWeight: 600, cursor: sObj ? 'pointer' : 'default' }}
                        onClick={() => sObj && onSelectSite && onSelectSite(sObj)}
                      >
                        {p.residue}
                        {p.position}
                      </td>
                      <td>
                        {p.uniprot_y ? (
                          <Link
                            to={`/protein/${encodeURIComponent(p.uniprot_y)}?tab=ppi`}
                            style={{ fontWeight: 600 }}
                          >
                            {p.gene_y || p.uniprot_y}
                          </Link>
                        ) : (
                          <strong>{p.gene_y}</strong>
                        )}
                        {p.uniprot_y && (
                          <div className="mono text-xs text-subtle">{p.uniprot_y}</div>
                        )}
                      </td>
                      <td>
                        <span className={`tag ${isStab ? 'tag-teal' : 'tag-red'}`}>
                          {isStab ? 'Stabilizing' : 'Destabilizing'}
                        </span>
                      </td>
                      <td
                        className="mono"
                        style={{
                          fontWeight: 600,
                          color: isStab ? 'var(--bio-stabilizing)' : 'var(--bio-destabilizing)',
                        }}
                      >
                        {Number(p.beta) > 0 ? '+' : ''}
                        {Number(p.beta).toFixed(3)}
                      </td>
                      <td className="mono">{formatSci(p.fdr)}</td>
                      <td className="mono">{formatScore(p.pdockq, 2)}</td>
                      <td>
                        <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                          {Boolean(p.is_direct_interface || p.is_interface_psite) && (
                            <span className="tag tag-blue">Direct Interface</span>
                          )}
                          {Boolean(p.is_other_interface) && (
                            <span className="tag">Other Interface</span>
                          )}
                          {Boolean(p.is_localization_linked) && (
                            <span className="tag tag-amber">Localization</span>
                          )}
                          {!p.is_direct_interface &&
                            !p.is_interface_psite &&
                            !p.is_other_interface &&
                            !p.is_localization_linked && <span className="text-subtle">—</span>}
                        </div>
                      </td>
                      <td style={{ maxWidth: 240, fontSize: '0.76rem' }}>
                        {p.psp_on_prot_interact || p.psp_notes || p.psp_on_function || (
                          <span className="text-subtle">—</span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            if (sObj && onSelectSite) onSelectSite(sObj);
                            if (onShowIn3D) {
                              onShowIn3D({
                                residues: rowResidues,
                                label: p.gene_y || p.uniprot_y || 'Partner',
                                ppi: p,
                              });
                            }
                          }}
                          title={
                            rowResidues.length > 0
                              ? `Highlight ${p.gene_y || p.uniprot_y} interface (${rowResidues.length} residues) in 3D`
                              : `Focus ${p.residue}${p.position} in 3D viewer`
                          }
                        >
                          <Box size={12} /> 3D
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Partner-in-PPI section (where this protein is Y) */}
      {partnerInPpi && partnerInPpi.length > 0 && (
        <div className="panel">
          <div className="panel-header">
            <div className="panel-title">
              Interactions Regulated by Partner Phosphosites ({partnerInPpi.length})
            </div>
            <span className="text-xs text-muted">
              Phosphosites on interacting partners that regulate binding to this protein
            </span>
          </div>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Regulating Partner</th>
                  <th>Partner Site</th>
                  <th>Direction</th>
                  <th>
                    Effect (<span style={{ textTransform: 'none' }}>β</span>)
                  </th>
                  <th>FDR</th>
                  <th title="AlphaFold-Multimer interface quality score: > 0.23 acceptable, > 0.50 high confidence">
                    pDockQ
                  </th>
                </tr>
              </thead>
              <tbody>
                {partnerInPpi.map((p, idx) => {
                  const isStab = Number(p.beta) >= 0;
                  const targetUrl = `/protein/${encodeURIComponent(p.uniprot_x)}?site=${encodeURIComponent(
                    p.position
                  )}&tab=ppi`;
                  return (
                    <tr key={p.id || `partner-${idx}`}>
                      <td>
                        <Link to={targetUrl} style={{ fontWeight: 600 }}>
                          {p.gene_x || p.uniprot_x}
                        </Link>
                        <div className="mono text-xs text-subtle">{p.uniprot_x}</div>
                      </td>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        <Link to={targetUrl}>
                          {p.residue}
                          {p.position}
                        </Link>
                      </td>
                      <td>
                        <span className={`tag ${isStab ? 'tag-teal' : 'tag-red'}`}>
                          {isStab ? 'Stabilizing' : 'Destabilizing'}
                        </span>
                      </td>
                      <td
                        className="mono"
                        style={{
                          fontWeight: 600,
                          color: isStab ? 'var(--bio-stabilizing)' : 'var(--bio-destabilizing)',
                        }}
                      >
                        {Number(p.beta) > 0 ? '+' : ''}
                        {Number(p.beta).toFixed(3)}
                      </td>
                      <td className="mono">{formatSci(p.fdr)}</td>
                      <td className="mono">{formatScore(p.pdockq, 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
