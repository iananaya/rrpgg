import { describe, expect, it } from 'vitest';
import { bossArchetypes } from '../src/content/bosses';
import { enemyArchetypes } from '../src/content/enemies';
import { fixedAdventure } from '../src/content/fixedAdventure';
import { regions } from '../src/content/regions';
import { testEvents } from '../src/content/testEvents';
import { validateFixedAdventure } from '../src/systems/adventureValidation';
import { createTileMapFromRows } from '../src/world/tileMap';

describe('fixed adventure validation', () => {
    it('accepts the valid fixed adventure', () => {
        expect(validateFixedAdventure(fixedAdventure)).toEqual({
            valid: true,
            errors: []
        });
    });

    it('rejects an invalid transition destination', () => {
        const events = testEvents.map((event) => event.id === 'town-to-wilderness'
            ? {
                ...event,
                transition: {
                    destinationRegionId: 'missing-region' as never,
                    destinationEntryPointId: 'fromTown',
                    destinationFacing: 'right' as const
                }
            }
            : event);

        expect(validateFixedAdventure({
            ...fixedAdventure,
            events
        }).valid).toBe(false);
    });

    it('rejects a missing boss', () => {
        expect(validateFixedAdventure({
            ...fixedAdventure,
            bosses: []
        }).errors).toContain('Missing boss event.');
    });

    it('rejects an unreachable boss region', () => {
        const events = testEvents.map((event) => event.id === 'dungeon-to-boss'
            ? {
                ...event,
                transition: undefined
            }
            : event);

        expect(validateFixedAdventure({
            ...fixedAdventure,
            events
        }).errors).toContain('Boss event is not reachable through region transitions.');
    });

    it('rejects unknown referenced content', () => {
        const result = validateFixedAdventure({
            ...fixedAdventure,
            enemies: [],
            weapons: []
        });

        expect(result.valid).toBe(false);
        expect(result.errors.some((error) => error.includes('unknown enemy'))).toBe(true);
        expect(result.errors.some((error) => error.includes('Unknown starting weapon'))).toBe(true);
    });

    it('keeps boss and regular enemy registries distinct', () => {
        expect(enemyArchetypes).toHaveLength(1);
        expect(bossArchetypes).toHaveLength(1);
        expect(regions['boss-room'].displayName).toBe('Boss Room');
    });

    it('rejects an enclosed boss event even when the boss room is reachable', () => {
        const result = validateFixedAdventure({
            ...fixedAdventure,
            regions: {
                ...regions,
                'boss-room': {
                    ...regions['boss-room'],
                    tileMap: createTileMapFromRows([
                        '################',
                        '#..............#',
                        '#..............#',
                        '#....######....#',
                        '#....#....#....#',
                        '#....#....#....#',
                        '#....######....#',
                        '#..............#',
                        '#......##......#',
                        '#..............#',
                        '#..............#',
                        '################'
                    ], new Map([
                        ['8,5', 'boss-battle']
                    ]))
                }
            }
        });

        expect(result.valid).toBe(false);
        expect(result.errors.some((error) => {
            return error.includes('region=boss-room')
                && error.includes('event=boss-battle')
                && error.includes('Boss event must be reachable');
        })).toBe(true);
    });

    it('rejects an unreachable required enemy', () => {
        const result = validateFixedAdventure({
            ...fixedAdventure,
            regions: {
                ...regions,
                wilderness: {
                    ...regions.wilderness,
                    tileMap: createTileMapFromRows([
                        '################',
                        '#..............#',
                        '#..#.......#...#',
                        '#..#.......#...#',
                        '#..............#',
                        '#......###.....#',
                        '#......#.#.....#',
                        '#......###.....#',
                        '#...#..........#',
                        '#...#..........#',
                        '#..............#',
                        '################'
                    ], new Map([
                        ['1,5', 'wilderness-to-town'],
                        ['8,6', 'wilderness-battle'],
                        ['14,5', 'wilderness-to-dungeon']
                    ]))
                }
            }
        });

        expect(result.valid).toBe(false);
        expect(result.errors.some((error) => {
            return error.includes('region=wilderness')
                && error.includes('event=wilderness-battle')
                && error.includes('Regular enemy event must be reachable');
        })).toBe(true);
    });

    it('rejects an unreachable required transition', () => {
        const result = validateFixedAdventure({
            ...fixedAdventure,
            regions: {
                ...regions,
                dungeon: {
                    ...regions.dungeon,
                    tileMap: createTileMapFromRows([
                        '################',
                        '#..............#',
                        '#.####.........#',
                        '#..............#',
                        '#.........####.#',
                        '#..............#',
                        '#.....###......#',
                        '#..............#',
                        '#..####...###..#',
                        '#.........#.#..#',
                        '#.........###..#',
                        '################'
                    ], new Map([
                        ['1,5', 'dungeon-to-wilderness'],
                        ['11,9', 'dungeon-to-boss']
                    ]))
                }
            }
        });

        expect(result.valid).toBe(false);
        expect(result.errors.some((error) => {
            return error.includes('region=dungeon')
                && error.includes('event=dungeon-to-boss')
                && error.includes('Required transition event must be reachable');
        })).toBe(true);
    });
});
