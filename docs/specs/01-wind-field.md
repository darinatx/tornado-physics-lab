# Spec 01 — Wind Field

Status: Approved (v4.2) — v4.2: the app's rope ending; v4.0–v4.1: Phase 15 (wind balance: inflow and updraft from one mass flow); v3.0–v3.7: Phase 12 (multi-vortex mode, the storm's surface wind as the far field; v3.1 the suction vortices' orbit, phase and pressure as built; v3.2 the core broadens as it matures; v3.3 each suction vortex lives and dies; v3.4 the recalibrated EF4 preset's numbers; v3.5 the typical EF4 preset; v3.6 WIND-31's measure)

## Purpose

Provide the 3D wind velocity at any point and time for the current tornado state. This is the
single source of wind for loads, damage, debris and visualization. It does **not** compute
forces or damage.

## Model

Work in a storm-relative cylindrical frame centered on the vortex axis at ground level
(r = horizontal distance from the axis, z = height above ground).

### Tangential velocity (modified Rankine)

```
v_t(r) = V_max · (r / R_max)                          for r ≤ R_max
v_t(r) = V_max · (R_max / r)^α                        for R_max < r ≤ r_o
v_t(r) = V_max · (R_max / r_o)^α · (r_o / r)^α_o      for r > r_o        (r_o = n_o · R_max)
```

Mobile radar fits the flow just outside the core with α ≈ 0.5–0.7 (e.g. Spencer 1998,
Mulhall 1999), but the published fits don't say how far out that slower decay holds. Far out,
the air spiralling in keeps its angular momentum, so the swirl falls off like a free vortex,
1/r (α_o = 1). The switch point n_o ("outer reach") is therefore a **calibration**, not a
measurement: its default of 1.5 puts the presets' EF0 path widths at the top of the surveyed
maximum widths (WIND-24), and it is a user setting (1–4) for exploring wider or tighter
outer winds. At n_o = 1 the decay is 1/r from the core edge and α has no effect. Carrying the slow r^(−α) decay to any distance gave EF0 winds
4 km from an EF5 core and a 5.4 km wide EF0 path. Surveyed EF5 maximum widths are about
1.6–2.7 km (typical widths along the path are narrower), and the widest tornado on record
(El Reno, 2013) was 4.2 km.

### Vertical profile with near-ground overshoot

Real tornadoes are different from ordinary straight-line wind here. Radar (e.g. Doppler on
Wheels) and lab vortex simulators show the strongest winds **tens of meters above the
ground**, not aloft: in the "corner flow" where inflow turns upward, swirl speeds overshoot the
speed aloft. Below that peak, surface friction slows the wind, and rougher terrain slows it more.

The horizontal (tangential) speed is multiplied by a height factor h(r, z):

```
S(r)    = 1 + (S_peak - 1) · exp(-((r - R_max) / R_max)²)     overshoot, strongest near R_max

h(r, z) = S(r) · max(z / z_p, ε)^β                              for z < z_p   (friction layer)
h(r, z) = 1 + (S(r) - 1) · exp(-(z - z_p) / H_a)               for z ≥ z_p   (decays to 1 aloft; H_a = 50 m)
```

The two pieces meet at z = z_p with value S(r), so the profile is continuous. `β` depends on
terrain (rougher terrain gives a bigger β and a slower near-ground wind): a class value, or over
a roughness field (Spec 17) the β of the ground upwind of the point for the direction of the
horizontal wind at z_p there (above the friction layer, where roughness doesn't turn it). ε keeps the
speed nonzero at z = 0 for numerical stability. Far from the core, S → 1 and the profile is
an ordinary rise to full speed at z_p.

### Inflow and updraft: one mass flow *(v4.0)*

The air going into the tornado has to match the air going up. So both come from one function: the air carried up through height z inside a
circle of radius r (per radian and per unit density, m³/s):

```
M(r, z) = Φ_s(r) · (1 − e^(−z/d)) · (1 − ζ)  +  Φ_b(r) · ζ            ζ = min(z / D, 1)

v_r = −(1/r) ∂M/∂z          v_z = (1/r) ∂M/∂r
```

Whatever the two Φ are, the inflow through the side of any cylinder standing on the ground equals the air rising through its top, exactly.

- **Φ_s: the shallow layer near the ground.** Friction slows the swirl there, so the pressure drives air inward, hard and in a thin layer. Its
  depth is λ·R_max (λ = 0.2); d is half of it, so 86% of the inflow is below λ·R_max.
- **Φ_b: the air the storm's updraft draws in over the depth D** = min(cloud base, 500 m), slow and the same at every height below D. At D the
  core's updraft reaches W_max times its shape, and holds it to the cloud base, where the storm takes over (Spec 11).
- The factor (1 − ζ): what the shallow layer lifts goes over into the core's updraft on the way up.

With x = r / R_max, u = x² and q = e^(−u) (the shapes' only exponential):

```
Φ_s = k_r · V_max · R_max · d · F(x)          Φ_b = W · R_max² · G(x)          W = W_max · min(1, V_max / V_w)

one cell:  F₁ = 1 − q⁴                        f₁ = q                            G₁ = ½(1 − q)
two cells: F₂ = 1 − q³·(1 + 4u)               f₂ = (u·e^(1−u))² − k_d·q⁴        G₂ = ½e²·(¼ − q²(½u² + ½u + ¼)) − k_d/8·(1 − q⁴)
blend:     F = (1 − b)F₁ + b·F₂, and f and G alike                              G = ∫₀ˣ f·x′ dx′
```

which gives, with H = F′(x)/x (H₁ = 8q⁴, H₂ = 2q³(12u − 1)):

```
v_r = −k_r·V_max·(F/x)·[ e^(−z/d)·(1 − ζ) − (d/D)·(1 − e^(−z/d)) ]  −  W·R_max·(G/x) / D         (z < D; 0 above)
v_z =  k_r·V_max·(d/R_max)·H·(1 − e^(−z/d))·(1 − ζ)  +  W·f·ζ
```

F → 1 outside the core, so there the shallow inflow is k_r·V_max·R_max/r: a free vortex's, lifting no air on its way in. k_r is the inflow over
the swirl at the core's edge, at the ground.

**One cell and two cells.** Weak tornadoes are **one-celled**: air rises up the middle. Near the ground the inflow overshoots into the core and
turns up in a jet on the axis, half the core's radius wide. In simulations low-swirl tornadoes have the strongest updrafts near the ground, 8–20 m up,
and lift large debris most readily (Nolan 2025, citing Baker & Sterling 2017 and Miller et al. 2024). Intense tornadoes are usually **two-celled**:
strong rotation drops the pressure aloft on the axis so much that air is drawn *down* the center, while the updraft moves out into a ring near the
core radius. The sinking air reaches the ground, spreads **outward** along it, meets the inflow at about 0.43 R_max and turns up in the ring. Lab vortex
chambers show the switch is controlled by the **swirl ratio** (rotation relative to updraft), and mobile radar shows the central downdraft, the
outflow under it and the debris-free "eye" in intense tornadoes.

```
S = V_max / W_max                             swirl ratio (simplified: the core radius as the updraft radius)
b = smoothstep((S − S₁) / (S₂ − S₁))          0 = one-cell, 1 = two-cell
```

Because S uses the current V_max, a tornado starts one-celled while spinning up and can turn two-celled as it intensifies, then reverts while
roping out. Real tornadoes do this too. The depth λ·R_max follows the current core radius, so the balance holds at every moment. W fades with the
vortex below V_w = 10 m/s: without a vortex there is no core updraft, and no inflow to feed it.

**With a storm** the slow inflow (the terms in 1/D) carries the vortex's weight g (Translation, below): it is whole inside R_max and gives way outside to
the storm's own ground wind, which converges on the tornado by itself. Without a storm it stands alone at every radius.

**Cost** *(v4.0)*. Worked out for every building, tree and piece of debris, so it may not take longer than v3.8's. One exponential for the shapes
instead of up to three (none beyond 4.5 R_max), one for the layer (none above 12 d), and what depends on the tornado alone kept from point to point.
Measured over a roughness field with a storm, old and new side by side: the wide EF4 125 → 124 ns near the core and low, 143 → 133 ns out to 6 R_max, the small
EF1 98 → 103 and 121 → 127 ns, both 8 to 12% less up to 500 m. As first written it took 12 to 33% longer: numbers handed over through plain module variables
are a new object at each write (now in typed arrays), and `Math.hypot` is several times slower than the root it stands for.
*(v4.1)* Accepted (2026-12-28, the user; BL-148): near the core of the small EF1 a lookup takes 5 to 6 ns more than v3.8's, about 5%. At every other preset and
place measured it takes the same or less, and no benchmark scene is more than 10% slower.

### Translation

Ground-relative wind = storm-relative wind + a carried wind. Near the vortex the air moves
with it: the carried wind is the full translation velocity `V_trans` (a horizontal vector).
With cyclonic rotation this makes the right side of the path (relative to motion) faster by
2·|V_trans| than the left, which is why real damage swaths are usually worse on the right
side. Far away it is the environmental surface wind `V_env`: a tornado is steered by the
storm's mean wind through several kilometres of depth, much stronger than the wind at the
surface, so the far-field 10 m wind is not the forward speed. Between them it blends with the
vortex's own strength:

```
g(r)   = 1 for r ≤ R_max, v_t(r) / V_max beyond      (the swirl's radial shape)
carried = g·V_trans + (1 − g)·V_env
V_env  = V_trans · min(1, U_env / |V_trans|)         along the motion, U_env = 10 m/s
```

That carried wind slows near the ground like any surface wind: it is unchanged at and above
10 m and follows the terrain power law below, (max(z/10, ε))^β.

*(v3.0)* **With a storm** (the main sim, `TornadoState.storm` set), the far field is the
storm's own 10 m wind at the point (Spec 11 v2.0, "Storm winds at the ground": warm-sector
inflow, forward-flank outflow and the RFD surge), in place of V_env:

```
carried = g·V_trans + (1 − g)·V_storm(x)
```

so the RFD's damaging surge reaches the ground away from the vortex and fades into the vortex's
own carried motion near it. V_trans is the tornado's own ground velocity (with the storm
steering it, the storm's velocity plus the occlusion drift). Without a storm (the lab, the
wind tunnel, the tests), V_env as above.

### Multi-vortex mode (v3.0, Phase 12)

At high swirl the two-cell vortex's central downdraft reaches the ground and the ring of
strong winds breaks into **suction vortices**: 2–6 small, intense vortices orbiting inside the
core (lab vortex chambers: Ward 1972, Church et al. 1979; LES: Lewellen et al. 2000; mobile
radar: Wurman 2002, Wurman & Kosiba 2013, Bluestein et al. 2018). Fujita (1981) took cycloidal
ground marks as their traces; that is his hypothesis, not settled: in the 2016 Dodge City
tornadoes such marks formed with no suction vortices on radar, and Wakimoto et al. (2022, Mon.
Wea. Rev. 150) argue that the corner flow lays them. The model rests on the radar, chambers and
LES, not on the marks *(v3.7)*. Suction vortices carry the peak winds: the strongest damage in a
violent tornado lies in narrow, curving streaks inside a broader, weaker swath.

What decides it is the swirl, and the swirl that matters here includes the vortex's **width**.
In vortex chambers the swirl ratio is S = tan θ / (2a), where θ is the inflow's turning angle
(≈ V/W) and a = h / r₀ the aspect ratio of the inflow layer's depth to the updraft's radius: at
the same speeds, a wider vortex over the same inflow has more swirl. Observed
tornadoes agree: wide wedges are usually multi-vortex, thin ropes almost never, and broad but
fairly weak tornadoes (EF1–EF2) are sometimes seen with suction vortices too. So the
multi-vortex swirl is S (above) scaled by the core's width over a fixed depth H_c = 50 m (v4.0; the calibration's, WIND-28, no longer the
inflow layer's own depth, which now grows with the core):

```
S_v    = (V_max / W_max) · (R_max / (2H_c))               width-aware swirl (the chamber's 1/a)
m      = smoothstep((S_v − S_m1) / (S_m2 − S_m1))        multi-vortex weight
N      = clamp(round(S_v,peak / 1.2), 2, 6)               suction vortices, from the peak swirl
                                                           S_v,peak = (V_peak / W_max)·(R_max / (2H_c))
                                                           at the mature core radius (held for the run)
parent swirl × (1 − A·m·ψ(r)·fade(z)),  ψ(r) = exp(−((r − R_max) / (0.5·R_max))²)
                                                           the parent's mean swirl weakens on the
                                                           ring only; the outer flow keeps its
                                                           angular momentum (path widths, WIND-24)
fade(z) = e^(−max(0, z − z_p) / H_s)                       v3.1: the weakening fades aloft with
                                                           the vortices (aloft the parent is whole)
θ(t)    = ∫ Ω dt,  Ω = k_Ω · V_max / R_max                 v3.1: the orbit, integrated (Ω follows
                                                           the life cycle; kept in the sim)
vortex i: centre at r_v = R_max − r_c,  angle φ_i = φ₀ + 2πi/N − rot·θ   (with the parent's flow)
          Rankine core r_c = clamp(c_r · R_max, 5 m, 50 m)
          peak tangential v_i = A · m · V_max · a_i · h(R_max, z) · fade(z)
          a_i = 0.75 + 0.25 · sin(θ / T_i + ψ_i),  T_i ∈ [0.7, 1.3] orbits
```

*(v3.1)* Each vortex orbits at r_v = R_max − r_c, so its own strongest wind (at r_c from its
centre, on its outer side, where its swirl adds to the parent's) lies on the ring of maximum wind:
the peak round the core is then the single vortex's (measured +0.6 % on the ring, +1.0 %
anywhere), at the vortices' angles. With the centres on R_max the peak sat r_c outside it, where
the parent is weaker.

φ₀, T_i and ψ_i come from the seeded RNG (rule 6) when the tornado forms and travel in
`TornadoState.subvortices`; `windAt` stays a pure function of the state. The parent's
reduction and each suction vortex's peak share one A·m, so the strongest wind round the
core (parent plus a vortex at full strength, a_i = 1) equals the single vortex's: the EF
calibration, the presets' ratings and WIND-21's ceiling hold, while the mean wind round the
core (at R_max) drops to (1 − A·m) of the peak. That is the observed difference: a multi-vortex
tornado's peak winds are confined to its suction vortices. *(v3.3, checked against mobile
radar)* The Doppler on Wheels measured the vortices of the Mulhall tornado of 3 May 1999 at
±40–50 m/s on an azimuthal mean of 70–80 m/s, peaks 110–130 m/s, and those of Spencer, SD 1998
at 20–30 m/s on 85–95 m/s (Wurman 2002). So a vortex's own wind is 0.31–0.45 of the peak at
Mulhall and 0.16–0.29 at Spencer, and the ring's mean 0.54–0.73 and 0.68–0.90 of it. Here a
vortex's own wind is A·a_i = 0.21–0.35 of the peak over its lives and the ring's mean 0.71–0.79
(WIND-26): between the two tornadoes, so A stays 0.35. The vortices moved at 0.5–0.9 of the
parent's mean (Mulhall's vortex A at ~52 m/s, 0.7–0.8): here Ω·r_v = 0.44 of the peak, 0.56–0.62
of the ring's mean. Their velocity peaks were typically 200–300 m apart, sometimes under 100 m,
with most of the shear within 40–100 m (beam 65 m; the parent's core 1.2 km across): here
r_c = 0.12·R_max (36–50 m for the multi-vortex presets) is that concentrated core, at the small
end of the observed sizes. A vortex's own pressure drop, ρv_i², is then 0.4–0.9 kPa for these
presets (2.4 kPa at Mulhall's ±45 m/s), against the ρ·g·H_f that the inflow at the ground needs
to condense (Spec 06; 2.9 kPa for the storm's inflow, H_f = 250 m): it condenses where the parent
already supplies the rest, near the funnel's edge, rather than making a funnel of its own. A vortex's swirl stands on the
parent's, with the same height profile up to z_p, and fades above it over H_s (they are
observed in the lowest few hundred metres to ~1 km). Their pressure deficit (below) adds to the
parent's, for the condensation tubes (Spec 06) and for the loads (Spec 02).

*(v3.1)* The mean wind round the ring is higher than (1 − A·m) of the peak: the vortices carry
circulation of their own (each adds a positive tangential mean on the ring). Measured at m = 1,
the mean speed is 0.71 (N = 2) to 0.79 (N = 6) of the peak, between (1 − A·m) and (1 − A·m/2)
(WIND-26).

*(v3.3)* **Each suction vortex lives and dies.** Observed suction vortices are transient: each
forms in the shear round the core, strengthens, circles for some seconds to about a minute and
decays while others form elsewhere on the ring, so their number changes from moment to moment and
they are unevenly spaced (Fujita 1981's photogrammetry of suction vortices; mobile radar:
Wurman 2002, Wurman & Kosiba 2013; LES: Lewellen et al. 2000, secondary vortices forming and
decaying within about an orbit). The N vortices are N slots, each running a sequence of lives on
the orbit's clock (so a life spans the same share of an orbit at any strength):

```
slot i:  cycle P_i ∈ [0.35, 0.8] orbits, offset o_i ∈ [0, 1)        (seeded when it forms)
         x = θ / (2π P_i) + o_i,  life k = ⌊x⌋,  u = x − k            (θ = ∫Ω dt, the orbit)
life k:  alive for d_k ∈ [0.55, 0.9] of the cycle, peak a_k ∈ [0.6, 1], place j_k ∈ [0.15, 0.85]
         (uniform draws keyed by the seed, i and k)
a_i = g_i · a_k · smoothstep(u / (0.35 d_k)) · smoothstep((d_k − u) / (0.45 d_k))   for u < d_k, else 0
φ_i = φ₀ + 2π (i + j_k) / N − rot·θ           it forms at j_k of its slot's sector and moves with the flow
g_i = clamp(2 + (N − 2)·m − i, 0, 1)          the first two from the start, the rest one at a time as m rises
```

A life rises over its first 35 % and decays over its last 45 %, so a vortex forms and dies at
zero strength and the wind stays continuous in time; at the EF4 preset's orbit (~64 s since its
V_peak is 59 m/s, Spec 07 v1.24; ~72 s at 52) a life is 12–46 s and a slot's gap 2–23 s. Two living vortices are never closer than 0.3 of the even
spacing (each forms inside its own sector and they all orbit at Ω), so the field's speed bound
keeps a floor on their separation. The draws are a counter-based hash of the seeded key (rule 6:
the key comes from the seeded stream; no RNG state is consumed per life), so the vortices stay a
pure function of θ and the seed. A seed without lives gives v3.1's steady vortices exactly
(evenly spaced, a_i = 0.75 + 0.25·sin(θ / T_i + ψ_i)); the sim always seeds lives. (v3.1's were
always there, evenly spaced, and all faded in together with m.)

Each suction vortex is compact: Rankine inside r_c, r_c/r outside, tapered smoothly to exactly 0
between 2·r_c and 4·r_c (×(1 − smoothstep((r − 2r_c)/(2r_c)))), so only points within 4·r_c of a
vortex's centre add its term, its circulation stays local, and the far field is v2.1's.

*(v3.1)* **Cost.** Points beyond the ring's reach (|r − r_v| ≥ 4·r_c) pay only the ring's
weakening, which over a roughness field reuses the overshoot's exponential (ψ is its 4th power at
the ring's width of 0.5·R_max). Within it, a distance test per vortex, and the vortices' height
factor only where one reaches. Measured on points within 450 m of an EF4 wedge's axis (N = 4,
Apple M5): `windAt` over the town's roughness field 137 → 151 ns (+10 %), over a class 80 → 111
ns; `pressureAt` 37 → ~50 ns. The parent's deficit tables are built once per α and n_o
(2 × 241 values).

### Pressure deficit (cyclostrophic balance)

In a tornado the inward pressure-gradient force balances the centrifugal force of the swirl
(cyclostrophic balance, dp/dr = ρ·v_t²/r). Integrating the Rankine profile aloft gives the
pressure drop relative to the far field:

```
m = n_o^(−2α)                                                  (= (R_max / r_o)^(2α))
Δp(r) = ρ·V_max² · m/(2α_o) · (r_o / r)^(2α_o)                                 for r ≥ r_o
Δp(r) = ρ·V_max² · [ ((R_max / r)^(2α) − m)/(2α) + m/(2α_o) ]                 for R_max ≤ r < r_o
Δp(r) = ρ·V_max² · [ (1 − m)/(2α) + m/(2α_o) + ½·(1 − r²/R_max²) ]            for r < R_max
```

The center deficit is ρ·V_max²·((1 − m)/(2α) + m/(2α_o) + ½). For the default tornado (60 m/s,
α 0.6, default outer reach) that's about 49 hPa; measured
tornado deficits range from a few hPa to about 100 hPa. Following boundary-layer theory, the
pressure field is imposed from above and taken as independent of height near the ground.
Spec 02 uses it for roof uplift; Spec 06 uses it to shape the condensation funnel.

*(v3.1)* **With suction vortices** the deficit follows the swirl that is there. The parent's
comes from its weakened mean swirl v̄ = v·(1 − c·ψ), c = A·m·fade(z):

```
Δp_parent(r) = Δp(r) − ρ·V_max² · (2c·I₁(r / R_max) − c²·I₂(r / R_max))
I₁(x) = ∫ₓ^3 v̂²·ψ / x′ dx′,  I₂(x) = ∫ₓ^3 v̂²·ψ² / x′ dx′      (v̂ = v / V_max; ψ(3 R_max) ≈ e^−16)
```

I₁ and I₂ depend only on α and n_o (tabulated once, 240 cells over 0–3 R_max, Simpson per cell),
so the life cycle costs nothing. Near the ground (z ≤ z_p) it is independent of height as above;
above z_p the weakening fades, so aloft the parent's deficit returns to the single vortex's. At
m = 1 the centre's deficit is 0.68 of the single vortex's (EF4 wedge 36.6 → 25.0 hPa): a
two-cell, multi-vortex tornado's mean pressure drop is shallower, its sharpest drops in the
suction vortices. Each vortex adds its own, the cyclostrophic integral of its tapered Rankine
swirl:

```
Δp_i(ρ) = ρ·v_i² · D(ρ / r_c),  D(x) = ∫ₓ^4 f(x′)² / x′ dx′,  D(0) = 0.930     (0 beyond 4·r_c)
v_i = A·m·V_max·a_i·fade(max(z, z_p))                     (the swirl just above the corner flow,
                                                           as the parent's deficit takes V_max)
Δp(x, z) = Δp_parent(r) + Σ_i Δp_i(|(x, z) − centre_i|)
```

Round the orbit the pressure is lowest at each vortex (WIND-32). The vortices' deficits are
added to the parent's, not solved together: their interaction (the azimuthal mean of the
eddies' v′²) is left out.

### Lifecycle

`V_max(t) = V_peak · L(t)`, using smooth (smoothstep) ramps:
- spin-up (0 → T_up): L rises 0 → 1;
- mature (T_up → T_up + T_mature): L = 1;
- rope-out (T_rope): L falls 1 → 0, and the core narrows from its width at the start of rope-out
  to 0.3·R_max (the vortex narrows into a rope).
- *(v3.2)* Until rope-out the core's radius is R_max·(0.35 + 0.65·W(t)), W = smoothstep((t/T_up −
  0.4)/1.1): it forms narrow, starts to broaden 0.4 of the way through the spin-up, behind the
  strength, and reaches R_max at 1.5·T_up, in the mature phase. (v3.1: it formed at 1.5·R_max
  and tightened, so a violent tornado came down as its widest wedge.)
- *(v4.2)* **The app's own runs end as a rope** (`ropeEnding`): over the first 62% of T_rope the core narrows to 0.16·R_max, and the strength holds for 30% of it and then falls to 0. So the tornado is a thin rope while it still has
  most of its wind, as real ones often are. Every other run (tests, benchmarks, validation storms, the frame test, the lab) keeps the ending above, so their results stay comparable.

### Gusts

Field speeds are **3-second-gust equivalent**. That's the averaging period the EF scale and
its Damage Indicators were calibrated against, so the damage model in Spec 03 can use
published failure speeds directly with no conversion. Short-period turbulent fluctuations are
not modeled in v1 (see Simplifications).

### EF rating

The EF rating comes from the peak ground-relative horizontal speed at z = 10 m, as returned by
`windAt` (so the near-ground overshoot is included). EF bounds (mph): EF0 65–85, EF1 86–110,
EF2 111–135, EF3 136–165, EF4 166–200, EF5 > 200.

## Interface

```ts
// src/core/wind/types.ts
// Vec2 is a ground-plane vector { x, z } (world Y is up).
interface TornadoState {
  center: Vec2;          // m, ground position of the axis
  subvortices?: Subvortices;   // v3.0: multi-vortex state (absent or m = 0: single vortex)
  storm?: StormSurface;        // v3.0: the storm's 10 m wind (Spec 11), the far field when set
  velocity: Vec2;        // m/s, translation
  vMax: number;          // m/s, current peak tangential speed aloft (after lifecycle)
  rMax: number;          // m, current core radius (after lifecycle)
  alpha: number;         // outer decay exponent
  outerReach?: number;   // n_o = r_o / R_max (default 1.5 when absent)
  inflowRatio: number;   // k_r
  inflowDepth: number;   // λ·R_max, m: the shallow inflow layer's depth now (v4.0; d is half of it)
  updraftDepth?: number; // D, m: where the core updraft reaches W_max (v4.0; 500 when absent)
  updraftMax: number;    // W_max, m/s
  overshoot: number;     // S_peak
  zPeak: number;         // z_p, m
  rotation: 1 | -1;      // 1 = cyclonic
}
type TerrainClass = "open" | "suburban" | "urban";
type Terrain = TerrainClass | RoughnessField;   // Spec 17

// src/core/wind/windField.ts
function windAt(p: Vec3, s: TornadoState, terrain: Terrain): Vec3;  // m/s, world frame, ground-relative

// src/core/wind/efScale.ts
function efRating(speedMs: number): 0 | 1 | 2 | 3 | 4 | 5 | null;   // null below EF0

// src/core/wind/pressure.ts
function pressureDeficit(r: number, s: TornadoState, z?: number): number;   // Pa, ≥ 0; the
                                     // parent's (axisymmetric; v3.1: from its weakened swirl at z)
function pressureAt(x: number, z: number, s: TornadoState, height?: number): number;
                                     // v3.1: Pa at world (x, z), the suction vortices' added

// src/core/wind/lifecycle.ts
function lifecycle(t: number, p: LifecycleParams): { vMax: number; rMax: number };
```

```ts
// v3.0, v3.1 (src/core/wind/subvortex.ts)
interface Subvortices {
  weight: number;            // m, 0..1 (current swirl)
  count: number;             // N, 2..6 (from the peak swirl, held)
  coreRadius: number;        // r_c, m
  orbitRadius: number;       // r_v = R_max − r_c, m (v3.1)
  omega: number;             // Ω, rad/s (v3.1)
  angle: Float64Array;       // φ_i, rad, this step
  strength: Float64Array;    // a_i, 0.5..1, this step
  x: Float64Array;           // centres relative to the axis, m (v3.1)
  z: Float64Array;
  ring1: Float64Array;       // I₁, I₂ tables for the parent's deficit (v3.1; shared per α, n_o)
  ring2: Float64Array;
}
interface SubvortexSeed { phase: number; period: Float64Array; strengthPhase: Float64Array }
function seedSubvortices(rng: () => number): SubvortexSeed;   // own RNG stream (v3.1)
function subvortexState(s: SubvortexInputs, count: number, orbit: number, seed: SubvortexSeed): Subvortices | undefined;
                                     // undefined where m = 0; orbit = θ, integrated by the sim
                                     // (Spec 08: `SimConfig.multiVortex`)
interface StormSurface {
  sample(x: number, z: number): Vec2;   // m/s, 10 m ground-relative storm wind at world (x, z)
}
```

`windAt` is a pure function: no side effects, no randomness, no time dependence beyond
what's in `TornadoState`.

## Parameters

| Name | Unit | Default | Range | Source / note |
|---|---|---|---|---|
| V_peak | m/s | 60 | 15–128 | aloft speed; with the near-ground overshoot and translation this spans sub-EF0 to upper EF5 (EF0 needs only ~18–22 m/s aloft) |
| R_max | m | 150 | 20–800 | rope to wedge; typical radar values 50–500 m |
| α | – | 0.6 | 0.5–1.0 | 1.0 = classic Rankine; radar-observed tornadoes typically 0.5–0.8 |
| n_o (outer reach) | – | 1.5 | 1–4 | r_o / R_max, where the decay turns to a free vortex. Calibrated, not measured: 1.5 puts the presets' EF0 path widths at the top of surveyed maximum widths (WIND-24); larger values give wider outer winds |
| α_o | – | 1 | — | free-vortex decay beyond r_o (angular momentum conserved by the inflow) |
| k_r | – | 0.5 | 0.0–1.0 | inflow over swirl at the core's edge, at the ground. Radar finds from about 0.2 (Russell 2012, low because of debris) to nearly 1 (LaGrange 2009, at 3.5 m: Wurman et al. 2013); fallen trees at Joplin 2011 read both 0.3–0.5 (NIST) and 2 (Godfrey et al. 2020). Nothing found justifies another single value |
| λ | × R_max | 0.2 | 0.05–1 | *(v4.0)* depth of the shallow inflow layer. Lewellen et al. 2000 (simulations) about 0.2; Rozel 2013, R_max 350–400 m: about 70 m (Cermak et al. 2013); Russell 2012, R_max 50–70 m: 10–14 m (Kosiba & Wurman 2013); LaGrange 2009 consistent (Metzger 2011, cited by Cermak) |
| D | m | min(cloud base, 500) | — | *(v4.0)* depth of the slow inflow, and the height at which the core updraft reaches W_max. Radar: 250 m near Rozel, 0.6–1 km at Mulhall 1999 (Lee & Wurman) |
| V_w | m/s | 10 | — | *(v4.0)* swirl below which the core updraft fades out; half the weakest preset's |
| H_a / H_c | m | 50 / 50 | — | *(v4.0)* fade of the overshoot above z_p (as the ASCE 7-22 tornado profile), and the depth in the suction vortices' swirl (WIND-28's calibration). Both were δ, one 50 m depth for everything, until v3.8 |
| W_max | m/s | 30 | 0–80 | core updraft at the height D and at the cloud base; radar-observed updrafts reach 30–80 m/s |
| S_peak | – | 1.3 | 1.0–1.6 | near-ground overshoot; lab and LES studies find ~1.2–1.6 |
| z_p | m | 20 | 5–60 | height of peak winds; observed ~10–50 m |
| β (open / suburban / urban) | – | 0.11 / 0.22 / 0.33 | — | standard power-law exponents; over a roughness field, β(z₀) through these values (Spec 17) |
| ε | – | 0.005 | — | numerical floor for z / z_p (0.1 m at the default z_p) |
| S₁ / S₂ | – | 1.1 / 1.7 | — | swirl thresholds for one-cell → two-cell; calibrated so at default W_max EF0–2 are one-celled, EF3 transitional and EF4–5 two-celled, matching radar observations |
| k_d | – | 0.5 | — | central downdraft strength / W_max at the height D; observed downdrafts are weaker than the annular updraft |
| x_d | – | 0.5 | — | downdraft radius / R_max (fixed: the closed forms above rest on it) |
| ρ | kg/m³ | 1.2 | — | near-surface air density in a warm, humid storm environment |
| \|V_trans\| | m/s | 12 | 0–30 | typical forward speeds 10–20 m/s |
| T_up / T_mature / T_rope | s | 60 / 180 / 90 | — | gameplay-scaled; real lifetimes vary from minutes to over an hour |
| S_m1 / S_m2 | – | 1.8 / 4.0 | — | v3.0: width-aware swirl S_v where suction vortices start / are fully developed; calibrated against observed structure (WIND-28): ropes and cones (EF0–EF2 presets, S_v 0.3–1.1) single-vortex, the EF3 borderline (2.2, m ≈ 0.1), the EF4 wedge (5.2) and EF5 (6.8) fully multi-vortex, and a weak but wide tornado (26 m/s aloft, R_max 300 m: S_v 2.6) partly |
| A | – | 0.35 | — | v3.0: suction-vortex share of the peak; LES finds a multi-vortex tornado's mean swirl ~0.6–0.7 of its local peak (Lewellen et al. 2000) |
| k_Ω | – | 0.5 | — | v3.0: suction vortices orbit at about half the parent's tangential speed (Fujita 1981; DOW subvortex tracks) |
| c_r | – | 0.12 | — | v3.0: suction-vortex core / R_max; observed cores tens of metres (Wurman 2002) |
| H_s | m | 200 | — | v3.0: fade of the suction vortices above z_p |

All values live in `src/config/wind.ts`.

## Acceptance criteria

- **WIND-01**: With translation = 0 and z = 300 m, |v_t| peaks at r = R_max (±1%).
- **WIND-02**: With translation = 0, the horizontal speed is axisymmetric (equal within 1e-9
  at 8 evenly spaced angles for any fixed r, z).
- **WIND-03**: With translation V_trans, at z = 300 m (above the inflow layer), the
  ground-relative speed at r = R_max on the right of the path exceeds the left by 2·|V_trans| (±1%).
- **WIND-04** *(v4.0)*: The shallow layer alone (W_max = 0): at two layer depths (z = 2λ·R_max) the radial wind is < 5% of its z = 0 value at the same r.
- **WIND-05** *(v4.0)*: In a one-cell vortex the radial component is inward (toward the axis) near the ground for all r > 0.
- **WIND-06**: In a one-cell vortex (S ≤ S₁) the vertical component is positive (up) in the
  core. In every regime |v_z| at r = 2·R_max is < 5% of W_max.
- **WIND-07**: At z = 300 m, between R_max and r_o, v_t decays as r^(−α) (fitted exponent within ±2%).
- **WIND-23**: At z = 300 m, beyond r_o, v_t decays as r^(−α_o) (fitted exponent within ±2%), and
  v_t is continuous at r_o (jump < 1e-9 relative).
- **WIND-08**: `windAt` is deterministic: identical inputs give identical outputs.
- **WIND-09**: `windAt` returns finite values everywhere, including r = 0 and z = 0.
- **WIND-10**: `efRating` maps the EF bounds correctly at each boundary (64, 65, 85, 86, ...
  200, 201 mph) and returns null below 65 mph.
- **WIND-11**: Setting rotation = −1 mirrors the field (the left side becomes stronger).
- **WIND-12**: With the lifecycle, V_max is 0 at t = 0, V_peak in the mature phase, and
  returns to 0 at the end of rope-out. R_max is smaller at the end of rope-out than when mature.
  *(v3.2)* The core's radius is 0.35·R_max at t = 0, R_max·(0.35 + 0.65·W(t)) until rope-out
  (non-decreasing, R_max from 1.5·T_up), and continuous into rope-out.
- **WIND-41** *(v4.2)*: With `ropeEnding`, before the rope-out the lifecycle is WIND-12's, exactly. In it the core narrows from its width then to 0.16·R_max by 62% of T_rope, while the peak speed is still over half of V_peak, and
  stays there; the speed holds until 30% and falls to 0 at the end, both without a jump. Without the option nothing changes, bit for bit; only the app's own runs turn it on.
- **WIND-13**: At r = R_max the storm-relative tangential speed peaks at z = z_p, where it equals
  S_peak · V_max (±1%), and approaches V_max aloft (within 1% at z = z_p + 5H_a).
- **WIND-14**: Near the ground (z = 5 m), urban terrain gives lower horizontal speed than
  open terrain at the same point.
- **WIND-15**: The horizontal speed profile is continuous in z at z = z_p (jump < 1e-6 relative).
- **WIND-16** *(v4.0)*: For S ≥ S₂ (two-cell), the flow on the axis is downward and the flow at
  r = R_max is upward, at every height; the updraft peaks at R_max (±2%) from the height D up, and between 0.6 and 1 R_max below it.
- **WIND-18**: The center pressure deficit equals ρ·V_max²·((1 − m)/(2α) + m/(2α_o) + ½) with
  m = n_o^(−2α) (±1e-9 relative); with α = α_o it is the single-power-law ρ·V_max²·(1/(2α) + ½).
- **WIND-19**: The pressure deficit is continuous at R_max and r_o, decreases monotonically with r, and
  satisfies cyclostrophic balance (dΔp/dr = −ρ·v_t²/r, numerically within 0.5%).
- **WIND-20**: The carried (translation and environmental) wind is unchanged at and above 10 m and
  reduced below it by the terrain power law; far from the core at 1 m it's slower than at 10 m,
  and slower over urban than open terrain.
- **WIND-22**: The carried wind at 10 m is g·V_trans + (1 − g)·V_env (±1e-9 relative): the full
  translation at r ≤ R_max, falling monotonically with r (g = v_t / V_max outside the core), and tending to the environmental wind
  min(|V_trans|, 10 m/s) along the motion (at 50·R_max within 15% of the way from it to V_trans).
- **WIND-21**: With a typical 15 m/s forward speed, V_peak = 94 m/s gives a 10 m peak at or
  below 135 m/s (the strongest measured tornado winds), and the maximum setting (128 m/s) gives
  380–400 mph, the hypothetical ceiling the user chose.
- **WIND-24**: At the default outer reach, path widths match damage surveys. For the mature
  Spec 07 presets on open terrain, the EF0 path width (where the peak 10 m wind over the pass
  is ≥ 65 mph, both sides together) is 0.3–1.0 km for EF3, 0.8–2.4 km for the EF4 wedge,
  0.5–1.0 km for the typical EF4 (*v3.5*; EF-era EF4 widths, Spec 07 decision 6) and 1.6–2.8 km
  for EF5. These are maximum widths, as surveys report them: EF4 Tuscaloosa–Birmingham 2011 up
  to 2.4 km (1.5 mi), EF5 Joplin 2011 ~1.65 km, Moore 2013 1.7–2.1 km (typical width ~1 km),
  Greensburg 2007 ~2.7 km; the record is El Reno 2013, 4.2 km. A larger outer reach gives a wider path (monotonic).
  *v4.0*: measured as the app runs a tornado, in its storm's wind (10 m/s here): EF5 2.60 km (v3.9: 2.61). With no storm at all nothing takes over
  from the slow inflow outside the core and the widest grow: the EF5 2.65 → 2.9 km, the EF4 wedge 1.75 → 1.84 km.
- **WIND-25** *(v3.0; v4.0)*: With no subvortex state, or m = 0, `windAt` gives the single vortex's field exactly (bitwise) everywhere.
- **WIND-26** *(v3.0, v3.1)*: Multi-vortex, no translation: round the circle r = R_max at z = z_p the
  horizontal speed has N maxima, at the suction vortices' angles (±2°); the highest equals the
  single-vortex peak at the same V_max (±3 %), and so does the highest anywhere; the azimuthal
  mean lies between (1 − A·m) and (1 − A·m/2) of it (v3.1: the vortices carry their own
  circulation). Above z_p + 3·H_s the suction vortices add < 3 % of V_max.
- **WIND-27** *(v3.0)*: The suction vortices orbit at Ω = k_Ω·V_max/R_max (±1e-9) and their
  strengths stay within 0.5–1; the same seed gives the same vortices and a different seed
  different phases. *(v3.3: in the sim, with lives, the strengths stay within 0–1 and a living
  vortex turns by Ω·dt a step within its life.)*
- **WIND-28** *(v3.0)*: N and m from the width-aware swirl S_v: at their peak the EF0–EF2 presets
  (Spec 07) are single-vortex (m = 0), the EF3 is borderline (0 < m < 0.2, N = 2), the EF4 wedge
  and EF5 presets are fully multi-vortex (m > 0.95) with N = 5 (4 before Spec 07 v1.24) and 6,
  and the typical EF4 (*v3.5*) is borderline like the EF3 (0 < m < 0.2, N = 2); at the same V_max and
  W_max a wider core gives a larger m (monotonic in R_max), so a weak but wide tornado (V_peak
  26 m/s, R_max 300 m) has 0.2 < m < 0.5; m rises and falls through the life cycle (none at
  formation or at the end of the rope-out).
- **WIND-29** *(v3.0)*: The field stays finite and continuous in space with suction vortices
  (at their centres and at the edge of their reach, jump < 1e-6 relative).
- **WIND-30** *(v3.0; v4.0: beside the slow inflow's own weight, WIND-39)*: With a storm, the carried wind at 10 m is g·V_trans + (1 − g)·V_storm
  (±1e-9 relative): the full translation at r ≤ R_max, the storm's 10 m wind far away; below
  10 m it slows by the terrain's power law (as WIND-20).
- **WIND-31** *(v3.0, validation; v3.6)*: Damage streaks: in an EF5 preset pass over open ground, the
  peak 10 m wind over the pass at a fixed distance from the track inside the core (half R_max)
  varies along the track (max − min over the mean, over 2 km) by more than 15 % (the suction
  vortices' cycloidal streaks), and by under 3 % for the same pass with multi-vortex mode off.
- **WIND-33** *(v3.3)*: Suction vortices live and die. With a seed with lives, each vortex's
  strength is g_i·a_k·(the life's rise and decay) exactly, 0 between lives and at each life's
  start and end, continuous in θ, its rate in θ within the state's bound; each life's peak lies in
  [0.6, 1], its alive share in [0.55, 0.9] and a slot's cycle in [0.35, 0.8] orbits; a living
  vortex moves with the flow (its angle turns by −rot·Δθ within a life) and two living vortices
  are at least 0.3·2π/N apart; slot i ≥ 2 is 0 while m ≤ (i − 2)/(N − 2) and slots 0–1 are not
  gated. Over 30 orbits the number of living vortices takes at
  least three values, the gaps between neighbours are uneven, and the lives at the EF4 preset
  last 10–60 s. The same seed gives the same lives; a seed without lives gives v3.1's vortices
  exactly; `vortexSpeedBound` bounds the vortices' wind and `vortexRateBound` its rate of change.
- **WIND-32** *(v3.1)*: With suction vortices the parent's pressure deficit is the cyclostrophic
  integral of its weakened swirl (±0.5 %), independent of height up to z_p and within 3 % of the
  single vortex's 3·H_s above it; each vortex adds ρ·v_i²·D(ρ/r_c) (±0.5 %), continuous at 4·r_c
  and nothing beyond; round the orbit the deficit peaks at each vortex (N peaks, ±1°); with
  m = 0 both functions give v2.1's deficit exactly.
- **WIND-17** *(v4.0)*: From the height D up the axis vertical velocity decreases monotonically as S rises from S₁ to S₂, and at every height with no
  jumps (one-cell and two-cell blend smoothly). Nearer the ground the lift grows with the swirl (v4.0), so it first rises a little (0.1% at 100 m).
- **WIND-34** *(v4.0)*: The air flowing in through the side of a cylinder on the axis equals the air rising through its top within 1%, for every
  preset, at its peak and while the core grows and shrinks, at radii from 0.2 to 3 R_max and heights from 2 m to the cloud base, and for the settings'
  extremes (no updraft, W_max 80 m/s, no inflow, k_r 1, R_max 20 and 800 m, λ 0.05 and 1, cloud base 250 m and 2.5 km). With a storm it holds inside R_max.
- **WIND-35** *(v4.0)*: At λ·R_max above the ground the shallow layer's inflow is under 15% of its value at the ground.
- **WIND-36** *(v4.0)*: In a two-celled tornado (S ≥ S₂) the wind 1 m up blows outward in the eye, inside 0.3 R_max, and inward from 0.6 R_max out; the
  outflow stays below the inflow at the core's edge.
- **WIND-37** *(v4.0)*: From the height D up the vertical wind is W_max·f(x) (±1e-9) and the air no longer flows in; at the cloud base it is what the storm
  takes over (STORM-26), in one- and two-celled tornadoes and with a cloud base from 250 m to 2.5 km. The field is continuous at D in v_z.
- **WIND-38** *(v4.0, validation)*: Russell, KS 2012 (V 40 m/s, R_max 60 m): the inflow at the core's edge at 5, 8 and 14 m is within 3 m/s of the radar's 7, 5 and 1 m/s.
- **WIND-39** *(v4.0)*: With a storm, the slow inflow is whole inside R_max and carries the weight g beyond, so far out only the storm's wind is left.
- **WIND-40** *(v4.0)*: `inflowBound` and the rate bound hold: no point's radial wind is above the bound, and what waits for the wind (buildings, trees, poles,
  vehicles) is looked at before its wind has risen by its margin, one- and two-celled, as the tornado forms, passes and ropes out.

## Simplifications / out of scope

- An analytic vortex instead of a solved flow. *(v4.0)* Inflow and updraft balance in mass (WIND-34); their strengths are still set, not solved from the
  pressure and the friction.
- *(v4.0)* The storm's own rising air along its gust fronts isn't balanced, and outside R_max the storm's ground wind stands in for the slow inflow without
  being made to match it (measured in the phase doc).
- *(v4.1)* Accepted (2026-12-28, the user; BL-144): that stand-in is a fair match in Classic and HP storms and a loose one in **LP storms**, whose own wind blows
  toward the tornado at only 0.74 (EF1), 1.3, 2.8 and 3.15 m/s (EF5) at the core's edge, against 1.2, 1.9, 4.6 and 7.1 needed. So between 1.5 and 4 R_max from an EF5 in an
  LP storm, 0.78 to 0.88 times as much air comes in as goes up (a Classic storm: 0.93 to 1.53). Inside R_max the balance is exact in every storm type (WIND-34).
- *(v4.0)* The jet on a weak tornado's axis is a mean over its width: 0.4·V_max just above the layer. Simulations show momentary updrafts of 1.5–2 times the
  swirl there (Rotunno et al. 2016; Nolan 2025), in cores narrower than the sim's.
- *(v4.0)* The eye's outflow follows from the balance and the shapes; radar shows it but gives few numbers.
- No local speed-up between buildings. Over a roughness field β varies with place and wind
  direction (Spec 17), but within a query it is one value for the whole friction layer.
- No short-period turbulence. Speeds represent 3-second gusts. A seeded gust-noise layer may
  be added later with its own criteria.
- The swirl ratio uses the core radius as the updraft radius; lab definitions vary, so the
  thresholds are calibrated to observed tornado behavior rather than lab values.
- *(v3.0)* Suction vortices are prescribed (count, orbit, size, strength) from the swirl, not
  solved; they don't merge, split or change number during a run, and they ride the parent's
  inflow and updraft fields unchanged (no updraft or downdraft of their own).
- *(v3.1)* Over a roughness field the direction that picks β (the wind at z_p) is the parent's,
  without the suction vortices or the ring's weakening: within 4·r_c of a vortex the friction
  layer's exponent is read for a direction off by up to the vortex's share of the wind.
- *(v3.1)* The suction vortices' pressure deficits add to the parent's mean one; the
  interaction of their swirl with each other's (the azimuthal mean of the eddies' v′²) is left
  out.
- *(v3.0)* The width-aware swirl S_v decides multi-vortex mode, but the one-cell/two-cell blend
  keeps its calibrated S = V_max/W_max (WIND-16, WIND-17). In a real vortex both follow the same
  swirl, so a weak, very wide tornado here can carry suction vortices while still drawn one-celled.
  Changing the cell structure's calibration is outside this phase.
- The core pressure deficit is defined in Spec 02 (loads), not here.

## Decisions

Made by Claude, prioritizing realism; see CLAUDE.md.

1. **Gust basis:** speeds are 3-second-gust equivalent, because the EF scale and its damage
   data are calibrated to that period. Using the same basis lets Spec 03 use published failure
   speeds directly.
2. **Near-ground overshoot:** included in v1 (S_peak = 1.3 at z_p = 20 m). It's one of the
   most important real features for damage, because peak winds sit at rooftop and treetop
   height, not aloft.
3. **Inflow inside the core:** *(until v3.8)* inflow followed v_t, so it tapered linearly to zero at the axis. Since v4.0 it follows from the mass flow
   (decision 12).
4. **Two-cell structure:** added in v1.2. Intense tornadoes have a central downdraft and an
   annular updraft; a single central updraft is only right for weak ones.
5. **Far-field wind (v1.8):** the translation velocity is carried with the vortex (weight
   g(r), the swirl's own radial shape), and the wind far away is an environmental surface
   wind of at most 10 m/s at 10 m (typical of tornadic environments; storm motion follows the
   0–6 km mean wind). Adding V_trans everywhere made a 30 m/s tornado blow 67 mph across the
   whole map.
6. **Outer decay (v1.10, v1.11):** the r^(−α) decay holds out to r_o = n_o·R_max, then turns
   to a free vortex (1/r, angular-momentum conservation). n_o is calibrated against
   damage-survey path widths, since radar fits don't bound the r^(−α) range: the old unbounded
   r^(−α) gave EF0 winds 4 km out on the right of an EF5 (5.4 km EF0 path, wider than the
   record). Default 1.5 (v1.11; was 2 in v1.10, which left the EF5 preset at 3.0 km, wider than
   every surveyed EF5 but El Reno). 1.5 rather than 1 keeps the radar-observed near-core α.
   A user setting so wider or tighter outer winds can be explored. Found by the user.

7. **Multi-vortex mode (v3.0).** Prescribed suction vortices on the ring of maximum wind, from
   the swirl ratio, because a solved flow is far outside the frame budget and the prescribed form
   keeps what matters for damage: where the peak winds are and how they move. The peak is
   conserved (the parent weakens by what the vortices add) so the presets' EF ratings, the record
   ceiling and every damage calibration stay as they were; what changes is where within the core
   the peak falls. N is held for the run so the field never jumps. Cost: N ≤ 6 terms for points
   near the ring only (the cheapest representation that keeps the streaks). The swirl that
   triggers it includes the core's width over the inflow depth (the vortex chamber's aspect
   ratio), not intensity alone: the first draft keyed it to V_max/W_max only, which made
   suction vortices a matter of EF rating and treated a rope and a wedge with the same speeds
   alike. Found by the user's question (2026-12-18).
8. **The storm's wind as the far field (v3.0).** V_env was a stand-in for the storm's surface
   wind: a fixed 10 m/s along the motion. With the storm in the sim, its own surface field
   (inflow, outflow, RFD surge) takes its place, blended by the same g(r), so the RFD's damage
   comes from the same wind as everything else.
9. **Suction vortices as built (v3.1).** Orbit at R_max − r_c (not R_max), so their peak lands on
   the ring of maximum wind and the peak is conserved where the EF calibration has it. The orbit
   is integrated (θ = ∫Ω dt, in the sim) rather than Ω·t, because Ω follows the life cycle and
   Ω·t would jump the vortices round the core as V_max and R_max change; the strengths cycle on θ
   for the same reason. They have their own seeded stream (seed ^ 0x5b7e1d29), so turning them on
   moves no other draw. The parent's weakening fades aloft with them, so aloft the field and the
   deficit are the single vortex's. The pressure follows the weakened swirl and adds each vortex's
   own (cyclostrophic), because the loads and the condensation funnel must see the same flow as
   the wind: keeping the single vortex's deficit under a 35 % weaker ring swirl overstated the
   core's pressure drop by half again.
10. **The core broadens as it matures (v3.2).** Mobile-radar studies of tornadogenesis and of
   large tornadoes find the vortex forming narrow near the ground and its core radius growing as
   it intensifies and after, often well into its mature phase (the circulation keeps growing as
   the parent feeds it), and violent tornadoes are commonly seen to touch down as a narrower cone
   that broadens into a wedge. The life cycle had the opposite (formed at 1.5·R_max and
   tightened). Now it forms at 0.35·R_max and broadens behind the strength, reaching R_max at
   1.5·T_up. The touchdown (set by V_max) is unchanged; the peak winds, path width and EF rating
   come from the mature phase, so they are unchanged. The suction vortices follow the width
   (Spec 01 v3.0's width-aware swirl): a violent tornado touches down with few or none and
   becomes multi-vortex as it broadens. Cost: none.
11. **Suction vortices live and die (v3.3).** The observed vortices are transient, so each
   slot runs lives rather than one steady vortex: the most realistic option that stays a pure
   function of the orbit and the seed (a solved field would need the vorticity dynamics the
   model leaves out). Lives run on the orbit's clock (a share of an orbit, as the LES finds)
   rather than seconds, so a slower, weaker tornado's vortices live longer in seconds, as its
   whole flow is slower. Each forms inside its own sector so two never overlap (they would merge
   in reality; overlapping cores would also break the speed bound the ground tracks and storm
   report rely on). More slots open as m rises (the chambers' vortex count grows with swirl, as
   N does here from the peak). A seed without lives keeps v3.1's steady vortices for the analytic
   checks (WIND-26, WIND-32) that need every vortex at full strength. Cost: a hash of three
   integers three times per vortex per step, and dead vortices are skipped in `windAt`.

12. **One mass flow for inflow and updraft (v4.0).** They were separate settings, and air in over air up came to 1.18 for the EF0 preset, 0.44 for the typical
   EF4 and 0.19 for the EF5. Now both are slopes of one function, so they balance whatever the settings, at no extra cost. Choices made:
   - **Depth: a fifth of the core radius,** the firmest result in the data (four sources, cores from 50 to 400 m). It follows the current radius.
   - **Where the layer's air rises.** Spread evenly over the core (the first draft) it gave an EF1 3–4 m/s at 30 m, against simulations where low-swirl
     tornadoes have the strongest updrafts near the ground. So it rises in a jet of half the core's radius when one-celled (the radius the eye has when
     two-celled) and in a ring peaking at 0.65 R_max when two-celled.
   - **The eye's outflow:** F₂ is the simplest shape with sinking air on the axis and a ring inside the core's edge that needs only powers of q. It puts the
     strongest outflow at about a tenth of the swirl, near 0.2 R_max.
   - **The slow inflow is spread over 500 m** at most, not up to a high cloud base: radar puts such inflow at 250 m to 1 km. Spread over a Classic storm's
     1.2 km it would leave almost no updraft in the lowest 100 m.
   - **It gives way to the storm's wind** outside the core by the weight g that already blends the carried wind. In a Classic storm that wind converges on
     the tornado by 1.5 to 6.9 m/s at the core's edge, about as much as the slow inflow needs, so the air isn't counted twice. *(v4.1)* This holds for
     Classic and HP storms; an LP storm's wind brings about half to two thirds of it (Simplifications).
   - **W_max keeps its place** as the updraft at the cloud base, so the swirl ratio, the switch to two cells, the suction vortices and the presets keep their
     calibration.
13. **The height of the strongest wind stays at 20 m (v4.0).** Kosiba & Wurman (2023) find the strongest winds within about 15 m of the ground, but those are
   momentary winds, as they and Nolan (2025) say: in the same simulations the mean wind peaks at 30–70 m, and the fastest 3-second gusts at 10 m are on
   average 10–25% above the mean wind aloft. The sim's winds are 3-second gusts, and its 10 m wind over open ground is 20% above V_max.
14. **A rope ending in the app only (v4.2).** Asked for with the storm's new look: the dying tornado weakened and narrowed together, so its funnel drew up into the cloud while it was still wide. Angular momentum argues for the other order: a vortex
   cut off from its inflow narrows first. The damage at the very end of a track changes a little: narrower, and strong for longer. As with the runs' ending (Spec 16 v1.21), the user wants such changes in their own runs only.

## Changelog

- v4.2 (2026-12-30, asked for by the user with the new look): the app's own runs end as a rope (WIND-41, decision 14). No other run changes. **Cost:** none. Approved.
- v4.1 (2026-12-28, Phase 15's validation; accepted by the user): two limits written down, the looser balance outside the core in LP storms (BL-144; decision 12, Simplifications) and
  the lookup's 5% near a small EF1's core (BL-148; Cost). Text only: no formula, criterion or code changed. Approved.
- v4.0 (2026-12-28, Phase 15): inflow and updraft from one mass flow (WIND-34 to WIND-40; WIND-04, WIND-05, WIND-16 and WIND-25 restated; decisions 12 and 13).
  The inflow layer's depth is a share of the core radius (λ = 0.2) instead of 50 m; the 50 m stays for the overshoot's fade and the suction vortices' swirl. In a
  two-celled tornado the air in the eye flows outward along the ground. Two simplifications gone: no mass balance, and no outflow from the eye. Approved.

- v3.8 (2026-12-24, Phase 14 slice C): over a roughness field the swirl and the carried wind's weight share one power, and what depends on the tornado
  alone is kept from point to point: 12–14% less time, the same wind to the last bit (800,000 points in four storms). No model change. Approved.
- v3.7 (2026-12-21, Phase 12's final gate, BL-067): cycloidal ground marks cited as Fujita's
  hypothesis, with Wakimoto et al. 2022's alternative beside it, and Bluestein et al. 2018's radar
  vortices added to the sources; WIND-31's measured figures corrected (30%, was recorded as 34%).
  No model change. Approved.
- v3.6 (2026-12-21, Phase 12 slice E): WIND-31 names its distance (half R_max) and its measure
  (max − min over the mean, over 2 km). Measured (`tests/validation/multi-vortex.test.ts`, the
  EF5 preset; figures corrected in v3.7): 30% with suction vortices, 0.0% without; 22–38% at
  0.25–1 R_max either side. No model change. Approved.
- v3.5 (2026-12-20, Phase 12): the typical EF4 preset (Spec 07 v1.25) in WIND-24 (its EF0 path
  0.5–1.0 km; 690 m measured) and WIND-28 (borderline: m 0.08, N = 2). No model change. Approved.

- v3.4 (2026-12-19, Phase 12): the EF4 preset recalibrated with its vortices (Spec 07 v1.24,
  V_peak 52 → 59 m/s): its swirl gives N = 5 (WIND-28); its EF0 path is 1.75 km wide on open
  ground, so WIND-24's EF4 range is 0.8–2.4 km (it was 0.8–1.7, narrower than real EF4s: the
  2011 Tuscaloosa–Birmingham EF4 was up to 1.5 mi wide); its orbit ~64 s, lives 12–46 s. No
  model change. Approved.

- v3.3 (2026-12-19, Phase 12): the vortices' strength, orbit speed and size checked against
  the Doppler on Wheels measurements of Mulhall 1999 and Spencer 1998 (Wurman 2002): inside them,
  no change. Each suction vortex lives and dies: N slots run seeded lives on
  the orbit's clock (peak 0.6–1, alive 55–90 % of a 0.35–0.8-orbit cycle), forming at uneven
  places in their own sectors, more slots opening as m rises (WIND-33, WIND-27 amended,
  decision 11). A seed without lives gives v3.1's steady vortices.
- v3.2 (2026-12-19, Phase 12): the core forms at 0.35·R_max and broadens behind the strength to
  R_max at 1.5·T_up; rope-out narrows from the width it has then (WIND-12, decision 10).

- v3.1 (2026-12-18, Phase 12 slice C): the suction vortices as built. Orbit radius R_max − r_c
  (the peak conserved on the ring); the parent's weakening fades aloft; the orbit and strength
  phases integrated from Ω; WIND-26's mean restated (between (1 − A·m) and (1 − A·m/2), measured
  0.71–0.79) and its peak checked anywhere; the pressure deficit with suction vortices (WIND-32:
  the parent's from its weakened swirl, each vortex's own added; `pressureAt`); the interface as
  built (`Subvortices`, `subvortexState(s, count, orbit, seed)`, `seedSubvortices`); two
  simplifications noted. Approved.
- v3.0 (2026-12-18, Phase 12): multi-vortex mode (suction vortices from the swirl ratio,
  WIND-25 to WIND-29, WIND-31), triggered by a width-aware swirl (revised the same day, before
  any code, after the user asked why only EF5s had them); with a storm, the carried wind's far field is the storm's 10 m
  wind (WIND-30). Without either, the field is unchanged (WIND-25). Approved.

- v2.1: merged v1.10–v1.11 from main (BL-017, outer decay and outer reach) into the Phase 7
  line: the roughness field (v2.0) and the free-vortex outer decay are independent.
- v2.0: `windAt` takes a roughness field (Spec 17, Phase 7): β is read at the point for the
  direction of the wind at z_p, for the vortex friction layer and the carried wind alike. A
  class argument is unchanged; a uniform field at a class's z₀ gives the class's wind
  (TERR-07). The main sim's terrain is now the town's field, not one class.
- v1.11: outer reach n_o is a user parameter (1–4), default 1.5 (was a fixed 2). The spec no
  longer claims radar bounds the r^(−α) range: n_o is a calibration to surveyed path widths.
  WIND-24 tightened to surveyed maximum widths. EF0 path widths: EF3 0.78 → 0.72 km, EF4
  1.73 → 1.56 km, EF5 2.96 → 2.65 km. Center deficit ~5% below v1.10 (51 → 49 hPa for the default tornado).
- v1.10: outer decay turns to a free vortex (1/r) beyond r_o = 2·R_max (WIND-23, WIND-24;
  WIND-07, WIND-18, WIND-19 and WIND-22 reworded). The carried wind's weight follows the same
  shape, and the pressure deficit and condensation funnel follow from it. Center deficit at
  default α drops ~11% (58 → 51 hPa for the default tornado). EF0 path widths: EF5 preset
  5.4 → 3.0 km, EF4 2.4 → 1.7 km, EF3 0.95 → 0.78 km; peaks unchanged. Found by the user (BL-017).
- v1.9: optional tunnel flow on the wind state (`TornadoState.tunnel`, Spec 12): when set, `windAt` and
  `pressureDeficit` return the wind tunnel's power-law wind and uniform deficit instead of the vortex's.
  The tornado field is unchanged.
- v1.8: the translation velocity is carried with the vortex and blends to a ≤ 10 m/s
  environmental surface wind far away (WIND-22, WIND-20 reworded). Found by the user: with a
  30 m/s forward speed, 67 mph of wind blew across the whole map and damaged houses far from
  the tornado.
- v1.7: at the user's request, V_peak may go to 128 m/s (~400 mph at 10 m) to explore
  tornadoes beyond anything observed; the UI flags winds above the record as hypothetical
  (Spec 07, INST-11).
- v1.6: V_peak maximum lowered from 135 to 94 m/s (WIND-21). V_peak is the aloft speed; with
  the near-ground overshoot and translation, 135 m/s produced ~190 m/s at rooftop level, far
  beyond any measured tornado, and damage extended unrealistically far. Found by the user.
- v1.5: ε lowered from 0.05 to 0.005. The old floor held the profile constant below 1 m, so
  wind at ground level stayed near 94% of the peak and dragged resting debris along with the
  tornado. Heights of 1 m and above (houses, EF readout) are unaffected.
- v1.4: environmental wind follows the surface-layer profile below 10 m (WIND-20). Found in
  Phase 3: debris on the ground was being pushed by the full 15 m/s storm motion and never settled.
- v1.3: V_peak range lowered to 15 m/s (INST-06 showed EF0/EF1 presets need less than 30 m/s
  aloft once the near-ground boost is counted).
- v1.3: pressure deficit from cyclostrophic balance (moved here from Spec 02 so the funnel
  and probe can use it); WIND-18 and WIND-19.
- v1.2: one-cell / two-cell vertical structure driven by the swirl ratio; WIND-06 scoped to
  one-cell; added WIND-16 and WIND-17.
- v1.1: implementation alignment: added zPeak to TornadoState and defined Vec2 as {x, z};
  WIND-03 is evaluated at 300 m and WIND-13 on the tangential component (near the ground the
  inflow adds to the horizontal speed); T_mature default 180 s so the whole path fits the map.
- v1.0: resolved the open questions (see Decisions); added the overshoot profile (replacing
  the plain power law) and WIND-13 to WIND-15; WIND-04 moved to 4δ; WIND-01 and WIND-07 now
  test at 300 m, above the overshoot layer. Approved.
- v0.1: initial draft.
