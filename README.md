# Procedural Micro-RPG Prototype

A lightweight browser-based procedural micro-RPG prototype built with TypeScript, Phaser, and Vite. The current prototype generates a deterministic playable adventure from a seed, combining fixed content with generated wilderness and dungeon maps.

## Prerequisites

- Node.js 20.19+ or 22.12+
- npm

## Commands

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Start a new game from the title screen with an optional seed and optional Wilderness biome. Leaving the seed blank creates a new seed; leaving biome as "Seed chooses biome" deterministically selects Forest or Mountain from the seed. For testing, `?seed=example-seed` pre-fills the seed field and `?biome=forest` or `?biome=mountain` selects a biome. The deterministic contract is: the same normalized seed always creates the same biome-independent Wilderness structural plan, structural signature, anchors, required edges, optional edges, event-to-anchor assignments, and transition anchor identity. The same seed plus same biome produces the same realized terrain. The same seed with a different biome preserves structure but may realize routes, zone shapes, formations, terrain tags, colors, and local transition tiles differently inside that fixed plan. Move with Arrow keys or WASD. Interact with a faced tile by pressing `E`; open inventory with `I`; dismiss event messages with Enter, Space, or Escape. In combat, use `A` to attack, `P` to use a potion, and `F` to flee when available. If defeated, the player returns to town with health restored and inventory preserved. After defeating the boss, use `R` to replay the same seed and biome, `N` to generate a new adventure, or `T` to return to title.

Generated wilderness maps are larger than the fixed 1024x768 viewport. The world camera follows the authoritative tile-based player position and clamps at region bounds, while a separate UI camera keeps HUD, event panels, combat panels, victory screens, development minimap, and the debug overlay fixed at 1x screen scale. Exploration uses the same zoom across town, wilderness, dungeon, and boss room so roughly 20x15 tiles are visible. Wilderness generation first freezes a biome-independent structural plan, divides that plan into deterministic Region Contracts, realizes those contracts immediately with the selected biome grammar, stitches a coarse continuous map, and refines that map at exactly 2x tile resolution for gameplay. Region Contracts contain bounds, purpose, connector requirements, assigned anchors/events, neighboring region IDs, and deterministic seed namespaces; they contain no terrain, tiles, Phaser objects, rendering data, or entities. Biome profiles begin after structural identity and contracts are frozen; they may influence route realization, space composition, obstacle formations, terrain interpretation, landmark semantics, validation metrics, and placeholder palette. They may not influence skeleton style, anchors, graph construction, optional edge acceptance, branch intent, event assignment, or contract identity. The development minimap uses authoritative realized boundary transitions and generated Region Contract summaries, not independently derived corner or edge assumptions. In development builds, press `Tab` while in the Wilderness to cycle the minimap through off, structure, events, and diagnostic modes. Press `F9` to inspect biome, structural signature, realization ID, current Region Contract ID/role/seed namespace/connectors/anchors, authoritative transition coordinates, minimap marker coordinates, terrain, coarse/refined sizes, camera coverage, spatial metrics, refinement metrics, derived current zone, validation status, and the active seed; press `M` to log structural plan data, Region Contracts, transition objects, biome profile data, terrain-tag distribution, coarse ASCII, refined ASCII, macro graph, intended and physical adjacency, route profiles, minimap data, and current-zone ASCII map; press `C` to copy the active seed. Wilderness ASCII uses `#` for blocked, `.` for ordinary floor, `=` for broad route, `:` for narrow route, `+` for junction, `c` for critical-route zone center, `o` for optional-zone center, `p` for route pocket, `S` for town transition, `X` for dungeon transition, `E` for enemy, `P` for potion, and `M` for message. Current-zone ASCII uses `C` only to mark connector geometry from zone metadata.

Run tests:

```bash
npm test
```

Run the quick wilderness geometry harness:

```bash
npm run test:geometry
```

Run the medium 500-seed complete-adventure reliability harness:

```bash
npm run test:reliability
```

Run the 5,000-seed milestone reliability harness:

```bash
npm run reliability:milestone
```

Run type checking:

```bash
npm run typecheck
```

Create a production build:

```bash
npm run build
```
