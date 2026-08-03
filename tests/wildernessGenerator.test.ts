import { describe, expect, it } from 'vitest';
import { buildAdventureFromManifest } from '../src/generation/adventureBuilder';
import { generateFixedAdventureManifest } from '../src/generation/adventureManifest';
import { generateWilderness, renderWildernessAscii, validateGeneratedWilderness } from '../src/generation/wildernessGenerator';
import { validateFixedAdventure } from '../src/systems/adventureValidation';
import { isTileReachable } from '../src/world/pathfinding';
import { getTile } from '../src/world/tileMap';

const requiredEventIds = [
    'wilderness-battle',
    'wilderness-potion',
    'wilderness-warning'
] as const;

describe('procedural wilderness generation', () => {
    it('generates the same wilderness map for the same seed', () => {
        const first = generateWilderness('same-wilderness');
        const second = generateWilderness('same-wilderness');

        expect(renderWildernessAscii(first)).toBe(renderWildernessAscii(second));
        expect(first.metadata).toEqual(second.metadata);
    });

    it('connects the entrance to the dungeon exit', () => {
        const generated = generateWilderness('connected-route');

        expect(isTileReachable(
            generated.region.tileMap,
            generated.metadata.entranceCoordinate,
            generated.metadata.exitCoordinate
        )).toBe(true);
    });

    it('places required events on reachable walkable tiles', () => {
        const generated = generateWilderness('reachable-events');
        const coordinates = [
            generated.metadata.eventCoordinates.enemy,
            generated.metadata.eventCoordinates.potion,
            generated.metadata.eventCoordinates.message
        ];

        for (const position of coordinates) {
            expect(getTile(generated.region.tileMap, position)?.walkable).toBe(true);
            expect(isTileReachable(
                generated.region.tileMap,
                generated.metadata.entranceCoordinate,
                position
            )).toBe(true);
        }
    });

    it('does not overlap required event spaces', () => {
        const generated = generateWilderness('event-overlap');
        const keys = [
            generated.metadata.eventCoordinates.enemy,
            generated.metadata.eventCoordinates.potion,
            generated.metadata.eventCoordinates.message,
            generated.metadata.entranceCoordinate,
            generated.metadata.exitCoordinate
        ].map((position) => `${position.x},${position.y}`);

        expect(new Set(keys).size).toBe(keys.length);
    });

    it('keeps borders blocked', () => {
        const generated = generateWilderness('blocked-borders');
        const map = generated.region.tileMap;

        for (let x = 0; x < map.width; x += 1) {
            expect(getTile(map, { x, y: 0 })?.walkable).toBe(false);
            expect(getTile(map, { x, y: map.height - 1 })?.walkable).toBe(false);
        }

        for (let y = 0; y < map.height; y += 1) {
            expect(getTile(map, { x: 0, y })?.walkable).toBe(false);
            expect(getTile(map, { x: map.width - 1, y })?.walkable).toBe(false);
        }
    });

    it('rejects invalid generator output', () => {
        const generated = generateWilderness('invalid-output');
        const invalid = {
            ...generated,
            metadata: {
                ...generated.metadata,
                eventCoordinates: {
                    ...generated.metadata.eventCoordinates,
                    potion: generated.metadata.eventCoordinates.enemy
                }
            }
        };

        expect(validateGeneratedWilderness(invalid).valid).toBe(false);
    });

    it('generates and validates at least 100 seeds without failure', () => {
        const seeds = Array.from({ length: 100 }, (_value, index) => `wilderness-seed-${index}`);

        for (const seed of seeds) {
            const generated = generateWilderness(seed);
            expect(validateGeneratedWilderness(generated)).toEqual({
                valid: true,
                errors: []
            });
        }
    });

    it('keeps generated wilderness valid inside the complete adventure', () => {
        const generatedAdventure = buildAdventureFromManifest(generateFixedAdventureManifest('full-adventure-wilderness'));

        expect(validateFixedAdventure(generatedAdventure.adventure)).toEqual({
            valid: true,
            errors: []
        });
    });

    it('places exactly the required wilderness gameplay events plus transitions', () => {
        const generated = generateWilderness('required-event-ids');
        const eventIds: string[] = [];

        for (const row of generated.region.tileMap.tiles) {
            for (const tile of row) {
                if (tile.eventId !== undefined) {
                    eventIds.push(tile.eventId);
                }
            }
        }

        for (const eventId of requiredEventIds) {
            expect(eventIds).toContain(eventId);
        }

        expect(eventIds).toContain('wilderness-to-town');
        expect(eventIds).toContain('wilderness-to-dungeon');
        expect(eventIds).toHaveLength(5);
    });
});
