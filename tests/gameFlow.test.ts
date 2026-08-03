import { describe, expect, it } from 'vitest';
import { executeEvent, findEventById } from '../src/systems/events';
import {
    createVictoryRunSummary,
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

describe('game flow integration state', () => {
    it('starts a new generated game in town', () => {
        const run = expectStarted('flow-new-game');

        expect(run.runtimeState.currentRegionId).toBe('town');
        expect(run.runtimeState.playerPosition).toEqual(run.adventure.manifest.playerStart.position);
        expect(run.runtimeState.events.consumedEventIds.size).toBe(0);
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
    });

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
    });

    it('parses optional URL seed support predictably', () => {
        expect(parseUrlSeed('?seed=example-seed')).toBe('example-seed');
        expect(parseUrlSeed('?debugDungeon')).toBeNull();
        expect(parseUrlSeed('?seed=')).toBeNull();
    });
});
