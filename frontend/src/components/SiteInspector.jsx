import React from 'react';
import { formatScore, formatNumber, scoreColor } from '../api';

const PILLARS = [
  { key: 'pillar_ms', label: 'MS Proteomics Support', color: '#0F766E', desc: 'Spectral counts, biological samples, localization probability' },
  { key: 'pillar_evolution', label: 'Evolutionary Conservation', color: '#1D4ED8', desc: 'Ortholog conservation age (MYA), SIFT tolerance, EVmutation' },
  { key: 'pillar_structure', label: 'Structural Context', color: '#B45309', desc: 'Disorder, accessibility, 3D hotspot, interface & stability ddG' },
  { key: 'pillar_regulation', label: 'Regulatory Potential', color: '#B91C1C', desc: 'Kinase motifs (NetPhorest/PWM), adjacent PTMs, literature' },
];

function SequenceMotif({ seq, residue }) {
  if (!seq) {
    return <span className="mono text-subtle">Motif unavailable</span>;
  }
  const clean = String(seq).trim();
  const mid = Math.floor(clean.length / 2);
  const left = clean.slice(0, mid);
  const center = clean[mid] || residue || '';
  const right = clean.slice(mid + 1);

  return (
    <div className="motif-strip" title={`±7 aa sequence window: ${clean}`}>
      <span style={{ color: 'var(--ink-muted)' }}>{left}</span>
      <span className="motif-center">{center}</span>
      <span style={{ color: 'var(--ink-muted)' }}>{right}</span>
    </div>
  );
}

export default function SiteInspector({ site, protein }) {
  if (!site) {
    return (
      <div className="panel">
        <div className="state-box">
          Select any phosphosite in the 1D track, 3D structure, or table below to inspect its 4-pillar functional score decomposition and Ochoa annotations.
        </div>
      </div>
    );
  }

  const score = site.functional_score;

  return (
    <div className="panel mb-3">
      <div className="panel-header">
        <div className="flex-row flex-wrap">
          <span className="panel-title">
            Site Deep-Dive Inspector:
            <span className="mono" style={{ color: 'var(--accent-primary)', fontSize: '1.05rem' }}>
              {protein?.gene_name || site.uniprot} {site.residue}
              {site.position}
            </span>
          </span>
          <span className="tag mono">{site.site_key || `${site.uniprot}_${site.residue}${site.position}`}</span>
          {Boolean(site.is_known_psp) && <span className="tag tag-teal">PSP Known Regulatory</span>}
          {Boolean(site.is_hotspot) && <span className="tag tag-amber">Structural Hotspot</span>}
          {Boolean(site.is_interface) && <span className="tag tag-blue">PPI Interface</span>}
        </div>
        <div className="flex-row">
          <span className="text-xs text-subtle">Ochoa Functional Score</span>
          <span
            className="mono"
            style={{
              fontSize: '1.1rem',
              fontWeight: 700,
              color: scoreColor(score),
            }}
          >
            {formatScore(score, 3)}
          </span>
        </div>
      </div>

      <div className="panel-body">
        <div className="inspector-grid">
          {/* Left: 4-Pillar Score Decomposition SVG */}
          <div>
            <div className="flex-between mb-2">
              <strong className="text-sm">4-Pillar Functional Score Decomposition</strong>
              <span className="text-xs text-subtle">Normalized percentile (0–1)</span>
            </div>
            <svg
              viewBox="0 0 420 156"
              style={{ width: '100%', height: 'auto', display: 'block' }}
              role="img"
              aria-label="4-Pillar Score Decomposition Chart"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((g) => {
                const gx = 152 + g * 218;
                return (
                  <g key={g}>
                    <line x1={gx} x2={gx} y1={8} y2={132} stroke="#EEF2F6" strokeWidth={1} />
                    <text
                      x={gx}
                      y={148}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontFamily="var(--font-mono)"
                      fill="#64748B"
                    >
                      {g.toFixed(2)}
                    </text>
                  </g>
                );
              })}

              {PILLARS.map((p, idx) => {
                const y = 14 + idx * 31;
                const val = site[p.key];
                const num = val !== null && val !== undefined ? Math.max(0, Math.min(1, Number(val))) : null;
                const barW = num !== null ? Math.max(3, num * 218) : 0;

                return (
                  <g key={p.key}>
                    <title>{`${p.label}: ${num !== null ? num.toFixed(3) : 'N/A'} — ${p.desc}`}</title>
                    <text
                      x={144}
                      y={y + 13}
                      textAnchor="end"
                      fontSize="11"
                      fontWeight="500"
                      fill="#1E293B"
                    >
                      {p.label}
                    </text>
                    <rect x={152} y={y + 2} width={218} height={15} rx={3} fill="#F1F5F9" />
                    {num !== null && (
                      <rect
                        x={152}
                        y={y + 2}
                        width={barW}
                        height={15}
                        rx={3}
                        fill={p.color}
                        opacity={0.88}
                      />
                    )}
                    <text
                      x={378}
                      y={y + 13}
                      fontSize="10.5"
                      fontFamily="var(--font-mono)"
                      fontWeight="600"
                      fill={num !== null ? p.color : '#94A3B8'}
                    >
                      {num !== null ? num.toFixed(2) : 'N/A'}
                    </text>
                  </g>
                );
              })}
            </svg>

            <div className="mt-2">
              <div className="text-xs text-subtle" style={{ marginBottom: 5 }}>
                15-mer Sequence Window (±7 aa)
              </div>
              <SequenceMotif seq={site.surrounding_seq} residue={site.residue} />
            </div>
          </div>

          {/* Right: Key Ochoa Feature Cards */}
          <div>
            <div className="flex-between mb-2">
              <strong className="text-sm">Key Proteomic, Evolutionary &amp; Structural Features</strong>
              {site.domain_uniprot && <span className="tag">{site.domain_uniprot}</span>}
            </div>
            <div className="kv-grid">
              <div className="kv-card">
                <div className="kv-label">MS Spectral Counts</div>
                <div className="kv-val">{formatNumber(site.spectral_counts)}</div>
              </div>
              <div className="kv-card">
                <div className="kv-label">Biological Samples</div>
                <div className="kv-val">{formatNumber(site.biological_samples)}</div>
              </div>
              <div className="kv-card">
                <div className="kv-label">Conservation Age</div>
                <div className="kv-val">
                  {site.w0_mya !== null && site.w0_mya !== undefined
                    ? `${Math.round(site.w0_mya)} MYA`
                    : '—'}
                </div>
                {site.w0_ancestor_name && (
                  <div className="text-xs text-subtle">{site.w0_ancestor_name}</div>
                )}
              </div>
              <div className="kv-card">
                <div className="kv-label">Disorder / Structure</div>
                <div className="kv-val">
                  {site.is_disordered === 1
                    ? 'Disordered'
                    : site.is_disordered === 0
                    ? 'Ordered'
                    : '—'}
                </div>
                <div className="text-xs text-subtle">
                  {[site.accpro, site.sspro].filter(Boolean).join(' · ') || 'No SS/ACC'}
                </div>
              </div>
              <div className="kv-card">
                <div className="kv-label">SIFT Min / NetPhorest</div>
                <div className="kv-val">
                  {formatScore(site.sift_min, 2)} / {formatScore(site.netpho_max, 2)}
                </div>
              </div>
              <div className="kv-card">
                <div className="kv-label">Adjacent PTMs (±10 aa)</div>
                <div className="kv-val">{formatNumber(site.adj_ptms_w21)}</div>
              </div>
              <div className="kv-card">
                <div className="kv-label">PubMed Citations</div>
                <div className="kv-val">{formatNumber(site.pubmed_counts)}</div>
              </div>
              <div className="kv-card">
                <div className="kv-label">ELM Motif</div>
                <div className="kv-val" style={{ fontSize: '0.78rem', wordBreak: 'break-word' }}>
                  {(() => {
                    const raw = site.elm_motif;
                    if (!raw) return '—';
                    const str = String(raw).trim();
                    const parts = str.split(/[;,]+/).map((p) => p.trim()).filter(Boolean);
                    const allBool =
                      parts.length > 0 &&
                      parts.every((p) => p.toLowerCase() === 'true' || p.toLowerCase() === 'false');
                    if (allBool) {
                      const trueCount = parts.filter((p) => p.toLowerCase() === 'true').length;
                      return trueCount > 0 ? `ELM motif match (${trueCount})` : 'None';
                    }
                    return str;
                  })()}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
