# Effort, release and countermeasures

The legacy effectiveness fraction $e$ scales an imposed command. It has no validated conversion to measured effort, maximal voluntary contraction or tolerance in G. Above 1.4 G, wait the configured latency then cycle 4 s on and 1 s off by default. Falling to or below threshold resets cycle timing. An optional fully covered `dynamic.activation` signal in [0,1] replaces the trigger, delay and cycle. With command $u$, integrated command time $a(t)=\int_0^t u\,dt$ and optional half-life $H$,

$$E(t)=e\,u(t)2^{-a(t)/H}.$$

Without a half-life the decay factor is one. Accumulated command time persists across pulses in the same simulation. There is no inter-run memory or fitted fatigue law. [MacDougall et al.](https://pubmed.ncbi.nlm.nih.gov/8431186/) used brief inspirations under one second every four seconds in one protocol. The square wave is a deliberately simplified scenario. Its five-second period is not an exact replay.

Let $s=\operatorname{clip}((G-1)/8,0,1)$, garment pressure $p$ in psi, covered fraction $f$ and peak breathing support $b$ in mmHg.

$$I=\max(130E_r,bs),\quad
 X=\max(50E_m, \min(12,p)\times 6894.757293\,s\,\min(1,f/0.7)/133.322387415).$$

In combined mode $E_r=E_m=E$. Muscle-only sets $E_r=0$ and respiratory-only sets $E_m=0$. Equipment remains independent. Thus a relaxed subject can still receive pressure support. The maxima prevent simple summation of competing inputs. [Buick](https://pubmed.ncbi.nlm.nih.gov/1510639/) and [Eiken](https://pubmed.ncbi.nlm.nih.gov/17484342/) motivate nonadditivity. They do not determine this particular max rule. The effort limits and 0.75 transmission factor derive from FAA assumptions. Reusing its 50 mmHg tension allowance as an external bed pressure, treating suit pressure as transmitted locally and assigning a common leg/abdominal pressure are unverified changes in interpretation. Real abdominal pressure, muscle pump action, active sympathetic drive, glottic timing and suit fit remain unresolved.

## What transfers from Valsalva physiology

1. Onset can raise arterial gauge pressure quickly by transmission. V1 adds $0.75 I$ once to the transmural pressure.
2. During strain, elevated downstream pressure can reduce return and filling. Bed distension, reduced ejection and delayed reflex responses compete with external compression. There is no independent strain-driven resistance boost.
3. Release removes the transmitted component. A sharp command edge causes a sharp modeled trough that may be exaggerated.
4. Residual vascular tone, return and ejection can produce an overshoot. No phase-specific correction forces this result.

[MacDougall's Fig. 4](https://asma.kglmeridian.com/downloadpdf/view/journals/asem/64/2/article-p126.pdf#page=4) favors muscular pressure support at +4 G. The synthetic +3 G exercise gives +11.75 and +15.49 mmHg for muscle alone versus +11.93 and −2.57 for breathing alone over the two early windows. The ranking changes over time. Different loads, gear, amplitudes and timing preclude a matched estimate. Combined 0.5 effort gives +11.93 then −2.56 and a −49.12 mmHg trough within 20 s. Interpret the release as a failure mode requiring measured pressure and effort envelopes. The modeled visual states inherit that uncertainty.

`research.heart_map_mmhg` bypasses this entire pump and support calculation. The comparison run may still use effort, but the supplied pressure is never augmented.
