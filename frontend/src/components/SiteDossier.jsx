import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Pin,
  ExternalLink,
  Box,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import {
  api,
  CELLULAR_PROCESSES,
  formatNumber,
  formatSci,
  formatScore,
  getAfkTierMeta,
  kinaseGroupColor,
  scoreColor,
  scoreTierLabel,
} from '../api';

const PILLARS = [
  { key: 'pillar_ms', label: 'MS Proteomics', color: '#0F766E', desc: 'Spectral counts, biological samples, localization probability' },
  { key: 'pillar_evolution', label: 'Evolution', color: '#1D4ED8', desc: 'Ortholog conservation age (MYA), SIFT tolerance, EVmutation' },
  { key: 'pillar_structure', label: 'Structure', color: '#B45309', desc: 'Disorder, accessibility, 3D hotspot, interface & stability ddG' },
  { key: 'pillar_regulation', label: 'Regulation', color: '#B91C1C', desc: 'Kinase motifs (NetPhorest/PWM), adjacent PTMs, literature' },
];

const MODALITY_CHIPS = [
  { key: 'func', label: 'Func ≥0.5', tab: 'sites', color: '#D97706' },
  { key: 'cellFunc', label: 'Cell Func', tab: 'cellfunc', color: '#0F766E' },
  { key: 'ppi', label: 'PPI', tab: 'ppi', color: '#1D4ED8' },
  { key: 'reg', label: 'qPTM/Sig', tab: 'regulation', color: '#0E7490' },
  { key: 'kinase', label: 'Kinase', tab: 'kinases', color: '#6D28D9' },
  { key: 'variant', label: 'Variant', tab: 'variants', color: '#B91C1C' },
];

function SequenceMotif({ seq, residue }) {
  if (!seq) {
    return <span className="mono text-xs text-subtle">15-mer motif unavailable</span>;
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

export default function SiteDossier({
  protein,
  site,
  allSites = [],
  afkProteinLoading = false,
  onSelectSite,
  onSelectTab,
  onFocusPpiIn3D,
  isPinned = false,
  pinnedCount = 0,
  onTogglePin,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [siteReg, setSiteReg] = useState(null);
  const [siteRegLoading, setSiteRegLoading] = useState(false);

  // Position-ordered sites for Prev / Next stepping
  const orderedByPos = useMemo(
    () => [...(allSites || [])].sort((a, b) => Number(a.position) - Number(b.position)),
    [allSites]
  );

  const currentIdx = useMemo(() => {
    if (!site) return -1;
    return orderedByPos.findIndex((s) => s.site_id === site.site_id);
  }, [orderedByPos, site]);

  const prevSite = currentIdx > 0 ? orderedByPos[currentIdx - 1] : null;
  const nextSite =
    currentIdx >= 0 && currentIdx < orderedByPos.length - 1
      ? orderedByPos[currentIdx + 1]
      : null;

  // Lazy-fetch site-level qPTM regulation (cached in api.js)
  useEffect(() => {
    if (!protein?.uniprot || !site?.position || collapsed) {
      return;
    }
    let cancelled = false;
    setSiteRegLoading(true);
    setSiteReg(null);

    api
      .getSiteRegulation(protein.uniprot, site.position)
      .then((res) => {
        if (!cancelled) setSiteReg(res);
      })
      .catch(() => {
        if (!cancelled) setSiteReg(null);
      })
      .finally(() => {
        if (!cancelled) setSiteRegLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [protein?.uniprot, site?.position, collapsed]);

  const topRegEvents = useMemo(() => {
    const evs = siteReg?.events || [];
    if (!evs.length) return { up: [], down: [], total: 0 };
    const withLog = evs.filter(
      (e) => e.log2_ratio !== null && e.log2_ratio !== undefined && Number.isFinite(Number(e.log2_ratio))
    );
    const up = withLog
      .filter((e) => Number(e.log2_ratio) > 0)
      .sort((a, b) => Number(b.log2_ratio) - Number(a.log2_ratio))
      .slice(0, 3);
    const down = withLog
      .filter((e) => Number(e.log2_ratio) < 0)
      .sort((a, b) => Number(a.log2_ratio) - Number(b.log2_ratio))
      .slice(0, 3);
    return { up, down, total: evs.length };
  }, [siteReg]);

  const curatedKinaseSet = useMemo(() => {
    const set = new Set();
    for (const k of site?.curatedKinases || []) {
      if (k.enzyme_uniprot) set.add(String(k.enzyme_uniprot).toUpperCase());
      if (k.enzyme_gene) set.add(String(k.enzyme_gene).toUpperCase());
    }
    return set;
  }, [site?.curatedKinases]);

  if (!site) {
    return (
      <section className="panel site-dossier">
        <div className="state-box" style={{ padding: '18px 20px' }}>
          Select any phosphosite in the 1D track, 3D AlphaFold viewer, or table below to open its
          unified 6-modality Site Dossier.
        </div>
      </section>
    );
  }

  const gene = protein?.gene_name || site.uniprot;
  const siteLabel = `${site.residue}${site.position}`;
  const flags = site.evidenceFlags || {};
  const cfBySlug = Object.fromEntries((site.cellFuncs || []).map((c) => [c.process_slug, c]));
  const flankingVariants = (site.nearbyVariants || []).filter(
    (v) => Number(v.position) !== Number(site.position)
  );
  const exactVariants = site.exactVariants || [];
  const pubmedUrl = `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(
    `${gene} ${siteLabel}`
  )}`;

  const afk = site.afkPrediction;
  const afkTierMeta = afk ? getAfkTierMeta(afk.tier) : null;

  return (
    <section className="panel site-dossier" aria-label={`Site Dossier for ${gene} ${siteLabel}`}>
      {/* Persistent Dossier Header Bar */}
      <div className="site-dossier-header">
        <div className="site-dossier-identity">
          <span className="site-dossier-badge mono">
            {gene} {siteLabel}
          </span>
          <div className="site-dossier-steppers">
            <button
              type="button"
              className="btn btn-sm"
              disabled={!prevSite}
              onClick={() => prevSite && onSelectSite?.(prevSite)}
              title={prevSite ? `Previous site: ${prevSite.residue}${prevSite.position}` : 'First site'}
              aria-label="Previous phosphosite"
            >
              <ChevronLeft size={13} />
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!nextSite}
              onClick={() => nextSite && onSelectSite?.(nextSite)}
              title={nextSite ? `Next site: ${nextSite.residue}${nextSite.position}` : 'Last site'}
              aria-label="Next phosphosite"
            >
              <ChevronRight size={13} />
            </button>
          </div>

          <button
            type="button"
            className={`btn btn-sm ${isPinned ? 'btn-active' : ''}`}
            onClick={() => onTogglePin?.(site.site_id)}
            disabled={!isPinned && pinnedCount >= 4}
            title={
              isPinned
                ? 'Unpin site from mutant comparison'
                : pinnedCount >= 4
                ? 'Maximum 4 sites can be pinned at once'
                : 'Pin site for side-by-side mutant comparison'
            }
          >
            <Pin size={12} />
            {isPinned ? 'Pinned' : 'Pin to Compare'}
            {pinnedCount > 0 && <span className="mono text-xs">({pinnedCount}/4)</span>}
          </button>

          {Boolean(site.is_known_psp) && (
            <span className="tag tag-teal" title="Known regulatory phosphosite in PhosphoSitePlus">
              PSP Known
            </span>
          )}
          {Boolean(site.is_hotspot) && (
            <span className="tag tag-amber" title="3D structural phosphorylation hotspot">
              Hotspot
            </span>
          )}
          {Boolean(site.hasDirectInterface || site.is_interface) && (
            <span className="tag tag-blue" title="Located at a protein-protein interaction interface">
              Interface
            </span>
          )}
        </div>

        {/* 6-Modality Status Chips — shown ONLY when collapsed as a compact summary strip */}
        {collapsed && (
          <div className="site-dossier-chips">
            {MODALITY_CHIPS.map((m) => {
              const active = Boolean(flags[m.key]);
              return (
                <button
                  key={m.key}
                  type="button"
                  className={`dossier-mod-chip ${active ? 'dossier-mod-chip--on' : ''}`}
                  onClick={() => onSelectTab?.(m.tab)}
                  title={`Jump to ${m.label} tab (${active ? 'evidence present' : 'no high-confidence evidence'})`}
                >
                  <span
                    className="dossier-mod-dot"
                    style={{ background: active ? m.color : '#CBD5E1' }}
                  />
                  {m.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="site-dossier-actions">
          <a
            href={pubmedUrl}
            target="_blank"
            rel="noreferrer"
            className="btn btn-sm"
            title={`Search PubMed for ${gene} ${siteLabel}`}
          >
            PubMed <ExternalLink size={11} />
          </a>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand Site Dossier' : 'Collapse Site Dossier'}
          >
            {collapsed ? (
              <>
                Expand <ChevronDown size={13} />
              </>
            ) : (
              <>
                Collapse <ChevronUp size={13} />
              </>
            )}
          </button>
        </div>
      </div>

      {/* 2-Column Unified Synthesis Body */}
      {!collapsed && (
        <div className="site-dossier-body">
          {/* LEFT COLUMN: Ochoa Score + Unified 2x2 4-Pillar Evidence Grid + 15-mer Motif */}
          <div className="site-dossier-left">
            <div className="flex-between" style={{ marginBottom: 10 }}>
              <div>
                <div
                  className="text-xs text-subtle"
                  style={{ textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 600 }}
                >
                  Ochoa Functional Score
                </div>
                <div className="flex-row" style={{ gap: 8, marginTop: 2 }}>
                  <span
                    className="mono"
                    style={{
                      fontSize: '1.45rem',
                      fontWeight: 700,
                      color: scoreColor(site.functional_score),
                      lineHeight: 1.1,
                    }}
                  >
                    {formatScore(site.functional_score, 3)}
                  </span>
                  <span className="tag">{scoreTierLabel(site.functional_score)}</span>
                  <span className="mono text-xs text-muted">
                    {site.evidenceCount ?? 0}/6 modalities
                  </span>
                </div>
              </div>
              {site.domain_uniprot && (
                <span className="tag" title="UniProt annotated domain">
                  {site.domain_uniprot}
                </span>
              )}
            </div>

            {/* Unified 2x2 4-Pillar Breakdown with Decoded Plain-English Evidence */}
            <div
              className="dossier-pillars-2x2"
              aria-label="4-Pillar Functional Score and Evidence Breakdown"
            >
              {PILLARS.map((p) => {
                const val = site[p.key];
                const num =
                  val !== null && val !== undefined ? Math.max(0, Math.min(1, Number(val))) : null;

                let evidenceNode = null;
                if (p.key === 'pillar_ms') {
                  evidenceNode = (
                    <span>
                      {formatNumber(site.spectral_counts)} spectra ·{' '}
                      {formatNumber(site.biological_samples)} samples
                    </span>
                  );
                } else if (p.key === 'pillar_evolution') {
                  const hasAge = site.w0_mya !== null && site.w0_mya !== undefined;
                  const hasSift = site.sift_min !== null && site.sift_min !== undefined;
                  const isIntolerant = hasSift && Number(site.sift_min) < 0.05;
                  evidenceNode = (
                    <span title="Ortholog conservation age (MYA) and SIFT min substitution tolerance (< 0.05 indicates likely deleterious mutations)">
                      {hasAge ? `${Math.round(site.w0_mya)} MYA` : '—'}
                      {site.w0_ancestor_name ? ` (${site.w0_ancestor_name})` : ''}
                      {' · '}
                      SIFT {formatScore(site.sift_min, 2)}
                      {isIntolerant && (
                        <span style={{ color: '#B91C1C', fontWeight: 600 }}> (Intol.)</span>
                      )}
                    </span>
                  );
                } else if (p.key === 'pillar_structure') {
                  const structParts = [site.disorderLabel, site.exposureLabel, site.ssLabel].filter(
                    Boolean
                  );
                  evidenceNode = (
                    <>
                      <span>{structParts.join(' · ') || '—'}</span>
                      {site.domain_uniprot && (
                        <span className="dossier-pillar-subline">{site.domain_uniprot}</span>
                      )}
                    </>
                  );
                } else if (p.key === 'pillar_regulation') {
                  const regParts = [];
                  if (site.is_known_psp) regParts.push('PSP Known');
                  if (site.is_hotspot) regParts.push('Hotspot');
                  const kinCount = site.curatedKinases?.length || 0;
                  if (kinCount > 0) {
                    regParts.push(`${kinCount} curated kinase${kinCount > 1 ? 's' : ''}`);
                  }
                  if (
                    site.adj_ptms_w21 !== null &&
                    site.adj_ptms_w21 !== undefined &&
                    Number(site.adj_ptms_w21) > 0
                  ) {
                    regParts.push(`${formatNumber(site.adj_ptms_w21)} adj. PTMs`);
                  }
                  evidenceNode = <span>{regParts.join(' · ') || 'No curated flags'}</span>;
                }

                return (
                  <div
                    key={p.key}
                    className="dossier-pillar-tile"
                    title={`${p.label}: ${num !== null ? num.toFixed(3) : 'N/A'} — ${p.desc}`}
                  >
                    <div className="dossier-pillar-tile-top">
                      <span className="dossier-pillar-lbl">{p.label}</span>
                      <span
                        className="mono dossier-pillar-val"
                        style={{ color: num !== null ? p.color : '#94A3B8' }}
                      >
                        {num !== null ? num.toFixed(2) : '—'}
                      </span>
                    </div>
                    <div className="dossier-pillar-evidence">{evidenceNode}</div>
                  </div>
                );
              })}
            </div>

            {/* 15-mer Sequence Motif */}
            <div>
              <div className="text-xs text-subtle" style={{ marginBottom: 4 }}>
                15-mer Sequence Window (±7 aa)
              </div>
              <SequenceMotif seq={site.surrounding_seq} residue={site.residue} />
            </div>
          </div>

          {/* RIGHT COLUMN: 5 Crisp Cross-Modal Cards for THIS EXACT SITE */}
          <div className="site-dossier-cards">
            {/* Card 1: Cellular Functions */}
            <div className="dossier-card">
              <div className="dossier-card-head">
                <span className="dossier-card-title">Cellular Functions</span>
                <button
                  type="button"
                  className="dossier-card-link"
                  onClick={() => onSelectTab?.('cellfunc')}
                >
                  Full view <ArrowRight size={11} />
                </button>
              </div>
              {site.cellFuncs && site.cellFuncs.length > 0 ? (
                <div className="dossier-cf-bars">
                  {CELLULAR_PROCESSES.map((proc) => {
                    const cf = cfBySlug[proc.slug];
                    const score =
                      cf?.prediction_score !== null && cf?.prediction_score !== undefined
                        ? Math.max(0, Math.min(1, Number(cf.prediction_score)))
                        : 0;
                    const isHc = Boolean(cf?.is_high_confidence);
                    const isPsp = Boolean(cf?.is_psp_known);
                    return (
                      <div key={proc.slug} className="dossier-cf-row">
                        <span className="dossier-cf-lbl" title={proc.label}>
                          {proc.short}
                        </span>
                        <div className="dossier-cf-track">
                          <div
                            className="dossier-cf-fill"
                            style={{
                              width: `${Math.round(score * 100)}%`,
                              background: proc.color,
                              opacity: isHc ? 1 : 0.45,
                            }}
                          />
                        </div>
                        <span className="mono text-xs" style={{ minWidth: 34, textAlign: 'right' }}>
                          {cf ? score.toFixed(2) : '—'}
                        </span>
                        {isHc && (
                          <span
                            className="dossier-mini-badge dossier-mini-badge--teal"
                            title="High-Confidence cellular function prediction (FPR < 5%, van Gerwen et al. 2026)"
                          >
                            HC
                          </span>
                        )}
                        {isPsp && (
                          <span
                            className="dossier-mini-badge dossier-mini-badge--blue"
                            title="Known regulatory annotation in PhosphoSitePlus"
                          >
                            PSP
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-subtle">
                  No van Gerwen 2026 cellular process predictions for {siteLabel}.
                </div>
              )}
            </div>

            {/* Card 2: PPI Control */}
            <div className="dossier-card">
              <div className="dossier-card-head">
                <span className="dossier-card-title">
                  PPI Control ({site.ppis?.length || 0})
                </span>
                <button
                  type="button"
                  className="dossier-card-link"
                  onClick={() => onSelectTab?.('ppi')}
                >
                  Full view <ArrowRight size={11} />
                </button>
              </div>
              {site.ppis && site.ppis.length > 0 ? (
                <div className="dossier-ppi-list">
                  {site.ppis.slice(0, 5).map((p, idx) => {
                    const isStab = Number(p.beta) >= 0;
                    return (
                      <div key={p.id || `${p.gene_y}-${idx}`} className="dossier-ppi-chip">
                        <span
                          className="mono"
                          style={{
                            fontWeight: 700,
                            color: isStab ? 'var(--bio-stabilizing)' : 'var(--bio-destabilizing)',
                          }}
                          title={isStab ? 'Stabilizing (β > 0)' : 'Destabilizing (β < 0)'}
                        >
                          {isStab ? '↑' : '↓'}
                        </span>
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
                        <span
                          className="mono text-xs text-muted"
                          title="Regression effect size (β): positive = stabilizing, negative = destabilizing (Ogata et al. 2026)"
                        >
                          β={Number(p.beta) > 0 ? '+' : ''}
                          {Number(p.beta).toFixed(2)}
                        </span>
                        <span className="mono text-xs text-subtle">
                          FDR {formatSci(p.fdr)}
                        </span>
                        <button
                          type="button"
                          className="dossier-3d-btn"
                          onClick={() => onFocusPpiIn3D?.(p)}
                          title={`Highlight ${p.gene_y || p.uniprot_y} interface in 3D viewer`}
                        >
                          <Box size={10} /> 3D
                        </button>
                      </div>
                    );
                  })}
                  {site.ppis.length > 5 && (
                    <span className="text-xs text-subtle">
                      +{site.ppis.length - 5} more partners
                    </span>
                  )}
                </div>
              ) : (
                <div className="text-xs text-subtle">
                  No Ogata 2026 PPI regulations for {siteLabel}.
                </div>
              )}
            </div>

            {/* Card 3: Upstream Kinases */}
            <div className="dossier-card">
              <div className="dossier-card-head">
                <span className="dossier-card-title">Upstream Kinases</span>
                <button
                  type="button"
                  className="dossier-card-link"
                  onClick={() => onSelectTab?.('kinases', { mode: 'upstream' })}
                >
                  Full view <ArrowRight size={11} />
                </button>
              </div>
              {/* AlphaFold Kinome exact-site block (zero silent fallback!) */}
              {site.residue === 'Y' ? (
                <div className="text-xs text-muted" style={{ marginBottom: 6 }}>
                  Phosphotyrosine (pY) — AF-Kinome covers S/T sites only.
                </div>
              ) : afkProteinLoading ? (
                <div className="text-xs text-subtle" style={{ marginBottom: 6 }}>
                  Loading AF-Kinome predictions…
                </div>
              ) : afk ? (
                <div style={{ marginBottom: 6 }}>
                  <div className="flex-row flex-wrap" style={{ gap: 6, marginBottom: 5 }}>
                    <span
                      className="dossier-mini-badge"
                      style={{
                        background: afkTierMeta.bg,
                        border: `1px solid ${afkTierMeta.border}`,
                        color: afkTierMeta.color,
                      }}
                      title="Expected True Discoveries in Top 10 (AlphaFold Kinome site-level confidence)"
                    >
                      AF-Kinome · ETD@10 {afk.etd10.toFixed(2)} · {afkTierMeta.label}
                    </span>
                  </div>
                  <div className="dossier-kin-list">
                    {afk.kinases.slice(0, 5).map((k, idx) => {
                      const accUp = String(k.kinase_accession || '').toUpperCase();
                      const nameUp = String(k.kinase_name || '').toUpperCase();
                      const isCurated =
                        curatedKinaseSet.has(accUp) || (nameUp && curatedKinaseSet.has(nameUp));
                      return (
                        <div key={`${k.kinase_accession}-${idx}`} className="dossier-kin-row">
                          <span
                            className="legend-dot"
                            style={{
                              width: 7,
                              height: 7,
                              background: kinaseGroupColor(k.kinase_group),
                              borderRadius: 2,
                            }}
                          />
                          <Link
                            to={`/protein/${encodeURIComponent(
                              k.kinase_accession
                            )}?tab=kinases&mode=downstream`}
                            style={{ fontWeight: 600, fontSize: '0.76rem' }}
                          >
                            {k.kinase_name || k.kinase_accession}
                          </Link>
                          <span
                            className="mono text-xs text-muted"
                            title="Calibrated AlphaFold Kinome kinase–substrate catalytic probability P(k,s)"
                          >
                            {Number(k.score || 0).toFixed(2)}
                          </span>
                          {isCurated && (
                            <span className="dossier-mini-badge dossier-mini-badge--teal">
                              <CheckCircle2 size={9} /> Curated Match
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-subtle" style={{ marginBottom: 6 }}>
                  No AF-Kinome prediction for {siteLabel}.
                </div>
              )}

              {/* Curated Kinases for this exact site */}
              {site.curatedKinases && site.curatedKinases.length > 0 ? (
                <div className="flex-row flex-wrap" style={{ gap: 4, marginTop: 4 }}>
                  <span className="text-xs text-subtle">Curated:</span>
                  {site.curatedKinases.slice(0, 6).map((k, idx) => (
                    <Link
                      key={k.id || `${k.enzyme_uniprot}-${idx}`}
                      to={
                        k.enzyme_uniprot
                          ? `/protein/${encodeURIComponent(k.enzyme_uniprot)}?tab=kinases&mode=downstream`
                          : '#'
                      }
                      className="tag tag-teal"
                      style={{ textDecoration: 'none' }}
                    >
                      {k.enzyme_gene || k.enzyme_uniprot}
                    </Link>
                  ))}
                  {site.curatedKinases.length > 6 && (
                    <span className="text-xs text-subtle">
                      +{site.curatedKinases.length - 6}
                    </span>
                  )}
                </div>
              ) : (
                <div className="text-xs text-subtle">0 curated kinases for {siteLabel}.</div>
              )}
            </div>

            {/* Card 4: Condition Regulation (qPTM + exact-site PTMsigDB) */}
            <div className="dossier-card">
              <div className="dossier-card-head">
                <span className="dossier-card-title">
                  Condition Regulation
                  {topRegEvents.total > 0 && (
                    <span className="mono text-xs text-muted" style={{ marginLeft: 5 }}>
                      ({topRegEvents.total} qPTM)
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className="dossier-card-link"
                  onClick={() => onSelectTab?.('regulation')}
                >
                  Full view <ArrowRight size={11} />
                </button>
              </div>
              {siteRegLoading ? (
                <div className="text-xs text-subtle">Querying qPTM 3.0 for {siteLabel}…</div>
              ) : topRegEvents.up.length > 0 || topRegEvents.down.length > 0 ? (
                <div className="dossier-reg-list">
                  {[...topRegEvents.up.slice(0, 2), ...topRegEvents.down.slice(0, 2)].map(
                    (ev, idx) => {
                      const isUp = Number(ev.log2_ratio) >= 0;
                      const hasProt =
                        ev.proteome_log2_ratio !== null &&
                        ev.proteome_log2_ratio !== undefined &&
                        Number.isFinite(Number(ev.proteome_log2_ratio));
                      return (
                        <div key={`${ev.pmid}-${idx}`} className="dossier-reg-row">
                          <span
                            className="mono text-xs"
                            style={{
                              fontWeight: 700,
                              color: isUp
                                ? 'var(--bio-stabilizing)'
                                : 'var(--bio-destabilizing)',
                              minWidth: 44,
                            }}
                          >
                            {isUp ? '+' : ''}
                            {Number(ev.log2_ratio).toFixed(2)}
                          </span>
                          <span
                            className="text-xs"
                            style={{
                              flex: 1,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={ev.detail_condition || ev.condition}
                          >
                            {ev.condition || ev.detail_condition || 'Perturbation'}
                          </span>
                          {hasProt && (
                            <span
                              className="mono text-xs text-subtle"
                              title="Total protein abundance log2 fold-change in same experiment"
                            >
                              prot {Number(ev.proteome_log2_ratio) >= 0 ? '+' : ''}
                              {Number(ev.proteome_log2_ratio).toFixed(2)}
                            </span>
                          )}
                        </div>
                      );
                    }
                  )}
                </div>
              ) : (
                <div className="text-xs text-subtle">
                  0 qPTM 3.0 quantitative events for {siteLabel}.
                </div>
              )}

              {/* Exact-site PTMsigDB tags (never silently fall back to protein!) */}
              <div className="flex-row flex-wrap" style={{ gap: 4, marginTop: 6 }}>
                {site.siteSignatures && site.siteSignatures.length > 0 ? (
                  <>
                    {site.siteSignatures.slice(0, 4).map((sig, idx) => (
                      <span
                        key={sig.id || `${sig.signature_name}-${idx}`}
                        className={`tag ${sig.direction === 'up' ? 'tag-teal' : 'tag-red'}`}
                        style={{ fontSize: '0.67rem' }}
                      >
                        {sig.direction === 'up' ? '↑' : '↓'} {sig.signature_name}
                      </span>
                    ))}
                    {site.siteSignatures.length > 4 && (
                      <span className="text-xs text-subtle">
                        +{site.siteSignatures.length - 4} more
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-xs text-subtle">
                    PTMsigDB: 0 signatures for {siteLabel}
                  </span>
                )}
              </div>
            </div>

            {/* Card 5: Disease Variants (±7 aa) — Exact Pos +0 vs Flanking */}
            <div className="dossier-card">
              <div className="dossier-card-head">
                <span className="dossier-card-title">
                  Disease Variants (±7 aa)
                </span>
                <button
                  type="button"
                  className="dossier-card-link"
                  onClick={() => onSelectTab?.('variants')}
                >
                  Full view <ArrowRight size={11} />
                </button>
              </div>
              {exactVariants.length === 0 && flankingVariants.length === 0 ? (
                <div className="text-xs text-subtle">
                  No humsavar disease variants within ±7 aa of {siteLabel}.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div>
                    <span className="text-xs" style={{ fontWeight: 600, color: '#991B1B' }}>
                      Exact Phospho-Acceptor (pos +0):{' '}
                    </span>
                    {exactVariants.length > 0 ? (
                      <span className="flex-row flex-wrap" style={{ gap: 4, display: 'inline-flex' }}>
                        {exactVariants.slice(0, 3).map((v, i) => {
                          const sigCode = v.clinical_significance || 'US';
                          const sigHint =
                            String(sigCode).toUpperCase() === 'LP/P'
                              ? 'Likely Pathogenic / Pathogenic (UniProt humsavar)'
                              : sigCode;
                          return (
                            <span
                              key={v.id || i}
                              className="tag tag-red mono"
                              title={v.disease_name ? `${v.disease_name} · ${sigHint}` : sigHint}
                            >
                              {v.aa_change || `${v.ref_aa || ''}${v.position}${v.alt_aa || ''}`} (
                              {sigCode})
                            </span>
                          );
                        })}
                      </span>
                    ) : (
                      <span className="text-xs text-subtle">None</span>
                    )}
                  </div>

                  <div>
                    <span className="text-xs" style={{ fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      Flanking Motif (±7 aa):{' '}
                    </span>
                    {flankingVariants.length > 0 ? (
                      <span className="flex-row flex-wrap" style={{ gap: 4, display: 'inline-flex' }}>
                        {flankingVariants.slice(0, 4).map((v, i) => {
                          const dist =
                            v.rel_distance !== null && v.rel_distance !== undefined
                              ? Number(v.rel_distance)
                              : Number(v.position) - Number(site.position);
                          const isPath =
                            String(v.clinical_significance || '').toUpperCase() === 'LP/P';
                          const sigHint = isPath
                            ? 'Likely Pathogenic / Pathogenic (UniProt humsavar)'
                            : v.clinical_significance || 'US';
                          return (
                            <span
                              key={v.id || i}
                              className={`tag mono ${isPath ? 'tag-amber' : 'tag-muted'}`}
                              title={v.disease_name ? `${v.disease_name} · ${sigHint}` : sigHint}
                            >
                              {v.aa_change || `${v.ref_aa || ''}${v.position}${v.alt_aa || ''}`} (
                              {dist > 0 ? `+${dist}` : dist})
                            </span>
                          );
                        })}
                        {flankingVariants.length > 4 && (
                          <span className="text-xs text-subtle">
                            +{flankingVariants.length - 4} more
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-xs text-subtle">None</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
