# Why heart pressure can fall during positive Gz

The external FAA formula models a delayed pressure rise. It has no filling state. For a relaxed, unsuited standard 2 at +3 G its asymptotic change is +24 mmHg. In Stevenson's uninflated condition, the early changes were negative. Model B produces a transient fall because venous expansion diverts return from the central circulation. It compensates too quickly and fails the [prespecified criterion](validation-protocol.md). See the [quantitative report](validation-results.md) and [limits on use](model-card.md).

## Scope and search

Targeted structured review through 16 December 2026. One reviewer, ranked retrieval and reference tracing. No language or date cutoff imposed in the search terms. Coverage depends on source indexing and accessible text. There was no independent duplicate screen, exhaustive database export, protocol registration or pooled effect estimate.

[Screening ledger](screening.csv) records the first 20 items in each Consensus query and 30 references returned together for Díaz-Artiles 2019, Liu 2009 and Eiken 2022. Deduplication by lowercase DOI or normalized alphanumeric title yielded 97 unique records from 110 hits. Eight targeted additions brought the screen to **105 distinct titles**. **29 retained**, 76 omitted from extraction. Titles were screened for relevant human exposures, documented pressure sites, regulation or implementable models. Abstracts and available methods informed the shortlist. Omitted titles include less direct or redundant approaches and records lacking usable methods or outcomes. These ranks describe a purposive screen. They do not identify everyone studied or imply every title received full-text review.

| Batch | Search text |
|---|---|
| c1 | Human centrifuge acceleration +Gz anti-G straining vs relaxed heart level arterial pressure and intrathoracic pressure MacDougall |
| c2 | Baroreflex model time constants regional vascular compliance blood volume centrifugation Diaz-Artiles Heldt orthostatic stress CVSim |
| c3 | Cerebral blood flow and arterial pressure during mild hypergravity Konishi and acceleration cerebral oxygenation centrifuge sustained +Gz |
| c4 | Push-pull effect eye-level pressure human tilt carotid baroreflex Sheriff Goodman cardiovascular model Liu push pull effect various acceleration profiles countermeasures |
| t1 | human centrifuge +Gz arterial blood pressure cerebral blood flow Stevenson 2016 Chapter 9 anti-G trousers PDF |
| t2 | centrifugation cardiovascular lumped model acceleration gravity CVSim venous compliance time constants PDF open source |
| f1 | Gz centrifuge onset arterial pressure continuous ECG dataset NASA USAF NATO push pull AGSM human subjects |
| f2 | Bayesian parameter estimation open source cardiovascular model hybrid machine learning baroreflex orthostatic stress |

Tavily (t) and Firecrawl (f) supplied nine hits per search. The 36 web hits, additional searches for original papers, citation checks and software documentation served as leads, outside the title denominator. Crossref, PubMed, Europe PMC, publisher, institutional and repository records were checked where available. [Evidence table](evidence-table.csv) gives the access level, identifiers, methods, condition and use for every retained record. Empty cells mean unverified, irrelevant or unavailable. A DOI link may require library access. All nine starting sources received full-text review, including Konishi and Liu. [Bibliography](references.bib) contains metadata only. No scanned traces or digitized graph points enter scoring.

The two FAA technical reports document the engineering model and its operation. AM-23/6 identifies an accepted manuscript. Stevenson is a doctoral thesis. MacDougall, Konishi, Liu, Díaz-Artiles and Tripoli are journal research articles. Tripoli's issue date is 2026 and its electronic record dates to 2025. The Grygoryan and Degoda paper appears in issue 90 of *Znanstvena misel*. Its Zenodo identifier confirms a deposit. Its review process and external performance remain uncertain. Journal status alone does not qualify an endpoint for validation.

[FAA CAMI](https://rosap.ntl.bts.gov/view/dot/66373) cites the pressure work in AGARD-CP-516, paper 7. [NASA's catalog](https://ntrs.nasa.gov/api/citations/19920021743/downloads/19920021743.pdf#page=20) identifies those proceedings. The quantitative cross-check uses [Buick et al. 1992](https://pubmed.ncbi.nlm.nih.gov/1510639/). Treat the reports as potentially overlapping. [NASA's artificial gravity discussion](https://ntrs.nasa.gov/api/citations/20070001009/downloads/20070001009.pdf#page=13) highlights venous tone, posture and short-arm geometry. USAF, NATO and NASA leads did not yield an accessible synchronized validation set of Gz, heart pressure, ECG, countermeasure effort, cerebral measurements and events with participant identifiers and reuse terms. This search cannot establish that none exists.

## Reference and implementation audit

| Layer | Findings |
|---|---|
| [CAMI v1.1.0.1](../../src/cgem.f) | HLBP defines the reference response. Lines 1094 and 1131 apply the pressure gradient. The native source and binary remain unchanged. |
| [Python reference](../../cgem_ext) | The baseline incorporates the Python port and embedded lab through [#31](https://github.com/strikerdlm/CAMI-Gz-Effects-Model-CGEM-/pull/31). The flight API now obtains its signed Gz input from [six-degree-of-freedom dynamics](../extra-300l-6dof.md). |
| [TypeScript reference](../../frontend/src/calculators/cgem.ts) | The browser port is checked against 1,944 saved reference cases. Dynamic A, B and measured MAP use separate [research calculations](../../frontend/src/calculators/cgemDynamic.ts). |

With no suit, breathing support or tensing, let $T$ denote uninterrupted time above 1.4 G minus drug and accumulated negative-G delay, truncated at zero. The external routine implements

$$P_H=P_0+(P_{\max}-P_0-1.5G_z)(1-e^{-T/\tau}).$$

It resets the clock at or below 1.4 G. The code uses accumulated delay where the report describes a limited delay. The suit code allows 15 psi vs the report's 12. Pretest settings do not affect this external calculation. Reference countermeasures modify the amplitude and slope with a max rule for strain and garment support, additive pressure breathing and conditional tension. [AM-23/6, pp 3–5](https://rosap.ntl.bts.gov/view/dot/66373/dot_66373_DS1.pdf) and [AM-23/5](https://www.faa.gov/sites/faa.gov/files/OAM202305.pdf) describe the intent. Retain the implemented arithmetic for replication.

This is a pressure **proxy**. Custom inputs use the SBP/DBP midpoint and preset 2 uses 100 mmHg. Neither is a measurement of time-averaged pressure. At +3 the amplitude is 128.5 − 100 − 4.5. Positive amplitude and zero pre-activation change explain the audit without a numerical floor. Extremely large G can make that amplitude negative for some presets. The count is specific to the tested inputs. The absolute-load reference gradient acts downstream and cannot generate the missing heart response. See the [derivation](mathematical-formulation.md). Native print decimation and float32 drift matter for exact event timing but cannot explain this sign mismatch.

## Experimental interpretation

* [Stevenson](https://kclpure.kcl.ac.uk/ws/portalfiles/portal/179731732/2016_Stevenson_Alec_Thomas_ethesis.pdf), chapter 9, compares full-coverage trousers with and without inflation. The uninflated arm provides early heart-level MAP, and inflation attenuated the decline. A step to 75 mmHg over 3 s at 1.4 G differs from the simulation's linear suit schedule. The comparison cannot identify an AGSM effect. Calculated MCA pressure and estimated stroke volume must remain distinct from finger BP and Doppler velocity.
* [Konishi 2018](https://pubmed.ncbi.nlm.nih.gov/30126510/) shows little group MAP change during mild sustained loading despite declining MCA velocity. The [2019 NIRS experiment](https://pmc.ncbi.nlm.nih.gov/articles/PMC6692742/) illustrates why oxygen saturation, velocity and tissue flow require separate observation models. [Ossard](https://pubmed.ncbi.nlm.nih.gov/7914888/) provides transient and maintained velocity targets at four loads. [Laing](https://pmc.ncbi.nlm.nih.gov/articles/PMC7589294/) shows the importance of axis position. Neither foot nor eye measurements can stand in for heart MAP.
* [MacDougall](https://pubmed.ncbi.nlm.nih.gov/8431186/) separates components imperfectly. [Eiken 2007](https://pubmed.ncbi.nlm.nih.gov/17484342/) includes same-suit relaxed and straining arms. Its tolerance outcome is censored at 9 G. [Pollock](https://pubmed.ncbi.nlm.nih.gov/31666153/) changes entire systems. None identifies a continuous paired AGSM heart pressure effect suitable for fitting. Training, repeated runs and sex-dependent observations warrant stratified collection. See [AGSM](agsm-model.md).
* [Liu](https://doi.org/10.3357/ASEM.2496.2009) models multiple feedback paths. Table I reproduces [Sheriff's](https://pubmed.ncbi.nlm.nih.gov/17463298/) tilt measurements. Its simulated pull change is −12.65 vs an observed −17.90 mmHg at the eye. That is one human comparison. [Goodman](https://pubmed.ncbi.nlm.nih.gov/16964741/) reports limited protection from an isolated carotid intervention. Prior negative G changes venous and autonomic state. Tilt, neck chamber protocols and free flight are different boundary conditions.
* [Díaz-Artiles](https://doi.org/10.1152/japplphysiol.00314.2019) provides regional equations, exercise comparisons and parameters. [Tripoli](https://doi.org/10.1113/JP287142) resolves waves and cardiac mechanics at steady loads. [Grygoryan and Degoda](https://doi.org/10.5281/zenodo.11357989) motivate spatially separated pressures. Their results cannot validate this reduction. [Model selection](cardiovascular-model.md) considers the costs of these alternatives.
