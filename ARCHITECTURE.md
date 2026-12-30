# PTMfunc Architecture, Database Schema & REST API Contract

## Overview
PTMfunc is an extensible scientific web portal for exploring the functional importance of protein post-translational modifications (PTMs), launching with **Human (*Homo sapiens*) Phosphorylation** and designed from the ground up to expand to multiple species and PTM types.

## Directory Layout
```
/home/antigravity/pedrobeltrao/ptmfunc/
├── ARCHITECTURE.md
├── .gitignore
├── scripts/
│   └── build_database.py          # Reproducible ETL pipeline -> data/ptmfunc.db
├── data/
│   ├── ptmfunc.db                 # SQLite database (gitignored)
│   └── alphafold_cache/           # Cached AlphaFold DB v6 CIF & metadata (gitignored)
├── backend/
│   ├── requirements.txt
│   ├── main.py                    # FastAPI app + CORS + static serving of frontend/dist
│   ├── db.py                      # SQLite connection helpers & queries
│   └── external.py                # Cached proxies: AlphaFold DB v6, qPTM 3.0, EBI Variation
└── frontend/
    ├── package.json
    ├── vite.config.js             # Dev proxy /api -> http://127.0.0.1:8000
    ├── index.html                 # Includes Google Fonts & 3Dmol.js
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── api.js
        ├── styles/                # Vanilla CSS design system
        ├── components/            # SearchBar, LollipopTrack, AlphaFoldViewer, PillarChart, etc.
        └── pages/                 # HomePage, ProteinPage, ExplorePage, BatchPage, AboutPage
```

## SQLite Database Schema (`data/ptmfunc.db`)

All core tables include `species_id` (NCBI taxon ID, `9606` for human) and `ptm_type_id` (`'phosphorylation'`) for seamless multi-species and multi-PTM expansion.

### 1. `species`
```sql
CREATE TABLE species (
    species_id INTEGER PRIMARY KEY,      -- e.g. 9606
    scientific_name TEXT NOT NULL,       -- 'Homo sapiens'
    common_name TEXT NOT NULL,           -- 'Human'
    short_code TEXT NOT NULL,            -- 'HUMAN'
    is_active INTEGER NOT NULL DEFAULT 1,
    protein_count INTEGER DEFAULT 0,
    site_count INTEGER DEFAULT 0
);
```
Seed with: `9606` (Homo sapiens, active=1), `10090` (Mus musculus, active=0, planned), `559292` (Saccharomyces cerevisiae, active=0, planned), `7227` (Drosophila melanogaster, active=0, planned).

### 2. `ptm_types`
```sql
CREATE TABLE ptm_types (
    ptm_type_id TEXT PRIMARY KEY,        -- 'phosphorylation'
    display_name TEXT NOT NULL,          -- 'Phosphorylation'
    residues TEXT NOT NULL,              -- 'S,T,Y'
    mass_shift REAL,                     -- 79.9663
    is_active INTEGER NOT NULL DEFAULT 1,
    site_count INTEGER DEFAULT 0
);
```
Seed with: `'phosphorylation'` (active=1), `'acetylation'` (K, active=0), `'ubiquitination'` (K, active=0), `'methylation'` (K,R, active=0), `'glycosylation'` (N,S,T, active=0).

### 3. `proteins`
```sql
CREATE TABLE proteins (
    uniprot TEXT PRIMARY KEY,            -- e.g. 'P04637'
    species_id INTEGER NOT NULL DEFAULT 9606,
    entry_name TEXT,                     -- e.g. 'P53_HUMAN'
    gene_name TEXT,                      -- primary gene symbol, e.g. 'TP53'
    gene_synonyms TEXT,                  -- space/comma separated synonyms
    protein_name TEXT,                   -- recommended full name
    length INTEGER,
    subcellular_location TEXT,
    function_summary TEXT,
    domains_json TEXT,                   -- JSON array of {type, start, end, description}
    site_count INTEGER DEFAULT 0,
    high_score_site_count INTEGER DEFAULT 0, -- functional_score >= 0.5
    max_functional_score REAL,
    cell_func_site_count INTEGER DEFAULT 0,
    ppi_reg_count INTEGER DEFAULT 0,
    variant_near_site_count INTEGER DEFAULT 0
);
CREATE INDEX idx_proteins_gene ON proteins(gene_name);
CREATE INDEX idx_proteins_species ON proteins(species_id);
```

### 4. `proteins_fts` (FTS5 Virtual Table)
```sql
CREATE VIRTUAL TABLE proteins_fts USING fts5(
    uniprot,
    gene_name,
    gene_synonyms,
    entry_name,
    protein_name,
    content='proteins',
    content_rowid='rowid'
);
```

### 5. `ptm_sites`
Full outer join of Ochoa 2020 (`MOESM4` + `MOESM5`), van Gerwen 2026 (`Table_S4`), and Ogata 2026 (`media-1.csv`), keyed by `(uniprot, position, ptm_type_id)`.
```sql
CREATE TABLE ptm_sites (
    site_id TEXT PRIMARY KEY,            -- e.g. 'P04637_S15_phosphorylation'
    site_key TEXT NOT NULL,              -- e.g. 'P04637_S15'
    uniprot TEXT NOT NULL,
    species_id INTEGER NOT NULL DEFAULT 9606,
    ptm_type_id TEXT NOT NULL DEFAULT 'phosphorylation',
    position INTEGER NOT NULL,
    residue TEXT NOT NULL,               -- 'S', 'T', 'Y'
    surrounding_seq TEXT,                -- 15-mer if available
    functional_score REAL,               -- Ochoa 2020 (0..1)
    is_known_psp INTEGER DEFAULT 0,      -- in Ochoa known_regulatory_PSP
    -- Key Ochoa 2020 features (sanitized: no inf/NaN)
    spectral_counts INTEGER,
    biological_samples INTEGER,
    best_localization_prob REAL,
    best_pep REAL,
    is_disordered INTEGER,               -- is_disopred
    disopred_score REAL,
    accpro TEXT,                         -- buried/exposed
    sspro TEXT,                          -- secondary structure
    is_hotspot INTEGER DEFAULT 0,
    log10_hotspot_pval_min REAL,         -- inf capped at 300.0
    is_interface INTEGER DEFAULT 0,
    intfc_ddg_max REAL,                  -- interface ddG if present
    exp3d_ddg_max REAL,                  -- stability ddG if present
    w0_mya REAL,                         -- conservation age (MYA)
    w0_ancestor_name TEXT,
    w3_mya REAL,
    w3_ancestor_name TEXT,
    sift_min REAL,                       -- SIFT tolerance
    ev_epistatic REAL,                   -- EVmutation if present
    netpho_max REAL,                     -- max NetPhorest kinase motif score
    pwm_max REAL,                        -- max PWM score
    adj_ptms_w21 INTEGER,                -- adjacent PTMs within ±10 aa
    pubmed_counts INTEGER,
    domain_uniprot TEXT,
    elm_motif TEXT,
    -- Precomputed 4-pillar summary scores (0..1 normalized percentile/composite)
    pillar_ms REAL,
    pillar_evolution REAL,
    pillar_structure REAL,
    pillar_regulation REAL,
    -- Full raw Ochoa feature JSON for deep-dive inspector
    features_json TEXT,
    -- Summary flags for fast filtering in Explorer
    has_cell_func INTEGER DEFAULT 0,
    has_hc_cell_func INTEGER DEFAULT 0,
    hc_cell_funcs TEXT,                  -- comma-separated high-confidence process slugs
    ppi_reg_count INTEGER DEFAULT 0,
    has_interface_ppi INTEGER DEFAULT 0,
    kinase_count INTEGER DEFAULT 0,
    nearby_pathogenic_variants INTEGER DEFAULT 0
);
CREATE INDEX idx_sites_uniprot ON ptm_sites(uniprot);
CREATE INDEX idx_sites_key ON ptm_sites(site_key);
CREATE INDEX idx_sites_score ON ptm_sites(functional_score DESC);
CREATE INDEX idx_sites_species_ptm ON ptm_sites(species_id, ptm_type_id);
CREATE INDEX idx_sites_filters ON ptm_sites(has_hc_cell_func, ppi_reg_count, is_hotspot, is_interface, nearby_pathogenic_variants);
```

### 6. `cellular_function_predictions` (van Gerwen et al. 2026)
Normalized long-format table (1 row per site × cellular process, 6 processes).
Process slugs: `cell_cycle`, `signaling_pathway`, `cytoskeletal_reorganization`, `cell_adhesion`, `dna_repair`, `autophagy`.
```sql
CREATE TABLE cellular_function_predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id TEXT NOT NULL,
    uniprot TEXT NOT NULL,
    position INTEGER NOT NULL,
    residue TEXT NOT NULL,
    process_slug TEXT NOT NULL,
    process_label TEXT NOT NULL,
    prediction_score REAL,               -- NULL if unscored (preserve NaN vs 0)
    is_high_confidence INTEGER DEFAULT 0,
    is_psp_known INTEGER DEFAULT 0
);
CREATE INDEX idx_cfp_uniprot ON cellular_function_predictions(uniprot);
CREATE INDEX idx_cfp_site ON cellular_function_predictions(site_id);
CREATE INDEX idx_cfp_process_hc ON cellular_function_predictions(process_slug, is_high_confidence, prediction_score DESC);
```

### 7. `ppi_regulations` (Ogata et al. 2026 `media-1.csv`)
```sql
CREATE TABLE ppi_regulations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id TEXT NOT NULL,
    uniprot_x TEXT NOT NULL,
    gene_x TEXT,
    position INTEGER NOT NULL,
    residue TEXT NOT NULL,
    gene_y TEXT NOT NULL,
    uniprot_y TEXT,                      -- resolved from interaction_id or UniProt gene lookup
    beta REAL NOT NULL,                  -- >0 stabilizing, <0 destabilizing
    fdr REAL NOT NULL,
    pdockq REAL,
    interaction_id TEXT,
    interfaces_1 TEXT,
    interfaces_2 TEXT,
    is_direct_interface INTEGER DEFAULT 0,
    is_other_interface INTEGER DEFAULT 0,
    is_interface_psite INTEGER DEFAULT 0,
    is_localization_linked INTEGER DEFAULT 0,
    psp_on_function TEXT,
    psp_on_process TEXT,
    psp_on_prot_interact TEXT,
    psp_notes TEXT,
    psp_pmids TEXT
);
CREATE INDEX idx_ppi_uniprot_x ON ppi_regulations(uniprot_x);
CREATE INDEX idx_ppi_uniprot_y ON ppi_regulations(uniprot_y);
CREATE INDEX idx_ppi_site ON ppi_regulations(site_id);
```

### 8. `disease_variants` (UniProt `humsavar.txt` mapped to phosphosites within ±7 aa)
```sql
CREATE TABLE disease_variants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uniprot TEXT NOT NULL,
    gene_name TEXT,
    position INTEGER NOT NULL,
    ref_aa TEXT,
    alt_aa TEXT,
    aa_change TEXT,                      -- e.g. 'p.Ser15Pro'
    variant_id TEXT,                     -- FTId
    clinical_significance TEXT,          -- 'LP/P', 'LB/B', 'US'
    dbsnp TEXT,
    disease_name TEXT,
    nearest_site_id TEXT,                -- site_id if within ±7 aa
    distance_to_site INTEGER             -- signed distance (0 = exact residue)
);
CREATE INDEX idx_var_uniprot ON disease_variants(uniprot);
CREATE INDEX idx_var_site ON disease_variants(nearest_site_id);
```

### 9. `kinase_substrates` (OmniPath human enzyme-substrate)
```sql
CREATE TABLE kinase_substrates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id TEXT NOT NULL,
    substrate_uniprot TEXT NOT NULL,
    position INTEGER NOT NULL,
    residue TEXT NOT NULL,
    enzyme_uniprot TEXT,
    enzyme_gene TEXT NOT NULL,
    modification TEXT,                   -- 'phosphorylation' / 'dephosphorylation'
    sources TEXT,
    references_pmids TEXT,
    curation_effort INTEGER
);
CREATE INDEX idx_ks_uniprot ON kinase_substrates(substrate_uniprot);
CREATE INDEX idx_ks_site ON kinase_substrates(site_id);
```

### 10. `ptmsigdb_signatures` (PTMsigDB v1.9.1)
```sql
CREATE TABLE ptmsigdb_signatures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id TEXT NOT NULL,
    uniprot TEXT NOT NULL,
    position INTEGER NOT NULL,
    residue TEXT NOT NULL,
    signature_name TEXT NOT NULL,        -- e.g. 'PERT-PSP_EGF'
    category TEXT NOT NULL,              -- 'KINASE-PSP', 'PERT-PSP', 'DISEASE-PSP', 'PATH-NP', etc.
    direction TEXT NOT NULL              -- 'up' or 'down'
);
CREATE INDEX idx_sig_uniprot ON ptmsigdb_signatures(uniprot);
CREATE INDEX idx_sig_site ON ptmsigdb_signatures(site_id);
```

### 11. `api_cache` (For qPTM 3.0 & EBI Variation live responses)
```sql
CREATE TABLE api_cache (
    cache_key TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
```

---

## REST API Contract (`backend/main.py`)

All endpoints under `/api/*`, returning clean JSON (no `NaN`/`Infinity`).

1. **`GET /api/stats`**:
   Returns global dataset summary, active/planned `species`, active/planned `ptm_types`, cellular process counts, and curated showcase proteins (`TP53`, `SMARCC2`, `KHSRP`, `PPM1G`, `NKAP`, `NUF2`, `TUBB2B`, `CTNNB1`).
2. **`GET /api/search?q=<query>&species_id=9606&limit=15`**:
   Instant autocomplete across `proteins` (exact gene/uniprot match ranked first, then FTS5 prefix/fulltext match on gene_name, synonyms, protein_name, entry_name) AND if query looks like a site (e.g. `TP53 S15` or `P04637_S15`), also returns matching `sites`.
   Response: `{ query, proteins: [...], sites: [...] }`.
3. **`GET /api/protein/{uniprot}`**:
   Full protein payload:
   - `protein`: metadata, domains array, counts
   - `sites`: array of all `ptm_sites` on this protein (ordered by `position`), each enriched with its `cellular_functions` array, `ppi_count`, `kinases` list, `nearby_variants` count, and 4-pillar scores.
   - `cellular_functions`: all `cellular_function_predictions` for this protein
   - `ppi_regulations`: all `ppi_regulations` where `uniprot_x = uniprot` (plus `partner_in_ppi`: where `uniprot_y = uniprot`)
   - `variants`: all `disease_variants` near phosphosites on this protein
   - `kinases`: all `kinase_substrates` on this protein
   - `signatures`: all `ptmsigdb_signatures` on this protein
4. **`GET /api/site/{site_id}`**:
   Detailed single-site payload including parsed `features` (all Ochoa annotations grouped by pillar), cellular functions, PPI regulations, kinases, PTMsigDB signatures, and nearby disease variants.
5. **`GET /api/explore`**:
   Filterable, sortable, paginated site table across the entire database.
   Query params: `species_id`, `ptm_type_id`, `q` (gene/uniprot filter), `min_score`, `max_score`, `residue` (S/T/Y), `process` (e.g. `dna_repair`), `hc_only` (bool), `has_ppi` (bool), `ppi_direction` (`stabilizing`/`destabilizing`), `hotspot_only` (bool), `interface_only` (bool), `has_variant` (bool), `psp_only` (bool), `sort_by` (`functional_score`, `position`, `ppi_reg_count`, `spectral_counts`, `w0_mya`), `sort_dir` (`desc`/`asc`), `page` (default 1), `page_size` (default 50, max 200), `format` (`json` or `csv`).
6. **`POST /api/batch`**:
   Body: `{ queries: ["P04637_S15", "TP53 S15", "KHSRP T143", "SMARCC2"] }`.
   Resolves UniProt IDs, Gene Names, or `GENE/UNIPROT + RES+POS` strings and returns matched sites with full summary annotations + unmatched inputs.
7. **`GET /api/alphafold/{uniprot}/meta`**:
   Fetches AlphaFold DB v6 metadata from `https://alphafold.ebi.ac.uk/api/prediction/{uniprot}` (cached on disk in `data/alphafold_cache/{uniprot}.meta.json`). Returns `{ available, uniprot, entryId, cifUrl, pdbUrl, globalMetricValue, fractionPlddtVeryHigh, modelCreatedDate, localCifEndpoint }`.
8. **`GET /api/alphafold/{uniprot}/cif`**:
   Downloads and caches `AF-{uniprot}-F1-model_v6.cif` (using browser User-Agent) in `data/alphafold_cache/{uniprot}.cif` and streams it as `text/plain` to 3Dmol.js!
9. **`GET /api/regulation/protein/{uniprot}`**:
   Proxies & caches `https://qptm.omicsbio.info/api/protein.php?uniprot_ac={uniprot}` in `api_cache`. Returns normalized summary + per-site condition regulation stats + PTMsigDB signatures.
10. **`GET /api/regulation/site/{uniprot}/{position}`**:
    Proxies & caches `https://qptm.omicsbio.info/api/site.php?uniprot_ac={uniprot}&position={position}` in `api_cache`. Returns quantitative condition-specific regulation events (`log2_ratio`, `p_value`, `condition`, `detail_condition`, `condition_type`, `sample`, `pmid`, etc.).
11. **`GET /api/variants/live/{uniprot}`**:
    Proxies & caches `https://www.ebi.ac.uk/proteins/api/variation/{uniprot}` in `api_cache`, filtering to missense/clinical variants within ±7 aa of any phosphosite on the protein (returning ClinVar, TCGA, COSMIC, gnomAD clinical significance & diseases).
