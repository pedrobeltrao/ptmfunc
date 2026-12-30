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
            <strong>AlphaFold DB v6</strong> (3D atomic coordinates &amp; pLDDT confidence),{' '}
            <strong>qPTM 3.0</strong> (quantitative condition-specific regulation across drugs,
            stimuli, and diseases), <strong>EBI Proteins Variation API</strong> (ClinVar, TCGA,
            COSMIC, gnomAD variants near phosphosites), <strong>UniProtKB / humsavar</strong>,{' '}
            <strong>OmniPath</strong> (upstream kinases &amp; phosphatases), and{' '}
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
