# Procedural Micro-RPG Prototype

A lightweight browser-based procedural micro-RPG prototype built with TypeScript, Phaser, and Vite. The current prototype plays a fixed four-region adventure from a deterministic seed-backed manifest; maps are still hand-authored while seeded adventure identity and cosmetic variation are introduced.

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

Start a new game from the title screen with an optional seed; leaving the seed blank creates a new seed. For testing, `?seed=example-seed` pre-fills the seed field. Move with Arrow keys or WASD. Interact with a faced tile by pressing `E`; open inventory with `I`; dismiss event messages with Enter, Space, or Escape. In combat, use `A` to attack, `P` to use a potion, and `F` to flee when available. If defeated, the player returns to town with health restored and inventory preserved. After defeating the boss, use `R` to replay the same seed, `N` to generate a new adventure, or `T` to return to title.

Run tests:

```bash
npm test
```

Run type checking:

```bash
npm run typecheck
```

Create a production build:

```bash
npm run build
```
