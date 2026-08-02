# Procedural Micro-RPG Prototype

## Project Goal

Build a lightweight browser game that can eventually generate a complete 10-15 minute RPG adventure from a deterministic seed.

A generated adventure will ultimately contain:

- One starting town
- One wilderness region
- One short dungeon
- One boss encounter
- One basic enemy archetype
- One weapon archetype
- One potion archetype
- A few event spaces
- A playable path from the starting location through the boss
- A victory state

The first objective is not content variety. It is proving that one complete, valid adventure can be generated reliably.

## Technology

Use:

- TypeScript
- Phaser
- Vite
- CSS where appropriate
- Vitest for non-rendering unit tests
- Browser storage only when persistence is eventually needed

Do not use:

- React
- Vue
- Next.js
- A backend
- A database
- Authentication
- Tauri
- Electron
- Multiplayer
- Network requests
- External APIs
- A physics-based movement system
- Premade procedural-generation libraries unless explicitly approved

## Development Principles

1. Build one narrow vertical slice before adding variety.
2. Keep game rules independent from Phaser rendering whenever practical.
3. Use deterministic seeded randomness for all generated game content.
4. Separate generated adventure data from runtime game state.
5. Do not place procedural-generation logic directly inside Phaser scenes.
6. Use explicit TypeScript types instead of loosely structured objects.
7. Avoid global mutable state.
8. Prefer small modules with clear responsibilities.
9. Add unit tests for generation, validation, and game-rule logic.
10. Do not add abstractions before they are needed.
11. Do not add extra features merely because they may be useful later.
12. Every phase must leave the project runnable.
13. Never replace working systems wholesale without explaining why.
14. Use temporary geometric graphics rather than requiring art assets.
15. A generated adventure must be validated before the player can enter it.

## Intended High-Level Architecture

Organize the source code around these eventual concerns:

- `game/`: Phaser configuration, scenes, input, and rendering
- `world/`: maps, tiles, regions, coordinates, and collision data
- `generation/`: seeded randomization and procedural generation
- `content/`: archetypes and static definitions
- `systems/`: combat, inventory, events, progression, and related rules
- `state/`: generated adventure definition and mutable runtime state
- `shared/`: reusable types and utilities
- `tests/`: tests where colocated tests are not preferable

Do not create every future module immediately. This is the intended direction, not permission to scaffold unused architecture.

## Development Sequence

The expected sequence is:

1. Project setup
2. One-room movement and collision
3. Tile coordinates and event spaces
4. Multiple fixed connected regions
5. One fixed complete adventure
6. Seeded random utility and adventure manifest
7. Procedural wilderness generation
8. Procedural dungeon generation
9. Adventure validation and regeneration
10. Full generated-game loop
11. PWA support
12. Additional archetypes only after reliability is proven

## Current Task

For this step, only create `PROJECT.md`.

Do not scaffold the application yet.
