import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Download, Pin, X, ChevronDown, ChevronUp } from 'lucide-react';
import {
  formatNumber,
  formatScore,
  getAfkTierMeta,
  PROCESS_MAP,
} from '../api';
import { ScoreBar } from './ScoreBadge';

const PRESETS = [
  { id: 'all', label: 'All Sites' },
  { id: 'score_05', label: 'Score ≥ 0.5' },
  { id: 'score_07', label: 'Score ≥ 0.7' },
  { id: 'novel_high', label: 'Uncharacterized ≥ 0.5' },
  { id: 'ppi', label: 'PPI Switches' },
  { id: 'exact_variant', label: 'Exact Variant Hits' },
  { id: 'ordered_exposed', label: 'Ordered / Exposed' },
];

const BARCODE_MODALITIES = [
  { key: 'func', label: 'Functional Score ≥ 0.5', color: '#D97706' },
  { key: 'cellFunc', label: 'HC Cellular Function', color: '#0F766E' },
  { key: 'ppi', label: 'PPI Regulation', color: '#1D4ED8' },
  { key: 'reg', label: 'qPTM / PTMsigDB Regulation', color: '#0E7490' },
  { key: 'kinase', label: 'Curated / AF-Kinome Kinase', color: '#6D28D9' },
  { key: 'variant', label: 'Pathogenic / Exact Variant', color: '#B91C1C' },
];

function buildModalityTooltip(flags = {}, count = 0) {
  const activeLabels = BARCODE_MODALITIES.filter((m) => flags[m.key]).map((m) => m.label);
  return activeLabels.length > 0
    ? `${count}/6 modalities: ${activeLabels.join(', ')}`
    : '0/6 high-confidence modalities';
}

function EvidenceCountPill({ flags = {}, count = 0 }) {
  const title = buildModalityTooltip(flags, count);
  const tierClass =
    count >= 4
      ? 'evidence-count-pill--high'
      : count >= 2
      ? 'evidence-count-pill--mid'
      : 'evidence-count-pill--low';
  return (
    <span className={`evidence-count-pill mono ${tierClass}`} title={title}>
      {count}/6
    </span>
  );
}

function EvidenceBarcode({ flags = {}, count = 0 }) {
  const title = buildModalityTooltip(flags, count);
  return (
    <span className="evidence-barcode" title={title}>
      <span className="evidence-barcode-dots">
        {BARCODE_MODALITIES.map((m) => (
          <span
            key={m.key}
            className="evidence-barcode-dot"
            style={{
              background: flags[m.key] ? m.color : '#E2E8F0',
            }}
          />
        ))}
      </span>
      <span className="mono text-xs" style={{ fontWeight: 600, color: count >= 3 ? '#0F766E' : 'var(--ink-muted)' }}>
        {count}/6
      </span>
    </span>
  );
}

function csvCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export default function SiteMatrixTable({
  protein,
  enrichedSites = [],
  selectedSite,
  onSelectSite,
  // Hoisted filter / preset / sort / pin state from ProteinPage
  siteFilter,
  setSiteFilter,
  preset,
  setPreset,
  siteSort,
  setSiteSort,
  pinnedSiteIds = [],
  onTogglePin,
  onClearPins,
}) {
  const [compareExpanded, setCompareExpanded] = useState(true);

  const pinnedSet = useMemo(() => new Set(pinnedSiteIds), [pinnedSiteIds]);

  const pinnedSites = useMemo(() => {
    const byId = new Map(enrichedSites.map((s) => [s.site_id, s]));
    return pinnedSiteIds.map((id) => byId.get(id)).filter(Boolean);
  }, [enrichedSites, pinnedSiteIds]);

  const filteredSortedSites = useMemo(() => {
    const q = (siteFilter || '').trim().toLowerCase();
    const list = enrichedSites.filter((s) => {
      // Preset filter
      if (preset === 'score_05' && (s.functional_score ?? -1) < 0.5) return false;
      if (preset === 'score_07' && (s.functional_score ?? -1) < 0.7) return false;
      if (
        preset === 'novel_high' &&
        !((s.functional_score ?? -1) >= 0.5 && !s.is_known_psp)
      ) {
        return false;
      }
      if (preset === 'ppi' && !s.evidenceFlags?.ppi) return false;
      if (preset === 'exact_variant' && (s.exactVariants?.length || 0) === 0) return false;
      if (
        preset === 'ordered_exposed' &&
        !(s.disorderLabel === 'Ordered' && s.exposureLabel === 'Exposed')
      ) {
        return false;
      }

      // Text search filter
      if (!q) return true;
      const lbl = `${s.residue}${s.position}`.toLowerCase();
      if (lbl.includes(q) || String(s.position).includes(q)) return true;
      if ((s.hc_cell_funcs || '').toLowerCase().includes(q)) return true;
      if ((s.domain_uniprot || '').toLowerCase().includes(q)) return true;
      if (
        (s.ppis || []).some((p) =>
          String(p.gene_y || p.uniprot_y || '').toLowerCase().includes(q)
        )
      ) {
        return true;
      }
      if (
        (s.curatedKinases || []).some((k) =>
          String(k.enzyme_gene || k.enzyme_uniprot || '').toLowerCase().includes(q)
        )
      ) {
        return true;
      }
      if (
        s.afkPrediction?.topKinase &&
        String(s.afkPrediction.topKinase.kinase_name || '').toLowerCase().includes(q)
      ) {
        return true;
      }
      return false;
    });

    const sortKey = siteSort?.key || 'functional_score';
    const sortDir = siteSort?.dir === 'asc' ? 1 : -1;

    list.sort((a, b) => {
      const getVal = (item) => {
        if (sortKey === 'evidenceCount') return item.evidenceCount ?? -1;
        if (sortKey === 'ppi_reg_count') return item.ppis?.length ?? item.ppi_reg_count ?? 0;
        if (sortKey === 'qptmEventsCount')
          return (item.qptmEventsCount || 0) + (item.siteSignatures?.length || 0);
        if (sortKey === 'afkEtd10') return item.afkPrediction?.etd10 ?? -1;
        if (sortKey === 'variantCount')
          return (item.exactVariants?.length || 0) * 100 + (item.pathogenicVariants?.length || 0);
        return item[sortKey] ?? -Infinity;
      };
      const av = Number(getVal(a));
      const bv = Number(getVal(b));
      if (av !== bv) return (av - bv) * sortDir;
      return (Number(b.functional_score ?? -1) - Number(a.functional_score ?? -1));
    });

    return list;
  }, [enrichedSites, siteFilter, preset, siteSort]);

  const toggleSort = (key) => {
    setSiteSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: key === 'position' ? 'asc' : 'desc' }
    );
  };

  const handleExportCsv = () => {
    const headers = [
      'uniprot',
      'gene_name',
      'site',
      'position',
      'residue',
      'evidence_count',
      'functional_score',
      'is_known_psp',
      'disorder',
      'exposure',
      'secondary_structure',
      'domain',
      'w0_mya',
      'hc_cell_funcs',
      'ppi_count',
      'top_ppi_partner',
      'ppi_direction',
      'qptm_events',
      'ptmsigdb_count',
      'curated_kinases',
      'afk_top_kinase',
      'afk_etd10',
      'exact_variants',
      'pathogenic_variants_7aa',
    ];
    const lines = [headers.join(',')];
    for (const s of filteredSortedSites) {
      const row = [
        protein?.uniprot || s.uniprot,
        protein?.gene_name || '',
        `${s.residue}${s.position}`,
        s.position,
        s.residue,
        s.evidenceCount ?? 0,
        s.functional_score ?? '',
        s.is_known_psp ? 1 : 0,
        s.disorderLabel || '',
        s.exposureLabel || '',
        s.ssLabel || '',
        s.domain_uniprot || '',
        s.w0_mya ?? '',
        (s.hcCellFuncSlugs || []).join(';'),
        s.ppis?.length || 0,
        s.topPpiPartner?.gene_y || '',
        s.ppiDirection || '',
        s.qptmEventsCount || 0,
        s.siteSignatures?.length || 0,
        (s.curatedKinases || []).map((k) => k.enzyme_gene || k.enzyme_uniprot).join(';'),
        s.afkPrediction?.topKinase?.kinase_name || '',
        s.afkPrediction ? s.afkPrediction.etd10.toFixed(2) : '',
        s.exactVariants?.length || 0,
        s.pathogenicVariants?.length || 0,
      ];
      lines.push(row.map(csvCell).join(','));
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${protein?.gene_name || protein?.uniprot || 'ptmfunc'}_sites_matrix.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Side-by-Side Candidate Mutant Comparison Panel (when 2-4 sites are pinned) */}
      {pinnedSites.length === 1 && (
        <div className="pin-compare-hint">
          <div className="flex-row" style={{ gap: 8 }}>
            <Pin size={13} color="var(--accent-primary)" />
            <span>
              <strong>
                {pinnedSites[0].residue}
                {pinnedSites[0].position}
              </strong>{' '}
              pinned — pin 1–3 more sites in the table below to compare candidate mutants side-by-side.
            </span>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClearPins}>
            Clear
          </button>
        </div>
      )}

      {pinnedSites.length >= 2 && (
        <div className="panel pin-compare-panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Pin size={14} color="var(--accent-primary)" />
                Candidate Mutant Comparison ({pinnedSites.length} Pinned Sites)
              </div>
              <div className="panel-subtitle">
                Side-by-side cross-modal synthesis to prioritize S→A / S→D mutagenesis targets
              </div>
            </div>
            <div className="flex-row" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setCompareExpanded((v) => !v)}
              >
                {compareExpanded ? (
                  <>
                    Hide <ChevronUp size={12} />
                  </>
                ) : (
                  <>
                    Expand <ChevronDown size={12} />
                  </>
                )}
              </button>
              <button type="button" className="btn btn-sm" onClick={onClearPins}>
                Clear All
              </button>
            </div>
          </div>

          {compareExpanded && (
            <div className="data-table-wrap">
              <table className="data-table pin-compare-table">
                <thead>
                  <tr>
                    <th style={{ width: 150 }}>Modality / Feature</th>
                    {pinnedSites.map((ps) => (
                      <th key={ps.site_id}>
                        <div className="flex-between" style={{ gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm mono"
                            style={{ padding: 0, fontWeight: 700, color: 'var(--accent-primary)' }}
                            onClick={() => onSelectSite?.(ps)}
                          >
                            {ps.residue}
                            {ps.position}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: 2 }}
                            onClick={() => onTogglePin?.(ps.site_id)}
                            title="Unpin"
                            aria-label={`Unpin ${ps.residue}${ps.position}`}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="text-xs text-muted" style={{ fontWeight: 600 }}>
                      Evidence Breadth
                    </td>
                    {pinnedSites.map((ps) => (
                      <td key={ps.site_id}>
                        <EvidenceBarcode flags={ps.evidenceFlags} count={ps.evidenceCount} />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="text-xs text-muted" style={{ fontWeight: 600 }}>
                      Functional Score
                    </td>
                    {pinnedSites.map((ps) => (
                      <td key={ps.site_id}>
                        <ScoreBar score={ps.functional_score} />
                        {Boolean(ps.is_known_psp) && (
                          <span className="tag tag-teal" style={{ marginLeft: 6 }}>
                            PSP
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="text-xs text-muted" style={{ fontWeight: 600 }}>
                      Structure &amp; Conservation
                    </td>
                    {pinnedSites.map((ps) => (
                      <td key={ps.site_id} className="text-xs">
                        <div>
                          {[ps.disorderLabel, ps.exposureLabel, ps.ssLabel]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </div>
                        <div className="mono text-subtle">
                          {ps.w0_mya !== null && ps.w0_mya !== undefined
                            ? `${Math.round(ps.w0_mya)} MYA`
                            : '—'}
                          {ps.domain_uniprot ? ` · ${ps.domain_uniprot}` : ''}
                        </div>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="text-xs text-muted" style={{ fontWeight: 600 }}>
                      15-mer Motif
                    </td>
                    {pinnedSites.map((ps) => (
                      <td key={ps.site_id} className="mono text-xs">
                        {ps.surrounding_seq || '—'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="text-xs text-muted" style={{ fontWeight: 600 }}>
                      Cellular Functions
                    </td>
                    {pinnedSites.map((ps) => (
                      <td key={ps.site_id}>
                        {ps.hcCellFuncSlugs?.length > 0 ? (
                          <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                            {ps.hcCellFuncSlugs.map((slug) => (
                              <span key={slug} className="tag tag-teal">
                                {PROCESS_MAP[slug]?.short || slug}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-subtle">
                            {ps.maxCellFuncScore !== null
                              ? `Max ${ps.maxCellFuncScore.toFixed(2)}`
                              : '—'}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="text-xs text-muted" style={{ fontWeight: 600 }}>
                      PPI Control
                    </td>
                    {pinnedSites.map((ps) => (
                      <td key={ps.site_id} className="text-xs">
                        {ps.ppis?.length > 0 ? (
                          <div>
                            <strong>{ps.ppis.length}</strong> partner
                            {ps.ppis.length > 1 ? 's' : ''} (
                            {ps.topPpiPartner?.gene_y}{' '}
                            <span className="mono">
                              {Number(ps.topPpiPartner?.beta) >= 0 ? '↑' : '↓'}
                              {Math.abs(Number(ps.topPpiPartner?.beta || 0)).toFixed(2)}
                            </span>
                            )
                            {ps.hasDirectInterface && (
                              <span className="tag tag-blue" style={{ marginLeft: 4 }}>
                                Interface
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="text-xs text-muted" style={{ fontWeight: 600 }}>
                      Upstream Kinases
                    </td>
                    {pinnedSites.map((ps) => (
                      <td key={ps.site_id} className="text-xs">
                        {ps.curatedKinases?.length > 0 && (
                          <div>
                            Curated:{' '}
                            <strong>
                              {ps.curatedKinases
                                .slice(0, 3)
                                .map((k) => k.enzyme_gene || k.enzyme_uniprot)
                                .join(', ')}
                            </strong>
                          </div>
                        )}
                        {ps.afkPrediction?.topKinase ? (
                          <div className="mono text-subtle">
                            AF-Kinome: {ps.afkPrediction.topKinase.kinase_name} (ETD{' '}
                            {ps.afkPrediction.etd10.toFixed(2)})
                          </div>
                        ) : (
                          ps.curatedKinases?.length === 0 && <span className="text-subtle">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="text-xs text-muted" style={{ fontWeight: 600 }}>
                      Condition Regulation
                    </td>
                    {pinnedSites.map((ps) => (
                      <td key={ps.site_id} className="mono text-xs">
                        {ps.qptmEventsCount || 0} qPTM · {ps.siteSignatures?.length || 0} PTMsigDB
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="text-xs text-muted" style={{ fontWeight: 600 }}>
                      Disease Variants
                    </td>
                    {pinnedSites.map((ps) => (
                      <td key={ps.site_id} className="text-xs">
                        {ps.exactVariants?.length > 0 && (
                          <span className="tag tag-red" style={{ marginRight: 4 }}>
                            {ps.exactVariants.length} Exact
                          </span>
                        )}
                        {ps.pathogenicVariants?.length > 0 ? (
                          <span className="mono">{ps.pathogenicVariants.length} LP/P (±7aa)</span>
                        ) : ps.exactVariants?.length === 0 ? (
                          <span className="text-subtle">0</span>
                        ) : null}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Main Multi-Modal All Sites Matrix */}
      <div className="panel">
        <div className="panel-header" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
          <div className="flex-between flex-wrap" style={{ gap: 10 }}>
            <div>
              <div className="panel-title">
                All Sites Multi-Modal Matrix — {protein?.gene_name || protein?.uniprot} (
                {filteredSortedSites.length}/{enrichedSites.length})
              </div>
              <div className="panel-subtitle">
                Click any row to update the persistent Site Dossier and 3D AlphaFold viewer · Pin 2–4
                sites to compare candidate mutants
              </div>
            </div>

            <div className="flex-row flex-wrap" style={{ gap: 8 }}>
              <input
                type="text"
                className="input"
                style={{ width: 220, padding: '5px 10px', fontSize: '0.8rem' }}
                placeholder="Filter site, process, partner, kinase…"
                value={siteFilter}
                onChange={(e) => setSiteFilter(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleExportCsv}
                disabled={filteredSortedSites.length === 0}
                title="Export filtered sites matrix to CSV"
              >
                <Download size={13} /> Export CSV
              </button>
            </div>
          </div>

          {/* One-Click Biologist Presets */}
          <div className="preset-bar" role="group" aria-label="Biologist site presets">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`preset-chip ${preset === p.id ? 'active' : ''}`}
                onClick={() => setPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {filteredSortedSites.length === 0 ? (
          <div className="state-box">
            No phosphosites match the active preset or search filter.{' '}
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginLeft: 8 }}
              onClick={() => {
                setPreset('all');
                setSiteFilter('');
              }}
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 38, textAlign: 'center' }} title="Pin for side-by-side comparison">
                    Pin
                  </th>
                  <th className="sortable" onClick={() => toggleSort('position')}>
                    Site <ArrowUpDown size={11} />
                  </th>
                  <th className="sortable" onClick={() => toggleSort('evidenceCount')}>
                    Evidence <ArrowUpDown size={11} />
                  </th>
                  <th className="sortable" onClick={() => toggleSort('functional_score')}>
                    Functional Score <ArrowUpDown size={11} />
                  </th>
                  <th>Structure</th>
                  <th>Cellular Functions</th>
                  <th className="sortable" onClick={() => toggleSort('ppi_reg_count')}>
                    PPIs <ArrowUpDown size={11} />
                  </th>
                  <th className="sortable" onClick={() => toggleSort('qptmEventsCount')}>
                    Regulation <ArrowUpDown size={11} />
                  </th>
                  <th className="sortable" onClick={() => toggleSort('afkEtd10')}>
                    Kinases <ArrowUpDown size={11} />
                  </th>
                  <th className="sortable" onClick={() => toggleSort('variantCount')}>
                    Variants <ArrowUpDown size={11} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredSortedSites.map((s) => {
                  const isSel = selectedSite && selectedSite.site_id === s.site_id;
                  const isPinned = pinnedSet.has(s.site_id);
                  const afkTier = s.afkPrediction ? getAfkTierMeta(s.afkPrediction.tier) : null;

                  return (
                    <tr
                      key={s.site_id}
                      className={`row-clickable ${isSel ? 'row-selected' : ''}`}
                      onClick={() => onSelectSite?.(s)}
                    >
                      <td
                        style={{ textAlign: 'center' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onTogglePin?.(s.site_id);
                        }}
                      >
                        <button
                          type="button"
                          className={`pin-row-btn ${isPinned ? 'pinned' : ''}`}
                          disabled={!isPinned && pinnedSiteIds.length >= 4}
                          title={isPinned ? 'Unpin site' : 'Pin site to compare (max 4)'}
                          aria-label={`Pin ${s.residue}${s.position}`}
                        >
                          <Pin size={12} />
                        </button>
                      </td>

                      <td className="mono" style={{ fontWeight: 600, color: 'var(--ink-primary)', whiteSpace: 'nowrap' }}>
                        {s.residue}
                        {s.position}
                        {Boolean(s.is_known_psp) && (
                          <span
                            className="tag tag-teal"
                            style={{ marginLeft: 5, fontSize: '0.64rem', padding: '0 4px' }}
                          >
                            PSP
                          </span>
                        )}
                      </td>

                      <td>
                        <EvidenceCountPill flags={s.evidenceFlags} count={s.evidenceCount} />
                      </td>

                      <td>
                        <ScoreBar score={s.functional_score} />
                      </td>

                      <td className="text-xs" style={{ whiteSpace: 'nowrap' }}>
                        {s.disorderLabel || s.exposureLabel ? (
                          <span>
                            {s.disorderLabel || '—'} · {s.exposureLabel || '—'}
                          </span>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </td>

                      <td>
                        {s.hcCellFuncSlugs && s.hcCellFuncSlugs.length > 0 ? (
                          <div className="flex-row flex-wrap" style={{ gap: 3 }}>
                            {s.hcCellFuncSlugs.slice(0, 2).map((slug) => (
                              <span key={slug} className="tag tag-teal">
                                {PROCESS_MAP[slug]?.short || slug}
                              </span>
                            ))}
                            {s.hcCellFuncSlugs.length > 2 && (
                              <span className="text-xs text-subtle">
                                +{s.hcCellFuncSlugs.length - 2}
                              </span>
                            )}
                          </div>
                        ) : s.maxCellFuncScore !== null && s.maxCellFuncScore !== undefined ? (
                          <span className="mono text-xs text-subtle">
                            {formatScore(s.maxCellFuncScore, 2)}
                          </span>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </td>

                      <td style={{ whiteSpace: 'nowrap' }}>
                        {s.ppis && s.ppis.length > 0 ? (
                          <span className="flex-row" style={{ gap: 4 }}>
                            <span
                              className="mono"
                              style={{
                                fontWeight: 700,
                                color:
                                  s.ppiDirection === 'stabilizing'
                                    ? 'var(--bio-stabilizing)'
                                    : s.ppiDirection === 'destabilizing'
                                    ? 'var(--bio-destabilizing)'
                                    : '#4338CA',
                              }}
                            >
                              {s.ppiDirection === 'stabilizing'
                                ? '↑'
                                : s.ppiDirection === 'destabilizing'
                                ? '↓'
                                : '⇅'}
                            </span>
                            <span className="text-xs" style={{ fontWeight: 600 }}>
                              {s.topPpiPartner?.gene_y || s.topPpiPartner?.uniprot_y}
                            </span>
                            {s.ppis.length > 1 && (
                              <span className="tag tag-blue">+{s.ppis.length - 1}</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-subtle">0</span>
                        )}
                      </td>

                      <td className="mono text-xs" style={{ whiteSpace: 'nowrap' }}>
                        {s.qptmEventsCount > 0 || (s.siteSignatures?.length || 0) > 0 ? (
                          <span>
                            {s.qptmEventsCount > 0 ? `${formatNumber(s.qptmEventsCount)} qPTM` : ''}
                            {s.qptmEventsCount > 0 && s.siteSignatures?.length > 0 ? ' · ' : ''}
                            {s.siteSignatures?.length > 0 ? `${s.siteSignatures.length} sig` : ''}
                          </span>
                        ) : (
                          <span className="text-subtle">0</span>
                        )}
                      </td>

                      <td style={{ whiteSpace: 'nowrap' }}>
                        {s.curatedKinases?.length > 0 || s.afkPrediction?.topKinase ? (
                          <div className="flex-row" style={{ gap: 5 }}>
                            {s.curatedKinases?.length > 0 && (
                              <span
                                className="tag tag-teal"
                                title={`Curated: ${s.curatedKinases
                                  .map((k) => k.enzyme_gene || k.enzyme_uniprot)
                                  .join(', ')}`}
                              >
                                {s.curatedKinases[0].enzyme_gene || s.curatedKinases[0].enzyme_uniprot}
                                {s.curatedKinases.length > 1
                                  ? ` +${s.curatedKinases.length - 1}`
                                  : ''}
                              </span>
                            )}
                            {s.afkPrediction?.topKinase && afkTier && (
                              <span
                                className="flex-row text-xs text-muted"
                                style={{ gap: 4 }}
                                title={`AlphaFold Kinome: ${s.afkPrediction.topKinase.kinase_name} (ETD@10 ${s.afkPrediction.etd10.toFixed(2)}, ${afkTier.label})`}
                              >
                                <span
                                  className="afk-tier-dot"
                                  style={{ background: afkTier.color, width: 7, height: 7 }}
                                />
                                {s.afkPrediction.topKinase.kinase_name}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </td>

                      <td style={{ whiteSpace: 'nowrap' }}>
                        {(() => {
                          const exactCount = s.exactVariants?.length || 0;
                          const flankingPathCount = (s.pathogenicVariants || []).filter(
                            (v) => Number(v.position) !== Number(s.position)
                          ).length;
                          if (exactCount === 0 && flankingPathCount === 0) {
                            return <span className="text-subtle">0</span>;
                          }
                          return (
                            <div className="flex-row" style={{ gap: 4 }}>
                              {exactCount > 0 && (
                                <span
                                  className="tag tag-red"
                                  title={`${exactCount} variant${exactCount > 1 ? 's' : ''} directly at phospho-acceptor ${s.residue}${s.position}`}
                                >
                                  Exact ({exactCount})
                                </span>
                              )}
                              {flankingPathCount > 0 && (
                                <span
                                  className="tag tag-amber"
                                  title={`${flankingPathCount} Likely Pathogenic / Pathogenic flanking variant${flankingPathCount > 1 ? 's' : ''} within ±7 aa`}
                                >
                                  ±7aa ({flankingPathCount})
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
