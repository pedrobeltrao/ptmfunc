import React from 'react';
import { Link } from 'react-router-dom';

export default function AboutPage() {
  return (
    <div>
      <section className="page-header-band">
        <div className="container">
          <div className="home-kicker">Scientific Background &amp; Methodology</div>
          <h1 className="serif-heading" style={{ fontSize: '1.9rem' }}>
            About PTMfunc
          </h1>
          <p className="text-muted mt-1" style={{ maxWidth: 760 }}>
            Prioritizing which post-translational modifications carry genuine biological function
            among hundreds of thousands of mass-spectrometry identifications.
          </p>
        </div>
      </section>

      <div className="container about-prose" style={{ paddingBottom: 48 }}>
        <section className="panel panel-body mb-3">
          <h2 className="serif-heading" style={{ fontSize: '1.25rem', marginBottom: 10 }}>
            The PTM Functional Prioritization Challenge
          </h2>
          <p>
            Modern mass-spectrometry proteomics has identified over 100,000 human phosphorylation
            sites, yet fewer than 5% have a well-characterized biological function. Many detected
            sites may arise from low-stoichiometry off-target kinase activity with little fitness
            impact. <strong>PTMfunc</strong> unifies complementary computational and experimental
            evidence—proteomic reproducibility, evolutionary conservation, 3D structural context,
            cellular process inference, protein–protein interaction regulation, disease variants,
            and condition-specific quantitative phosphoproteomics—so researchers can rapidly
            pinpoint high-priority regulatory sites.
          </p>
        </section>

        <section className="mb-3">
          <h2 className="serif-heading" style={{ fontSize: '1.25rem', marginBottom: 6 }}>
            Core Beltrao Lab Datasets Integrated in PTMfunc
          </h2>
          <div className="paper-grid">
            <article className="paper-card">
              <div className="paper-year">Nature Biotechnology · 2020</div>
              <h3 className="paper-title">
                The functional landscape of the human phosphoproteome
              </h3>
              <div className="paper-authors">Ochoa D, Jarnuczak AF, Viéitez C, et al. (Beltrao Lab)</div>
              <p className="paper-desc">
                Re-analyzed 119,809 human phosphosites across thousands of MS experiments and
                trained a machine-learning Functional Score integrating 59 proteomic, evolutionary,
                structural, and regulatory features.
              </p>
            </article>

            <article className="paper-card">
              <div className="paper-year">Beltrao Lab · 2026</div>
              <h3 className="paper-title">
                Predicting cellular functions of human phosphorylation sites
              </h3>
              <div className="paper-authors">van Gerwen J, et al. (Beltrao Lab)</div>
              <p className="paper-desc">
                Predicts site-level involvement across 6 core cellular processes (Cell Cycle,
                Signaling Pathway, Cytoskeletal Reorganization, Cell Adhesion, DNA Repair,
                Autophagy), uncovering functionally divergent phosphosites on the same protein.
              </p>
            </article>

            <article className="paper-card">
              <div className="paper-year">Beltrao Lab · 2026</div>
              <h3 className="paper-title">
                Global mapping of phosphorylation-dependent protein–protein interactions
              </h3>
              <div className="paper-authors">Ogata M, et al. (Beltrao Lab)</div>
              <p className="paper-desc">
                Identifies stabilizing (β &gt; 0) and destabilizing (β &lt; 0) phosphorylation
                events across human protein complexes, annotated with AlphaFold-Multimer interface
                confidence (pDockQ), direct interface mapping, and localization links.
              </p>
            </article>
          </div>
        </section>

        <section className="panel panel-body mb-3">
          <h2 className="serif-heading" style={{ fontSize: '1.25rem', marginBottom: 10 }}>
            AlphaFold Kinome &amp; License-Audited Kinase–Substrate Resource
          </h2>
          <p>
            <strong>AlphaFold Kinome</strong> (Basu et al., 2026,{' '}
            <a
              href="https://doi.org/10.64898/2026.12.10.772706v1"
              target="_blank"
              rel="noreferrer"
            >
              bioRxiv 10.64898/2026.12.10.772706v1
            </a>
            ; Google DeepMind &amp; EMBL-EBI) provides 154.7 million structure-based
            kinase–substrate predictions across 6 eukaryotic species, including{' '}
            <strong>372 active human Ser/Thr kinases</strong>. PTMfunc queries the official
            CORS-enabled AlphaFold DB API directly for both upstream kinase prioritization and
            reverse kinase-to-substrate discovery. Each site reports calibrated catalytic
            compatibility probabilities (<span className="mono">P(k, s)</span>) alongside the
            ensemble site trust score (<span className="mono">ETD@10</span>, Expected True
            Discoveries in top 10), stratified into five human Trust Tiers:{' '}
            <strong>Very High</strong> (<span className="mono">≥ 2.75</span>),{' '}
            <strong>High</strong> (<span className="mono">2.25–2.75</span>),{' '}
            <strong>Medium</strong> (<span className="mono">1.75–2.25</span>),{' '}
            <strong>Low</strong> (<span className="mono">1.25–1.75</span>), and{' '}
            <strong>Very Low</strong> (<span className="mono">&lt; 1.25</span>).
          </p>
          <p>
            <strong>Scientific Interpretation Caveats:</strong> AlphaFold Kinome evaluates{' '}
            <em>in vitro</em> 3D catalytic compatibility for monomeric, unprimed substrates and does
            not model cellular co-expression, subcellular localization, cell-cycle timing,
            scaffolds/cyclins, or phospho-priming. Following the official AlphaFold Kinome Science
            Skill guidelines, PTMfunc highlights <em>standout single-kinase</em> signals (
            <span className="mono">P(k, s) ≥ 0.25</span> even when{' '}
            <span className="mono">ETD@10</span> is Low/Very Low, typical of narrow-specificity
            singleton kinases such as PINK1), flags <em>abstention</em> on Very Low sites with weak
            top <span className="mono">P(k, s)</span>, and displays kinase group/family clusters
            alongside curated experimental matches. AlphaFold Kinome predictions are distributed
            under{' '}
            <a
              href="https://creativecommons.org/licenses/by-nc/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY-NC 4.0 (Non-Commercial)
            </a>
            .
          </p>
          <p style={{ marginBottom: 0 }}>
            <strong>License-Audited Curated Kinase–Substrate Resource:</strong> Known experimental
            upstream kinases, phosphatases, and reverse kinase → substrate maps in PTMfunc combine{' '}
            <strong>OmniPath Clean Tier 2</strong> leaf sources (SIGNOR, Reactome, NCI-PID,
            BEL-Large-Corpus, DEPOD, PhosphoNetworks, HPRD, phosphoELM, Li2012),{' '}
            <strong>Live SIGNOR</strong> (CC BY 4.0, including regulatory up/down-regulation
            effects), and <strong>UniProtKB</strong> <span className="mono">ft_mod_res</span>{' '}
            curation (CC BY 4.0). Restrictive or noisy secondary aggregators—including{' '}
            <strong>PhosphoSitePlus</strong>, <strong>KEA</strong>, <strong>dbPTM</strong>, and
            automated NLP text-mining (Sparser, REACH, RLIMS-P)—are{' '}
            <strong>explicitly excluded</strong>. Every curated edge is tagged by license tier so
            users can filter between <em>All Clean Curated (Academic)</em> and{' '}
            <em>Permissive Only (CC-BY / CC0)</em>.
          </p>
        </section>

        <section className="panel panel-body mb-3">
          <h2 className="serif-heading" style={{ fontSize: '1.25rem', marginBottom: 10 }}>
            Foundational Literature &amp; External Resources
          </h2>
          <p>
            PTMfunc builds on foundational PTM evolutionary and structural biology studies from the
            Beltrao group—including <strong>Beltrao et al. (Cell 2012)</strong> on evolutionary
            functional prioritization, <strong>Strumillo et al. (Nature Communications 2019)</strong>{' '}
            on conserved phosphorylation hotspots in protein domains, and{' '}
            <strong>Bludau et al. (PLOS Biology 2022)</strong> on structural context of PTMs using
            AlphaFold.
          </p>
          <p style={{ marginBottom: 0 }}>
            Local annotations are complemented with live cached integrations to{' '}
            <strong>AlphaFold DB v6</strong> (3D atomic coordinates &amp; pLDDT confidence, CC BY
            4.0), <strong>AlphaFold Kinome</strong> (3D kinase–substrate predictions, CC BY-NC 4.0),{' '}
            <strong>qPTM 3.0</strong> (quantitative condition-specific regulation across drugs,
            stimuli, and diseases), <strong>EBI Proteins Variation API</strong> (ClinVar, TCGA,
            COSMIC, gnomAD variants near phosphosites), <strong>UniProtKB / humsavar</strong>,{' '}
            <strong>Live SIGNOR &amp; OmniPath Clean</strong>, and{' '}
            <strong>PTMsigDB v1.9.1</strong> (curated directional PTM signatures).
          </p>
        </section>

        <section className="panel panel-body">
          <h2 className="serif-heading" style={{ fontSize: '1.25rem', marginBottom: 10 }}>
            Multi-Species &amp; Multi-PTM Extensibility Roadmap
          </h2>
          <p>
            Every core table and API query in PTMfunc is keyed by NCBI taxon ID (
            <span className="mono">species_id</span>) and modification ontology (
            <span className="mono">ptm_type_id</span>). While v1 launches with{' '}
            <strong>
              <em>Homo sapiens</em> Phosphorylation (S/T/Y)
            </strong>
            , the database and interface are engineered to seamlessly ingest additional model
            organisms (<em>Mus musculus</em>, <em>Saccharomyces cerevisiae</em>,{' '}
            <em>Drosophila melanogaster</em>) and modification classes (Lysine Acetylation,
            Ubiquitination, Methylation, and Glycosylation).
          </p>
          <div className="mt-2">
            <Link to="/explore" className="btn btn-primary">
              Explore the Human Phosphoproteome
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
