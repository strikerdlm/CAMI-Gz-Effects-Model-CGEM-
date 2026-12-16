# Cerebral and ocular hemodynamics

[Signed geometry](mathematical-formulation.md) supplies separate raw pressures at the carotid, brain, central eye and peripheral retina, $P_j=M+GH_j$. Raw venous extrapolation $V_b=CVP+GH_b$ uses the modeled intravascular gauge CVP, or a fixed 5 mmHg in pressure replay. Preserve negative extrapolations for auditing. They cannot be interpreted as sustained measurements inside a collapsed vessel.

$$P_{\rm close}=\max(9,V_b),\quad CPP=[P_b-P_{\rm close}]_+,\quad OPP=[P_e-11]_+,\quad OPP_p=[P_p-22]_+.$$

This is a simplified vascular waterfall. The 9 mmHg ICP and 11 mmHg IOP are fixed assumptions. The 22 mmHg peripheral threshold is inherited. Venous pressure can dominate during negative G or transmitted pressure. ICP pulsation, tissue deformation, regional venous pathways, phase-dependent eye pressure and an independently measured critical closing pressure are absent. A fixed ICP subtraction alone would miss elevated downstream pressure.

## Resistance and oxygen

Use the subject's FAA normal flow $N$ as a scaling convention. Target resistance $R^*=\operatorname{clip}(CPP/N,0.4,1.6)$. Start at the clipped resting target and update $R$ exponentially towards $R^*$ with the subject's response time. The reuse of a heart time constant is exploratory. [Aaslid et al.](https://pubmed.ncbi.nlm.nih.gov/2492126/) show CO₂-dependent dynamics. No end-tidal CO₂ series or identified CO₂ gain is available here. Do not equate the dimensionless $CPP/(RN)$ with TCD velocity, NIRS saturation or absolute brain blood flow. The oxygen delivery index multiplies this ratio by $O$.

With synchronized Hb, saturation fraction, arterial oxygen tension and positive reference content, the inherited approximation is $O=(1.34\,Hb\,S_a+0.003\,P_a)/C_{ref}$. Otherwise use the CGEM proxy $\operatorname{clip}((13.5-G\cos\theta)/9,0,1)$ as implemented on the shared exposure clock. The proxy cannot resolve altitude, ventilation, extraction or tissue metabolism independently.

## Separate events

For $p$ equal to CPP, peripheral OPP or central OPP, feed the existing bank $F=O\min(N,[p/R]_+)$. These are scaled oxygen-weighted inputs. The eyes share the assumed resistance, with separate thresholds and banks. They do not yield a measured retinal flow. The [bank implementation](../../frontend/src/calculators/cgem.ts) preserves the original order of operations and full-reserve recovery rule. For thresholds $f_l,f_c$, life and consciousness increments before branch logic are

$$\Delta L=\Delta t(F/f_l-1),\qquad \Delta C=\Delta t([F-f_l]_+/(f_c-f_l)-1).$$

Low flow depletes stores. Restoration prioritizes life reserve, then consciousness, with the existing eye refill factor 5.04/2.74. Impairment begins with exhausted reserve below $f_c$ and ends at full reserve with adequate flow. Multiple transitions can occur. These mechanisms preserve integrated deficit and recovery history without inferring a new cutoff from MAP.

[Whinnery and Whinnery](https://pubmed.ncbi.nlm.nih.gov/2357157/) describe distinct unconsciousness and incapacitation kinetics. A bank transition gives no independent estimate of absolute or relative incapacitation, post-acceleration confusion or return to task. A null event is right-censored at the end of the run. No claim of improved greyout, blackout or G-LOC prediction follows from pressure comparisons.
