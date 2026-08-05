import { describe, expect, it } from 'vitest';
import { fixedAdventure } from '../src/content/fixedAdventure';
import { testEvents } from '../src/content/testEvents';
import { generateAdventure, validateCompleteGeneratedAdventure } from '../src/generation/adventurePipeline';
import { renderDungeonAscii } from '../src/generation/dungeonGenerator';
import { renderWildernessAscii } from '../src/generation/wildernessGenerator';
import { isTileReachable } from '../src/world/pathfinding';
import { getTile } from '../src/world/tileMap';

const expectGenerated = (seed: string) => {
    const result = generateAdventure(seed);

    if (!result.ok) {
        throw new Error(result.issues.map((issue) => issue.message).join('\n'));
    }

    return result;
};

describe('top-level adventure generation pipeline', () => {
    it('generates and validates a focused pipeline seed batch without failure', () => {
        const seeds = Array.from({ length: 12 }, (_value, index) => `pipeline-seed-${index}`);
        let successes = 0;
        let wildernessRetries = 0;
        let dungeonRetries = 0;

        for (const seed of seeds) {
            const result = expectGenerated(seed);

            successes += 1;
            wildernessRetries += result.diagnostics.wildernessAttempts - 1;
            dungeonRetries += result.diagnostics.dungeonAttempts - 1;
        }

        expect(successes).toBe(12);
        expect(wildernessRetries).toBeLessThan(120);
        expect(dungeonRetries).toBe(0);
    }, 60_000);

    it('is deterministic for the same seed', () => {
        const first = expectGenerated('pipeline-determinism').adventure;
        const second = expectGenerated('pipeline-determinism').adventure;

        expect(first.manifest.adventureId).toBe(second.manifest.adventureId);
        expect(renderWildernessAscii(first.wilderness)).toBe(renderWildernessAscii(second.wilderness));
        expect(renderDungeonAscii(first.dungeon)).toBe(renderDungeonAscii(second.dungeon));
    });

    it('has a complete route from town to boss room', () => {
        const generated = expectGenerated('pipeline-route').adventure;
        const town = generated.regions.town;
        const wilderness = generated.regions.wilderness;
        const dungeon = generated.regions.dungeon;
        const bossRoom = generated.regions['boss-room'];

        expect(isTileReachable(town.tileMap, town.entryPoints.start.position, findEvent(town, 'town-to-wilderness'))).toBe(true);
        expect(isTileReachable(wilderness.tileMap, wilderness.entryPoints.fromTown.position, findEvent(wilderness, 'wilderness-to-dungeon'))).toBe(true);
        expect(isTileReachable(dungeon.tileMap, dungeon.entryPoints.fromWilderness.position, findEvent(dungeon, 'dungeon-to-boss'))).toBe(true);
        expect(isTileReachable(bossRoom.tileMap, bossRoom.entryPoints.fromDungeon.position, findEvent(bossRoom, 'boss-battle'))).toBe(true);
    });

    it('rejects missing references', () => {
        const generated = expectGenerated('missing-reference').adventure;
        const invalid = {
            ...generated,
            adventure: {
                ...generated.adventure,
                weapons: []
            }
        };
        const result = validateCompleteGeneratedAdventure('missing-reference', invalid);

        expect(result.valid).toBe(false);
        expect(result.issues.some((issue) => issue.rule.includes('weapon'))).toBe(true);
    });

    it('rejects duplicate event IDs', () => {
        const generated = expectGenerated('duplicate-event').adventure;
        const invalid = {
            ...generated,
            adventure: {
                ...generated.adventure,
                events: [
                    ...testEvents,
                    testEvents[0]!
                ]
            }
        };
        const result = validateCompleteGeneratedAdventure('duplicate-event', invalid);

        expect(result.valid).toBe(false);
        expect(result.issues.some((issue) => issue.rule === 'events.unique-id')).toBe(true);
    });

    it('rejects invalid transitions', () => {
        const generated = expectGenerated('invalid-transition').adventure;
        const invalid = {
            ...generated,
            adventure: {
                ...generated.adventure,
                events: generated.adventure.events.map((event) => event.id === 'dungeon-to-boss'
                    ? {
                        ...event,
                        transition: {
                            destinationRegionId: 'missing' as never,
                            destinationEntryPointId: 'fromDungeon',
                            destinationFacing: 'right' as const
                        }
                    }
                    : event)
            }
        };
        const result = validateCompleteGeneratedAdventure('invalid-transition', invalid);

        expect(result.valid).toBe(false);
        expect(result.issues.some((issue) => issue.rule === 'transition.region-exists')).toBe(true);
    });

    it('rejects unreachable boss room progression', () => {
        const generated = expectGenerated('unreachable-boss').adventure;
        const invalid = {
            ...generated,
            adventure: {
                ...generated.adventure,
                events: generated.adventure.events.map((event) => event.id === 'dungeon-to-boss'
                    ? {
                        ...event,
                        transition: undefined
                    }
                    : event)
            }
        };
        const result = validateCompleteGeneratedAdventure('unreachable-boss', invalid);

        expect(result.valid).toBe(false);
        expect(result.issues.some((issue) => issue.rule === 'progression.boss-room-reachable')).toBe(true);
    }, 20_000);

    it('returns typed failure diagnostics for invalid seed input', () => {
        const result = generateAdventure('bad\nseed');

        expect(result.ok).toBe(false);

        if (!result.ok) {
            expect(result.issues[0]).toMatchObject({
                seed: 'bad\nseed',
                stage: 'seed',
                rule: 'seed.valid'
            });
        }
    });

    it('returns an immutable adventure definition on success', () => {
        const generated = expectGenerated('immutable-pipeline').adventure;

        expect(Object.isFrozen(generated)).toBe(true);
        expect(Object.isFrozen(generated.regions.wilderness.tileMap.tiles)).toBe(true);
    });

    it('keeps fixed town and boss room assembled from fixed content', () => {
        const generated = expectGenerated('fixed-ends').adventure;

        expect(generated.regions.town.tileMap).toEqual(fixedAdventure.regions.town.tileMap);
        expect(generated.regions['boss-room'].tileMap).toEqual(fixedAdventure.regions['boss-room'].tileMap);
    });
});

const findEvent = (
    region: ReturnType<typeof expectGenerated>['adventure']['regions']['town'],
    eventId: string
) => {
    for (let y = 0; y < region.tileMap.height; y += 1) {
        for (let x = 0; x < region.tileMap.width; x += 1) {
            if (getTile(region.tileMap, { x, y })?.eventId === eventId) {
                return { x, y };
            }
        }
    }

    throw new Error(`Missing event: ${eventId}`);
};
