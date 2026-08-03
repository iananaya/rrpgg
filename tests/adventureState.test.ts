import { describe, expect, it } from 'vitest';
import { createInitialRuntimeState } from '../src/state/runtimeState';
import { createRunSummary, isAdventureComplete, resetRuntimeState } from '../src/systems/adventureState';
import { generateFixedAdventureManifest } from '../src/generation/adventureManifest';

describe('adventure state', () => {
    it('activates victory state', () => {
        const state = {
            ...createInitialRuntimeState(),
            run: {
                ...createInitialRuntimeState().run,
                adventureComplete: true
            }
        };

        expect(isAdventureComplete(state)).toBe(true);
    });

    it('creates run summary values', () => {
        const state = {
            ...createInitialRuntimeState(),
            playerVitals: {
                currentHealth: 7,
                maxHealth: 10
            },
            run: {
                visitedRegionIds: new Set(['town', 'wilderness', 'dungeon', 'boss-room'] as const),
                regularEnemiesDefeated: 1,
                potionsCollected: 2,
                potionsUsed: 2,
                adventureComplete: true
            }
        };

        expect(createRunSummary(state)).toEqual({
            regionsVisited: ['town', 'wilderness', 'dungeon', 'boss-room'],
            regularEnemiesDefeated: 1,
            bossVictory: true,
            potionsCollected: 2,
            potionsUsed: 2,
            remainingHealth: 7,
            maximumHealth: 10
        });
    });

    it('resets runtime state completely', () => {
        expect(resetRuntimeState()).toEqual(createInitialRuntimeState());
    });

    it('resets runtime state from the same adventure manifest', () => {
        const manifest = generateFixedAdventureManifest('restart-seed');

        expect(resetRuntimeState(manifest)).toEqual(createInitialRuntimeState(manifest.adventureId, {
            currentRegionId: manifest.playerStart.regionId,
            playerPosition: manifest.playerStart.position,
            facing: manifest.playerStart.facing,
            equippedWeaponId: manifest.selectedWeaponId
        }));
    });
});
