import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import SearchBox from '../components/SearchBox';
import {
  api,
  CELLULAR_PROCESSES,
  formatNumber,
  formatScore,
  scoreColor,
  SHOWCASE_BIOLOGY,
} from '../api';

const DEFAULT_SPECIES = [
  { species_id: 9606, scientific_name: 'Homo sapiens', common_name: 'Human', is_active: 1 },
  { species_id: 10090, scientific_name: 'Mus musculus', common_name: 'Mouse', is_active: 0 },
  { species_id: 559292, scientific_name: 'Saccharomyces cerevisiae', common_name: 'Yeast', is_active: 0 },
  { species_id: 7227, scientific_name: 'Drosophila melanogaster', common_name: 'Fruit fly', is_active: 0 },
];

const DEFAULT_PTMS = [
  { ptm_type_id: 'phosphorylation', display_name: 'Phosphorylation', residues: 'S,T,Y', is_active: 1 },
  { ptm_type_id: 'acetylation', display_name: 'Acetylation', residues: 'K', is_active: 0 },
  { ptm_type_id: 'ubiquitination', display_name: 'Ubiquitination', residues: 'K', is_active: 0 },
  { ptm_type_id: 'methylation', display_name: 'Methylation', residues: 'K,R', is_active: 0 },
  { ptm_type_id: 'glycosylation', display_name: 'Glycosylation', residues: 'N,S,T', is_active: 0 },
];

const FALLBACK_SHOWCASE = [
  { uniprot: 'P04637', gene_name: 'TP53', protein_name: 'Cellular tumor antigen p53' },
  { uniprot: 'Q8TAQ2', gene_name: 'SMARCC2', protein_name: 'SWI/SNF complex subunit SMARCC2' },
  { uniprot: 'Q92945', gene_name: 'KHSRP', protein_name: 'Far upstream element-binding protein 2' },
  { uniprot: 'O15355', gene_name: 'PPM1G', protein_name: 'Protein phosphatase 1G' },
  { uniprot: 'Q8N5F7', gene_name: 'NKAP', protein_name: 'NF-kappa-B-activating protein' },
  { uniprot: 'Q9BZD4', gene_name: 'NUF2', protein_name: 'Kinetochore protein Nuf2' },
  { uniprot: 'Q9BVA1', gene_name: 'TUBB2B', protein_name: 'Tubulin beta-2B chain' },
  { uniprot: 'P35222', gene_name: 'CTNNB1', protein_name: 'Catenin beta-1' },
];

export default function HomePage() {
  const [stats, setStats] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    api
      .getStats()
      .then((data) => {
        if (!cancelled) setStats(data);
      })
      .catch(() => {
        // Keep clean fallback UI if backend is offline during static preview
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const speciesList = stats?.species?.length ? stats.species : DEFAULT_SPECIES;
  const ptmList = stats?.ptm_types?.length ? stats.ptm_types : DEFAULT_PTMS;
  const showcaseList = stats?.showcase_proteins?.length
    ? stats.showcase_proteins
    : stats?.showcase?.length
    ? stats.showcase
    : FALLBACK_SHOWCASE;

  const summary = stats?.totals || stats?.summary || stats || {};
  const processCountsBySlug = {};
  if (Array.isArray(stats?.cellular_processes)) {
    for (const cp of stats.cellular_processes) {
      if (cp?.process_slug) {
        processCountsBySlug[cp.process_slug] = cp.high_confidence_count ?? cp.total_scored ?? null;
      }
    }
  }

  const activeSpecies = speciesList.filter((sp) => sp.is_active);
  const plannedSpecies = speciesList.filter((sp) => !sp.is_active);
  const activePtms = ptmList.filter((ptm) => ptm.is_active);
  const plannedPtms = ptmList.filter((ptm) => !ptm.is_active);

  return (
    <div>
      {/* Editorial Scientific Hero */}
      <section className="home-hero" style={{ padding: '28px 0 24px' }}>
        <div className="container">
          <div className="home-hero-inner">
            <div className="home-kicker">Functional Post-Translational Modification Resource</div>
            <h1 className="home-title">
              Prioritizing functional phosphorylation across proteomics, structure, and cellular
              signaling.
            </h1>
            <p className="home-lead" style={{ marginTop: 10 }}>
              PTMfunc unifies mass-spectrometry functional scores, evolutionary conservation, and
              AlphaFold 3D structure context to prioritize human phosphorylation sites. Explore{' '}
              <strong>AlphaFold Kinome</strong> predictions (372 active S/T kinases), cellular
              process assignments, regulated PPIs, and disease variants in one workspace.
            </p>

            <div className="home-search-area" style={{ marginTop: 18 }}>
              <SearchBox variant="hero" />
              <div className="home-quick-examples">
                <span>Try:</span>
                {[
                  { label: 'TP53', to: '/protein/P04637' },
                  { label: 'TP53 S15', to: '/protein/P04637?site=15' },
                  { label: 'SMARCC2', to: '/protein/Q8TAQ2' },
                  { label: 'KHSRP', to: '/protein/Q92945' },
                  { label: 'CDK2 (Kinase)', to: '/protein/P24941?tab=kinases&mode=downstream' },
                  { label: 'ATM (Kinase)', to: '/protein/Q13315?tab=kinases&mode=downstream' },
                ].map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    className="quick-example-btn"
                    onClick={() => navigate(ex.to)}
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Compact 1-line Species & PTM Scope Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '6px 14px',
                marginTop: 16,
                paddingTop: 12,
                borderTop: '1px solid var(--border-hairline)',
                fontSize: '0.76rem',
                color: 'var(--ink-muted)',
              }}
            >
              <span className="flex-row" style={{ gap: 6 }}>
                <strong
                  style={{
                    fontSize: '0.68rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--ink-subtle)',
                  }}
                >
                  Species
                </strong>
                {activeSpecies.map((sp) => (
                  <span
                    key={sp.species_id}
                    className="scope-chip scope-chip--active"
                    style={{ padding: '2px 8px', fontSize: '0.74rem' }}
                    title="Active dataset"
                  >
                    <em>{sp.scientific_name}</em>
                  </span>
                ))}
                {plannedSpecies.length > 0 && (
                  <span
                    className="text-xs text-subtle"
                    title={`Planned roadmap species: ${plannedSpecies.map((s) => s.scientific_name).join(', ')}`}
                  >
                    Planned: {plannedSpecies.map((s) => s.common_name || s.scientific_name).join(', ')}
                  </span>
                )}
              </span>

              <span style={{ color: 'var(--border-strong)' }} aria-hidden="true">
                |
              </span>

              <span className="flex-row" style={{ gap: 6 }}>
                <strong
                  style={{
                    fontSize: '0.68rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--ink-subtle)',
                  }}
                >
                  PTM
                </strong>
                {activePtms.map((ptm) => (
                  <span
                    key={ptm.ptm_type_id}
                    className="scope-chip scope-chip--active"
                    style={{ padding: '2px 8px', fontSize: '0.74rem' }}
                    title="Active dataset"
                  >
                    {ptm.display_name} ({ptm.residues})
                  </span>
                ))}
                {plannedPtms.length > 0 && (
                  <span
                    className="text-xs text-subtle"
                    title={`Planned roadmap PTMs: ${plannedPtms.map((p) => `${p.display_name} (${p.residues})`).join(', ')}`}
                  >
                    Planned: {plannedPtms.map((p) => p.display_name).join(', ')}
                  </span>
                )}
              </span>
            </div>
          </div>

          {/* Key Resource Metrics Bar (Clickable Deep-Links into Global Site Explorer) */}
          <div className="metrics-bar" style={{ marginTop: 20 }}>
            <Link to="/explore" className="metric-cell metric-cell-link">
              <div className="metric-value">
                {summary.total_sites !== undefined ? formatNumber(summary.total_sites) : '—'}
              </div>
              <div className="metric-label">Human Phosphosites</div>
              <div className="metric-sub">
                {summary.total_proteins !== undefined
                  ? `${formatNumber(summary.total_proteins)} proteins · Ochoa · van Gerwen · Ogata`
                  : 'Ochoa 2020 · van Gerwen · Ogata'}
              </div>
            </Link>
            <Link to="/explore?min_score=0.5" className="metric-cell metric-cell-link">
              <div className="metric-value">
                {summary.high_score_sites !== undefined
                  ? formatNumber(summary.high_score_sites)
                  : summary.total_proteins !== undefined
                  ? formatNumber(summary.total_proteins)
                  : '—'}
              </div>
              <div className="metric-label">High-Scoring Sites (≥ 0.5)</div>
              <div className="metric-sub">Prioritized functional candidates</div>
            </Link>
            <Link to="/explore?hc_only=1" className="metric-cell metric-cell-link">
              <div className="metric-value">
                {summary.cell_func_predictions !== undefined
                  ? formatNumber(summary.cell_func_predictions)
                  : summary.hc_cell_func_sites !== undefined
                  ? formatNumber(summary.hc_cell_func_sites)
                  : '—'}
              </div>
              <div className="metric-label">Cellular Function Predictions</div>
              <div className="metric-sub">
                {summary.hc_cell_func_sites !== undefined ? (
                  <>
                    {formatNumber(summary.hc_cell_func_sites)}{' '}
                    <span title="High-Confidence (FPR < 5%)">HC</span> sites (van Gerwen 2026)
                  </>
                ) : (
                  'van Gerwen et al. (2026)'
                )}
              </div>
            </Link>
            <Link to="/explore?has_ppi=1" className="metric-cell metric-cell-link">
              <div className="metric-value">
                {summary.ppi_regulations !== undefined
                  ? formatNumber(summary.ppi_regulations)
                  : '—'}
              </div>
              <div className="metric-label">PPI Regulations</div>
              <div className="metric-sub">Ogata et al. (2026)</div>
            </Link>
            <Link to="/explore?has_kinase=1" className="metric-cell metric-cell-link">
              <div className="metric-value">
                {summary.kinase_substrate_links !== undefined
                  ? formatNumber(summary.kinase_substrate_links)
                  : '—'}
              </div>
              <div className="metric-label">Curated Kinase–Substrate Links</div>
              <div className="metric-sub">SIGNOR · UniProtKB · OmniPath Clean</div>
            </Link>
            <Link
              to="/explore?has_kinase=1&min_score=0.5"
              className="metric-cell metric-cell-link"
            >
              <div className="metric-value">372 Kinases</div>
              <div className="metric-label">AlphaFold Kinome &amp; AFDB v6</div>
              <div className="metric-sub">Live 3D S/T predictions (CC BY-NC 4.0)</div>
            </Link>
          </div>
        </div>
      </section>

      {/* Explore by Biological Process Quick-Entry Strip */}
      <section className="container section-block" style={{ marginTop: 28 }}>
        <div className="section-header" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="section-title" style={{ fontSize: '1.15rem' }}>
              Explore by Biological Process
            </h2>
            <div className="section-desc">
              Jump directly to high-confidence (FPR &lt; 5%) phosphosites predicted to regulate
              specific cellular processes (van Gerwen et al. 2026).
            </div>
          </div>
        </div>
        <div className="process-strip">
          {CELLULAR_PROCESSES.map((proc) => {
            const hcCount = processCountsBySlug[proc.slug];
            return (
              <Link
                key={proc.slug}
                to={`/explore?process=${encodeURIComponent(proc.slug)}&hc_only=1`}
                className="process-pill"
              >
                <span
                  className="process-pill-dot"
                  style={{ backgroundColor: proc.color }}
                  aria-hidden="true"
                />
                <span>{proc.label}</span>
                {hcCount !== null && hcCount !== undefined && (
                  <span className="process-pill-count" title="High-Confidence (FPR < 5%)">
                    {formatNumber(hcCount)} HC
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </section>

      {/* Featured Scientific Examples */}
      <section className="container section-block">
        <div className="section-header">
          <div>
            <h2 className="section-title">Featured Scientific Examples</h2>
            <div className="section-desc">
              Benchmark proteins from Ochoa et al. (2020), van Gerwen et al. (2026), and Ogata et
              al. (2026) illustrating functional prioritization, cellular process divergence, and
              interface-mediated PPI regulation.
            </div>
          </div>
          <Link to="/explore" className="btn">
            Open Global Site Explorer <ArrowRight size={14} />
          </Link>
        </div>

        <div className="showcase-grid">
          {showcaseList.map((p) => {
            const gene = p.gene_name || p.uniprot;
            const bio =
              p.highlight ||
              SHOWCASE_BIOLOGY[gene] ||
              'Explore functional scores, 3D AlphaFold mapping, cellular processes, and regulated interactions.';
            return (
              <Link
                key={p.uniprot}
                to={`/protein/${encodeURIComponent(p.uniprot)}`}
                className="showcase-card"
              >
                <div>
                  <div className="showcase-card-top">
                    <span className="showcase-gene">{gene}</span>
                    <span className="showcase-uniprot">{p.uniprot}</span>
                  </div>
                  <div className="showcase-protein-name">{p.protein_name}</div>
                  <p className="showcase-bio">{bio}</p>
                </div>

                <div className="showcase-stats">
                  <span className="mono">
                    {p.site_count !== undefined
                      ? `${p.site_count} ${p.site_count === 1 ? 'site' : 'sites'}`
                      : 'View profile'}
                  </span>
                  {p.max_functional_score !== null && p.max_functional_score !== undefined && (
                    <span
                      className="mono"
                      style={{
                        fontWeight: 600,
                        color: scoreColor(p.max_functional_score),
                      }}
                    >
                      max {formatScore(p.max_functional_score, 2)}
                    </span>
                  )}
                  {p.ppi_reg_count > 0 && (
                    <span className="tag tag-blue">
                      {p.ppi_reg_count} {p.ppi_reg_count === 1 ? 'PPI' : 'PPIs'}
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
