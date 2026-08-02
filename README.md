# Procedural Micro-RPG Prototype

A lightweight browser-based procedural micro-RPG prototype built with TypeScript, Phaser, and Vite. The long-term goal is to generate a complete 10-15 minute RPG adventure from a deterministic seed; this phase only establishes the minimal runnable project foundation.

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

Move with Arrow keys or WASD. Interact with a faced tile by pressing `E`; open inventory with `I`; dismiss event messages with Enter, Space, or Escape. In combat, use `A` to attack, `P` to use a potion, and `F` to flee when available. If defeated, the player returns to town with health restored and inventory preserved. After defeating the boss, press `R` on the victory screen to restart the same fixed adventure.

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
