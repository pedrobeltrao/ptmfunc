import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { ExternalLink, ChevronDown, ChevronUp } from 'lucide-react';
import { formatNumber, formatScore, scoreColor } from '../api';
import { useProteinData, parseRowInterfaceResidues } from '../hooks/useProteinData';
import LollipopTrack from '../components/LollipopTrack';
import AlphaFoldViewer from '../components/AlphaFoldViewer';
import SiteDossier from '../components/SiteDossier';
import SiteMatrixTable from '../components/SiteMatrixTable';
import CellularFunctionTab from '../components/CellularFunctionTab';
import PpiTab from '../components/PpiTab';
import RegulationTab from '../components/RegulationTab';
import KinaseSignalingTab from '../components/KinaseSignalingTab';
import VariantsTab from '../components/VariantsTab';

const VALID_TABS = new Set(['sites', 'cellfunc', 'ppi', 'regulation', 'kinases', 'variants']);

export default function ProteinPage() {
  const { uniprot } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const {
    loading,
    error,
    protein,
    enrichedSites,
    enrichedBySiteId,
    enrichedByPosition,
    cellularFunctions,
    ppiRegulations,
    partnerInPpi,
    variants,
    kinases,
    knownSubstrates,
    signatures,
    isKinase,
    afkSummary,
    afkProtein,
    afkProteinLoading,
    protReg,
    protRegLoading,
    protRegError,
  } = useProteinData(uniprot);

  const [selectedSiteId, setSelectedSiteId] = useState(null);
  const [expandSummary, setExpandSummary] = useState(false);

  // Hoisted SiteMatrixTable state (persists across tab switches!)
  const [siteFilter, setSiteFilter] = useState('');
  const [preset, setPreset] = useState('all');
  const [siteSort, setSiteSort] = useState({ key: 'functional_score', dir: 'desc' });
  const [pinnedSiteIds, setPinnedSiteIds] = useState([]);

  // Hoisted live EBI variants (persists across tab switches; resets per protein)
  const [liveVariants, setLiveVariants] = useState(null);

  // Partner-specific 3D interface focus
  const [highlightPpiIn3D, setHighlightPpiIn3D] = useState(false);
  const [focusedInterface, setFocusedInterface] = useState(null); // { residues, label } | null

  const workspaceRef = useRef(null);
  const tabsRef = useRef(null);

  // URL-synced tab & kinase mode
  const urlTab = searchParams.get('tab');
  const activeTab = VALID_TABS.has(urlTab) ? urlTab : 'sites';
  const urlMode = searchParams.get('mode');
  const kinaseMode =
    urlMode === 'downstream' || urlMode === 'upstream'
      ? urlMode
      : enrichedSites.length === 0 && isKinase
      ? 'downstream'
      : 'upstream';

  // Reset per-protein UI state when switching to a different protein
  useEffect(() => {
    setSelectedSiteId(null);
    setExpandSummary(false);
    setSiteFilter('');
    setPreset('all');
    setPinnedSiteIds([]);
    setLiveVariants(null);
    setHighlightPpiIn3D(false);
    setFocusedInterface(null);
  }, [uniprot]);

  // Sync selectedSite whenever enrichedSites load OR ?site= changes on the SAME protein
  const urlSiteParam = searchParams.get('site');
  useEffect(() => {
    if (!enrichedSites.length) return;
    if (urlSiteParam) {
      const posNum = Number(urlSiteParam);
      const match =
        enrichedByPosition.get(posNum) ||
        enrichedSites.find((s) => String(s.position) === String(urlSiteParam));
      if (match) {
        setSelectedSiteId(match.site_id);
        return;
      }
    }
    // If nothing selected yet for this protein, default to highest functional score site
    if (!selectedSiteId || !enrichedBySiteId.has(selectedSiteId)) {
      const top = [...enrichedSites].sort(
        (a, b) => (b.functional_score ?? -1) - (a.functional_score ?? -1)
      )[0];
      if (top) setSelectedSiteId(top.site_id);
    }
  }, [enrichedSites, enrichedByPosition, enrichedBySiteId, urlSiteParam, selectedSiteId]);

  const selectedSite = useMemo(() => {
    if (!selectedSiteId) return null;
    return enrichedBySiteId.get(selectedSiteId) || null;
  }, [selectedSiteId, enrichedBySiteId]);

  const updateParams = (updates, { replace = true } = {}) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(updates)) {
          if (v === null || v === undefined || v === '') {
            next.delete(k);
          } else {
            next.set(k, String(v));
          }
        }
        return next;
      },
      { replace }
    );
  };

  const handleSelectSite = (site) => {
    if (!site) return;
    setSelectedSiteId(site.site_id);
    if (site.position) {
      updateParams({ site: String(site.position) }, { replace: true });
    }
  };

  const handleSelectTab = (tab, extra = {}) => {
    if (!VALID_TABS.has(tab)) return;
    const updates = { tab, ...extra };
    if (tab !== 'kinases' && !extra.mode) {
      updates.mode = null;
    }
    updateParams(updates, { replace: false });
  };

  const handleKinaseModeChange = (nextMode) => {
    updateParams({ tab: 'kinases', mode: nextMode }, { replace: true });
  };

  const handleHeaderKinaseClick = () => {
    updateParams({ tab: 'kinases', mode: 'downstream' }, { replace: false });
    if (tabsRef.current) {
      tabsRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleTogglePin = (siteId) => {
    if (!siteId) return;
    setPinnedSiteIds((prev) => {
      if (prev.includes(siteId)) {
        return prev.filter((id) => id !== siteId);
      }
      if (prev.length >= 4) return prev;
      return [...prev, siteId];
    });
  };

  const handleFocusPpiIn3D = (payload) => {
    if (payload && Array.isArray(payload.residues)) {
      setFocusedInterface(
        payload.residues.length > 0
          ? { residues: payload.residues, label: payload.label || 'Partner' }
          : null
      );
      setHighlightPpiIn3D(true);
    } else if (payload && typeof payload === 'object') {
      // Called directly with a PPI row object (e.g., from SiteDossier)
      const residues = parseRowInterfaceResidues(payload);
      setFocusedInterface(
        residues.length > 0
          ? { residues, label: payload.gene_y || payload.uniprot_y || 'Partner' }
          : null
      );
      setHighlightPpiIn3D(true);
    } else {
      setHighlightPpiIn3D(true);
    }

    if (workspaceRef.current) {
      workspaceRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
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
                <button
                  type="button"
                  className="kinase-header-badge kinase-header-badge--btn"
                  onClick={handleHeaderKinaseClick}
                  title={
                    afkSummary?.kinase_description
                      ? `${afkSummary.kinase_description} — Click to view downstream substrates`
                      : 'Click to view downstream substrates of this kinase'
                  }
                >
                  Kinase
                  {afkSummary?.kinase_group && (
                    <span className="mono" style={{ fontWeight: 500, opacity: 0.9 }}>
                      · {afkSummary.kinase_group}
                      {afkSummary.kinase_family ? ` / ${afkSummary.kinase_family}` : ''}
                    </span>
                  )}
                </button>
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
              href={`https://qptm.omicsbio.info/result.php?keyword=${encodeURIComponent(
                protein.uniprot
              )}`}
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
            <div className="kpi-item-val">{formatNumber(enrichedSites.length)}</div>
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
                  enrichedSites.filter((s) => s.has_hc_cell_func).length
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

      {/* Synchronized Visual Workspace: 1D Multi-Modal Lollipop Track + 3D AlphaFold Viewer */}
      <section ref={workspaceRef} className="visual-workspace">
        <LollipopTrack
          protein={protein}
          sites={enrichedSites}
          variants={variants}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
        />
        <AlphaFoldViewer
          uniprot={protein.uniprot}
          sites={enrichedSites}
          ppiRegulations={ppiRegulations}
          variants={variants}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
          externalHighlightPpi={highlightPpiIn3D}
          focusedInterfaceResidues={focusedInterface?.residues || null}
          focusedPartnerLabel={focusedInterface?.label || null}
          onClearFocusedInterface={() => setFocusedInterface(null)}
        />
      </section>

      {/* Persistent Cross-Modal Site Dossier (stays anchored across ALL tabs!) */}
      <SiteDossier
        protein={protein}
        site={selectedSite}
        allSites={enrichedSites}
        afkProteinLoading={afkProteinLoading}
        onSelectSite={handleSelectSite}
        onSelectTab={handleSelectTab}
        onFocusPpiIn3D={handleFocusPpiIn3D}
        isPinned={Boolean(selectedSite && pinnedSiteIds.includes(selectedSite.site_id))}
        pinnedCount={pinnedSiteIds.length}
        onTogglePin={handleTogglePin}
      />

      {/* 6 Clean Data Tabs — clearly signal selected-site data availability */}
      {(() => {
        const selLabel = selectedSite ? `${selectedSite.residue}${selectedSite.position}` : null;
        const cfSiteCount = selectedSite?.cellFuncs?.length || 0;
        const cfProtCount = new Set(cellularFunctions.map((c) => c.site_id)).size;

        const ppiSiteCount = selectedSite?.ppis?.length || 0;
        const ppiProtCount = ppiRegulations.length + partnerInPpi.length;

        const regSiteCount =
          (selectedSite?.qptmEventsCount || 0) + (selectedSite?.siteSignatures?.length || 0);
        const regProtCount = (protReg?.total_events || 0) + signatures.length;

        const kinSiteHasAfk = Boolean(selectedSite?.afkPrediction);
        const kinSiteCurated = selectedSite?.curatedKinases?.length || 0;
        const kinSiteHasData = kinSiteCurated > 0 || kinSiteHasAfk;
        const kinProtCount = kinases.length + knownSubstrates.length;

        const varSiteCount = selectedSite?.nearbyVariants?.length || 0;
        const varProtCount = variants.length;

        const tabBadge = (siteHas, siteLabelText, protTotal, modalityName) => {
          if (!selectedSite) {
            return <span className="tab-count">{protTotal}</span>;
          }
          if (siteHas) {
            return (
              <span
                className="tab-site-indicator tab-site-indicator--has"
                title={`${selLabel} has ${modalityName} data (${protTotal} across ${protein.gene_name || protein.uniprot})`}
              >
                <span className="tab-site-dot tab-site-dot--on" />
                {siteLabelText}
              </span>
            );
          }
          return (
            <span
              className="tab-site-indicator tab-site-indicator--empty"
              title={`No ${modalityName} data for ${selLabel}${
                protTotal ? ` (${protTotal} on other sites of ${protein.gene_name || protein.uniprot})` : ''
              }`}
            >
              <span className="tab-site-dot tab-site-dot--off" />
              {protTotal ? `0 / ${protTotal}` : '0'}
            </span>
          );
        };

        return (
          <nav ref={tabsRef} className="tabs-bar" aria-label="Protein data modalities">
            <button
              type="button"
              className={`tab-btn ${activeTab === 'sites' ? 'active' : ''}`}
              onClick={() => handleSelectTab('sites')}
            >
              All Sites Matrix
              <span className="tab-count">{enrichedSites.length}</span>
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'cellfunc' ? 'active' : ''} ${
                selectedSite && cfSiteCount === 0 ? 'tab-btn--site-empty' : ''
              }`}
              onClick={() => handleSelectTab('cellfunc')}
            >
              Cellular Functions
              {tabBadge(
                cfSiteCount > 0,
                selectedSite?.hcCellFuncSlugs?.length > 0
                  ? `${selectedSite.hcCellFuncSlugs.length} HC`
                  : `${cfSiteCount} scored`,
                cfProtCount,
                'cellular function'
              )}
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'ppi' ? 'active' : ''} ${
                selectedSite && ppiSiteCount === 0 ? 'tab-btn--site-empty' : ''
              }`}
              onClick={() => handleSelectTab('ppi')}
            >
              Protein Interactions
              {tabBadge(ppiSiteCount > 0, `${ppiSiteCount}`, ppiProtCount, 'PPI regulation')}
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'regulation' ? 'active' : ''} ${
                selectedSite && regSiteCount === 0 ? 'tab-btn--site-empty' : ''
              }`}
              onClick={() => handleSelectTab('regulation')}
            >
              Condition Regulation
              {tabBadge(
                regSiteCount > 0,
                formatNumber(regSiteCount),
                regProtCount > 0 ? formatNumber(regProtCount) : 0,
                'condition regulation'
              )}
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'kinases' ? 'active' : ''} ${
                selectedSite && !kinSiteHasData && !isKinase ? 'tab-btn--site-empty' : ''
              }`}
              onClick={() => handleSelectTab('kinases')}
            >
              Kinase Signaling
              {tabBadge(
                kinSiteHasData || isKinase,
                kinSiteCurated > 0
                  ? `${kinSiteCurated}${kinSiteHasAfk ? ' + AF-Kinome' : ''}`
                  : kinSiteHasAfk
                  ? 'AF-Kinome'
                  : `${knownSubstrates.length} sub`,
                kinProtCount || (afkProtein?.results?.length ? 'AF-Kinome' : 0),
                'kinase signaling'
              )}
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'variants' ? 'active' : ''} ${
                selectedSite && varSiteCount === 0 ? 'tab-btn--site-empty' : ''
              }`}
              onClick={() => handleSelectTab('variants')}
            >
              Disease Variants
              {tabBadge(varSiteCount > 0, `${varSiteCount}`, varProtCount, 'disease variant')}
            </button>
          </nav>
        );
      })()}

      {/* Tab 1: All Sites Multi-Modal Matrix (default) */}
      {activeTab === 'sites' && (
        <SiteMatrixTable
          protein={protein}
          enrichedSites={enrichedSites}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
          siteFilter={siteFilter}
          setSiteFilter={setSiteFilter}
          preset={preset}
          setPreset={setPreset}
          siteSort={siteSort}
          setSiteSort={setSiteSort}
          pinnedSiteIds={pinnedSiteIds}
          onTogglePin={handleTogglePin}
          onClearPins={() => setPinnedSiteIds([])}
        />
      )}

      {/* Tab 2: Cellular Functions (van Gerwen 2026) */}
      {activeTab === 'cellfunc' && (
        <CellularFunctionTab
          geneName={protein.gene_name || protein.uniprot}
          sites={enrichedSites}
          cellularFunctions={cellularFunctions}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
        />
      )}

      {/* Tab 3: Protein Interactions (Ogata 2026) */}
      {activeTab === 'ppi' && (
        <PpiTab
          geneName={protein.gene_name || protein.uniprot}
          ppiRegulations={ppiRegulations}
          partnerInPpi={partnerInPpi}
          sites={enrichedSites}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
          onShowIn3D={handleFocusPpiIn3D}
        />
      )}

      {/* Tab 4: Condition-Specific Regulation (qPTM 3.0 & PTMsigDB) */}
      {activeTab === 'regulation' && (
        <RegulationTab
          uniprot={protein.uniprot}
          geneName={protein.gene_name || protein.uniprot}
          sites={enrichedSites}
          signatures={signatures}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
          protReg={protReg}
          protRegLoading={protRegLoading}
          protRegError={protRegError}
        />
      )}

      {/* Tab 5: Kinase Signaling (AlphaFold Kinome + Clean Curated Kinases & Substrates) */}
      {activeTab === 'kinases' && (
        <KinaseSignalingTab
          uniprot={protein.uniprot}
          protein={protein}
          sites={enrichedSites}
          kinases={kinases}
          knownSubstrates={knownSubstrates}
          signatures={signatures}
          afkSummary={afkSummary}
          afkProtein={afkProtein}
          afkProteinLoading={afkProteinLoading}
          mode={kinaseMode}
          onModeChange={handleKinaseModeChange}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
        />
      )}

      {/* Tab 6: Disease Variants (UniProt humsavar + Live EBI Variation) */}
      {activeTab === 'variants' && (
        <VariantsTab
          uniprot={protein.uniprot}
          geneName={protein.gene_name || protein.uniprot}
          sites={enrichedSites}
          variants={variants}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
          liveVariants={liveVariants}
          setLiveVariants={setLiveVariants}
        />
      )}
    </div>
  );
}
