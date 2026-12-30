import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CELLULAR_PROCESSES, formatScore } from '../api';
import SiteContextBanner from './SiteContextBanner';

export default function CellularFunctionTab({
  geneName = '',
  sites = [],
  cellularFunctions = [],
  selectedSite,
  onSelectSite,
}) {
  const [onlyHc, setOnlyHc] = useState(false);

  // Group predictions by site_id (unfiltered)
  const allRows = useMemo(() => {
    const bySite = new Map();
    const siteLookup = new Map(sites.map((s) => [s.site_id, s]));

    (cellularFunctions || []).forEach((cf) => {
      if (!bySite.has(cf.site_id)) {
        bySite.set(cf.site_id, {
          site_id: cf.site_id,
          position: cf.position,
          residue: cf.residue,
          siteObj: siteLookup.get(cf.site_id) || null,
          processes: {},
          maxScore: -1,
          hasHc: false,
          hasPsp: false,
        });
      }
      const entry = bySite.get(cf.site_id);
      entry.processes[cf.process_slug] = cf;
      if (cf.prediction_score !== null && cf.prediction_score !== undefined) {
        entry.maxScore = Math.max(entry.maxScore, Number(cf.prediction_score));
      }
      if (cf.is_high_confidence) entry.hasHc = true;
      if (cf.is_psp_known) entry.hasPsp = true;
    });

    return Array.from(bySite.values()).sort((a, b) => a.position - b.position);
  }, [cellularFunctions, sites]);

  const rows = useMemo(() => {
    if (!onlyHc) return allRows;
    return allRows.filter((r) => r.hasHc || r.hasPsp);
  }, [allRows, onlyHc]);

  const selectedInAll = useMemo(
    () => Boolean(selectedSite && allRows.some((r) => r.site_id === selectedSite.site_id)),
    [allRows, selectedSite]
  );

  const selectedInVisible = useMemo(
    () => Boolean(selectedSite && rows.some((r) => r.site_id === selectedSite.site_id)),
    [rows, selectedSite]
  );

  const jumpSites = useMemo(() => {
    const pool = rows.length > 0 ? rows : allRows;
    return [...pool]
      .filter((r) => r.siteObj && (!selectedSite || r.site_id !== selectedSite.site_id))
      .sort((a, b) => (b.hasHc ? 1 : 0) - (a.hasHc ? 1 : 0) || b.maxScore - a.maxScore)
      .slice(0, 4)
      .map((r) => ({
        site: r.siteObj,
        label: `${r.residue}${r.position}`,
        detail: r.hasHc ? 'HC' : r.maxScore >= 0 ? r.maxScore.toFixed(2) : '',
      }));
  }, [rows, allRows, selectedSite]);

  // Top sites for grouped SVG profile — ALWAYS include selectedSite if it has predictions!
  const chartRows = useMemo(() => {
    const top10 = [...rows]
      .sort((a, b) => (b.hasHc ? 1 : 0) - (a.hasHc ? 1 : 0) || b.maxScore - a.maxScore)
      .slice(0, 10);

    if (selectedSite) {
      const alreadyIn = top10.some((r) => r.site_id === selectedSite.site_id);
      if (!alreadyIn) {
        const selRow = rows.find((r) => r.site_id === selectedSite.site_id);
        if (selRow) {
          if (top10.length >= 10) {
            top10[top10.length - 1] = selRow;
          } else {
            top10.push(selRow);
          }
        }
      }
    }

    return top10.sort((a, b) => a.position - b.position);
  }, [rows, selectedSite]);

  if (cellularFunctions.length === 0) {
    return (
      <div className="panel">
        <div className="state-box">
          <div className="state-box-title">No Cellular Function Predictions</div>
          No sites on this protein were scored in van Gerwen et al. (2026).
        </div>
      </div>
    );
  }

  const geneLabel = geneName || 'this protein';
  const genePrefix = geneName ? `${geneName} ` : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {selectedSite && !selectedInVisible && (
        <SiteContextBanner
          message={
            selectedInAll && onlyHc ? (
              <>
                <strong className="mono">
                  {genePrefix}
                  {selectedSite.residue}
                  {selectedSite.position}
                </strong>{' '}
                is hidden by the High-Confidence / PSP filter — showing{' '}
                <strong>{rows.length}</strong> High-Confidence site{rows.length === 1 ? '' : 's'} on{' '}
                {geneLabel} below.
              </>
            ) : (
              <>
                No cellular function predictions for{' '}
                <strong className="mono">
                  {genePrefix}
                  {selectedSite.residue}
                  {selectedSite.position}
                </strong>{' '}
                — showing <strong>{rows.length}</strong> scored site{rows.length === 1 ? '' : 's'}{' '}
                on {geneLabel} below.
              </>
            )
          }
          jumpSites={jumpSites}
          onSelectSite={onSelectSite}
          action={
            selectedInAll && onlyHc ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setOnlyHc(false)}
              >
                Show all {allRows.length} scored sites
              </button>
            ) : null
          }
        />
      )}

      {/* Grouped Profile SVG comparing top sites across 6 cellular processes */}
      {chartRows.length > 0 && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                Cellular Process Profile Across Phosphosites (van Gerwen et al. 2026)
              </div>
              <div className="panel-subtitle">
                Comparing predicted probabilities across 6 cellular processes · Click any process
                tag to explore proteome-wide high-confidence sites
              </div>
            </div>
            <div className="flex-row flex-wrap" style={{ gap: 6 }}>
              {CELLULAR_PROCESSES.map((p) => (
                <Link
                  key={p.slug}
                  to={`/explore?process=${encodeURIComponent(p.slug)}&hc_only=1`}
                  className="tag"
                  style={{ textDecoration: 'none', gap: 5 }}
                  title={`Explore all High-Confidence ${p.label} sites across the proteome`}
                >
                  <span className="legend-dot" style={{ background: p.color, width: 7, height: 7 }} />
                  {p.short}
                </Link>
              ))}
            </div>
          </div>
          <div className="panel-body" style={{ overflowX: 'auto' }}>
            <svg
              viewBox={`0 0 ${Math.max(640, chartRows.length * 76 + 70)} 210`}
              style={{ width: '100%', height: 'auto', minWidth: 540, display: 'block' }}
              role="img"
              aria-label="Grouped bar chart of cellular process prediction scores per site"
            >
              {[0, 0.25, 0.5, 0.75, 1.0].map((v) => {
                const y = 166 - v * 140;
                return (
                  <g key={v}>
                    <line
                      x1={44}
                      x2={Math.max(620, chartRows.length * 76 + 52)}
                      y1={y}
                      y2={y}
                      stroke="#EEF2F6"
                    />
                    <text
                      x={38}
                      y={y + 3}
                      textAnchor="end"
                      fontSize="9.5"
                      fontFamily="var(--font-mono)"
                      fill="#64748B"
                    >
                      {v.toFixed(2)}
                    </text>
                  </g>
                );
              })}

              {chartRows.map((row, rIdx) => {
                const gx = 56 + rIdx * 74;
                const isSel = selectedSite && selectedSite.site_id === row.site_id;
                return (
                  <g
                    key={row.site_id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => row.siteObj && onSelectSite && onSelectSite(row.siteObj)}
                  >
                    {isSel && (
                      <rect
                        x={gx - 5}
                        y={16}
                        width={62}
                        height={152}
                        rx={4}
                        fill="#F0FDFA"
                        stroke="#0F766E"
                        strokeWidth={1.25}
                      />
                    )}
                    {CELLULAR_PROCESSES.map((proc, pIdx) => {
                      const cf = row.processes[proc.slug];
                      const val =
                        cf && cf.prediction_score !== null && cf.prediction_score !== undefined
                          ? Math.max(0, Math.min(1, Number(cf.prediction_score)))
                          : 0;
                      const h = val * 140;
                      const bx = gx + pIdx * 9;
                      return (
                        <g key={proc.slug}>
                          <rect
                            x={bx}
                            y={166 - h}
                            width={7}
                            height={Math.max(1.5, h)}
                            rx={1.5}
                            fill={proc.color}
                            opacity={cf?.is_high_confidence ? 1 : 0.45}
                          >
                            <title>{`${row.residue}${row.position} · ${proc.label}: ${formatScore(
                              val,
                              3
                            )}${cf?.is_high_confidence ? ' (High Confidence FPR < 5%)' : ''}${
                              cf?.is_psp_known ? ' (PSP Known)' : ''
                            }`}</title>
                          </rect>
                          {cf?.is_high_confidence ? (
                            <circle cx={bx + 3.5} cy={166 - h - 4} r={2} fill={proc.color} />
                          ) : null}
                        </g>
                      );
                    })}
                    <text
                      x={gx + 26}
                      y={185}
                      textAnchor="middle"
                      fontSize="10.5"
                      fontFamily="var(--font-mono)"
                      fontWeight={isSel ? '700' : '500'}
                      fill={isSel ? '#0F766E' : '#1E293B'}
                    >
                      {row.residue}
                      {row.position}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}

      {/* Full 6-Process Matrix Table */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">6-Process Cellular Function Matrix</div>
            <div className="panel-subtitle">
              Outlined cells indicate <strong>High-Confidence predictions (FPR &lt; 5%)</strong>;{' '}
              <span className="tag tag-teal">PSP</span> marks known PhosphoSitePlus regulatory
              annotations.
            </div>
          </div>
          <label className="filter-checkbox" style={{ marginBottom: 0 }}>
            <input
              type="checkbox"
              checked={onlyHc}
              onChange={(e) => setOnlyHc(e.target.checked)}
            />
            High-Confidence / PSP Known only ({rows.length})
          </label>
        </div>

        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Site</th>
                {CELLULAR_PROCESSES.map((p) => (
                  <th key={p.slug}>
                    <Link
                      to={`/explore?process=${encodeURIComponent(p.slug)}&hc_only=1`}
                      style={{ color: 'inherit', textDecoration: 'none' }}
                      title={`Explore proteome-wide High-Confidence ${p.label} sites`}
                    >
                      {p.label}
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const isSel = selectedSite && selectedSite.site_id === row.site_id;
                return (
                  <tr
                    key={row.site_id}
                    className={`row-clickable ${isSel ? 'row-selected' : ''}`}
                    onClick={() => row.siteObj && onSelectSite && onSelectSite(row.siteObj)}
                  >
                    <td className="mono" style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
                      {row.residue}
                      {row.position}
                    </td>
                    {CELLULAR_PROCESSES.map((p) => {
                      const cf = row.processes[p.slug];
                      const val = cf?.prediction_score;
                      if (val === null || val === undefined) {
                        return (
                          <td key={p.slug} className="mono text-subtle">
                            —
                          </td>
                        );
                      }
                      const num = Number(val);
                      const alpha = Math.min(0.28, Math.max(0.03, num * 0.28));
                      return (
                        <td key={p.slug}>
                          <span
                            className={`cf-cell ${cf.is_high_confidence ? 'cf-cell--hc' : ''}`}
                            style={{
                              backgroundColor: `rgba(15, 118, 110, ${alpha.toFixed(2)})`,
                              color: cf.is_high_confidence ? '#0F766E' : '#1E293B',
                            }}
                          >
                            {num.toFixed(3)}
                            {Boolean(cf.is_psp_known) && (
                              <span
                                style={{
                                  marginLeft: 4,
                                  fontSize: '0.62rem',
                                  fontWeight: 700,
                                  color: '#1D4ED8',
                                }}
                                title="Known regulatory annotation in PhosphoSitePlus"
                              >
                                PSP
                              </span>
                            )}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
