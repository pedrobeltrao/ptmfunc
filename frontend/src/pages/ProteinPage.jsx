import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { ExternalLink, ChevronDown, ChevronUp, ArrowUpDown } from 'lucide-react';
import { api, formatNumber, formatScore, scoreColor, PROCESS_MAP } from '../api';
import { ScoreBar, PillarMiniBars } from '../components/ScoreBadge';
import LollipopTrack from '../components/LollipopTrack';
import AlphaFoldViewer from '../components/AlphaFoldViewer';
import SiteInspector from '../components/SiteInspector';
import CellularFunctionTab from '../components/CellularFunctionTab';
import PpiTab from '../components/PpiTab';
import RegulationTab from '../components/RegulationTab';
import KinaseSignalingTab from '../components/KinaseSignalingTab';
import VariantsTab from '../components/VariantsTab';

export default function ProteinPage() {
  const { uniprot } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [afkSummary, setAfkSummary] = useState(null);

  const [selectedSite, setSelectedSite] = useState(null);
  const [activeTab, setActiveTab] = useState('sites'); // sites | cellfunc | ppi | regulation | kinases | variants
  const [expandSummary, setExpandSummary] = useState(false);
  const [siteFilter, setSiteFilter] = useState('');
  const [siteSort, setSiteSort] = useState({ key: 'functional_score', dir: 'desc' });
  const [highlightPpiIn3D, setHighlightPpiIn3D] = useState(false);

  const workspaceRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setAfkSummary(null);
    setHighlightPpiIn3D(false);

    api
      .getProtein(uniprot)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        const sites = res.sites || [];
        const qPos = searchParams.get('site');
        let initial = null;
        if (qPos) {
          initial = sites.find((s) => String(s.position) === String(qPos));
        }
        if (!initial && sites.length > 0) {
          // Pick highest functional score site by default
          initial = [...sites].sort(
            (a, b) => (b.functional_score ?? -1) - (a.functional_score ?? -1)
          )[0];
        }
        setSelectedSite(initial || null);

        // Fetch AlphaFold Kinome enzyme summary in background
        const resolvedAcc = res?.protein?.uniprot || uniprot;
        api
          .getAlphaFoldKinomeSummary(resolvedAcc)
          .then((summaryRes) => {
            if (!cancelled) setAfkSummary(summaryRes);
          })
          .catch(() => {});
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Failed to load protein record.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [uniprot]);

  const handleSelectSite = (site) => {
    setSelectedSite(site);
    if (site && site.position) {
      setSearchParams({ site: String(site.position) }, { replace: true });
    }
  };

  const handleShowPpiIn3D = () => {
    setHighlightPpiIn3D(true);
    if (workspaceRef.current) {
      workspaceRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const protein = data?.protein || null;
  const sites = data?.sites || [];
  const cellularFunctions = data?.cellular_functions || [];
  const ppiRegulations = data?.ppi_regulations || [];
  const partnerInPpi = data?.partner_in_ppi || [];
  const variants = data?.variants || [];
  const kinases = data?.kinases || [];
  const knownSubstrates = data?.known_substrates || [];
  const signatures = data?.signatures || [];
  const isKinase = Boolean(
    afkSummary?.is_kinase || knownSubstrates.length > 0 || (protein?.known_substrate_count ?? 0) > 0
  );

  const filteredSortedSites = useMemo(() => {
    const q = siteFilter.trim().toLowerCase();
    const list = q
      ? sites.filter((s) => {
          const lbl = `${s.residue}${s.position}`.toLowerCase();
          return (
            lbl.includes(q) ||
            String(s.position).includes(q) ||
            (s.hc_cell_funcs || '').toLowerCase().includes(q) ||
            (s.domain_uniprot || '').toLowerCase().includes(q)
          );
        })
      : [...sites];

    list.sort((a, b) => {
      const av = a[siteSort.key] ?? -Infinity;
      const bv = b[siteSort.key] ?? -Infinity;
      return siteSort.dir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
    return list;
  }, [sites, siteFilter, siteSort]);

  const toggleSiteSort = (key) => {
    setSiteSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: key === 'position' ? 'asc' : 'desc' }
    );
  };

  if (loading) {
    return (
      <div className="container protein-page">
        <div className="panel">
          <div className="state-box">
            <span className="spinner" />
            <div className="mt-2">Loading protein profile for {uniprot}…</div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !protein) {
    return (
      <div className="container protein-page">
        <div className="panel">
          <div className="state-box">
            <div className="state-box-title">Protein Not Found</div>
            <p className="text-muted">{error || `No entry found for ${uniprot}.`}</p>
            <Link to="/" className="btn btn-primary mt-2">
              Return to Search
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const funcText = protein.function_summary || '';
  const showToggleSummary = funcText.length > 260;

  return (
    <div className="container protein-page">
      {/* Protein Header */}
      <section className="panel protein-header-panel">
        <div className="protein-header-top">
          <div style={{ flex: 1, minWidth: 260 }}>
            <div className="protein-title-row">
              <h1 className="protein-gene-title">{protein.gene_name || protein.uniprot}</h1>
              <span className="protein-uniprot-badge">{protein.uniprot}</span>
              {isKinase && (
                <span
                  className="kinase-header-badge"
                  title={
                    afkSummary?.kinase_description ||
                    'Protein kinase / phosphatase with curated or AlphaFold Kinome substrates'
                  }
                >
                  Kinase
                  {afkSummary?.kinase_group && (
                    <span className="mono" style={{ fontWeight: 500, opacity: 0.9 }}>
                      · {afkSummary.kinase_group}
                      {afkSummary.kinase_family ? ` / ${afkSummary.kinase_family}` : ''}
                    </span>
                  )}
                </span>
              )}
              {protein.entry_name && (
                <span className="mono text-xs text-subtle">{protein.entry_name}</span>
              )}
            </div>
            <div className="protein-fullname">{protein.protein_name}</div>
            <div className="protein-meta-row">
              <span className="tag tag-teal">
                <em>Homo sapiens</em>
              </span>
              <span className="tag">Phosphorylation (S/T/Y)</span>
              {protein.length && (
                <span className="mono">Length: {formatNumber(protein.length)} aa</span>
              )}
              {protein.subcellular_location && (
                <span>
                  Location: <strong>{protein.subcellular_location.slice(0, 95)}</strong>
                  {protein.subcellular_location.length > 95 ? '…' : ''}
                </span>
              )}
            </div>
          </div>

          <div className="protein-ext-links">
            <a
              href={`https://www.uniprot.org/uniprotkb/${encodeURIComponent(protein.uniprot)}`}
              target="_blank"
              rel="noreferrer"
              className="btn btn-sm"
            >
              UniProt <ExternalLink size={12} />
            </a>
            <a
              href={`https://alphafold.ebi.ac.uk/entry/${encodeURIComponent(protein.uniprot)}`}
              target="_blank"
              rel="noreferrer"
              className="btn btn-sm"
            >
              AlphaFold DB <ExternalLink size={12} />
            </a>
            <a
              href={`https://qptm.omicsbio.info/result.php?keyword=${encodeURIComponent(protein.uniprot)}`}
              target="_blank"
              rel="noreferrer"
              className="btn btn-sm"
            >
              qPTM 3.0 <ExternalLink size={12} />
            </a>
          </div>
        </div>

        {funcText && (
          <div className="protein-summary-text">
            {expandSummary || !showToggleSummary ? funcText : `${funcText.slice(0, 260)}…`}
            {showToggleSummary && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ marginLeft: 6 }}
                onClick={() => setExpandSummary((v) => !v)}
              >
                {expandSummary ? (
                  <>
                    Show less <ChevronUp size={12} />
                  </>
                ) : (
                  <>
                    Read full UniProt summary <ChevronDown size={12} />
                  </>
                )}
              </button>
            )}
          </div>
        )}

        {/* 5 Crisp Summary Stats */}
        <div className="protein-kpi-strip">
          <div>
            <div className="kpi-item-val">{formatNumber(sites.length)}</div>
            <div className="kpi-item-lbl">Total Phosphosites</div>
          </div>
          <div>
            <div
              className="kpi-item-val"
              style={{ color: scoreColor(protein.max_functional_score) }}
            >
              {formatScore(protein.max_functional_score, 3)}
            </div>
            <div className="kpi-item-lbl">
              Max Functional Score ({protein.high_score_site_count ?? 0} ≥ 0.5)
            </div>
          </div>
          <div>
            <div className="kpi-item-val">
              {formatNumber(
                protein.cell_func_site_count ??
                  sites.filter((s) => s.has_hc_cell_func).length
              )}
            </div>
            <div className="kpi-item-lbl">High-Conf Cellular Function Sites</div>
          </div>
          <div>
            <div className="kpi-item-val">{formatNumber(ppiRegulations.length)}</div>
            <div className="kpi-item-lbl">PPI Regulations (Ogata 2026)</div>
          </div>
          <div>
            <div className="kpi-item-val">{formatNumber(variants.length)}</div>
            <div className="kpi-item-lbl">Disease Variants (±7 aa)</div>
          </div>
        </div>
      </section>

      {/* Synchronized Visual Workspace: 1D Lollipop Track + 3D AlphaFold Viewer */}
      <section ref={workspaceRef} className="visual-workspace">
        <LollipopTrack
          protein={protein}
          sites={sites}
          variants={variants}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
        />
        <AlphaFoldViewer
          uniprot={protein.uniprot}
          sites={sites}
          ppiRegulations={ppiRegulations}
          variants={variants}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
          externalHighlightPpi={highlightPpiIn3D}
        />
      </section>

      {/* 6 Clean Data Tabs */}
      <nav className="tabs-bar" aria-label="Protein data modalities">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'sites' ? 'active' : ''}`}
          onClick={() => setActiveTab('sites')}
        >
          Phosphosites &amp; Functional Score
          <span className="tab-count">{sites.length}</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'cellfunc' ? 'active' : ''}`}
          onClick={() => setActiveTab('cellfunc')}
        >
          Cellular Functions
          <span className="tab-count">
            {new Set(cellularFunctions.map((c) => c.site_id)).size}
          </span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'ppi' ? 'active' : ''}`}
          onClick={() => setActiveTab('ppi')}
        >
          Protein Interactions
          <span className="tab-count">{ppiRegulations.length + partnerInPpi.length}</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'regulation' ? 'active' : ''}`}
          onClick={() => setActiveTab('regulation')}
        >
          Condition Regulation
          <span className="tab-count">qPTM</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'kinases' ? 'active' : ''}`}
          onClick={() => setActiveTab('kinases')}
        >
          Kinase Signaling
          <span className="tab-count">
            {kinases.length + knownSubstrates.length > 0
              ? kinases.length + knownSubstrates.length
              : 'AFK'}
          </span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'variants' ? 'active' : ''}`}
          onClick={() => setActiveTab('variants')}
        >
          Disease Variants
          <span className="tab-count">{variants.length}</span>
        </button>
      </nav>

      {/* Tab 1: Phosphosites & Functional Score */}
      {activeTab === 'sites' && (
        <div>
          <SiteInspector site={selectedSite} protein={protein} />

          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">
                  All Phosphosites on {protein.gene_name || protein.uniprot} (
                  {filteredSortedSites.length})
                </div>
                <div className="panel-subtitle">
                  Click any row to update the Site Deep-Dive Inspector and zoom the 3D AlphaFold
                  structure
                </div>
              </div>
              <input
                type="text"
                className="input"
                style={{ width: 220, padding: '5px 10px', fontSize: '0.8rem' }}
                placeholder="Filter by site, process, domain..."
                value={siteFilter}
                onChange={(e) => setSiteFilter(e.target.value)}
              />
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="sortable" onClick={() => toggleSiteSort('position')}>
                      Site <ArrowUpDown size={11} />
                    </th>
                    <th className="sortable" onClick={() => toggleSiteSort('functional_score')}>
                      Functional Score <ArrowUpDown size={11} />
                    </th>
                    <th>4-Pillar</th>
                    <th className="sortable" onClick={() => toggleSiteSort('w0_mya')}>
                      Age (MYA) <ArrowUpDown size={11} />
                    </th>
                    <th className="sortable" onClick={() => toggleSiteSort('spectral_counts')}>
                      MS Counts <ArrowUpDown size={11} />
                    </th>
                    <th>Structural / PSP</th>
                    <th>Cellular Functions</th>
                    <th className="sortable" onClick={() => toggleSiteSort('ppi_reg_count')}>
                      PPIs <ArrowUpDown size={11} />
                    </th>
                    <th>Kinases</th>
                    <th>Variants</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSortedSites.map((s) => {
                    const isSel = selectedSite && selectedSite.site_id === s.site_id;
                    const hcList = (s.hc_cell_funcs || '')
                      .split(',')
                      .map((x) => x.trim())
                      .filter(Boolean);
                    return (
                      <tr
                        key={s.site_id}
                        className={`row-clickable ${isSel ? 'row-selected' : ''}`}
                        onClick={() => handleSelectSite(s)}
                      >
                        <td className="mono" style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
                          {s.residue}
                          {s.position}
                        </td>
                        <td>
                          <ScoreBar score={s.functional_score} />
                        </td>
                        <td>
                          <PillarMiniBars site={s} />
                        </td>
                        <td className="mono">
                          {s.w0_mya !== null && s.w0_mya !== undefined
                            ? Math.round(s.w0_mya)
                            : '—'}
                        </td>
                        <td className="mono">{formatNumber(s.spectral_counts)}</td>
                        <td>
                          <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                            {Boolean(s.is_known_psp) && <span className="tag tag-teal">PSP</span>}
                            {Boolean(s.is_hotspot) && <span className="tag tag-amber">Hotspot</span>}
                            {Boolean(s.is_interface) && <span className="tag tag-blue">Interface</span>}
                            {!s.is_known_psp && !s.is_hotspot && !s.is_interface && (
                              <span className="text-subtle">—</span>
                            )}
                          </div>
                        </td>
                        <td>
                          {hcList.length > 0 ? (
                            <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                              {hcList.map((slug) => (
                                <span key={slug} className="tag tag-teal">
                                  {PROCESS_MAP[slug]?.short || slug}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-subtle">—</span>
                          )}
                        </td>
                        <td className="mono">
                          {s.ppi_reg_count > 0 ? (
                            <span className="tag tag-blue">{s.ppi_reg_count}</span>
                          ) : (
                            '0'
                          )}
                        </td>
                        <td className="mono">
                          {s.kinase_count > 0
                            ? s.kinase_count
                            : Array.isArray(s.kinases) && s.kinases.length > 0
                            ? s.kinases.length
                            : '0'}
                        </td>
                        <td className="mono">
                          {s.nearby_pathogenic_variants > 0 ? (
                            <span className="tag tag-red">{s.nearby_pathogenic_variants}</span>
                          ) : (
                            '0'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Cellular Functions (van Gerwen 2026) */}
      {activeTab === 'cellfunc' && (
        <CellularFunctionTab
          sites={sites}
          cellularFunctions={cellularFunctions}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
        />
      )}

      {/* Tab 3: Protein Interactions (Ogata 2026) */}
      {activeTab === 'ppi' && (
        <PpiTab
          ppiRegulations={ppiRegulations}
          partnerInPpi={partnerInPpi}
          sites={sites}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
          onShowIn3D={handleShowPpiIn3D}
        />
      )}

      {/* Tab 4: Condition-Specific Regulation (qPTM 3.0 & PTMsigDB) */}
      {activeTab === 'regulation' && (
        <RegulationTab
          uniprot={protein.uniprot}
          sites={sites}
          signatures={signatures}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
        />
      )}

      {/* Tab 5: Kinase Signaling (AlphaFold Kinome + Clean Curated Kinases & Substrates) */}
      {activeTab === 'kinases' && (
        <KinaseSignalingTab
          uniprot={protein.uniprot}
          protein={protein}
          sites={sites}
          kinases={kinases}
          knownSubstrates={knownSubstrates}
          afkSummary={afkSummary}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
        />
      )}

      {/* Tab 6: Disease Variants (UniProt humsavar + Live EBI Variation) */}
      {activeTab === 'variants' && (
        <VariantsTab
          uniprot={protein.uniprot}
          variants={variants}
          selectedSite={selectedSite}
        />
      )}
    </div>
  );
}
