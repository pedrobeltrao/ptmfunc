import React, { useEffect, useRef, useState, useMemo } from 'react';
import { RotateCcw, Layers, ShieldAlert, GitCompare } from 'lucide-react';
import { api, scoreColor } from '../api';

function parseInterfaceResidues(ppiRegulations = []) {
  const resSet = new Set();
  (ppiRegulations || []).forEach((p) => {
    if (p.is_direct_interface || p.is_interface_psite) {
      if (p.position) resSet.add(Number(p.position));
    }
    const raw = p.interfaces_1 || '';
    if (typeof raw === 'string' && raw.trim()) {
      const nums = raw.match(/\d+/g);
      if (nums) {
        nums.forEach((n) => {
          const val = parseInt(n, 10);
          if (val > 0 && val < 50000) resSet.add(val);
        });
      }
    }
  });
  return Array.from(resSet);
}

export default function AlphaFoldViewer({
  uniprot,
  sites = [],
  ppiRegulations = [],
  variants = [],
  selectedSite,
  onSelectSite,
  externalHighlightPpi = false,
}) {
  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const cifLoadedRef = useRef(null);

  const [meta, setMeta] = useState(null);
  const [cifText, setCifText] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [colorScheme, setColorScheme] = useState('plddt'); // plddt | ss | slate
  const [showPpiInterfaces, setShowPpiInterfaces] = useState(false);
  const [showVariants, setShowVariants] = useState(false);

  useEffect(() => {
    if (externalHighlightPpi) {
      setShowPpiInterfaces(true);
    }
  }, [externalHighlightPpi]);

  const interfaceResidues = useMemo(
    () => parseInterfaceResidues(ppiRegulations),
    [ppiRegulations]
  );

  const pathogenicResidues = useMemo(() => {
    const s = new Set();
    (variants || []).forEach((v) => {
      if (v.clinical_significance === 'LP/P' && v.position) s.add(Number(v.position));
    });
    return Array.from(s);
  }, [variants]);

  // Fetch AlphaFold metadata & CIF
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setCifText(null);
    setMeta(null);

    async function load() {
      try {
        const m = await api.getAlphaFoldMeta(uniprot);
        if (cancelled) return;
        setMeta(m);
        if (m && m.available === false) {
          setError('No AlphaFold DB v6 structure is available for this UniProt accession.');
          setLoading(false);
          return;
        }
        const cif = await api.getAlphaFoldCifText(uniprot);
        if (cancelled) return;
        setCifText(cif);
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Unable to load AlphaFold 3D structure.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    if (uniprot) load();
    return () => {
      cancelled = true;
    };
  }, [uniprot]);

  // Render / update 3Dmol scene
  useEffect(() => {
    if (!cifText || !containerRef.current) return;

    let attempts = 0;
    let timer = null;

    const renderScene = () => {
      if (!window.$3Dmol) {
        if (attempts < 25) {
          attempts += 1;
          timer = setTimeout(renderScene, 150);
        } else {
          setError('3Dmol.js library failed to load.');
        }
        return;
      }

      const $3Dmol = window.$3Dmol;
      if (!viewerRef.current) {
        viewerRef.current = $3Dmol.createViewer(containerRef.current, {
          backgroundColor: '#FAFBFD',
          antialias: true,
        });
      }
      const viewer = viewerRef.current;

      if (cifLoadedRef.current !== uniprot) {
        viewer.clear();
        viewer.addModel(cifText, 'cif');
        cifLoadedRef.current = uniprot;
      }

      viewer.removeAllLabels();
      viewer.removeAllShapes();

      // Base cartoon style
      if (colorScheme === 'plddt') {
        viewer.setStyle(
          {},
          {
            cartoon: {
              colorfunc: (atom) => {
                const b = atom.b || 0;
                if (b >= 90) return '#0053D6';
                if (b >= 70) return '#65CBF3';
                if (b >= 50) return '#FFDB13';
                return '#FF7D45';
              },
              thickness: 0.35,
            },
          }
        );
      } else if (colorScheme === 'ss') {
        viewer.setStyle({}, { cartoon: { color: 'ssJmol', thickness: 0.35 } });
      } else {
        viewer.setStyle({}, { cartoon: { color: '#CBD5E1', thickness: 0.35 } });
      }

      // Highlight PPI interface residues if toggled
      if (showPpiInterfaces && interfaceResidues.length > 0) {
        viewer.addStyle(
          { resi: interfaceResidues },
          {
            cartoon: { color: '#0F766E' },
            stick: { color: '#0F766E', radius: 0.16, opacity: 0.85 },
          }
        );
      }

      // Highlight pathogenic disease variants if toggled
      if (showVariants && pathogenicResidues.length > 0) {
        viewer.addStyle(
          { resi: pathogenicResidues, atom: 'CA' },
          {
            sphere: { color: '#991B1B', radius: 1.05, opacity: 0.8 },
          }
        );
      }

      // Overlay ALL phosphosites as clickable spheres colored by Functional Score
      const siteByPos = new Map();
      sites.forEach((s) => {
        siteByPos.set(Number(s.position), s);
        const col = scoreColor(s.functional_score);
        const isSel = selectedSite && selectedSite.site_id === s.site_id;
        viewer.addStyle(
          { resi: Number(s.position), atom: 'CA' },
          {
            sphere: {
              color: col,
              radius: isSel ? 1.85 : 1.05,
            },
          }
        );
      });

      // Make phosphosite CA atoms clickable
      const allSitePositions = sites.map((s) => Number(s.position));
      if (allSitePositions.length > 0) {
        viewer.setClickable({ resi: allSitePositions, atom: 'CA' }, true, (atom) => {
          const hit = siteByPos.get(Number(atom.resi));
          if (hit && onSelectSite) {
            onSelectSite(hit);
          }
        });
      }

      // Highlight selected site + ±7 aa motif
      if (selectedSite && selectedSite.position) {
        const pos = Number(selectedSite.position);
        const motifStart = Math.max(1, pos - 7);
        const motifEnd = pos + 7;
        viewer.addStyle(
          { resi: `${motifStart}-${motifEnd}` },
          {
            cartoon: { color: '#0F766E', thickness: 0.5 },
          }
        );
        viewer.addStyle(
          { resi: pos },
          {
            stick: { color: scoreColor(selectedSite.functional_score), radius: 0.25 },
            sphere: { color: scoreColor(selectedSite.functional_score), radius: 1.65 },
          }
        );
        viewer.addLabel(
          `${selectedSite.residue}${pos} (${
            selectedSite.functional_score !== null && selectedSite.functional_score !== undefined
              ? Number(selectedSite.functional_score).toFixed(2)
              : '—'
          })`,
          {
            position: { resi: pos, atom: 'CA' },
            backgroundColor: '#0F172A',
            fontColor: '#FFFFFF',
            fontSize: 11,
            backgroundOpacity: 0.88,
            borderThickness: 0,
            inFront: true,
          },
          { resi: pos, atom: 'CA' }
        );
        viewer.zoomTo({ resi: `${motifStart}-${motifEnd}` }, 420);
      } else {
        viewer.zoomTo({}, 300);
      }

      viewer.render();
    };

    renderScene();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [
    cifText,
    uniprot,
    colorScheme,
    sites,
    selectedSite,
    showPpiInterfaces,
    showVariants,
    interfaceResidues,
    pathogenicResidues,
    onSelectSite,
  ]);

  const handleResetCamera = () => {
    if (viewerRef.current) {
      viewerRef.current.zoomTo({}, 350);
      viewerRef.current.render();
    }
  };

  return (
    <div className="panel af-viewer-panel">
      <div className="panel-header">
        <div>
          <div className="panel-title">
            <Layers size={15} color="var(--accent-primary)" />
            3D AlphaFold Structure
            {meta?.entryId && <span className="tag mono">{meta.entryId}</span>}
          </div>
          <div className="panel-subtitle">
            {meta?.globalMetricValue
              ? `Mean pLDDT ${Number(meta.globalMetricValue).toFixed(1)} · Click phosphosite spheres to inspect`
              : 'AlphaFold DB v6 structural context with phosphosite overlay'}
          </div>
        </div>
        <div className="flex-row flex-wrap">
          <select
            className="select"
            style={{ padding: '4px 8px', fontSize: '0.75rem' }}
            value={colorScheme}
            onChange={(e) => setColorScheme(e.target.value)}
            aria-label="3D structure color scheme"
          >
            <option value="plddt">AlphaFold pLDDT</option>
            <option value="ss">Secondary Structure</option>
            <option value="slate">Clean Slate</option>
          </select>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleResetCamera}
            title="Reset 3D camera"
          >
            <RotateCcw size={13} /> Reset
          </button>
        </div>
      </div>

      <div className="af-viewer-canvas-wrap">
        <div ref={containerRef} className="af-viewer-canvas" />
        {loading && (
          <div className="af-overlay-status">
            <span className="spinner" />
            <span>Loading AlphaFold DB v6 model for {uniprot}…</span>
          </div>
        )}
        {!loading && error && (
          <div className="af-overlay-status">
            <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
              3D Structure Unavailable
            </div>
            <div style={{ maxWidth: 320 }}>{error}</div>
          </div>
        )}
      </div>

      <div className="af-toolbar">
        <div className="flex-row flex-wrap">
          <button
            type="button"
            className={`btn btn-sm ${showPpiInterfaces ? 'btn-active' : ''}`}
            onClick={() => setShowPpiInterfaces((v) => !v)}
            disabled={interfaceResidues.length === 0}
            title="Toggle Ogata 2026 PPI interface residues in 3D"
          >
            <GitCompare size={13} />
            PPI Interfaces ({interfaceResidues.length})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${showVariants ? 'btn-active' : ''}`}
            onClick={() => setShowVariants((v) => !v)}
            disabled={pathogenicResidues.length === 0}
            title="Toggle pathogenic disease variants in 3D"
          >
            <ShieldAlert size={13} />
            Pathogenic Variants ({pathogenicResidues.length})
          </button>
        </div>

        {colorScheme === 'plddt' && (
          <div className="plddt-legend">
            <span className="legend-item">
              <span className="plddt-swatch" style={{ background: '#0053D6' }} /> &gt;90
            </span>
            <span className="legend-item">
              <span className="plddt-swatch" style={{ background: '#65CBF3' }} /> 70–90
            </span>
            <span className="legend-item">
              <span className="plddt-swatch" style={{ background: '#FFDB13' }} /> 50–70
            </span>
            <span className="legend-item">
              <span className="plddt-swatch" style={{ background: '#FF7D45' }} /> &lt;50
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
