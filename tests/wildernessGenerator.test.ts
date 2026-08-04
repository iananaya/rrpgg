import { describe, expect, it } from 'vitest';
import { buildAdventureFromManifest } from '../src/generation/adventureBuilder';
import { generateFixedAdventureManifest } from '../src/generation/adventureManifest';
import {
    findContainingWildernessZone,
    generateWilderness,
    generateWildernessGraph,
    renderWildernessHierarchySummary,
    renderWildernessAscii,
    renderWildernessZoneAscii,
    validateGeneratedWilderness,
    validateWildernessGraph
} from '../src/generation/wildernessGenerator';
import { validateFixedAdventure } from '../src/systems/adventureValidation';
import { findReachableTiles, isTileReachable } from '../src/world/pathfinding';
import { getTile } from '../src/world/tileMap';

const requiredEventIds = [
    'wilderness-battle',
    'wilderness-potion',
    'wilderness-warning'
] as const;
const supportedRoles = new Set(['entrance', 'passage', 'fork', 'clearing', 'reward', 'vista', 'enemy', 'convergence', 'exit']);
const supportedMotifs = new Set(['narrow-passage', 'open-clearing', 'fork-hub', 'reward-pocket', 'vista-pocket', 'enemy-arena', 'convergence-space', 'dungeon-approach']);

describe('procedural wilderness generation', () => {
    it('generates the same wilderness map for the same seed', () => {
        const first = generateWilderness('same-wilderness');
        const second = generateWilderness('same-wilderness');

        expect(renderWildernessAscii(first)).toBe(renderWildernessAscii(second));
        expect(first.metadata).toEqual(second.metadata);
    });

    it('generates identical hierarchy fields for the same seed', () => {
        const first = generateWilderness('same-hierarchy');
        const second = generateWilderness('same-hierarchy');

        expect(first.graph).toEqual(second.graph);
        expect(first.macroLayout).toEqual(second.macroLayout);
        expect(Object.values(first.zones).map((zone) => zone.role)).toEqual(Object.values(second.zones).map((zone) => zone.role));
        expect(Object.values(first.zones).map((zone) => zone.motif)).toEqual(Object.values(second.zones).map((zone) => zone.motif));
        expect(Object.values(first.zones).map((zone) => [zone.metadata.width, zone.metadata.height])).toEqual(Object.values(second.zones).map((zone) => [zone.metadata.width, zone.metadata.height]));
        expect(first.zoneConnectors).toEqual(second.zoneConnectors);
        expect(Object.values(first.zones).map(renderWildernessZoneAscii)).toEqual(Object.values(second.zones).map(renderWildernessZoneAscii));
    });

    it('generates the same wilderness graph for the same seed', () => {
        expect(generateWildernessGraph('same-wilderness-graph')).toEqual(generateWildernessGraph('same-wilderness-graph'));
    });

    it('can generate different graph topologies for different seeds', () => {
        expect(generateWildernessGraph('graph-seed-a')).not.toEqual(generateWildernessGraph('graph-seed-b'));
    });

    it('can generate different hierarchy for different seeds', () => {
        expect(renderWildernessHierarchySummary(generateWilderness('hierarchy-a')))
            .not.toBe(renderWildernessHierarchySummary(generateWilderness('hierarchy-b')));
    });

    it('validates the generated graph structure', () => {
        const graph = generateWildernessGraph('valid-graph');

        expect(validateWildernessGraph(graph)).toEqual({
            valid: true,
            errors: []
        });
        expect(graph.criticalNodeIds[0]).toBe(graph.entranceNodeId);
        expect(graph.criticalNodeIds[graph.criticalNodeIds.length - 1]).toBe(graph.exitNodeId);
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

    it('creates the required branch and dead-end topology metrics', () => {
        const generated = generateWilderness('branch-metrics');

        expect(generated.metadata.topology.criticalPathLength).toBeGreaterThan(0);
        expect(generated.metadata.topology.branchCount).toBeGreaterThanOrEqual(2);
        expect(generated.metadata.topology.deadEndCount).toBeGreaterThanOrEqual(1);
        expect(generated.metadata.topology.longestBranch).toBeGreaterThanOrEqual(2);
        expect(generated.metadata.topology.averageBranchLength).toBeGreaterThanOrEqual(2);
        expect(generated.metadata.topology.optionalTileCount).toBeGreaterThan(0);
    });

    it('creates one micro-zone for each macro graph node', () => {
        const generated = generateWilderness('zone-count');

        expect(generated.metadata.zones.zoneCount).toBe(generated.metadata.graph.nodes.length);
        expect(Object.keys(generated.zones)).toHaveLength(generated.metadata.graph.nodes.length);
        expect(generated.zones[generated.metadata.zones.startingZoneId]).toBeDefined();
        expect(generated.zones[generated.metadata.zones.exitZoneId]).toBeDefined();
    });

    it('places zone rectangles without overlap in the stitched world', () => {
        const generated = generateWilderness('zone-rectangles');

        for (const zone of Object.values(generated.zones)) {
            expect(zone.metadata.worldX).toBeGreaterThanOrEqual(0);
            expect(zone.metadata.worldY).toBeGreaterThanOrEqual(0);
            expect(zone.metadata.worldX + zone.metadata.worldWidth).toBeLessThanOrEqual(generated.region.tileMap.width);
            expect(zone.metadata.worldY + zone.metadata.worldHeight).toBeLessThanOrEqual(generated.region.tileMap.height);
        }

        for (let first = 0; first < generated.metadata.assembly.zoneRectangles.length; first += 1) {
            for (let second = first + 1; second < generated.metadata.assembly.zoneRectangles.length; second += 1) {
                const a = generated.metadata.assembly.zoneRectangles[first];
                const b = generated.metadata.assembly.zoneRectangles[second];

                if (a === undefined || b === undefined) {
                    continue;
                }

                expect(a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y).toBe(false);
            }
        }
    });

    it('keeps zone count in the configured target range', () => {
        for (let index = 0; index < 100; index += 1) {
            const generated = generateWilderness(`zone-count-range-${index}`);

            expect(generated.metadata.zones.zoneCount).toBeGreaterThanOrEqual(5);
            expect(generated.metadata.zones.zoneCount).toBeLessThanOrEqual(8);
        }
    });

    it('uses only supported zone roles and motifs and includes required role categories', () => {
        const generated = generateWilderness('roles-and-motifs');
        const zones = Object.values(generated.zones);
        const roles = zones.map((zone) => zone.role);

        for (const zone of zones) {
            expect(supportedRoles.has(zone.role)).toBe(true);
            expect(supportedMotifs.has(zone.motif)).toBe(true);
            expect(zone.metadata.role).toBe(zone.role);
            expect(zone.metadata.motif).toBe(zone.motif);
        }

        expect(roles.filter((role) => role === 'entrance')).toHaveLength(1);
        expect(roles.filter((role) => role === 'exit')).toHaveLength(1);
        expect(roles).toContain('passage');
        expect(roles.some((role) => role === 'fork' || role === 'convergence')).toBe(true);
        expect(roles.some((role) => role === 'reward' || role === 'vista')).toBe(true);
    });

    it('uses deterministic variable zone dimensions', () => {
        const generated = generateWilderness('variable-zone-sizes');
        const dimensions = Object.values(generated.zones).map((zone) => `${zone.metadata.width}x${zone.metadata.height}`);

        expect(new Set(dimensions).size).toBeGreaterThan(1);
        expect(Object.values(generated.zones).some((zone) => zone.metadata.width * 32 > 1024 || zone.metadata.height * 32 > 768)).toBe(true);
        expect(Object.values(generated.zones).some((zone) => zone.metadata.width * 32 <= 1024 && zone.metadata.height * 32 <= 768)).toBe(true);
    });

    it('creates bidirectional zone connectors for every macro graph edge', () => {
        const generated = generateWilderness('zone-connectors');

        expect(generated.metadata.zones.connectorCount).toBe(generated.metadata.graph.edges.length * 2);
        expect(Object.keys(generated.zoneConnectors)).toHaveLength(generated.metadata.graph.edges.length * 2);

        for (const edge of generated.metadata.graph.edges) {
            const matchingConnectors = Object.values(generated.zoneConnectors).filter((connector) => connector.edgeId === edge.id);

            expect(matchingConnectors).toHaveLength(2);
            expect(new Set(matchingConnectors.map((connector) => connector.fromZoneId)).size).toBe(2);
            expect(new Set(matchingConnectors.map((connector) => connector.toZoneId)).size).toBe(2);
        }
    });

    it('carves one walkable corridor for every graph edge', () => {
        const generated = generateWilderness('corridor-correctness');

        expect(generated.metadata.assembly.corridors).toHaveLength(generated.graph.edges.length);

        for (const corridor of generated.metadata.assembly.corridors) {
            expect(corridor.tiles.length).toBeGreaterThan(0);

            for (const tile of corridor.tiles) {
                expect(getTile(generated.region.tileMap, tile)?.walkable).toBe(true);
            }
        }
    });

    it('creates reciprocal connector references with opposite edges', () => {
        const generated = generateWilderness('reciprocal-connectors');
        const opposite = new Map([
            ['north', 'south'],
            ['south', 'north'],
            ['east', 'west'],
            ['west', 'east']
        ]);

        for (const connector of Object.values(generated.zoneConnectors)) {
            const destinationZone = generated.zones[connector.destinationZoneId];
            const destinationConnector = destinationZone?.connectors.find((candidate) => candidate.id === connector.destinationConnectorId);

            expect(destinationConnector).toBeDefined();
            expect(destinationConnector?.destinationConnectorId).toBe(connector.id);
            expect(destinationConnector?.destinationZoneId).toBe(connector.fromZoneId);
            expect(opposite.get(connector.edge)).toBe(destinationConnector?.edge);
            expect(connector.destinationConnectorId).not.toBe(connector.id);
        }
    });

    it('assigns unique macro coordinates and cardinal connected relationships', () => {
        const generated = generateWilderness('macro-layout');
        const coordinates = Object.values(generated.macroLayout.positions).map((position) => `${position.x},${position.y}`);

        expect(new Set(coordinates).size).toBe(coordinates.length);

        for (const edge of generated.graph.edges) {
            const from = generated.macroLayout.positions[edge.fromNodeId];
            const to = generated.macroLayout.positions[edge.toNodeId];

            expect(from).toBeDefined();
            expect(to).toBeDefined();
            expect(from?.x === to?.x || from?.y === to?.y).toBe(true);
        }
    });

    it('keeps every micro-zone internally connected', () => {
        const generated = generateWilderness('zone-connectivity');

        for (const zone of Object.values(generated.zones)) {
            const reachable = findReachableTiles(zone.tileMap, {
                x: Math.floor(zone.metadata.width / 2),
                y: Math.floor(zone.metadata.height / 2)
            });
            let walkableCount = 0;

            for (let y = 0; y < zone.tileMap.height; y += 1) {
                for (let x = 0; x < zone.tileMap.width; x += 1) {
                    if (getTile(zone.tileMap, { x, y })?.walkable) {
                        walkableCount += 1;
                    }
                }
            }

            expect(reachable.size).toBe(walkableCount);
        }
    });

    it('places connector tiles as walkable non-event geometry with walkable destination spawns', () => {
        const generated = generateWilderness('connector-destinations');

        for (const connector of Object.values(generated.zoneConnectors)) {
            const zone = generated.zones[connector.fromZoneId];

            expect(zone).toBeDefined();
            expect(generated.zones[connector.toZoneId]).toBeDefined();
            expect(getTile(zone?.tileMap ?? generated.region.tileMap, connector.position)?.walkable).toBe(true);
            expect(getTile(zone?.tileMap ?? generated.region.tileMap, connector.position)?.eventId).toBeUndefined();
            expect(getTile(generated.zones[connector.destinationZoneId]?.tileMap ?? generated.region.tileMap, connector.destinationPosition)?.walkable).toBe(true);
        }
    });

    it('places required gameplay events inside their assigned micro-zones', () => {
        const generated = generateWilderness('zone-events');
        const assignments = [
            ['wilderness-battle', generated.metadata.graph.eventNodeIds.enemy],
            ['wilderness-potion', generated.metadata.graph.eventNodeIds.potion],
            ['wilderness-warning', generated.metadata.graph.eventNodeIds.message]
        ] as const;

        for (const [eventId, nodeId] of assignments) {
            const zone = generated.zones[`zone-${nodeId}`];
            let count = 0;

            for (const row of zone?.tileMap.tiles ?? []) {
                for (const tile of row) {
                    if (tile.eventId === eventId) {
                        count += 1;
                    }
                }
            }

            expect(count).toBe(1);
        }
    });

    it('translates zone-local required events into global coordinates', () => {
        const generated = generateWilderness('global-event-translation');
        const pairs = [
            ['wilderness-battle', generated.metadata.eventCoordinates.enemy],
            ['wilderness-potion', generated.metadata.eventCoordinates.potion],
            ['wilderness-warning', generated.metadata.eventCoordinates.message],
            ['wilderness-to-dungeon', generated.metadata.assembly.dungeonTransitionCoordinate]
        ] as const;

        for (const [eventId, globalPosition] of pairs) {
            const zone = findContainingWildernessZone(generated, globalPosition);

            expect(zone).not.toBeNull();
            expect(getTile(generated.region.tileMap, globalPosition)?.eventId).toBe(eventId);

            if (zone !== null) {
                expect(getTile(zone.tileMap, {
                    x: globalPosition.x - zone.metadata.worldX,
                    y: globalPosition.y - zone.metadata.worldY
                })?.eventId).toBe(eventId);
            }
        }
    });

    it('keeps loop metrics valid when loops are generated', () => {
        for (let index = 0; index < 100; index += 1) {
            const generated = generateWilderness(`loop-metric-${index}`);

            expect(generated.metadata.topology.loopCount).toBe(generated.metadata.graph.loopNodeIds.length);
            expect(generated.metadata.topology.loopCount).toBeGreaterThanOrEqual(0);
            expect(generated.metadata.topology.loopCount).toBeLessThanOrEqual(1);
        }
    });

    it('places the potion on an optional branch', () => {
        const generated = generateWilderness('potion-branch');

        expect(generated.metadata.graph.branchNodeIds).toContain(generated.metadata.graph.eventNodeIds.potion);
    });

    it('keeps enemy and message events reachable', () => {
        const generated = generateWilderness('enemy-message-reachable');

        expect(isTileReachable(
            generated.region.tileMap,
            generated.metadata.entranceCoordinate,
            generated.metadata.eventCoordinates.enemy
        )).toBe(true);
        expect(isTileReachable(
            generated.region.tileMap,
            generated.metadata.entranceCoordinate,
            generated.metadata.eventCoordinates.message
        )).toBe(true);
    });

    it('has no disconnected floor islands', () => {
        const generated = generateWilderness('no-floor-islands');
        const reachable = findReachableTiles(generated.region.tileMap, generated.metadata.entranceCoordinate);
        let walkableCount = 0;

        for (let y = 0; y < generated.region.tileMap.height; y += 1) {
            for (let x = 0; x < generated.region.tileMap.width; x += 1) {
                if (getTile(generated.region.tileMap, { x, y })?.walkable) {
                    walkableCount += 1;
                }
            }
        }

        expect(reachable.size).toBe(walkableCount);
    });

    it('derives the current zone from global player coordinates', () => {
        const generated = generateWilderness('derived-zone');
        const startZone = generated.zones[generated.startZoneId];

        expect(startZone).toBeDefined();
        expect(findContainingWildernessZone(generated, generated.metadata.entranceCoordinate)?.id).toBe(startZone?.id);
        expect(findContainingWildernessZone(generated, { x: -1, y: -1 })).toBeNull();
    });

    it('does not place internal Wilderness connector metadata IDs in the stitched map', () => {
        const generated = generateWilderness('no-internal-transitions');
        const connectorIds = new Set(Object.values(generated.zoneConnectors).map((connector) => connector.id));

        for (const row of generated.region.tileMap.tiles) {
            for (const tile of row) {
                expect(tile.eventId === undefined || !connectorIds.has(tile.eventId)).toBe(true);
            }
        }
    });

    it('produces deterministic stitched maps by seed', () => {
        const first = renderWildernessAscii(generateWilderness('stitched-determinism'));
        const second = renderWildernessAscii(generateWilderness('stitched-determinism'));
        const different = renderWildernessAscii(generateWilderness('stitched-determinism-other'));

        expect(first).toBe(second);
        expect(first).not.toBe(different);
    });

    it('preserves zone connectivity after continuous assembly', () => {
        const generated = generateWilderness('graph-conversion');

        for (const zone of Object.values(generated.zones)) {
            const zoneCenter = {
                x: zone.metadata.worldX + Math.floor(zone.metadata.width / 2),
                y: zone.metadata.worldY + Math.floor(zone.metadata.height / 2)
            };

            expect(isTileReachable(
                generated.region.tileMap,
                generated.metadata.entranceCoordinate,
                zoneCenter
            )).toBe(true);
        }
    });

    it('generates and validates at least 100 graph seeds without failure', () => {
        for (let index = 0; index < 100; index += 1) {
            expect(validateWildernessGraph(generateWildernessGraph(`graph-seed-${index}`))).toEqual({
                valid: true,
                errors: []
            });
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

    it('rejects required gameplay events placed on the entrance or exit', () => {
        const generated = generateWilderness('invalid-required-event-placement');
        const invalid = {
            ...generated,
            metadata: {
                ...generated.metadata,
                eventCoordinates: {
                    ...generated.metadata.eventCoordinates,
                    message: generated.metadata.entranceCoordinate
                }
            }
        };

        expect(validateGeneratedWilderness(invalid).valid).toBe(false);
    });

    it('generates and validates at least 500 seeds without failure', () => {
        const seeds = Array.from({ length: 500 }, (_value, index) => `wilderness-seed-${index}`);

        for (const seed of seeds) {
            const generated = generateWilderness(seed);
            expect(validateGeneratedWilderness(generated)).toEqual({
                valid: true,
                errors: []
            });
        }
    }, 30000);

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
