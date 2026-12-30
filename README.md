# PTMfunc — Functional Landscape of Protein Modifications

**Live Website (GitHub Pages):** https://pedrobeltrao.github.io/ptmfunc/

An interactive scientific web portal for exploring the functional importance of protein post-translational modifications (PTMs), launching with **Human (*Homo sapiens*) Phosphorylation** and built on an extensible multi-species and multi-PTM architecture. Runs 100% statically on GitHub Pages using sharded JSON datasets and direct browser CORS integration with AlphaFold DB v6, qPTM 3.0, and EBI Proteins Variation.

## Integrated Scientific Datasets

### Beltrao Group Core Datasets
- **Ochoa et al. 2020** (*Nature Biotechnology*, "The functional landscape of the human phosphoproteome"): 116,258 human phosphosites across 10,588 proteins with functional scores (0–1), 4-pillar feature decomposition (MS support, evolutionary conservation, structural context, regulatory), hotspots, interfaces, conservation age (`w0_mya`), kinase motifs, and 2,638 known PhosphoSitePlus regulatory sites.
- **van Gerwen et al. 2026** (*bioRxiv*, "Predicting cellular functions of human phosphosites"): Cellular function predictions for 6,704 high-scoring Ser/Thr phosphosites across 6 biological processes (Cell Cycle Regulation, Signaling Pathway Regulation, Cytoskeletal Reorganization, Cell Adhesion, DNA Repair, and Autophagy), including high-confidence calls (FPR < 5%).
- **Ogata et al. 2026** (*bioRxiv*, "A Multi-Omics Framework Reveals Phosphorylation-Dependent Control of Protein Interactions"): 6,160 significant phosphorylation–protein interaction associations (FDR < 0.01) across 1,006 CPTAC pan-cancer tumors, with stabilizing/destabilizing effect sizes ($\beta$), AlphaFold-Multimer `pdockq`, interface residue annotations, and subcellular localization flags.

### External Live & Local Data Integrations
- **Condition-Specific Regulation**: Live + SQLite-cached proxy to **qPTM 3.0** (15.65M quantitative events across 3,988 conditions) paired with local **PTMsigDB v1.9.1** directional perturbation/kinase/pathway/disease signatures (9,167 site-signature links).
- **3D Structural Models**: On-demand + disk-cached **AlphaFold DB v6** structures rendered interactively with **3Dmol.js**, bidirectionally linked to a 1D sequence & UniProt domain lollipop track.
- **UniProt, Disease Variants & Kinases**: Reviewed human proteome metadata & domains from **UniProtKB** (20,429 proteins), local ±7 aa missense variants from **UniProt `humsavar.txt`** (5,697 near-site variants), live + cached **EBI Proteins Variation API** (ClinVar, NCI-TCGA, COSMIC, gnomAD), and **OmniPath** enzyme–substrate relationships (20,928 human kinase/phosphatase–substrate links).

## Key Features
- **Instant Search**: Autocomplete by Gene Symbol, UniProt Accession, Protein Name, or specific PTM site (`TP53 S15`, `P04637_S15`) powered by SQLite FTS5.
- **Protein Detail Workspace (`/protein/:uniprot`)**:
  - Synchronized **1D Domain & Phosphosite Lollipop Track** and **3D AlphaFold Structure Viewer** (color by pLDDT / Secondary Structure / Slate, click sites in 1D or 3D, highlight ±7 aa motif, Ogata PPI interface residues, and pathogenic variants).
  - **5 Data Modality Tabs**: Phosphosites & 4-Pillar Functional Score Inspector, Cellular Functions (6-process matrix & grouped chart), Protein Interactions (interactive Volcano/Effect plot & clickable partner links), Condition-Specific Regulation (live qPTM 3.0 Waterfall plot & PTMsigDB), and Disease Variants & Upstream Kinases.
- **Global Site Explorer (`/explore`)**: Filter 116,576 phosphosites by functional score, residue, cellular process, PPI regulation, hotspot/interface status, nearby pathogenic variants, or PSP regulatory status, with CSV export.
- **Batch Site Lookup (`/batch`)**: Paste UniProt IDs, gene symbols, or site lists for instant ranked annotation and CSV/JSON download.
- **Multi-Species & Multi-PTM Ready**: Every core table is keyed by `species_id` (NCBI taxon ID) and `ptm_type_id`, ready for additional species (*M. musculus*, *S. cerevisiae*, *D. melanogaster*) and PTM types (acetylation, ubiquitination, methylation, glycosylation).

## Running Locally

### 1. Build the SQLite Database & Export Static Data (for GitHub Pages)
```bash
python3 scripts/build_database.py
python3 scripts/export_static_data.py
```
`build_database.py` ingests the Beltrao lab supplementary files and external UniProt/humsavar/OmniPath/PTMsigDB datasets into `data/ptmfunc.db`. `export_static_data.py` generates the compact sharded static JSON files in `frontend/public/data/` (~15.7 MB gzipped across 256 MD5-bucketed protein shards + global search/explore indexes) used by GitHub Pages.

### 2. Build & Preview the Static Site
```bash
cd frontend
npm install
npm run build
npm run preview
```
Pushing to `main` automatically triggers [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) to build and deploy `frontend/dist` to GitHub Pages.

### 3. Optional Local FastAPI Server
```bash
pip install -r backend/requirements.txt
python3 -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
```
