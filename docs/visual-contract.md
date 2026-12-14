# 《金港柴兵 · PAW EXTRACT》Visual Contract (V4.0)

## 1. Visual North Star & Art Direction
- **Target Aesthetic**: 《Brawl Stars》×《Kingshot》**暖阳高饱和卡通 PBR**（Sunny Cartoon Tactical Harbor）。
- **Palette & Lighting**:
  - Sky & Ocean: Bright azure sky (`#5ec7ff` → `#b8ecff`), vibrant turquoise harbor water (`#1497c6` → `#2ec4d6`) with gentle animated shoreline foam.
  - Ground Value Partition (Clear Silhouette Readability):
    - **Zone 1 · 外围补给区 (Outer Supply Pier)**: Warm sunlit sandstone/cream concrete (`#e9dac0`), painted cyan dock markings.
    - **Zone 2 · 中央金库集装箱区 (Central Vault Yard)**: Cool harbor slate tarmac (`#738598`) contrasting warm coral-orange (`#f97316`), teal (`#0ea5e9`), and sunflower (`#facc15`) shipping containers.
    - **Zone 3 · 重装 Boss 警戒区 (Mecha Crab Pad)**: Charcoal-slate tarmac (`#4a5568`) framed by yellow-black hazard stripes (`#f59e0b` / `#1e293b`) and crimson warning lights.
    - **Extraction Helipads (×2)**: Crisp white-emerald `H` landing pad + rotating signal tower + colored flare smoke column during 8s defense.
  - Lighting Rig: Warm golden key `DirectionalLight(#fff3d6, 2.3)` with `PCFSoftShadowMap`, bright `HemisphereLight(#8ad8ff, #d4b892, 1.05)`, gentle fill. **STRICT BAN**: Never produce gloomy gray/black wasteland fog or crushed dark PBR shadows.

## 2. Four-Dimensional Aesthetics Ruler (四维美学指令尺)
1. **层次感 (Spatial Depth & Grounding)**: Every 3D entity (`shiba_operator`, `enemy_cat_raider`, `boss_mecha_crab`, `loot_crate_gold`, `extract_beacon`, `dock_workbench`, shipping containers) sits flush on `deckHeight(x, z)` (`minY ≈ 0`) casting soft grounded shadows; zero floating meshes, zero z-fighting, zero black `COLOR_0` vertex-color bugs.
2. **≥80% 留白 (Viewport Clarity & Framing)**:
   - Title / 3D Sunny Dock Workshop exposes `>= 80%` live 3D harbor canvas featuring 阿柴, the dockside workbench, collected Big Gold trophy showcase, and sparkling ocean; clean right/bottom minimal menu pills.
   - In-run HUD keeps the center `>= 75%` combat field completely unobstructed (compact corner HUD + bottom 6-slot backpack + distinct golden-rimmed 1-slot Titanium Safe Box).
3. **强化反馈微细节 (5-Beat VFX & Tactile Juice)**:
   - `HalfFloatType` MSAA `EffectComposer` + selective `UnrealBloomPass` (`threshold >= 1.05`, `radius 0.28`, `strength 0.32`), NaN-safe GLSL (`pow(max(0.0001, x), p)`).
   - Distinct 3D non-circular VFX via `src/vfx/` (`vfx-kit`): muzzle flash cones, bright bullet rails, directional impact shards, emissive `uHitFlash`, roll afterimage ghosts + dust puffs, 1.2s radial loot arc + towering golden light pillar on Big Gold drop, Boss claw cone & mortar ground telegraphs, 8s extraction colored signal smoke + pulsing danger ring.
4. **统一设计语言 (Cohesive Cartoon-Tactical UI)**:
   - Warm amber-gold (`#ff9f1c`), harbor cyan (`#0ea5e9`), crisp dark-ink card frames (`#0f172a` @ 86% alpha with crisp border & bold Chinese typography), rarity color-coding (白 `#e2e8f0` / 蓝 `#38bdf8` / 紫 `#c084fc` / 金 `#fbbf24`).
   - Zero prototype/debug text ("白盒", "Demo", "TODO", raw English keys), zero overlapping/truncated buttons on both `1280×720` desktop and `844×390` mobile landscape.

## 3. Core 3D Asset Manifest (`public/assets/models/`)
| File | Role | Target Height / Scale | Budget |
| :--- | :--- | :--- | :--- |
| `shiba_operator.glb` | Hero 战术柴犬特工 · 阿柴 (goggles, tactical vest, oversized pack) | `1.55m` tall, `+Z` forward, `minY=0` | `8k–16k` tris |
| `tactical_blaster.glb` | Hero weapon mounted at right socket | `0.85m` long, barrel `+Z` | `2k–6k` tris |
| `enemy_cat_raider.glb` | Pirate Cat Raider (`1.0x`) & Elite Enforcer (`1.32x` crimson-gold tint) | `1.45m` tall, `+Z` forward, `minY=0` | `2k–6k` tris |
| `boss_mecha_crab.glb` | Heavy Harbor Mecha Crab Boss | `2.55m` tall, `+Z` forward, `minY=0` | `8k–16k` tris |
| `loot_crate_gold.glb` | 4-tier loot crate / golden vault safe | `1.05m` tall, `minY=0` | `2k–6k` tris |
| `extract_beacon.glb` | Extraction helipad signal tower | `3.20m` tall, `minY=0` | `2k–6k` tris |
| `dock_workbench.glb` | 3D Sunny Dock Workshop upgrade table | `1.35m` tall, `minY=0` | `2k–6k` tris |

## 4. V4.0 Core 12-Screenshot Inspection List (`screenshots/`)
Audit strictly via `vision-qa --effort medium --batch 4` (**Stop-Loss Gate: `P0 = 0` passes; non-blocking P1 logged to backlog**):
1. `01-title-dock-hideout.png` — Title & 3D Sunny Dock Workshop (`>= 80%` live 3D view, 阿柴 + workbench + Big Gold showcase + clear start/upgrade buttons)
2. `02-outer-pier-loot.png` — Outer Supply Pier active gameplay (sunny harbor palette, grounded hero, crate, patrol cat, clean HUD)
3. `03-loot-open-strip.png` — 3-frame horizontal motion strip (`t`, `t+60ms`, `t+120ms`): crate opening → golden light pillar burst → loot popup
4. `04-combat-roll-strip.png` — 3-frame horizontal motion strip: invulnerable dodge-roll afterimage → muzzle fire + tracer → enemy hit-flash & knockback
5. `05-roguelite-chip-select.png` — 3-choice Tactical Chip modal triggered mid-run (3 distinct readable cards, zero clipping)
6. `06-vault-container-zone.png` — Central Vault Container Yard (colored shipping containers, purple/gold safes, elite combat)
7. `07-boss-mecha-crab.png` — Heavy Boss Pad (Mecha Crab Boss, readable red ground telegraph, Boss HP bar, top golden crate)
8. `08-extract-climax.png` — 8-second Extraction Defense Climax (colored signal smoke flare, bold countdown HUD, converging wave)
9. `09-extract-victory.png` — Extraction Victory Settlement (`×1.5` bonus multiplier, full loot manifest, Big Gold Codex unlock, instant replay)
10. `10-defeat-safebox-nearmiss.png` — Defeat Settlement (1-slot Titanium Safe Box securing most valuable item, exact Near-Miss stats, `<0.5s` instant retry)
11. `11-dock-upgrade-workshop.png` — 3D Sunny Dock 4-Track Upgrade Panel (weapon, backpack/safebox, armor/HP, roll/loot speed with gold currency)
12. `12-mobile-844x390.png` — Mobile Landscape `844×390` active combat (left virtual joystick + right fire/roll/interact buttons `>= 44×44px` 100% in-viewport)

## 5. P0 vs P1 Rubric (Stop-Loss Contract)
- **P0 (Must Fix — Blocks Release)**: Blank/black canvas, Bloom NaN blackout, missing/pitch-black (`COLOR_0`) hero/boss/crate mesh, floating/sunken actors (`>0.25m`), clipped/off-screen/unclickable UI buttons on `1280×720` or `844×390`, overlapping unreadable HUD text, broken 3-frame strip (all 3 identical static frames), dark/gloomy wasteland lighting violating sunny harbor theme.
- **P1 (Non-Blocking Backlog — Log & Ship)**: Subtle texture polish, minor shadow aliasing, secondary prop density tweaks, small text kerning/margin preferences.
