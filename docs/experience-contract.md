# 《金港柴兵 · PAW EXTRACT》Experience Contract (V4.0)

## 1. Core 3-Minute Loop ("搜 · 打 · 撤 · 建")
Target session length: **2.5–3.5 minutes** per raid, zero dead time, `< 0.5s` instant re-deploy.

### A. 3-Tier Risk Harbor Map (`68m × 68m` bounded harbor pier)
1. **外围补给区 (Outer Supply Pier — South & West)**:
   - Low threat: Patrol Pirate Cats (`enemy_cat_raider`, `1.0x` scale, telegraphed burst shots + flank chase).
   - White & Blue Supply Crates (fast warm-up loot, ammo/heal packs, entry-tier treasures).
2. **中央金库集装箱区 (Central Vault Yard — Center)**:
   - Medium threat: Shipping-container tactical cover lanes, Elite Enforcers (`1.32x` crimson-gold scale, rapid burst + shield HP).
   - Purple & Gold Vault Safes (guaranteed high-value loot + triggers 3-choice Tactical Chip drop).
3. **重装 Boss 警戒区 (Boss Crane Pad — North-East)**:
   - High threat: **港湾机械巨蟹 Boss** (`boss_mecha_crab`, high HP, 2 readable telegraphed patterns: sweeping frontal pincer arc + 3-point artillery mortar rings).
   - Guards the Guaranteed Legendary Golden Crate containing a top-tier **大金 (Big Gold)** artifact.
4. **2 处撤离停机坪信号塔 (Extraction Helipads — North-West & East Pier)**:
   - Approach & press `E` (or mobile interact button) to ignite colored signal flare smoke and start the **8.0s Extraction Countdown**.

### B. 搜 (Loot Dopamine & 6-Slot Backpack + 1-Slot Titanium Safe Box)
- 4 Rarity Tiers: 白 (Common 150–300G) / 蓝 (Rare 450–750G) / 紫 (Epic 950–1,400G) / 金 (Legendary Big Gold 2,500–5,000G).
- 4 Iconic Big Gold Collectibles (大金图鉴):
  - `golden_lucky_cat` — **黄金招财猫** (2,500G)
  - `harbor_crown` — **海港皇冠** (3,200G)
  - `captain_helm` — **船长金舵** (4,000G)
  - `mithril_compass` — **秘银罗盘** (5,000G)
- Opening Mechanic: `1.2s` base hold/channel progress ring (reduced by Dock Workshop upgrades) → towering golden/rarity light beam + crisp chime + popup value badge.
- Backpack Rules: **6 main slots** (expandable to 8 via Workshop) + **1 dedicated Titanium Safe Box slot** that automatically protects the single highest-value item carried!

### C. 打 (Responsive Top-Down Tactical Combat + 3-Choice Roguelite Chips)
- **Desktop Controls**: `WASD` movement, mouse cursor aim + left-click/hold fire, `Space` invulnerable dodge-roll (`0.32s` i-frames, tumble animation, afterimage trail, short cooldown), `E` open crate / trigger extraction.
- **Mobile Landscape (`844×390`) Controls**: Left touch virtual joystick, right auto-aim-assisted fire pad, dedicated Roll and Interact (`开箱/撤离`) touch buttons (`>= 44×44px`, 100% inside viewport).
- **Kinesthetic Feel**: Muzzle recoil, `45ms` micro-hitstop on crits/elite kills, trauma camera shake, emissive white `uHitFlash`, directional enemy knockback.
- **5 Roguelite Tactical Chips (3-Choice Modal on Elite kill or Epic/Gold crate)**:
  1. `pierce` — **穿透弹**: Bullets pierce +1 enemy & +20% velocity.
  2. `frost` — **冰霜减速**: Hits chill enemies by 38% move speed for 2.2s with cyan frost trail.
  3. `homing` — **追踪微导**: Projectiles gently curve toward nearby enemies within 5.5m.
  4. `lifesteal` — **吸血续航**: Recover +5 HP per enemy hit and +18 HP on kill.
  5. `twin_fire` — **双联射速**: Fire twin parallel rounds +22% fire rate.

### D. 撤 (8s Defense Climax, Anti-Frustration Safe Box & Near-Miss)
- Activating either Extraction Beacon triggers an **8.0s countdown**, emits colorful signal smoke, plays extraction alarm & incoming chopper audio, and rallies nearby raiders toward the pad.
- Player must stay inside (or return to) the extraction pad circle when countdown hits `0.0s`.
- **Victory**: Keep 100% of backpack + Safe Box loot × **`1.5×` Extraction Bonus**, unlock carried Big Gold items in the Trophy Codex, earn gold for the 3D Dock Workshop.
- **Defeat (Anti-Frustration + Near-Miss)**: Drop non-safebox slots, but **100% retain the 1-slot Titanium Safe Box item** (auto-slotted highest value item). Settlement displays exact Near-Miss telemetry (remaining extraction seconds or distance to nearest beacon, total value nearly extracted, secured Safe Box value) + **`< 0.5s` 一键再战 (Instant Redeploy)**.

### E. 建 (3D Sunny Dock Hideout — 4 Permanent Upgrade Tracks in `localStorage`)
Live 3D sunny harbor hideout shown on title & between raids (interactive workbench + orbiting showcase of unlocked Big Gold items):
1. **主武器改枪 (Weapon Mod)**: +18% damage & +10% fire rate per rank (Lv 0 → 5).
2. **安全箱 / 背包扩容 (Pack & Safebox)**: +1 backpack slot & +12% loot sell value per rank (Lv 0 → 5).
3. **护甲生命强化 (Armor & Vitality)**: +25 Max HP & +15 Shield per rank (Lv 0 → 5).
4. **翻滚 / 开箱速度 (Agility & Looting)**: -12% roll cooldown & -14% crate open time per rank (Lv 0 → 5).

## 2. Architecture & Anti-Green-Light-Corpse Gates
- **Pure Simulation (`src/game/`)**: 60Hz fixed-timestep deterministic simulation with **zero DOM / Three.js imports**, seeded RNG, exposed cleanly via `window.__PAW_DEBUG__` for deterministic automated tests & screenshot staging.
- **5 Host Verification Gates**:
  1. `npm run verify`: `tsc --noEmit && vitest run && vite build` (includes gameplay vitality tests: randomized seeds, enemy threat kills AFK/passive player, player attacks deal real damage, Boss HP killable, Safe Box saves top item on death, `×1.5` extract bonus, `localStorage` upgrade persistence).
  2. `node scripts/guard-check.mjs`: Static checks (zero DOM/Three in `src/game/`, NaN-safe GLSL guards, `COLOR_0` stripping, `HalfFloatType` bloom `threshold >= 1.05`, no `Effekseer`/`ozz-animation`, no prototype title).
  3. `node scripts/audio-decode-gate.mjs`: Real Chromium `AudioContext.decodeAudioData()` over 100% of `public/assets/audio/manifest.json` tracks, `0` console/page/404 errors.
  4. `node scripts/release-gate.mjs`: Release hygiene (icon/title check, `< 5MB` single-file check, no secret leaks, clean dist bundle).
  5. `npm run capture`: Playwright RTX 4090 capture of the 12 screenshots (including 2 stitched 3-frame motion strips + real pointer/touch clicks & 100% in-viewport bounding box assertions on `1280×720` and `844×390`, desktop draw calls `<= 140`, mobile `<= 90`).
