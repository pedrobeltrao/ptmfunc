#!/usr/bin/env python3
"""
PTMfunc Reproducible ETL Pipeline
=================================
Ingests all PTMfunc datasets into `/home/antigravity/pedrobeltrao/ptmfunc/data/ptmfunc.db`
conforming strictly to the SQLite schema defined in `ARCHITECTURE.md`.

Datasets ingested:
  1. Ochoa et al. 2020 (Nature Biotechnology):
     - 41587_2019_344_MOESM4_ESM.xlsx (annotated_phosphoproteome, known_regulatory_PSP)
     - 41587_2019_344_MOESM5_ESM.xlsx (functional_score)
  2. van Gerwen et al. 2026:
     - Table_S4_Phosphosite_cellular_function_predictions.xlsx (PhosphositePredictions)
  3. Ogata et al. 2026:
     - media-1.csv (phosphosite-regulated PPIs)
  4. UniProtKB Human Reviewed Proteome (Swiss-Prot, taxon 9606)
  5. UniProt humsavar.txt (curated human missense disease variants)
  6. OmniPath Enzyme-Substrate interactions (human)
  7. PTMsigDB v1.9.1 (human UniProt signatures)
"""

import csv
import json
import math
import os
import re
import sqlite3
import sys
import time
import urllib.request
from collections import defaultdict
from pathlib import Path

import numpy as np
import openpyxl
import pandas as pd

# ---------------------------------------------------------------------------
# Paths & External URLs
# ---------------------------------------------------------------------------
REPO_ROOT = Path(__file__).resolve().parent.parent
DRIVE_DATA_DIR = Path("/home/antigravity/ptmfunc_drive_data/Data")
EXT_DATA_DIR = Path("/home/antigravity/ptmfunc_external_data")
DB_PATH = REPO_ROOT / "data" / "ptmfunc.db"

MOESM4_PATH = DRIVE_DATA_DIR / "41587_2019_344_MOESM4_ESM.xlsx"
MOESM5_PATH = DRIVE_DATA_DIR / "41587_2019_344_MOESM5_ESM.xlsx"
TABLE_S4_PATH = DRIVE_DATA_DIR / "Table_S4_Phosphosite_cellular_function_predictions.xlsx"
OGATA_CSV_PATH = DRIVE_DATA_DIR / "media-1.csv"

UNIPROT_TSV_PATH = EXT_DATA_DIR / "uniprot_human_reviewed.tsv"
UNIPROT_MOD_RES_PATH = EXT_DATA_DIR / "uniprot_human_mod_res.tsv"
HUMSAVAR_PATH = EXT_DATA_DIR / "humsavar.txt"
OMNIPATH_PATH = EXT_DATA_DIR / "omnipath_enzsub_human.tsv"
SIGNOR_PATH = EXT_DATA_DIR / "signor_human.tsv"
PTMSIGDB_PATH = EXT_DATA_DIR / "ptm.sig.db.all.uniprot.human.v1.9.1.gmt"

UNIPROT_URL = (
    "https://rest.uniprot.org/uniprotkb/stream?"
    "query=reviewed:true+AND+organism_id:9606&format=tsv&"
    "fields=accession,id,gene_names,protein_name,length,"
    "cc_subcellular_location,cc_function,ft_domain,ft_region,ft_motif"
)
UNIPROT_MOD_RES_URL = (
    "https://rest.uniprot.org/uniprotkb/stream?"
    "query=reviewed:true+AND+organism_id:9606&format=tsv&"
    "fields=accession,ft_mod_res"
)
HUMSAVAR_URL = (
    "https://ftp.uniprot.org/pub/databases/uniprot/current_release/"
    "knowledgebase/complete/docs/humsavar.txt"
)
OMNIPATH_URL = (
    "https://omnipathdb.org/enzsub?organisms=9606&genesymbols=1&"
    "fields=sources,references,curation_effort"
)
SIGNOR_URL = "https://signor.uniroma2.it/getData.php?organism=9606"
PTMSIGDB_URL = (
    "https://raw.githubusercontent.com/broadinstitute/ssGSEA2.0/master/"
    "db/ptmsigdb/v1.9.1/ptm.sig.db.all.uniprot.human.v1.9.1.gmt"
)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
AA3_TO_1 = {
    "Ala": "A", "Arg": "R", "Asn": "N", "Asp": "D", "Cys": "C",
    "Gln": "Q", "Glu": "E", "Gly": "G", "His": "H", "Ile": "I",
    "Leu": "L", "Lys": "K", "Met": "M", "Phe": "F", "Pro": "P",
    "Ser": "S", "Thr": "T", "Trp": "W", "Tyr": "Y", "Val": "V",
    "Sec": "U", "Pyl": "O", "Ter": "*",
}

CELL_PROCESSES = [
    (
        "cell_cycle",
        "Cell cycle regulation",
        "Prediction score - cell cycle regulation",
        "High-confidence prediction - cell cycle regulation",
        "PhosphositePlus regulatory site - cell cycle regulation",
    ),
    (
        "signaling_pathway",
        "Signaling pathway regulation",
        "Prediction score - signaling pathway regulation",
        "High-confidence prediction - signaling pathway regulation",
        "PhosphositePlus regulatory site - signaling pathway regulation",
    ),
    (
        "cytoskeletal_reorganization",
        "Cytoskeletal reorganization",
        "Prediction score - cytoskeletal reorganization",
        "High-confidence prediction - cytoskeletal reorganization",
        "PhosphositePlus regulatory site - cytoskeletal reorganization",
    ),
    (
        "cell_adhesion",
        "Cell adhesion",
        "Prediction score - cell adhesion",
        "High-confidence prediction - cell adhesion",
        "PhosphositePlus regulatory site - cell adhesion",
    ),
    (
        "dna_repair",
        "DNA repair",
        "Prediction score - DNA repair",
        "High-confidence prediction - DNA repair",
        "PhosphositePlus regulatory site - DNA repair",
    ),
    (
        "autophagy",
        "Autophagy",
        "Prediction score - autophagy",
        "High-confidence prediction - autophagy",
        "PhosphositePlus regulatory site - autophagy",
    ),
]

# Curated subset of raw Ochoa features stored in `features_json`
CURATED_OCHOA_COLS = [
    "MQ_siteid", "best_PEP", "best_localization_prob", "biological_samples",
    "spectralcounts", "is_disopred", "disopred_score", "disprot_disorder",
    "Coiled_coil_uniprot", "comp_bias_uniprot", "domain_uniprot", "motif_uniprot",
    "region_uniprot", "repeat_uniprot", "zn_finger_uniprot",
    "elm_CLV", "elm_DEG", "elm_DOC", "elm_LIG", "elm_MOD", "elm_TRG",
    "isELMkinaseMotif", "EV_mean_prediction_epistatic",
    "EV_mean_prediction_independent", "EV_ala_prediction_epistatic",
    "EV_acid_prediction_epistatic", "exac_max_ac_an_adj",
    "exp3d_max_ddG_prob", "exp3d_mean_ddG_prob", "exp3d_ala_ddG_prob",
    "exp3d_acid_ddG_prob", "exp3d_max_ddG_effect", "log10_hotspot_pval_min",
    "isHotspot", "intfc_max_mean_ddG_prob", "intfc_max_max_ddG_prob",
    "intfc_max_ala_ddG_prob", "intfc_max_acid_ddG_prob", "isInterface",
    "adj_ptms_w21", "netpho_max_all", "netpho_max_KIN", "netpho_max_PTP",
    "netpho_max_STdomain", "netpho_max_Ydomain", "paxdb_abundance_log10",
    "paxdb_abundance", "prot_length", "w0_mya", "w0_ancestor_name",
    "w3_mya", "w3_ancestor_name", "ptmdb_coreg_kinases",
    "ptmdb_coreg_kinases_len", "ptmdb_maxcoreg_kinase", "pubmed_counts",
    "quant_top1", "quant_top5", "quant_top10", "PWM_max_mss",
    "PWM_nkinTop005", "PWM_nkinTop01", "PWM_nkinTop02",
    "ACCpro", "SSpro", "SSpro8", "sift_min_score", "sift_mean_score",
    "sift_ala_score", "sift_acid_score", "topology_uniprot", "transitpep_uniprot",
]

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def log(msg: str) -> None:
    ts = time.strftime("%H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def ensure_downloaded(path: Path, url: str) -> None:
    if path.exists() and path.stat().st_size > 0:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    log(f"Downloading {url} -> {path}")
    req = urllib.request.Request(url, headers={"User-Agent": "PTMfunc-ETL/1.0"})
    with urllib.request.urlopen(req, timeout=120) as resp, open(path, "wb") as out:
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            out.write(chunk)


def is_missing(val) -> bool:
    if val is None:
        return True
    if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
        return True
    if isinstance(val, str):
        s = val.strip()
        if s == "" or s.upper() in ("NA", "NAN", "NULL", "NONE", "-"):
            return True
    return False


def to_float(val, cap_inf: float | None = None) -> float | None:
    if val is None:
        return None
    if isinstance(val, bool):
        return float(int(val))
    if isinstance(val, (int, float, np.number)):
        f = float(val)
        if math.isnan(f):
            return None
        if math.isinf(f):
            if cap_inf is not None:
                return cap_inf if f > 0 else 0.0
            return None
        return f
    if isinstance(val, str):
        s = val.strip()
        if s == "" or s.upper() in ("NA", "NAN", "NULL", "NONE"):
            return None
        low = s.lower()
        if low in ("inf", "+inf", "infinity", "+infinity"):
            return cap_inf if cap_inf is not None else None
        if low in ("-inf", "-infinity"):
            return 0.0 if cap_inf is not None else None
        try:
            f = float(s)
            if math.isnan(f):
                return None
            if math.isinf(f):
                return (cap_inf if f > 0 else 0.0) if cap_inf is not None else None
            return f
        except ValueError:
            return None
    return None


def to_int(val) -> int | None:
    f = to_float(val)
    if f is None:
        return None
    return int(round(f))


def to_bool_int(val, default: int | None = 0) -> int | None:
    if val is None:
        return default
    if isinstance(val, bool):
        return 1 if val else 0
    if isinstance(val, (int, float, np.number)):
        if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
            return default
        return 1 if val != 0 else 0
    if isinstance(val, str):
        s = val.strip().upper()
        if s in ("TRUE", "T", "1", "YES"):
            return 1
        if s in ("FALSE", "F", "0", "NO"):
            return 0
        if s in ("", "NA", "NAN", "NULL", "NONE"):
            return default
    return default


def to_str(val) -> str | None:
    if val is None:
        return None
    if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
        return None
    s = str(val).strip()
    if s == "" or s.upper() in ("NA", "NAN", "NULL", "NONE"):
        return None
    return s


def sanitize_json_val(val, col_name: str = ""):
    if val is None:
        return None
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, np.integer)):
        return int(val)
    if isinstance(val, (float, np.floating)):
        f = float(val)
        if math.isnan(f):
            return None
        if math.isinf(f):
            if col_name == "log10_hotspot_pval_min":
                return 300.0 if f > 0 else 0.0
            return None
        return round(f, 6)
    if isinstance(val, str):
        s = val.strip()
        if s == "" or s.upper() in ("NA", "NAN", "NULL", "NONE"):
            return None
        low = s.lower()
        if low in ("inf", "+inf", "infinity"):
            return 300.0 if col_name == "log10_hotspot_pval_min" else None
        if low in ("-inf", "-infinity"):
            return 0.0 if col_name == "log10_hotspot_pval_min" else None
        return s
    return str(val)


def strip_uniprot_eco(text: str | None) -> str | None:
    if not text:
        return None
    # Remove {ECO:...} evidence blocks
    cleaned = re.sub(r"\s*\{ECO:[^}]*\}", "", text)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    cleaned = re.sub(r"\s+([.;,])", r"\1", cleaned)
    return cleaned or None


def extract_recommended_protein_name(raw: str | None) -> str | None:
    if not raw:
        return None
    # UniProt format: "Recommended Name (Alt Name 1) (Alt Name 2) [Cleaved into: ...]"
    # Split before first " (" or " ["
    m = re.split(r"\s+[\(\[]", raw.strip(), maxsplit=1)
    return m[0].strip() if m and m[0].strip() else raw.strip()


FT_PATTERN = re.compile(
    r'(DOMAIN|REGION|MOTIF)\s+(\d+)\.\.(\d+)(?:;\s*/note="([^"]*)")?'
)


def parse_uniprot_features(ft_domain: str | None, ft_region: str | None, ft_motif: str | None) -> str:
    items = []
    for raw in (ft_domain, ft_region, ft_motif):
        if not raw:
            continue
        for m in FT_PATTERN.finditer(raw):
            ftype, start, end, note = m.group(1), int(m.group(2)), int(m.group(3)), m.group(4) or ""
            items.append({
                "type": ftype,
                "start": start,
                "end": end,
                "description": note.strip(),
            })
    items.sort(key=lambda x: (x["start"], x["end"], x["type"]))
    return json.dumps(items, ensure_ascii=False, allow_nan=False)


# ---------------------------------------------------------------------------
# Schema creation
# ---------------------------------------------------------------------------
SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
PRAGMA cache_size = -128000;

CREATE TABLE species (
    species_id INTEGER PRIMARY KEY,
    scientific_name TEXT NOT NULL,
    common_name TEXT NOT NULL,
    short_code TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    protein_count INTEGER DEFAULT 0,
    site_count INTEGER DEFAULT 0
);

CREATE TABLE ptm_types (
    ptm_type_id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    residues TEXT NOT NULL,
    mass_shift REAL,
    is_active INTEGER NOT NULL DEFAULT 1,
    site_count INTEGER DEFAULT 0
);

CREATE TABLE proteins (
    uniprot TEXT PRIMARY KEY,
    species_id INTEGER NOT NULL DEFAULT 9606,
    entry_name TEXT,
    gene_name TEXT,
    gene_synonyms TEXT,
    protein_name TEXT,
    length INTEGER,
    subcellular_location TEXT,
    function_summary TEXT,
    domains_json TEXT,
    site_count INTEGER DEFAULT 0,
    high_score_site_count INTEGER DEFAULT 0,
    max_functional_score REAL,
    cell_func_site_count INTEGER DEFAULT 0,
    ppi_reg_count INTEGER DEFAULT 0,
    variant_near_site_count INTEGER DEFAULT 0,
    known_substrate_count INTEGER DEFAULT 0
);

CREATE VIRTUAL TABLE proteins_fts USING fts5(
    uniprot,
    gene_name,
    gene_synonyms,
    entry_name,
    protein_name,
    content='proteins',
    content_rowid='rowid'
);

CREATE TABLE ptm_sites (
    site_id TEXT PRIMARY KEY,
    site_key TEXT NOT NULL,
    uniprot TEXT NOT NULL,
    species_id INTEGER NOT NULL DEFAULT 9606,
    ptm_type_id TEXT NOT NULL DEFAULT 'phosphorylation',
    position INTEGER NOT NULL,
    residue TEXT NOT NULL,
    surrounding_seq TEXT,
    functional_score REAL,
    is_known_psp INTEGER DEFAULT 0,
    spectral_counts INTEGER,
    biological_samples INTEGER,
    best_localization_prob REAL,
    best_pep REAL,
    is_disordered INTEGER,
    disopred_score REAL,
    accpro TEXT,
    sspro TEXT,
    is_hotspot INTEGER DEFAULT 0,
    log10_hotspot_pval_min REAL,
    is_interface INTEGER DEFAULT 0,
    intfc_ddg_max REAL,
    exp3d_ddg_max REAL,
    w0_mya REAL,
    w0_ancestor_name TEXT,
    w3_mya REAL,
    w3_ancestor_name TEXT,
    sift_min REAL,
    ev_epistatic REAL,
    netpho_max REAL,
    pwm_max REAL,
    adj_ptms_w21 INTEGER,
    pubmed_counts INTEGER,
    domain_uniprot TEXT,
    elm_motif TEXT,
    pillar_ms REAL,
    pillar_evolution REAL,
    pillar_structure REAL,
    pillar_regulation REAL,
    features_json TEXT,
    has_cell_func INTEGER DEFAULT 0,
    has_hc_cell_func INTEGER DEFAULT 0,
    hc_cell_funcs TEXT,
    ppi_reg_count INTEGER DEFAULT 0,
    has_interface_ppi INTEGER DEFAULT 0,
    kinase_count INTEGER DEFAULT 0,
    nearby_pathogenic_variants INTEGER DEFAULT 0
);

CREATE TABLE cellular_function_predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id TEXT NOT NULL,
    uniprot TEXT NOT NULL,
    position INTEGER NOT NULL,
    residue TEXT NOT NULL,
    process_slug TEXT NOT NULL,
    process_label TEXT NOT NULL,
    prediction_score REAL,
    is_high_confidence INTEGER DEFAULT 0,
    is_psp_known INTEGER DEFAULT 0
);

CREATE TABLE ppi_regulations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id TEXT NOT NULL,
    uniprot_x TEXT NOT NULL,
    gene_x TEXT,
    position INTEGER NOT NULL,
    residue TEXT NOT NULL,
    gene_y TEXT NOT NULL,
    uniprot_y TEXT,
    beta REAL NOT NULL,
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

CREATE TABLE disease_variants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uniprot TEXT NOT NULL,
    gene_name TEXT,
    position INTEGER NOT NULL,
    ref_aa TEXT,
    alt_aa TEXT,
    aa_change TEXT,
    variant_id TEXT,
    clinical_significance TEXT,
    dbsnp TEXT,
    disease_name TEXT,
    nearest_site_id TEXT,
    distance_to_site INTEGER
);

CREATE TABLE kinase_substrates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id TEXT NOT NULL,
    substrate_uniprot TEXT NOT NULL,
    position INTEGER NOT NULL,
    residue TEXT NOT NULL,
    enzyme_uniprot TEXT,
    enzyme_gene TEXT NOT NULL,
    modification TEXT,
    sources TEXT,
    references_pmids TEXT,
    curation_effort INTEGER,
    license_tier TEXT,
    effect TEXT
);

CREATE TABLE ptmsigdb_signatures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id TEXT NOT NULL,
    uniprot TEXT NOT NULL,
    position INTEGER NOT NULL,
    residue TEXT NOT NULL,
    signature_name TEXT NOT NULL,
    category TEXT NOT NULL,
    direction TEXT NOT NULL
);

CREATE TABLE api_cache (
    cache_key TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
"""

INDEX_SQL = """
CREATE INDEX idx_proteins_gene ON proteins(gene_name);
CREATE INDEX idx_proteins_species ON proteins(species_id);

CREATE INDEX idx_sites_uniprot ON ptm_sites(uniprot);
CREATE INDEX idx_sites_key ON ptm_sites(site_key);
CREATE INDEX idx_sites_score ON ptm_sites(functional_score DESC);
CREATE INDEX idx_sites_species_ptm ON ptm_sites(species_id, ptm_type_id);
CREATE INDEX idx_sites_filters ON ptm_sites(has_hc_cell_func, ppi_reg_count, is_hotspot, is_interface, nearby_pathogenic_variants);

CREATE INDEX idx_cfp_uniprot ON cellular_function_predictions(uniprot);
CREATE INDEX idx_cfp_site ON cellular_function_predictions(site_id);
CREATE INDEX idx_cfp_process_hc ON cellular_function_predictions(process_slug, is_high_confidence, prediction_score DESC);

CREATE INDEX idx_ppi_uniprot_x ON ppi_regulations(uniprot_x);
CREATE INDEX idx_ppi_uniprot_y ON ppi_regulations(uniprot_y);
CREATE INDEX idx_ppi_site ON ppi_regulations(site_id);

CREATE INDEX idx_var_uniprot ON disease_variants(uniprot);
CREATE INDEX idx_var_site ON disease_variants(nearest_site_id);

CREATE INDEX idx_ks_uniprot ON kinase_substrates(substrate_uniprot);
CREATE INDEX idx_ks_site ON kinase_substrates(site_id);
CREATE INDEX idx_ks_enzyme ON kinase_substrates(enzyme_uniprot);

CREATE INDEX idx_sig_uniprot ON ptmsigdb_signatures(uniprot);
CREATE INDEX idx_sig_site ON ptmsigdb_signatures(site_id);
"""


# ---------------------------------------------------------------------------
# Step 1: Seed species & ptm_types
# ---------------------------------------------------------------------------
def seed_reference_tables(conn: sqlite3.Connection) -> None:
    log("Seeding species and ptm_types...")
    conn.executemany(
        "INSERT INTO species (species_id, scientific_name, common_name, short_code, is_active) VALUES (?, ?, ?, ?, ?)",
        [
            (9606, "Homo sapiens", "Human", "HUMAN", 1),
            (10090, "Mus musculus", "Mouse", "MOUSE", 0),
            (559292, "Saccharomyces cerevisiae", "Yeast", "YEAST", 0),
            (7227, "Drosophila melanogaster", "Fruit fly", "DROME", 0),
        ],
    )
    conn.executemany(
        "INSERT INTO ptm_types (ptm_type_id, display_name, residues, mass_shift, is_active) VALUES (?, ?, ?, ?, ?)",
        [
            ("phosphorylation", "Phosphorylation", "S,T,Y", 79.9663, 1),
            ("acetylation", "Acetylation", "K", 42.0106, 0),
            ("ubiquitination", "Ubiquitination", "K", 114.0429, 0),
            ("methylation", "Methylation", "K,R", 14.0157, 0),
            ("glycosylation", "Glycosylation", "N,S,T", 203.0794, 0),
        ],
    )
    conn.commit()


# ---------------------------------------------------------------------------
# Step 2: Load UniProtKB Human Reviewed Proteome
# ---------------------------------------------------------------------------
def load_uniprot_proteins(conn: sqlite3.Connection):
    ensure_downloaded(UNIPROT_TSV_PATH, UNIPROT_URL)
    log(f"Loading UniProtKB human reviewed proteome from {UNIPROT_TSV_PATH}...")

    gene_to_uniprot = {}
    synonym_to_uniprot = {}
    uniprot_to_gene = {}
    known_uniprots = set()
    rows = []

    with open(UNIPROT_TSV_PATH, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f, delimiter="\t")
        for r in reader:
            acc = (r.get("Entry") or "").strip()
            if not acc:
                continue
            known_uniprots.add(acc)
            entry_name = to_str(r.get("Entry Name"))
            raw_genes = (r.get("Gene Names") or "").strip().split()
            gene_name = raw_genes[0] if raw_genes else None
            gene_synonyms = " ".join(raw_genes[1:]) if len(raw_genes) > 1 else None

            if gene_name:
                uniprot_to_gene[acc] = gene_name
            if gene_name and gene_name not in gene_to_uniprot:
                gene_to_uniprot[gene_name] = acc
            for syn in raw_genes[1:]:
                if syn not in synonym_to_uniprot:
                    synonym_to_uniprot[syn] = acc

            protein_name = extract_recommended_protein_name(to_str(r.get("Protein names")))
            length = to_int(r.get("Length"))

            subloc = to_str(r.get("Subcellular location [CC]"))
            if subloc:
                subloc = re.sub(r"^SUBCELLULAR LOCATION:\s*", "", subloc)
                subloc = strip_uniprot_eco(subloc)

            func = to_str(r.get("Function [CC]"))
            if func:
                func = re.sub(r"^FUNCTION:\s*", "", func)
                func = strip_uniprot_eco(func)

            domains_json = parse_uniprot_features(
                to_str(r.get("Domain [FT]")),
                to_str(r.get("Region")),
                to_str(r.get("Motif")),
            )

            rows.append((
                acc, 9606, entry_name, gene_name, gene_synonyms, protein_name,
                length, subloc, func, domains_json,
            ))

    conn.executemany(
        """
        INSERT INTO proteins (
            uniprot, species_id, entry_name, gene_name, gene_synonyms,
            protein_name, length, subcellular_location, function_summary, domains_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        rows,
    )
    conn.commit()
    log(f"Inserted {len(rows):,} reviewed human proteins.")
    return known_uniprots, gene_to_uniprot, synonym_to_uniprot, uniprot_to_gene


# ---------------------------------------------------------------------------
# Step 3: Load Ochoa 2020 (MOESM4 + MOESM5)
# ---------------------------------------------------------------------------
def compute_pillar_scores(df: pd.DataFrame) -> pd.DataFrame:
    """
    Compute 4 normalized pillar summary scores in [0, 1] per phosphosite using
    mean rank-percentiles of the relevant Ochoa 2020 features.
    """
    log("Computing 4-pillar rank-percentile composite scores...")

    def num_series(col: str, cap_inf: float | None = None) -> pd.Series:
        s = pd.to_numeric(df[col], errors="coerce")
        if cap_inf is not None:
            s = s.replace([np.inf], cap_inf).replace([-np.inf], 0.0)
        else:
            s = s.replace([np.inf, -np.inf], np.nan)
        return s

    def pct(s: pd.Series, ascending: bool = True) -> pd.Series:
        return s.rank(pct=True, ascending=ascending, na_option="keep")

    # 1. MS Evidence pillar
    ms_parts = pd.DataFrame({
        "bio": pct(num_series("biological_samples"), ascending=True),
        "spec": pct(num_series("spectralcounts"), ascending=True),
        "loc": pct(num_series("best_localization_prob"), ascending=True),
        "pep": pct(num_series("best_PEP"), ascending=False),  # lower PEP = better
        "pub": pct(num_series("pubmed_counts"), ascending=True),
    })
    pillar_ms = ms_parts.mean(axis=1, skipna=True)

    # 2. Evolutionary Conservation pillar
    evo_parts = pd.DataFrame({
        "w0": pct(num_series("w0_mya"), ascending=True),
        "w3": pct(num_series("w3_mya"), ascending=True),
        "sift": pct(num_series("sift_min_score"), ascending=False),  # lower SIFT = more constrained
        "ev": pct(num_series("EV_mean_prediction_epistatic"), ascending=False),  # more negative = more constrained
    })
    pillar_evo = evo_parts.mean(axis=1, skipna=True)

    # 3. Structural Context pillar
    is_intfc = df["isInterface"].map(lambda v: 1.0 if to_bool_int(v, 0) == 1 else 0.0)
    is_hot = df["isHotspot"].map(lambda v: 1.0 if to_bool_int(v, 0) == 1 else 0.0)
    struct_parts = pd.DataFrame({
        "hot_p": pct(num_series("log10_hotspot_pval_min", cap_inf=300.0), ascending=True),
        "intfc_ddg": pct(num_series("intfc_max_max_ddG_prob"), ascending=True),
        "exp3d_ddg": pct(num_series("exp3d_max_ddG_prob"), ascending=True),
        "order": pct(num_series("disopred_score"), ascending=False),
        "is_intfc": is_intfc,
        "is_hot": is_hot,
    })
    pillar_struct = struct_parts.mean(axis=1, skipna=True)

    # 4. Regulatory Context pillar
    is_elm_kin = df["isELMkinaseMotif"].map(lambda v: 1.0 if to_bool_int(v, 0) == 1 else np.nan)
    reg_parts = pd.DataFrame({
        "adj": pct(num_series("adj_ptms_w21"), ascending=True),
        "netpho": pct(num_series("netpho_max_all"), ascending=True),
        "pwm": pct(num_series("PWM_max_mss"), ascending=True),
        "pwm_n": pct(num_series("PWM_nkinTop005"), ascending=True),
        "q5": pct(num_series("quant_top5"), ascending=True),
        "coreg": pct(num_series("ptmdb_coreg_kinases_len"), ascending=True),
        "elm_kin": is_elm_kin,
    })
    pillar_reg = reg_parts.mean(axis=1, skipna=True)

    return pd.DataFrame({
        "pillar_ms": pillar_ms.round(4),
        "pillar_evolution": pillar_evo.round(4),
        "pillar_structure": pillar_struct.round(4),
        "pillar_regulation": pillar_reg.round(4),
    })


def load_ochoa_sites():
    log(f"Reading MOESM5 functional scores from {MOESM5_PATH}...")
    wb5 = openpyxl.load_workbook(MOESM5_PATH, read_only=True, data_only=True)
    ws5 = wb5["functional_score"]
    func_scores = {}
    it5 = ws5.iter_rows(values_only=True)
    next(it5)  # header
    for row in it5:
        if not row or row[0] is None or row[1] is None:
            continue
        uniprot = str(row[0]).strip()
        pos = to_int(row[1])
        score = to_float(row[2])
        if pos is not None and score is not None:
            func_scores[(uniprot, pos)] = score
    wb5.close()
    log(f"Loaded {len(func_scores):,} Ochoa functional scores.")

    log(f"Reading MOESM4 known_regulatory_PSP from {MOESM4_PATH}...")
    wb4 = openpyxl.load_workbook(MOESM4_PATH, read_only=True, data_only=True)
    ws_psp = wb4["known_regulatory_PSP"]
    psp_set = set()
    it_psp = ws_psp.iter_rows(values_only=True)
    next(it_psp)  # comment row
    next(it_psp)  # header row
    for row in it_psp:
        if not row or row[0] is None or row[1] is None:
            continue
        uniprot = str(row[0]).strip()
        pos = to_int(row[1])
        if pos is not None:
            psp_set.add((uniprot, pos))
    log(f"Loaded {len(psp_set):,} known regulatory PSP sites.")

    log("Reading MOESM4 annotated_phosphoproteome (streaming openpyxl)...")
    ws_ann = wb4["annotated_phosphoproteome"]
    it_ann = ws_ann.iter_rows(values_only=True)
    headers = [str(h).strip() for h in next(it_ann)]
    raw_rows = list(it_ann)
    wb4.close()
    log(f"Read {len(raw_rows):,} rows x {len(headers)} cols from annotated_phosphoproteome.")

    df = pd.DataFrame(raw_rows, columns=headers)
    pillars = compute_pillar_scores(df)

    # Build dict keyed by (uniprot, position) -> site record
    sites = {}
    extra_protein_lengths = {}
    col_idx = {c: i for i, c in enumerate(headers)}
    curated_present = [(c, col_idx[c]) for c in CURATED_OCHOA_COLS if c in col_idx]
    elm_cols = [col_idx[c] for c in ("elm_CLV", "elm_DEG", "elm_DOC", "elm_LIG", "elm_MOD", "elm_TRG") if c in col_idx]

    p_ms_arr = pillars["pillar_ms"].tolist()
    p_evo_arr = pillars["pillar_evolution"].tolist()
    p_str_arr = pillars["pillar_structure"].tolist()
    p_reg_arr = pillars["pillar_regulation"].tolist()

    for idx, row in enumerate(raw_rows):
        uniprot = to_str(row[col_idx["uniprot"]])
        pos = to_int(row[col_idx["position"]])
        res = to_str(row[col_idx["residue"]])
        if not uniprot or pos is None or not res:
            continue
        res = res.upper()

        plen = to_int(row[col_idx["prot_length"]])
        if plen and uniprot not in extra_protein_lengths:
            extra_protein_lengths[uniprot] = plen

        # Combine ELM motifs
        elm_vals = []
        for ei in elm_cols:
            v = to_str(row[ei])
            if v:
                elm_vals.append(v)
        elm_motif = "; ".join(elm_vals) if elm_vals else None

        # Curated JSON
        feat_dict = {}
        for cname, ci in curated_present:
            sv = sanitize_json_val(row[ci], cname)
            if sv is not None:
                feat_dict[cname] = sv
        features_json = json.dumps(feat_dict, ensure_ascii=False, allow_nan=False)

        intfc_ddg = to_float(row[col_idx["intfc_max_max_ddG_prob"]])
        if intfc_ddg is None:
            intfc_ddg = to_float(row[col_idx["intfc_max_mean_ddG_prob"]])

        site_key = f"{uniprot}_{res}{pos}"
        site_id = f"{site_key}_phosphorylation"

        sites[(uniprot, pos)] = {
            "site_id": site_id,
            "site_key": site_key,
            "uniprot": uniprot,
            "position": pos,
            "residue": res,
            "surrounding_seq": None,
            "functional_score": func_scores.get((uniprot, pos)),
            "is_known_psp": 1 if (uniprot, pos) in psp_set else 0,
            "spectral_counts": to_int(row[col_idx["spectralcounts"]]),
            "biological_samples": to_int(row[col_idx["biological_samples"]]),
            "best_localization_prob": to_float(row[col_idx["best_localization_prob"]]),
            "best_pep": to_float(row[col_idx["best_PEP"]]),
            "is_disordered": to_bool_int(row[col_idx["is_disopred"]], default=None),
            "disopred_score": to_float(row[col_idx["disopred_score"]]),
            "accpro": to_str(row[col_idx["ACCpro"]]),
            "sspro": to_str(row[col_idx["SSpro"]]),
            "is_hotspot": to_bool_int(row[col_idx["isHotspot"]], default=0),
            "log10_hotspot_pval_min": to_float(row[col_idx["log10_hotspot_pval_min"]], cap_inf=300.0),
            "is_interface": to_bool_int(row[col_idx["isInterface"]], default=0),
            "intfc_ddg_max": intfc_ddg,
            "exp3d_ddg_max": to_float(row[col_idx["exp3d_max_ddG_prob"]]),
            "w0_mya": to_float(row[col_idx["w0_mya"]]),
            "w0_ancestor_name": to_str(row[col_idx["w0_ancestor_name"]]),
            "w3_mya": to_float(row[col_idx["w3_mya"]]),
            "w3_ancestor_name": to_str(row[col_idx["w3_ancestor_name"]]),
            "sift_min": to_float(row[col_idx["sift_min_score"]]),
            "ev_epistatic": to_float(row[col_idx["EV_mean_prediction_epistatic"]]),
            "netpho_max": to_float(row[col_idx["netpho_max_all"]]),
            "pwm_max": to_float(row[col_idx["PWM_max_mss"]]),
            "adj_ptms_w21": to_int(row[col_idx["adj_ptms_w21"]]),
            "pubmed_counts": to_int(row[col_idx["pubmed_counts"]]),
            "domain_uniprot": to_str(row[col_idx["domain_uniprot"]]),
            "elm_motif": elm_motif,
            "pillar_ms": to_float(p_ms_arr[idx]),
            "pillar_evolution": to_float(p_evo_arr[idx]),
            "pillar_structure": to_float(p_str_arr[idx]),
            "pillar_regulation": to_float(p_reg_arr[idx]),
            "features_json": features_json,
            "has_cell_func": 0,
            "has_hc_cell_func": 0,
            "hc_cell_funcs": None,
            "ppi_reg_count": 0,
            "has_interface_ppi": 0,
            "kinase_count": 0,
            "nearby_pathogenic_variants": 0,
        }

    log(f"Prepared {len(sites):,} Ochoa phosphosites.")
    return sites, extra_protein_lengths


def make_empty_site(uniprot: str, pos: int, res: str, functional_score=None, surrounding_seq=None) -> dict:
    site_key = f"{uniprot}_{res}{pos}"
    return {
        "site_id": f"{site_key}_phosphorylation",
        "site_key": site_key,
        "uniprot": uniprot,
        "position": pos,
        "residue": res,
        "surrounding_seq": surrounding_seq,
        "functional_score": functional_score,
        "is_known_psp": 0,
        "spectral_counts": None,
        "biological_samples": None,
        "best_localization_prob": None,
        "best_pep": None,
        "is_disordered": None,
        "disopred_score": None,
        "accpro": None,
        "sspro": None,
        "is_hotspot": 0,
        "log10_hotspot_pval_min": None,
        "is_interface": 0,
        "intfc_ddg_max": None,
        "exp3d_ddg_max": None,
        "w0_mya": None,
        "w0_ancestor_name": None,
        "w3_mya": None,
        "w3_ancestor_name": None,
        "sift_min": None,
        "ev_epistatic": None,
        "netpho_max": None,
        "pwm_max": None,
        "adj_ptms_w21": None,
        "pubmed_counts": None,
        "domain_uniprot": None,
        "elm_motif": None,
        "pillar_ms": None,
        "pillar_evolution": None,
        "pillar_structure": None,
        "pillar_regulation": None,
        "features_json": None,
        "has_cell_func": 0,
        "has_hc_cell_func": 0,
        "hc_cell_funcs": None,
        "ppi_reg_count": 0,
        "has_interface_ppi": 0,
        "kinase_count": 0,
        "nearby_pathogenic_variants": 0,
    }


# ---------------------------------------------------------------------------
# Step 4: Merge van Gerwen et al. 2026 (Table_S4)
# ---------------------------------------------------------------------------
SITE_PARSE_RE = re.compile(r"^([A-Za-z0-9\-]+)_([STY])(\d+)$")


def merge_van_gerwen(sites: dict):
    log(f"Reading van Gerwen 2026 cellular function predictions from {TABLE_S4_PATH}...")
    df = pd.read_excel(TABLE_S4_PATH, sheet_name="PhosphositePredictions")
    cfp_rows = []
    added_sites = 0

    for _, row in df.iterrows():
        raw_site = to_str(row.get("uniprot_site"))
        if not raw_site:
            continue
        m = SITE_PARSE_RE.match(raw_site)
        if not m:
            continue
        uniprot, res, pos = m.group(1), m.group(2), int(m.group(3))
        seq = to_str(row.get("Surrounding sequence"))
        ochoa_score = to_float(row.get("Phosphosite functional score (Ochoa 2020)"))

        key = (uniprot, pos)
        if key not in sites:
            sites[key] = make_empty_site(uniprot, pos, res, functional_score=ochoa_score, surrounding_seq=seq)
            added_sites += 1
        else:
            if seq:
                sites[key]["surrounding_seq"] = seq
            if sites[key]["functional_score"] is None and ochoa_score is not None:
                sites[key]["functional_score"] = ochoa_score

        site_id = sites[key]["site_id"]
        site_res = sites[key]["residue"]

        hc_slugs = []
        any_scored = False
        for slug, label, col_score, col_hc, col_psp in CELL_PROCESSES:
            pred = to_float(row.get(col_score))  # preserve None (SQL NULL) when NaN
            is_hc = to_bool_int(row.get(col_hc), default=0)
            is_psp = to_bool_int(row.get(col_psp), default=0)
            if pred is not None:
                any_scored = True
            if is_hc == 1:
                hc_slugs.append(slug)
            if is_psp == 1:
                sites[key]["is_known_psp"] = 1
            cfp_rows.append((
                site_id, uniprot, pos, site_res,
                slug, label, pred, is_hc, is_psp,
            ))

        if any_scored or hc_slugs:
            sites[key]["has_cell_func"] = 1
        if hc_slugs:
            sites[key]["has_hc_cell_func"] = 1
            sites[key]["hc_cell_funcs"] = ",".join(hc_slugs)

    log(f"Processed {len(df):,} van Gerwen sites -> {len(cfp_rows):,} normalized prediction rows ({added_sites} new sites).")
    return cfp_rows


# ---------------------------------------------------------------------------
# Step 5: Merge Ogata et al. 2026 (media-1.csv)
# ---------------------------------------------------------------------------
PSITE_RE = re.compile(r"^([A-Za-z])(\d+)$")


def resolve_uniprot_y(
    uniprot_x: str,
    gene_y: str,
    interaction_id: str | None,
    gene_to_uniprot: dict,
    synonym_to_uniprot: dict,
) -> str | None:
    if interaction_id and "_" in interaction_id:
        parts = interaction_id.split("_")
        if len(parts) == 2:
            p1, p2 = parts[0].strip(), parts[1].strip()
            if p1 == uniprot_x and p2 != uniprot_x:
                return p2
            if p2 == uniprot_x and p1 != uniprot_x:
                return p1
            if p1 == uniprot_x and p2 == uniprot_x:
                return p1
            # Neither exact match (e.g. isoform), try gene lookup first then fallback
            if gene_y in gene_to_uniprot:
                return gene_to_uniprot[gene_y]
            return p2 if p1 != uniprot_x else p1
    if gene_y in gene_to_uniprot:
        return gene_to_uniprot[gene_y]
    if gene_y in synonym_to_uniprot:
        return synonym_to_uniprot[gene_y]
    return None


def merge_ogata_ppi(sites: dict, gene_to_uniprot: dict, synonym_to_uniprot: dict):
    log(f"Reading Ogata 2026 PPI regulations from {OGATA_CSV_PATH}...")
    df = pd.read_csv(OGATA_CSV_PATH, low_memory=False)
    ppi_rows = []
    added_sites = 0
    extra_protein_genes = {}
    extra_protein_lengths = {}
    site_ppi_counts = defaultdict(int)
    site_has_if_ppi = defaultdict(int)

    for _, row in df.iterrows():
        uniprot_x = to_str(row.get("protein_x_accnum"))
        psite_raw = to_str(row.get("pSite_on_protein_x"))
        gene_y = to_str(row.get("protein_y_gene"))
        beta = to_float(row.get("beta"))
        fdr = to_float(row.get("fdr"))
        if not uniprot_x or not psite_raw or not gene_y or beta is None or fdr is None:
            continue

        m = PSITE_RE.match(psite_raw)
        if not m:
            continue
        res, pos = m.group(1).upper(), int(m.group(2))
        gene_x = to_str(row.get("protein_x_gene"))
        if gene_x and uniprot_x not in extra_protein_genes:
            extra_protein_genes[uniprot_x] = gene_x
        len_x = to_int(row.get("Len_protein_x"))
        if len_x and uniprot_x not in extra_protein_lengths:
            extra_protein_lengths[uniprot_x] = len_x

        # Extract 15-mer surrounding seq from idx if available (e.g. LUZP1_S659_SGREKPDSDDDLDIA_ENSG...)
        surr_seq = to_str(row.get("SITE_+/-7_AA"))
        if not surr_seq:
            idx_val = to_str(row.get("idx"))
            if idx_val:
                idx_parts = idx_val.split("_")
                if len(idx_parts) >= 3 and len(idx_parts[2]) == 15 and idx_parts[2].isalpha():
                    surr_seq = idx_parts[2].upper()

        fscore = to_float(row.get("functional_score"))
        key = (uniprot_x, pos)
        if key not in sites:
            sites[key] = make_empty_site(uniprot_x, pos, res, functional_score=fscore, surrounding_seq=surr_seq)
            added_sites += 1
        else:
            if sites[key]["surrounding_seq"] is None and surr_seq:
                sites[key]["surrounding_seq"] = surr_seq
            if sites[key]["functional_score"] is None and fscore is not None:
                sites[key]["functional_score"] = fscore

        site_id = sites[key]["site_id"]
        site_res = sites[key]["residue"]
        interaction_id = to_str(row.get("interaction_id"))
        uniprot_y = resolve_uniprot_y(uniprot_x, gene_y, interaction_id, gene_to_uniprot, synonym_to_uniprot)

        is_direct_if = to_bool_int(row.get("direct_if?"), default=0)
        is_other_if = to_bool_int(row.get("others_if?"), default=0)
        is_if_psite = to_bool_int(row.get("interface_psite"), default=0)
        is_loc = to_bool_int(row.get("localization?"), default=0)

        ppi_rows.append((
            site_id,
            uniprot_x,
            gene_x,
            pos,
            site_res,
            gene_y,
            uniprot_y,
            beta,
            fdr,
            to_float(row.get("pdockq")),
            interaction_id,
            to_str(row.get("interfaces_1")),
            to_str(row.get("interfaces_2")),
            is_direct_if,
            is_other_if,
            is_if_psite,
            is_loc,
            to_str(row.get("ON_FUNCTION")),
            to_str(row.get("ON_PROCESS")),
            to_str(row.get("ON_PROT_INTERACT")),
            to_str(row.get("NOTES")),
            to_str(row.get("PMIDs")),
        ))

        site_ppi_counts[key] += 1
        if is_direct_if == 1 or is_if_psite == 1:
            site_has_if_ppi[key] = 1

    for key, cnt in site_ppi_counts.items():
        sites[key]["ppi_reg_count"] = cnt
        sites[key]["has_interface_ppi"] = site_has_if_ppi[key]

    resolved_y = sum(1 for r in ppi_rows if r[6] is not None)
    log(
        f"Processed {len(ppi_rows):,} Ogata PPI rows ({added_sites} Ogata-only sites added to ptm_sites; "
        f"uniprot_y resolved for {resolved_y:,}/{len(ppi_rows):,})."
    )
    return ppi_rows, extra_protein_genes, extra_protein_lengths


# ---------------------------------------------------------------------------
# Step 6: Ensure any non-reviewed UniProt accessions in sites/PPI exist in proteins
# ---------------------------------------------------------------------------
def insert_missing_proteins(
    conn: sqlite3.Connection,
    known_uniprots: set,
    sites: dict,
    extra_lengths: dict,
    extra_genes: dict,
) -> None:
    missing = set()
    for (u, _) in sites.keys():
        if u not in known_uniprots:
            missing.add(u)
    if not missing:
        return
    rows = []
    for u in sorted(missing):
        rows.append((
            u,
            9606,
            None,
            extra_genes.get(u),
            None,
            None,
            extra_lengths.get(u),
            None,
            None,
            "[]",
        ))
        known_uniprots.add(u)
    conn.executemany(
        """
        INSERT OR IGNORE INTO proteins (
            uniprot, species_id, entry_name, gene_name, gene_synonyms,
            protein_name, length, subcellular_location, function_summary, domains_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        rows,
    )
    conn.commit()
    log(f"Added {len(rows):,} non-reviewed/archived protein stubs referenced by PTM sites.")


# ---------------------------------------------------------------------------
# Step 7: Load UniProt humsavar.txt (±7 aa around phosphosites)
# ---------------------------------------------------------------------------
HGVS_RE = re.compile(r"^p\.([A-Z][a-z]{2})(\d+)([A-Z][a-z]{2})$")


def load_humsavar_variants(conn: sqlite3.Connection, sites: dict) -> None:
    ensure_downloaded(HUMSAVAR_PATH, HUMSAVAR_URL)
    log(f"Parsing UniProt humsavar.txt from {HUMSAVAR_PATH}...")

    # Group site positions by uniprot for fast ±7 aa lookup
    prot_sites = defaultdict(list)
    for (uniprot, pos), srec in sites.items():
        prot_sites[uniprot].append((pos, srec["site_id"]))
    for u in prot_sites:
        prot_sites[u].sort()

    var_rows = []
    site_pathogenic_counts = defaultdict(int)
    total_parsed = 0

    with open(HUMSAVAR_PATH, "r", encoding="utf-8", errors="replace") as f:
        in_table = False
        for line in f:
            if not in_table:
                if line.startswith("_________"):
                    in_table = True
                continue
            if not line.strip() or line.startswith("---"):
                continue
            parts = line.rstrip("\n").split(None, 6)
            if len(parts) < 6:
                continue
            gene_name = parts[0] if parts[0] != "-" else None
            uniprot = parts[1].strip()
            variant_id = parts[2].strip()
            aa_change = parts[3].strip()
            clin_sig = parts[4].strip()
            dbsnp = parts[5].strip() if parts[5].strip() != "-" else None
            disease_name = parts[6].strip() if len(parts) > 6 and parts[6].strip() != "-" else None

            m = HGVS_RE.match(aa_change)
            if not m:
                continue
            total_parsed += 1
            if uniprot not in prot_sites:
                continue

            ref_aa = AA3_TO_1.get(m.group(1), m.group(1))
            var_pos = int(m.group(2))
            alt_aa = AA3_TO_1.get(m.group(3), m.group(3))

            # Find all sites within ±7 aa and the nearest site
            nearest_sid = None
            nearest_dist = None
            for spos, sid in prot_sites[uniprot]:
                dist = var_pos - spos
                if abs(dist) <= 7:
                    if clin_sig == "LP/P":
                        site_pathogenic_counts[(uniprot, spos)] += 1
                    if nearest_dist is None or abs(dist) < abs(nearest_dist):
                        nearest_dist = dist
                        nearest_sid = sid

            if nearest_sid is not None:
                var_rows.append((
                    uniprot, gene_name, var_pos, ref_aa, alt_aa,
                    aa_change, variant_id, clin_sig, dbsnp, disease_name,
                    nearest_sid, nearest_dist,
                ))

    for key, cnt in site_pathogenic_counts.items():
        sites[key]["nearby_pathogenic_variants"] = cnt

    conn.executemany(
        """
        INSERT INTO disease_variants (
            uniprot, gene_name, position, ref_aa, alt_aa,
            aa_change, variant_id, clinical_significance, dbsnp, disease_name,
            nearest_site_id, distance_to_site
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        var_rows,
    )
    conn.commit()
    log(
        f"Parsed {total_parsed:,} humsavar variants -> inserted {len(var_rows):,} variants "
        f"within ±7 aa of phosphosites ({len(site_pathogenic_counts):,} sites with LP/P variants)."
    )


# ---------------------------------------------------------------------------
# Step 8: Load License-Clean Kinase-Substrate Links
#   (OmniPath Clean Tier 1+2 + Live SIGNOR CC-BY + UniProtKB ft_mod_res CC-BY)
#   ZERO PhosphoSitePlus, ZERO KEA/dbPTM, ZERO NLP text-mining
# ---------------------------------------------------------------------------
OMNIPATH_TIER1_LEAVES = {
    "SIGNOR",
    "SIGNOR_ProtMapper",
    "NCI-PID_ProtMapper",
    "Reactome_ProtMapper",
    "BEL-Large-Corpus_ProtMapper",
}
OMNIPATH_TIER2_LEAVES = {
    "DEPOD",
    "PhosphoNetworks",
    "HPRD",
    "HPRD_MIMP",
    "phosphoELM",
    "phosphoELM_MIMP",
    "Li2012",
}
OMNIPATH_LEAF_CANONICAL = {
    "SIGNOR": "SIGNOR",
    "SIGNOR_ProtMapper": "SIGNOR",
    "NCI-PID_ProtMapper": "NCI-PID",
    "Reactome_ProtMapper": "Reactome",
    "BEL-Large-Corpus_ProtMapper": "BEL-Large-Corpus",
    "DEPOD": "DEPOD",
    "PhosphoNetworks": "PhosphoNetworks",
    "HPRD": "HPRD",
    "HPRD_MIMP": "HPRD",
    "phosphoELM": "phosphoELM",
    "phosphoELM_MIMP": "phosphoELM",
    "Li2012": "Li2012",
}
CLEAN_OMNIPATH_REF_PREFIXES = {
    "SIGNOR", "HPRD", "phosphoELM", "DEPOD",
    "Reactome", "NCI-PID", "BEL-Large-Corpus", "PhosphoNetworks", "Li2012",
}
PERMISSIVE_CANONICAL_SOURCES = {
    "SIGNOR_Live", "SIGNOR", "UniProtKB",
    "Reactome", "NCI-PID", "BEL-Large-Corpus",
}
SOURCE_ORDER = [
    "SIGNOR_Live", "SIGNOR", "UniProtKB", "Reactome", "NCI-PID", "BEL-Large-Corpus",
    "DEPOD", "PhosphoNetworks", "HPRD", "phosphoELM", "Li2012",
]
SOURCE_RANK = {name: i for i, name in enumerate(SOURCE_ORDER)}

SIGNOR_RES_RE = re.compile(r"^(Ser|Thr|Tyr)\s*(\d+)$", re.IGNORECASE)
UNIPROT_MOD_RES_RE = re.compile(
    r'MOD_RES\s+(\d+);\s*/note="([^"]+)"(?:;\s*/evidence="([^"]+)")?'
)
UNIPROT_BY_RE = re.compile(r";\s*by\s+([^;]+)", re.IGNORECASE)
UNIPROT_PMID_RE = re.compile(r"PubMed:(\d+)")

UNIPROT_KINASE_ALIASES = {
    "GSK3-BETA": "GSK3B",
    "GSK3BETA": "GSK3B",
    "GSK3-ALPHA": "GSK3A",
    "GSK3ALPHA": "GSK3A",
    "IKK-BETA": "IKBKB",
    "IKK-ALPHA": "CHUK",
    "PKC-ALPHA": "PRKCA",
    "PKC-BETA": "PRKCB",
    "PKC-DELTA": "PRKCD",
    "PKC-EPSILON": "PRKCE",
    "PKC-ETA": "PRKCH",
    "PKC-GAMMA": "PRKCG",
    "PKC-THETA": "PRKCQ",
    "PKC-ZETA": "PRKCZ",
    "PKC-IOTA": "PRKCI",
    "P38-ALPHA": "MAPK14",
    "P38-BETA": "MAPK11",
    "P38-GAMMA": "MAPK12",
    "P38-DELTA": "MAPK13",
    "CK1-ALPHA": "CSNK1A1",
    "CK1-DELTA": "CSNK1D",
    "CK1-EPSILON": "CSNK1E",
    "CK2-ALPHA": "CSNK2A1",
    "CK2-ALPHA'": "CSNK2A2",
    "CAMKII-ALPHA": "CAMK2A",
    "CAMKII-BETA": "CAMK2B",
    "CAMKII-DELTA": "CAMK2D",
    "CAMKII-GAMMA": "CAMK2G",
    "DNA-PK": "PRKDC",
    "DNAPK": "PRKDC",
    "MTORC1": "MTOR",
    "MTORC2": "MTOR",
    "CDK1/CYCLIN B": "CDK1",
    "CDK2/CYCLIN A": "CDK2",
    "CDK2/CYCLIN E": "CDK2",
}

AMBIGUOUS_KINASE_FAMILIES = {
    "PKA", "PKC", "CK1", "CK2", "AMPK", "MAPK", "GSK3", "CAMKII", "CAMK2",
    "IKK", "ERK", "JNK", "P38", "PAK", "PLK", "AURK", "PIM", "RSK", "S6K",
    "ROCK", "CDK", "AKT", "PKB", "JAK", "PIM", "DYRK", "GRK", "HIPK", "NEK",
}


def _resolve_uniprot_kinase_phrase(
    phrase: str,
    substrate_uniprot: str,
    gene_upper_to_uniprot: dict[str, str],
    syn_upper_to_uniprot: dict[str, str],
    uniprot_to_gene: dict[str, str],
) -> list[tuple[str, str]]:
    """Resolve a UniProt MOD_RES 'by <phrase>' string to [(enzyme_uniprot, enzyme_gene), ...]."""
    cleaned = re.sub(
        r"\s*\((?:probable|by similarity|in vitro|in vivo)\)\s*",
        "",
        phrase,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r"\s+(?:in vitro|in vivo|by similarity|probable)$",
        "",
        cleaned.strip(),
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"^(?:host|viral)\s+", "", cleaned.strip(), flags=re.IGNORECASE)
    if not cleaned:
        return []

    resolved: list[tuple[str, str]] = []
    seen_u: set[str] = set()

    parts = re.split(r"\s*,\s*|\s+and\s+|\s+or\s+", cleaned, flags=re.IGNORECASE)
    for part in parts:
        tok = part.strip(" .")
        if not tok:
            continue
        low = tok.lower()
        if "autocatalysis" in low or "autophosphorylation" in low:
            if substrate_uniprot not in seen_u:
                seen_u.add(substrate_uniprot)
                resolved.append((substrate_uniprot, uniprot_to_gene.get(substrate_uniprot, substrate_uniprot)))
            continue

        # Try alias match on full token first
        up_full = tok.upper()
        if up_full in UNIPROT_KINASE_ALIASES:
            mapped_gene = UNIPROT_KINASE_ALIASES[up_full]
            eu = gene_upper_to_uniprot.get(mapped_gene)
            if eu and eu not in seen_u:
                seen_u.add(eu)
                resolved.append((eu, uniprot_to_gene.get(eu, mapped_gene)))
            continue

        # Split slash-separated names like "PKB/AKT1", "STK4/MST1", "PKC/PRKCA"
        slash_candidates = [c.strip() for c in tok.split("/") if c.strip()]
        found_u = None

        # Pass 1: exact official gene symbol or explicit alias
        for cand in slash_candidates:
            uc = cand.upper()
            if uc in UNIPROT_KINASE_ALIASES:
                uc = UNIPROT_KINASE_ALIASES[uc]
            if uc in gene_upper_to_uniprot:
                found_u = gene_upper_to_uniprot[uc]
                break

        # Pass 2: UniProt gene synonym (excluding ambiguous family names)
        if not found_u:
            for cand in slash_candidates:
                uc = cand.upper()
                if uc in AMBIGUOUS_KINASE_FAMILIES:
                    continue
                if uc in syn_upper_to_uniprot:
                    found_u = syn_upper_to_uniprot[uc]
                    break

        if found_u and found_u not in seen_u:
            seen_u.add(found_u)
            resolved.append((found_u, uniprot_to_gene.get(found_u, found_u)))

    return resolved


def load_clean_kinase_substrates(
    conn: sqlite3.Connection,
    sites: dict,
    gene_to_uniprot: dict,
    synonym_to_uniprot: dict,
    uniprot_to_gene: dict,
) -> None:
    ensure_downloaded(OMNIPATH_PATH, OMNIPATH_URL)
    ensure_downloaded(SIGNOR_PATH, SIGNOR_URL)
    ensure_downloaded(UNIPROT_MOD_RES_PATH, UNIPROT_MOD_RES_URL)

    gene_upper_to_uniprot = {k.upper(): v for k, v in gene_to_uniprot.items()}
    syn_upper_to_uniprot = {k.upper(): v for k, v in synonym_to_uniprot.items()}

    # Merged records keyed by (enzyme_uniprot, substrate_uniprot, position, modification)
    merged: dict[tuple[str, str, int, str], dict] = {}

    def add_link(
        sub_u: str,
        pos: int,
        enz_u: str,
        enz_gene: str,
        mod: str,
        clean_sources: list[str],
        pmids: list[str],
        effect: str | None = None,
    ) -> None:
        key = (sub_u, pos)
        if key not in sites:
            return
        dedup_key = (enz_u, sub_u, pos, mod)
        rec = merged.get(dedup_key)
        if rec is None:
            srec = sites[key]
            rec = {
                "site_id": srec["site_id"],
                "substrate_uniprot": sub_u,
                "position": pos,
                "residue": srec["residue"],
                "enzyme_uniprot": enz_u,
                "enzyme_gene": enz_gene,
                "modification": mod,
                "sources": set(),
                "pmids": set(),
                "effects": defaultdict(int),
            }
            merged[dedup_key] = rec
        rec["sources"].update(clean_sources)
        for p in pmids:
            if p and p.isdigit():
                rec["pmids"].add(p)
        if effect:
            rec["effects"][effect] += 1

    # 1) OmniPath Clean Leaf Filtering (Tier 1 Permissive + Tier 2 Academic Clean)
    log(f"Parsing OmniPath clean curated leaves from {OMNIPATH_PATH}...")
    op_kept = 0
    op_dropped = 0
    with open(OMNIPATH_PATH, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f, delimiter="\t")
        for r in reader:
            mod = to_str(r.get("modification"))
            if mod not in ("phosphorylation", "dephosphorylation"):
                continue
            sub_u_raw = to_str(r.get("substrate"))
            pos = to_int(r.get("residue_offset"))
            if not sub_u_raw or pos is None:
                continue
            sub_u = sub_u_raw if (sub_u_raw, pos) in sites else sub_u_raw.split("-")[0]
            if (sub_u, pos) not in sites:
                continue

            raw_sources = [s.strip() for s in (r.get("sources") or "").split(";") if s.strip()]
            clean_sources = []
            for s in raw_sources:
                canon = OMNIPATH_LEAF_CANONICAL.get(s)
                if canon:
                    clean_sources.append(canon)
            if not clean_sources:
                op_dropped += 1
                continue

            enz_raw = to_str(r.get("enzyme"))
            if not enz_raw:
                continue
            enz_u = enz_raw.split("-")[0]
            enz_gene = uniprot_to_gene.get(enz_u) or to_str(r.get("enzyme_genesymbol")) or enz_u

            clean_pmids = []
            for ref in (r.get("references") or "").split(";"):
                ref = ref.strip()
                if not ref:
                    continue
                if ":" in ref:
                    prefix, pid = ref.split(":", 1)
                    if prefix in CLEAN_OMNIPATH_REF_PREFIXES and pid.isdigit():
                        clean_pmids.append(pid)
                elif ref.isdigit():
                    clean_pmids.append(ref)

            add_link(sub_u, pos, enz_u, enz_gene, mod, clean_sources, clean_pmids)
            op_kept += 1
    log(f"OmniPath clean filter: kept {op_kept:,} matched rows, excluded {op_dropped:,} PSP/KEA/dbPTM/NLP-only rows.")

    # 2) Live SIGNOR API (CC-BY 4.0)
    log(f"Parsing Live SIGNOR human data from {SIGNOR_PATH}...")
    signor_kept = 0
    with open(SIGNOR_PATH, "r", encoding="utf-8", errors="replace") as f:
        reader = csv.reader(f, delimiter="\t")
        for row in reader:
            if len(row) < 23:
                continue
            if row[0].strip() == "ENTITYA":
                continue
            mod = row[9].strip().lower()
            if mod not in ("phosphorylation", "dephosphorylation"):
                continue
            if row[3].strip().upper() != "UNIPROT" or row[7].strip().upper() != "UNIPROT":
                continue

            enz_u = row[2].strip().split("-")[0]
            sub_u_raw = row[6].strip()
            if not enz_u or not sub_u_raw:
                continue
            enz_gene = uniprot_to_gene.get(enz_u) or row[0].strip() or enz_u

            raw_eff = row[8].strip().lower()
            if raw_eff.startswith("up-regulates"):
                effect = "up-regulates"
            elif raw_eff.startswith("down-regulates"):
                effect = "down-regulates"
            else:
                effect = None

            pmid_raw = row[21].strip()
            pmids = [pmid_raw] if pmid_raw.isdigit() else []

            raw_res = row[10].strip()
            if not raw_res:
                continue
            for res_tok in raw_res.split(";"):
                m = SIGNOR_RES_RE.match(res_tok.strip())
                if not m:
                    continue
                pos = int(m.group(2))
                sub_u = sub_u_raw if (sub_u_raw, pos) in sites else sub_u_raw.split("-")[0]
                if (sub_u, pos) not in sites:
                    continue
                add_link(sub_u, pos, enz_u, enz_gene, mod, ["SIGNOR_Live"], pmids, effect=effect)
                signor_kept += 1
    log(f"Live SIGNOR: matched {signor_kept:,} site-level phosphorylation/dephosphorylation rows.")

    # 3) UniProtKB ft_mod_res (CC-BY 4.0)
    log(f"Parsing UniProtKB ft_mod_res from {UNIPROT_MOD_RES_PATH}...")
    uniprot_kept = 0
    with open(UNIPROT_MOD_RES_PATH, "r", encoding="utf-8", errors="replace") as f:
        reader = csv.DictReader(f, delimiter="\t")
        for r in reader:
            sub_u = (r.get("Entry") or "").strip()
            ft = r.get("Modified residue") or ""
            if not sub_u or not ft:
                continue
            for m in UNIPROT_MOD_RES_RE.finditer(ft):
                pos = int(m.group(1))
                note = m.group(2)
                evidence = m.group(3) or ""
                if not note.startswith(("Phosphoserine", "Phosphothreonine", "Phosphotyrosine")):
                    continue
                if (sub_u, pos) not in sites:
                    continue
                bm = UNIPROT_BY_RE.search(note)
                if not bm:
                    continue
                enzymes = _resolve_uniprot_kinase_phrase(
                    bm.group(1),
                    sub_u,
                    gene_upper_to_uniprot,
                    syn_upper_to_uniprot,
                    uniprot_to_gene,
                )
                if not enzymes:
                    continue
                pmids = UNIPROT_PMID_RE.findall(evidence)
                for enz_u, enz_gene in enzymes:
                    add_link(sub_u, pos, enz_u, enz_gene, "phosphorylation", ["UniProtKB"], pmids)
                    uniprot_kept += 1
    log(f"UniProtKB ft_mod_res: matched {uniprot_kept:,} curated kinase-substrate site annotations.")

    # Finalize deduplicated rows
    ks_rows = []
    site_kinases = defaultdict(set)
    permissive_count = 0
    academic_count = 0
    effect_count = 0

    for rec in merged.values():
        sorted_sources = sorted(rec["sources"], key=lambda s: (SOURCE_RANK.get(s, 99), s))
        tier = "permissive" if any(s in PERMISSIVE_CANONICAL_SOURCES for s in sorted_sources) else "academic"
        if tier == "permissive":
            permissive_count += 1
        else:
            academic_count += 1

        effect = None
        if rec["effects"]:
            effect = max(rec["effects"].items(), key=lambda kv: (kv[1], kv[0]))[0]
            effect_count += 1

        sorted_pmids = sorted(rec["pmids"])
        pmids_str = ";".join(sorted_pmids) if sorted_pmids else None
        curation_effort = max(len(sorted_pmids), len(sorted_sources))

        ks_rows.append((
            rec["site_id"],
            rec["substrate_uniprot"],
            rec["position"],
            rec["residue"],
            rec["enzyme_uniprot"],
            rec["enzyme_gene"],
            rec["modification"],
            ";".join(sorted_sources),
            pmids_str,
            curation_effort,
            tier,
            effect,
        ))
        site_kinases[(rec["substrate_uniprot"], rec["position"])].add(rec["enzyme_gene"])

    for key, kset in site_kinases.items():
        sites[key]["kinase_count"] = len(kset)

    conn.executemany(
        """
        INSERT INTO kinase_substrates (
            site_id, substrate_uniprot, position, residue,
            enzyme_uniprot, enzyme_gene, modification, sources,
            references_pmids, curation_effort, license_tier, effect
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        ks_rows,
    )
    conn.commit()
    log(
        f"Inserted {len(ks_rows):,} clean kinase-substrate links across {len(site_kinases):,} sites "
        f"(permissive={permissive_count:,}, academic={academic_count:,}, with_effect={effect_count:,})."
    )


# ---------------------------------------------------------------------------
# Step 9: Load PTMsigDB v1.9.1
# ---------------------------------------------------------------------------
PTMSIG_SITE_RE = re.compile(r"^([A-Za-z0-9\-]+);([A-Za-z])(\d+)-p;([ud])$")


def load_ptmsigdb(conn: sqlite3.Connection, sites: dict) -> None:
    ensure_downloaded(PTMSIGDB_PATH, PTMSIGDB_URL)
    log(f"Parsing PTMsigDB v1.9.1 from {PTMSIGDB_PATH}...")

    sig_rows = []
    seen = set()
    with open(PTMSIGDB_PATH, "r", encoding="utf-8", errors="replace") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 3:
                continue
            sig_name = parts[0].strip()
            category = sig_name.split("_")[0] if "_" in sig_name else sig_name
            for item in parts[2:]:
                m = PTMSIG_SITE_RE.match(item.strip())
                if not m:
                    continue
                uniprot = m.group(1)
                pos = int(m.group(3))
                direction = "up" if m.group(4) == "u" else "down"
                key = (uniprot, pos)
                if key not in sites:
                    continue
                srec = sites[key]
                dedup_key = (srec["site_id"], sig_name, direction)
                if dedup_key in seen:
                    continue
                seen.add(dedup_key)
                sig_rows.append((
                    srec["site_id"],
                    uniprot,
                    pos,
                    srec["residue"],
                    sig_name,
                    category,
                    direction,
                ))

    conn.executemany(
        """
        INSERT INTO ptmsigdb_signatures (
            site_id, uniprot, position, residue,
            signature_name, category, direction
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        sig_rows,
    )
    conn.commit()
    log(f"Inserted {len(sig_rows):,} PTMsigDB v1.9.1 signature annotations.")


# ---------------------------------------------------------------------------
# Step 10: Write ptm_sites, cellular_function_predictions, ppi_regulations
# ---------------------------------------------------------------------------
def write_core_tables(conn: sqlite3.Connection, sites: dict, cfp_rows: list, ppi_rows: list) -> None:
    log(f"Inserting {len(sites):,} rows into ptm_sites...")
    site_tuples = [
        (
            s["site_id"], s["site_key"], s["uniprot"], 9606, "phosphorylation",
            s["position"], s["residue"], s["surrounding_seq"], s["functional_score"],
            s["is_known_psp"], s["spectral_counts"], s["biological_samples"],
            s["best_localization_prob"], s["best_pep"], s["is_disordered"],
            s["disopred_score"], s["accpro"], s["sspro"], s["is_hotspot"],
            s["log10_hotspot_pval_min"], s["is_interface"], s["intfc_ddg_max"],
            s["exp3d_ddg_max"], s["w0_mya"], s["w0_ancestor_name"], s["w3_mya"],
            s["w3_ancestor_name"], s["sift_min"], s["ev_epistatic"], s["netpho_max"],
            s["pwm_max"], s["adj_ptms_w21"], s["pubmed_counts"], s["domain_uniprot"],
            s["elm_motif"], s["pillar_ms"], s["pillar_evolution"], s["pillar_structure"],
            s["pillar_regulation"], s["features_json"], s["has_cell_func"],
            s["has_hc_cell_func"], s["hc_cell_funcs"], s["ppi_reg_count"],
            s["has_interface_ppi"], s["kinase_count"], s["nearby_pathogenic_variants"],
        )
        for s in sites.values()
    ]
    conn.executemany(
        """
        INSERT INTO ptm_sites (
            site_id, site_key, uniprot, species_id, ptm_type_id,
            position, residue, surrounding_seq, functional_score,
            is_known_psp, spectral_counts, biological_samples,
            best_localization_prob, best_pep, is_disordered,
            disopred_score, accpro, sspro, is_hotspot,
            log10_hotspot_pval_min, is_interface, intfc_ddg_max,
            exp3d_ddg_max, w0_mya, w0_ancestor_name, w3_mya,
            w3_ancestor_name, sift_min, ev_epistatic, netpho_max,
            pwm_max, adj_ptms_w21, pubmed_counts, domain_uniprot,
            elm_motif, pillar_ms, pillar_evolution, pillar_structure,
            pillar_regulation, features_json, has_cell_func,
            has_hc_cell_func, hc_cell_funcs, ppi_reg_count,
            has_interface_ppi, kinase_count, nearby_pathogenic_variants
        ) VALUES (
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?,
            ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?,
            ?, ?, ?,
            ?, ?, ?
        )
        """,
        site_tuples,
    )

    log(f"Inserting {len(cfp_rows):,} rows into cellular_function_predictions...")
    conn.executemany(
        """
        INSERT INTO cellular_function_predictions (
            site_id, uniprot, position, residue,
            process_slug, process_label, prediction_score,
            is_high_confidence, is_psp_known
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        cfp_rows,
    )

    log(f"Inserting {len(ppi_rows):,} rows into ppi_regulations...")
    conn.executemany(
        """
        INSERT INTO ppi_regulations (
            site_id, uniprot_x, gene_x, position, residue,
            gene_y, uniprot_y, beta, fdr, pdockq,
            interaction_id, interfaces_1, interfaces_2,
            is_direct_interface, is_other_interface, is_interface_psite,
            is_localization_linked, psp_on_function, psp_on_process,
            psp_on_prot_interact, psp_notes, psp_pmids
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        ppi_rows,
    )
    conn.commit()


# ---------------------------------------------------------------------------
# Step 11: Create indexes, rebuild FTS5, and precompute summary counts
# ---------------------------------------------------------------------------
def finalize_database(conn: sqlite3.Connection) -> None:
    log("Creating indexes...")
    conn.executescript(INDEX_SQL)

    log("Precomputing summary counts on proteins, species, and ptm_types...")
    conn.executescript("""
        UPDATE proteins SET
            site_count = COALESCE((
                SELECT COUNT(*) FROM ptm_sites s WHERE s.uniprot = proteins.uniprot
            ), 0),
            high_score_site_count = COALESCE((
                SELECT COUNT(*) FROM ptm_sites s WHERE s.uniprot = proteins.uniprot AND s.functional_score >= 0.5
            ), 0),
            max_functional_score = (
                SELECT MAX(s.functional_score) FROM ptm_sites s WHERE s.uniprot = proteins.uniprot
            ),
            cell_func_site_count = COALESCE((
                SELECT COUNT(*) FROM ptm_sites s WHERE s.uniprot = proteins.uniprot AND s.has_cell_func = 1
            ), 0),
            ppi_reg_count = COALESCE((
                SELECT COUNT(*) FROM ppi_regulations p WHERE p.uniprot_x = proteins.uniprot
            ), 0),
            variant_near_site_count = COALESCE((
                SELECT COUNT(*) FROM disease_variants v WHERE v.uniprot = proteins.uniprot
            ), 0),
            known_substrate_count = COALESCE((
                SELECT COUNT(*) FROM kinase_substrates ks WHERE ks.enzyme_uniprot = proteins.uniprot
            ), 0);

        UPDATE species SET
            protein_count = (SELECT COUNT(*) FROM proteins WHERE species_id = species.species_id),
            site_count = (SELECT COUNT(*) FROM ptm_sites WHERE species_id = species.species_id)
        WHERE species_id = 9606;

        UPDATE ptm_types SET
            site_count = (SELECT COUNT(*) FROM ptm_sites WHERE ptm_type_id = ptm_types.ptm_type_id)
        WHERE ptm_type_id = 'phosphorylation';
    """)

    log("Building FTS5 index (proteins_fts)...")
    conn.execute("INSERT INTO proteins_fts(proteins_fts) VALUES('rebuild');")
    conn.commit()

    log("Running ANALYZE & switching journal_mode to DELETE for compact portable DB...")
    conn.execute("ANALYZE;")
    conn.execute("PRAGMA journal_mode = DELETE;")
    conn.commit()


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main() -> None:
    t0 = time.time()
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp_db = DB_PATH.with_suffix(".db.tmp")
    if tmp_db.exists():
        tmp_db.unlink()

    conn = sqlite3.connect(str(tmp_db))
    try:
        conn.executescript(SCHEMA_SQL)
        seed_reference_tables(conn)
        known_uniprots, gene_to_uniprot, synonym_to_uniprot, uniprot_to_gene = load_uniprot_proteins(conn)

        sites, ochoa_lengths = load_ochoa_sites()
        cfp_rows = merge_van_gerwen(sites)
        ppi_rows, ogata_genes, ogata_lengths = merge_ogata_ppi(sites, gene_to_uniprot, synonym_to_uniprot)

        merged_lengths = {**ochoa_lengths, **ogata_lengths}
        insert_missing_proteins(conn, known_uniprots, sites, merged_lengths, ogata_genes)

        load_humsavar_variants(conn, sites)
        load_clean_kinase_substrates(conn, sites, gene_to_uniprot, synonym_to_uniprot, uniprot_to_gene)
        load_ptmsigdb(conn, sites)

        write_core_tables(conn, sites, cfp_rows, ppi_rows)
        finalize_database(conn)
    finally:
        conn.close()

    # Atomic swap into final DB path
    if DB_PATH.exists():
        DB_PATH.unlink()
    tmp_db.rename(DB_PATH)
    elapsed = time.time() - t0
    size_mb = DB_PATH.stat().st_size / (1024 * 1024)
    log(f"Build complete in {elapsed:.1f}s -> {DB_PATH} ({size_mb:.1f} MB)")


if __name__ == "__main__":
    main()
