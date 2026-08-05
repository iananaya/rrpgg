import { describe, expect, it } from 'vitest';
import { executeEvent, findEventById } from '../src/systems/events';
import {
    createVictoryRunSummary,
    parseUrlBiome,
    parseUrlSeed,
    replaySameSeed,
    startGeneratedGame,
    startNewSeedGame
} from '../src/systems/gameFlow';
import { resolveCombatAction, createCombatState } from '../src/systems/combat';
import { cavernHeart } from '../src/content/bosses';
import { basicSword, healingPotion } from '../src/content/items';

const expectStarted = (seed: string, nowMs = 1000) => {
    const result = startGeneratedGame(seed, nowMs);

    if (!result.ok) {
        throw new Error(result.friendlyMessage);
    }

    return result.run;
};

const inwardFacingForTest = (edge: 'north' | 'south' | 'east' | 'west') => {
    switch (edge) {
        case 'north':
            return 'down';
        case 'south':
            return 'up';
        case 'east':
            return 'left';
        case 'west':
            return 'right';
    }
};

describe('game flow integration state', () => {
    it('starts a new generated game in town', () => {
        const run = expectStarted('flow-new-game');

        expect(run.runtimeState.currentRegionId).toBe('town');
        expect(run.runtimeState.playerPosition).toEqual(run.adventure.manifest.playerStart.position);
        expect(run.runtimeState.events.consumedEventIds.size).toBe(0);
    });

    it('starts with an explicitly selected biome and preserves it on replay', () => {
        const started = startGeneratedGame('flow-biome', 1000, 'unused', 'mountain');

        expect(started.ok).toBe(true);

        if (started.ok) {
            const replay = replaySameSeed(started.run, 2000);

            expect(started.run.adventure.manifest.wildernessBiomeId).toBe('mountain');
            expect(started.run.adventure.wildernessTerrain.metadata.biomeId).toBe('mountain');
            expect(replay.ok).toBe(true);

            if (replay.ok) {
                expect(replay.run.adventure.manifest.wildernessBiomeId).toBe('mountain');
            }
        }
    });

    it('handles invalid biome selection safely', () => {
        expect(startGeneratedGame('flow-invalid-biome', 1000, 'unused', 'swamp').ok).toBe(false);
    });

    it('uses generated wilderness boundary anchors for transition facing and same-seed replay', () => {
        const run = expectStarted('flow-boundary-anchors');
        const replay = replaySameSeed(run, 2000);
        const townToWilderness = findEventById(run.adventure.adventure.events, 'town-to-wilderness');
        const dungeonToWilderness = findEventById(run.adventure.adventure.events, 'dungeon-to-wilderness');
        const skeleton = run.adventure.wilderness.graph.skeleton;
        const entrance = run.adventure.wilderness.metadata.assembly.boundaryTransitions.entrance;
        const exit = run.adventure.wilderness.metadata.assembly.boundaryTransitions.exit;

        expect(townToWilderness?.transition?.destinationFacing).toBe(run.adventure.regions.wilderness.entryPoints.fromTown.facing);
        expect(dungeonToWilderness?.transition?.destinationFacing).toBe(run.adventure.regions.wilderness.entryPoints.fromDungeon.facing);
        expect(run.adventure.regions.wilderness.entryPoints.fromTown.position).toEqual(entrance.inwardSpawnTile);
        expect(run.adventure.regions.wilderness.entryPoints.fromDungeon.position).toEqual(exit.inwardSpawnTile);
        expect(run.adventure.wilderness.metadata.assembly.townEntryCoordinate).toEqual(entrance.inwardSpawnTile);
        expect(run.adventure.wilderness.metadata.assembly.dungeonEntryCoordinate).toEqual(exit.inwardSpawnTile);
        expect(run.adventure.regions.wilderness.entryPoints.fromTown.facing).toBe(inwardFacingForTest(skeleton.metadata.entranceAnchor.edge));
        expect(run.adventure.regions.wilderness.entryPoints.fromDungeon.facing).toBe(inwardFacingForTest(skeleton.metadata.exitAnchor.edge));
        expect(entrance.anchorId).toBe(run.adventure.wilderness.metadata.structuralPlan.startAnchorId);
        expect(exit.anchorId).toBe(run.adventure.wilderness.metadata.structuralPlan.exitAnchorId);

        expect(replay.ok).toBe(true);

        if (replay.ok) {
            expect(replay.run.adventure.wilderness.graph.skeleton).toEqual(skeleton);
            expect(replay.run.adventure.wilderness.metadata.structuralSignature).toBe(run.adventure.wilderness.metadata.structuralSignature);
            expect(replay.run.adventure.wilderness.metadata.realizationId).toBe(run.adventure.wilderness.metadata.realizationId);
        }
    });

    it('replays the same seed with the same adventure definition and fresh runtime state', () => {
        const run = expectStarted('flow-replay');
        const mutatedState = {
            ...run.runtimeState,
            inventory: {
                ...run.runtimeState.inventory,
                potionQuantity: 2
            },
            events: {
                consumedEventIds: new Set(['wilderness-battle'])
            }
        };
        const replay = replaySameSeed({ ...run, runtimeState: mutatedState }, 3000);

        expect(replay.ok).toBe(true);

        if (replay.ok) {
            expect(replay.run.seed).toBe(run.seed);
            expect(replay.run.adventure.manifest.adventureId).toBe(run.adventure.manifest.adventureId);
            expect(replay.run.runtimeState.inventory.potionQuantity).toBe(0);
            expect(replay.run.runtimeState.events.consumedEventIds.size).toBe(0);
        }
    });

    it('starts a new-seed game with a different seed', () => {
        const first = expectStarted('flow-first');
        const second = startNewSeedGame(2000, 'flow-second');

        expect(second.ok).toBe(true);

        if (second.ok) {
            expect(second.run.seed).not.toBe(first.seed);
            expect(second.run.runtimeState.manifestId).toBe(second.run.adventure.manifest.adventureId);
        }
    }, 20_000);

    it('resets health, inventory, and consumed events between runs', () => {
        const run = expectStarted('flow-reset');
        const potionEvent = findEventById(run.adventure.adventure.events, 'wilderness-potion');

        if (potionEvent === null) {
            throw new Error('Missing potion event.');
        }

        const afterPotion = executeEvent(potionEvent, run.runtimeState).state;
        const replay = replaySameSeed({ ...run, runtimeState: afterPotion }, 5000);

        expect(replay.ok).toBe(true);

        if (replay.ok) {
            expect(replay.run.runtimeState.playerVitals.currentHealth).toBe(6);
            expect(replay.run.runtimeState.inventory.potionQuantity).toBe(0);
            expect(replay.run.runtimeState.run.potionsCollected).toBe(0);
            expect(replay.run.runtimeState.events.consumedEventIds.size).toBe(0);
        }
    });

    it('creates victory summary after boss victory', () => {
        const run = expectStarted('flow-victory', 1000);
        const combat = {
            ...createCombatState('boss-battle', cavernHeart, { canFlee: false, isBoss: true }),
            enemyHealth: basicSword.baseDamage
        };
        const victory = resolveCombatAction('attack', run.runtimeState, combat, cavernHeart, basicSword, healingPotion);
        const summary = createVictoryRunSummary(run, victory.runtimeState, 91000);

        expect(summary.seed).toBe('flow-victory');
        expect(summary.adventureTitle).toBe(run.adventure.manifest.title);
        expect(summary.bossVictory).toBe(true);
        expect(summary.elapsedMilliseconds).toBe(90000);
    });

    it('returns failure result for invalid seed and can recover with a valid seed', () => {
        const failure = startGeneratedGame('bad\nseed', 1000);
        const recovery = startGeneratedGame('recovered-seed', 2000);

        expect(failure.ok).toBe(false);
        expect(recovery.ok).toBe(true);
    }, 20_000);

    it('parses optional URL seed support predictably', () => {
        expect(parseUrlSeed('?seed=example-seed')).toBe('example-seed');
        expect(parseUrlSeed('?debugDungeon')).toBeNull();
        expect(parseUrlSeed('?seed=')).toBeNull();
        expect(parseUrlBiome('?biome=mountain')).toBe('mountain');
        expect(parseUrlBiome('?biome=bad')).toBeNull();
    });
});
