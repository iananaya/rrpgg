import { describe, expect, it } from 'vitest';
import { buildAdventureFromManifest } from '../src/generation/adventureBuilder';
import { generateFixedAdventureManifest } from '../src/generation/adventureManifest';
import { generateDungeon, renderDungeonAscii, validateGeneratedDungeon } from '../src/generation/dungeonGenerator';
import { generateWilderness } from '../src/generation/wildernessGenerator';
import { validateFixedAdventure } from '../src/systems/adventureValidation';
import { isTileReachable } from '../src/world/pathfinding';
import { getTile } from '../src/world/tileMap';

describe('procedural dungeon generation', () => {
    it('generates the same dungeon map for the same seed', () => {
        const first = generateDungeon('same-dungeon');
        const second = generateDungeon('same-dungeon');

        expect(renderDungeonAscii(first)).toBe(renderDungeonAscii(second));
        expect(first.metadata).toEqual(second.metadata);
    });

    it('connects the entrance to the boss-room exit', () => {
        const generated = generateDungeon('connected-dungeon');

        expect(isTileReachable(
            generated.region.tileMap,
            generated.metadata.entranceCoordinate,
            generated.metadata.bossExitCoordinate
        )).toBe(true);
    });

    it('keeps rooms in bounds', () => {
        const generated = generateDungeon('room-bounds');

        for (const room of generated.metadata.rooms) {
            expect(room.x).toBeGreaterThan(0);
            expect(room.y).toBeGreaterThan(0);
            expect(room.x + room.width).toBeLessThan(generated.metadata.width);
            expect(room.y + room.height).toBeLessThan(generated.metadata.height);
        }
    });

    it('does not overlap required spaces', () => {
        const generated = generateDungeon('required-space-overlap');
        const keys = [
            generated.metadata.entranceCoordinate,
            generated.metadata.wildernessExitCoordinate,
            generated.metadata.bossExitCoordinate,
            generated.metadata.eventCoordinates.potion,
            generated.metadata.eventCoordinates.warning
        ].map((position) => `${position.x},${position.y}`);

        expect(new Set(keys).size).toBe(keys.length);
    });

    it('places dungeon events on reachable walkable tiles', () => {
        const generated = generateDungeon('reachable-dungeon-events');

        for (const position of [
            generated.metadata.eventCoordinates.potion,
            generated.metadata.eventCoordinates.warning
        ]) {
            expect(getTile(generated.region.tileMap, position)?.walkable).toBe(true);
            expect(isTileReachable(
                generated.region.tileMap,
                generated.metadata.entranceCoordinate,
                position
            )).toBe(true);
        }
    });

    it('uses a dungeon-specific seed stream isolated from wilderness generation', () => {
        const before = renderDungeonAscii(generateDungeon('isolated-seed'));

        generateWilderness('isolated-seed');

        const after = renderDungeonAscii(generateDungeon('isolated-seed'));

        expect(after).toBe(before);
    });

    it('rejects invalid dungeon output', () => {
        const generated = generateDungeon('invalid-dungeon');
        const invalid = {
            ...generated,
            metadata: {
                ...generated.metadata,
                bossExitCoordinate: generated.metadata.entranceCoordinate
            }
        };

        expect(validateGeneratedDungeon(invalid).valid).toBe(false);
    });

    it('generates and validates at least 100 seeds without failure', () => {
        const seeds = Array.from({ length: 100 }, (_value, index) => `dungeon-seed-${index}`);

        for (const seed of seeds) {
            const generated = generateDungeon(seed);
            expect(validateGeneratedDungeon(generated)).toEqual({
                valid: true,
                errors: []
            });
        }
    });

    it('keeps generated dungeon valid inside the complete adventure', () => {
        const generatedAdventure = buildAdventureFromManifest(generateFixedAdventureManifest('full-adventure-dungeon'));

        expect(validateFixedAdventure(generatedAdventure.adventure)).toEqual({
            valid: true,
            errors: []
        });
    });

    it('points the boss-room transition at a valid destination', () => {
        const generatedAdventure = buildAdventureFromManifest(generateFixedAdventureManifest('boss-transition-dungeon'));
        const transitionEvent = generatedAdventure.adventure.events.find((event) => event.id === 'dungeon-to-boss');
        const destinationRegionId = transitionEvent?.transition?.destinationRegionId;
        const destinationEntryPointId = transitionEvent?.transition?.destinationEntryPointId;

        expect(destinationRegionId).toBe('boss-room');
        expect(destinationEntryPointId).toBe('fromDungeon');
        expect(generatedAdventure.regions['boss-room'].entryPoints.fromDungeon).toBeDefined();
    }, 20_000);
});
