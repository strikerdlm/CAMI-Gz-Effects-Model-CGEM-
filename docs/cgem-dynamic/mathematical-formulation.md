# CGEM-Dynamic v1 equations

[Implementation](../../frontend/src/calculators/cgemDynamic.ts) · [Parameter registry](parameter-registry.json) · [Source comparison](scientific-review.md)

All pressures are gauge mmHg, volumes mL, flows mL/s inside the volume balance, lengths m unless specified, and time s. $[x]_+=\max(x,0)$ and $\operatorname{clip}(x,a,b)=\min(b,\max(a,x))$. Output flow in L/min is $0.06Q$ and reported SVR is $R/0.06$. The reserve bank uses its original dL/min convention.

## Gravity and coordinates

Let $G$ be signed head-to-foot specific loading at the heart in units of standard gravity, including the resting +1. With $h>0$ towards the head, $dP/dh=-\rho a$. For a radial segment with $a(0)=\omega^2r=Gg_0$ and $a(h)=\omega^2(r-h)$, integration gives

$$D(h,G)=-\frac{\rho g_0 Gh}{133.322387415}\left(1-\frac{h}{2r}\right).$$

Omit the last correction for linear acceleration. The radial option assumes the entire supplied field is radial. It cannot combine independent terrestrial, radial and tangential vectors. Project the vector onto the body axis once before entry if necessary and avoid a second equivalent tilt. $D$ uses the supplied G directly. Only baseline-relative feedback uses $G-1$. For 1060 kg/m³, the gradient is −0.779693 mmHg/cm/G versus −0.7333 in the report and −0.7335 in Fortran, equivalent to about 997.2 kg/m³. At 30 cm and +3 G the new drop is 70.17 vs 66.02 mmHg. Sign reversal reverses the raw gradient. The reference uses magnitude at the head.

Scale distances by height divided by 176 cm (male preset geometry) or 163 cm (female). Use the FAA landmarks from `cgem.ts`. In cm the heart, neck and eye are (134.1,156.2,166.9) or (128.2,149,156.4). Brain height is 164.3 or $(156.4+163\times316/348)/2$. Recline the heart-to-neck segment by $\cos\theta$, leave the head upright, then scale. Carotid is at the neck, the peripheral retina 1.6 cm above the eye. An explicit heart–brain distance replaces the segmented estimate and projects the whole distance. Use half the regional lengths (85 and 10 cm), projected and scaled, below the heart as bed centroids. Write $H_j=D(h_j,1)$. This approximation does not account for organ displacement, rotation or individual anatomy.

## Initial pressures and volume balance

Given reference pressure $P_0$, resting rate $f_0$ and $Q_0=5900/60$, initialize

$$A_0=715+1.6P_0,\quad V_0=2600+100(5),\quad C_0=5000-A_0-V_0,\quad R_0=(P_0-5)/Q_0.$$

The dynamic state comprises arterial $A$, central $C$ and dependent increments $x_l,x_s$. Initialize $C=C_0-L$ for an imposed loss $L$, the increments at zero and $A=A_0$. The downstream venous volume is $V_0+x_l+x_s$. Define transmural $p=P_0+(A-A_0)/1.6$, filling pressure $v=[5+(C-C_0)/100]_+$, absolute venous gauge pressure $v+I$, and heart MAP $M=p+0.75I$. $I$ and external compression $X$ come from [effort and gear](agsm-model.md).

## Reflex and pump

With $S_w(x)=w\arctan(x/w)$ and scenario gain $k$,

$$u=kS_{18}(P_0-M-H_c(G-1)/2),\qquad w=kS_5(5-v).$$

The half factor averages aortic and carotid deviations from the seated baseline. Apply separate filters to $u$ for vagal withdrawal $a$ and beta drive $b$, and to $u+w$ for arteriolar $\alpha$ and venous $z$ activity. Inputs are delayed by $d$ plus optional extra latency rounded to the step. Replace each CVSim triangular kernel $(d,m,e)$ with an exponential preserving its centroid on activation. For delayed target $y$ and state $q$,

$$q' = q+(y-q)(1-e^{-\Delta t/\tau}),\qquad
\tau=\begin{cases}(m+e-2d)/3&|y|>|q|\\(e-m)/2&\text{otherwise.}\end{cases}$$

The second branch approximates the recovery tail. It does not reproduce the full convolution. HR in beats/min, stroke volume, output and peripheral flow are

$$T_0=60/f_0,\quad f=\frac{60}{\max(T_0/3,T_0-0.009(a+b))},$$
$$SV=\min\left(270,Q_0 T_0\frac{[C]_+}{C_0}\frac{260+P_0}{260+[p]_+}\exp(0.007\cdot2.5b)\right),\qquad Q=f SV/60,$$
$$R=R_0\exp(0.05\alpha/(4R_0)),\qquad F=[p-v]_+/R.$$

The linear filling factor is a local Starling approximation. The pressure ratio normalizes afterload at rest. Exponentiation continues a local fractional gain while preserving positivity. The four equal parallel territories give the derivative 0.05/4. Threefold HR and the source LV volume bound limit numerical extremes. These reductions and the coupling to central volume are hypotheses. $M-CVP=CO\cdot SVR$ holds at ordinary stationary rest. During filling or imposed strain the model has storage and pressure transmission terms.

## Redistribution

For bed compliance $K_j$, distension limit $B_j$, pressure $p_j=v+I-X+GH_j$, use

$$D_j(p)=\frac{2B_j}{\pi}\arctan\left(\frac{\pi K_j[p]_+}{2B_j}\right),\quad
d_j=\frac{D_j(p_j)-D_j(5+H_j)-20w_j z-x_j}{\tau_j}.$$

Here $(w_l,w_s)=(1/3,2/3)$ approximates 7 and 13 mL/mmHg. B uses $\tau_j=K_j R_j$ (2 and 3.5 s). A uses the common compliance-weighted $\tau=215/70$ s. When $U=\sum[d_j]_+>F$, scale only positive $d_j$ by $F/U$. Then

$$Q_v=[F-d_l-d_s]_+,\quad \dot x_j=d_j,\quad \dot C=Q_v-Q,\quad \dot A=Q-F.$$

Consequently $\dot A+\dot C+\dot x_l+\dot x_s=0$ apart from roundoff. Total volume and positivity of the three aggregate stores are monitored. Regional changes are relative, without separately verified absolute regional volumes.

## Time and observables

Explicit Euler advances volumes. The delayed drives use exponential updates above. The outer clock is 1 ms. Optional 2 or 4 substeps linearly reconstruct each load increment, with measured pressure or activation held at that millisecond's interpolated value. Flows use the pre-update state and post-update pressures drive the [head and eye equations](cerebral-hemodynamics.md). Extrema, crossings and event banks run on the outer clock. Display sampling never changes the integration. Deficit integrates $[M_{base}-M]_+$ over internal steps. The UI reports first baseline return after the global minimum, conditional on having fallen below baseline. A crossing need not persist.
