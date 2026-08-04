import { EventDefinition } from '../systems/events';
import { GridPosition } from '../world/grid';
import { findReachableTiles, isTileReachable } from '../world/pathfinding';
import { RegionDefinition } from '../world/region';
import { floorTile, getTile, isInsideMap, isRectangularTileMap, Tile, TileMap, wallTile } from '../world/tileMap';
import { regions } from '../content/regions';
import { createSeededRandom, SeededRandom } from './seededRandom';

const WILDERNESS_WIDTH = 40;
const WILDERNESS_HEIGHT = 30;
const MAX_GENERATION_ATTEMPTS = 20;
const MIN_BRANCH_COUNT = 2;
const LOOP_PROBABILITY = 0.25;
const MIN_ZONE_COUNT = 5;
const MAX_ZONE_COUNT = 8;
const WORLD_MARGIN = 4;
const WORLD_CELL_WIDTH = 48;
const WORLD_CELL_HEIGHT = 34;

const TOWN_TRANSITION_EVENT_ID = 'wilderness-to-town';
const DUNGEON_TRANSITION_EVENT_ID = 'wilderness-to-dungeon';
const ENEMY_EVENT_ID = 'wilderness-battle';
const POTION_EVENT_ID = 'wilderness-potion';
const MESSAGE_EVENT_ID = 'wilderness-warning';

const middleRow = Math.floor(WILDERNESS_HEIGHT / 2);
const townTransitionCoordinate: GridPosition = { x: 1, y: middleRow };
const townEntryCoordinate: GridPosition = { x: 2, y: middleRow };
const dungeonEntryCoordinate: GridPosition = { x: WILDERNESS_WIDTH - 3, y: middleRow };
const dungeonTransitionCoordinate: GridPosition = { x: WILDERNESS_WIDTH - 2, y: middleRow };

export type ZoneId = string;
export type MacroNodeId = string;
export type WildernessGraphNodeKind = 'entrance' | 'critical' | 'exit' | 'branch' | 'dead-end' | 'loop';
export type WildernessGraphEdgeKind = 'critical' | 'branch' | 'loop';
export type ZoneRole = 'entrance' | 'passage' | 'fork' | 'clearing' | 'reward' | 'vista' | 'enemy' | 'convergence' | 'exit';
export type ZoneMotif = 'narrow-passage' | 'open-clearing' | 'fork-hub' | 'reward-pocket' | 'vista-pocket' | 'enemy-arena' | 'convergence-space' | 'dungeon-approach';
export type ZoneEdge = 'north' | 'south' | 'east' | 'west';

export interface MacroPosition {
    readonly x: number;
    readonly y: number;
}

export interface MacroLayout {
    readonly positions: Readonly<Record<MacroNodeId, MacroPosition>>;
}

export interface WildernessGraphNode {
    readonly id: MacroNodeId;
    readonly kind: WildernessGraphNodeKind;
    readonly position: GridPosition;
    readonly role: ZoneRole;
    readonly motif: ZoneMotif;
    readonly criticalPath: boolean;
    readonly optionalBranch: boolean;
    readonly deadEnd: boolean;
}

export interface WildernessGraphEdge {
    readonly id: string;
    readonly fromNodeId: string;
    readonly toNodeId: string;
    readonly kind: WildernessGraphEdgeKind;
    readonly length: number;
}

export interface WildernessGraph {
    readonly entranceNodeId: MacroNodeId;
    readonly exitNodeId: MacroNodeId;
    readonly criticalNodeIds: readonly MacroNodeId[];
    readonly branchNodeIds: readonly MacroNodeId[];
    readonly deadEndNodeIds: readonly MacroNodeId[];
    readonly loopNodeIds: readonly MacroNodeId[];
    readonly nodes: readonly WildernessGraphNode[];
    readonly edges: readonly WildernessGraphEdge[];
    readonly eventNodeIds: {
        readonly enemy: MacroNodeId;
        readonly potion: MacroNodeId;
        readonly message: MacroNodeId;
    };
}

export interface WildernessTopologyMetrics {
    readonly criticalPathLength: number;
    readonly branchCount: number;
    readonly deadEndCount: number;
    readonly loopCount: number;
    readonly longestBranch: number;
    readonly averageBranchLength: number;
    readonly optionalTileCount: number;
}

export interface WildernessZoneConnector {
    readonly id: string;
    readonly edgeId: string;
    readonly fromZoneId: ZoneId;
    readonly toZoneId: ZoneId;
    readonly edge: ZoneEdge;
    readonly position: GridPosition;
    readonly coordinate: GridPosition;
    readonly width: number;
    readonly destinationZoneId: ZoneId;
    readonly destinationConnectorId: string;
    readonly destinationPosition: GridPosition;
    readonly destinationFacing: 'up' | 'down' | 'left' | 'right';
}

export interface EventPlacement {
    readonly eventId: string;
    readonly position: GridPosition;
}

export interface ZoneGenerationMetadata {
    readonly role: ZoneRole;
    readonly motif: ZoneMotif;
    readonly width: number;
    readonly height: number;
    readonly connectorCount: number;
    readonly criticalPath: boolean;
    readonly optionalBranch: boolean;
    readonly assignedEventIds: readonly string[];
    readonly generationAttemptCount: number;
    readonly walkableTileCount: number;
    readonly shortestConnectorDistance: number | null;
    readonly macroPosition: MacroPosition;
    readonly worldX: number;
    readonly worldY: number;
    readonly worldWidth: number;
    readonly worldHeight: number;
}

export interface WildernessZoneDefinition {
    readonly id: ZoneId;
    readonly macroNodeId: MacroNodeId;
    readonly role: ZoneRole;
    readonly motif: ZoneMotif;
    readonly displayName: string;
    readonly tileMap: TileMap;
    readonly map: TileMap;
    readonly entryPoints: Readonly<Record<string, GridPosition>>;
    readonly connectors: readonly WildernessZoneConnector[];
    readonly eventPlacements: readonly EventPlacement[];
    readonly metadata: ZoneGenerationMetadata;
}

export interface WildernessZoneMetadata {
    readonly zoneCount: number;
    readonly criticalRouteZoneCount: number;
    readonly optionalZoneCount: number;
    readonly deadEndCount: number;
    readonly convergenceCount: number;
    readonly loopCount: number;
    readonly connectorCount: number;
    readonly startingZoneId: ZoneId;
    readonly exitZoneId: ZoneId;
}

export interface ZoneWorldRectangle {
    readonly zoneId: ZoneId;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface WildernessCorridor {
    readonly edgeId: string;
    readonly fromZoneId: ZoneId;
    readonly toZoneId: ZoneId;
    readonly tiles: readonly GridPosition[];
}

export interface WildernessAssemblyMetadata {
    readonly mapWidth: number;
    readonly mapHeight: number;
    readonly zoneRectangles: readonly ZoneWorldRectangle[];
    readonly corridors: readonly WildernessCorridor[];
    readonly townTransitionCoordinate: GridPosition;
    readonly townEntryCoordinate: GridPosition;
    readonly dungeonTransitionCoordinate: GridPosition;
    readonly dungeonEntryCoordinate: GridPosition;
}

interface ZoneDimensions {
    readonly width: number;
    readonly height: number;
}

export interface WildernessEventCoordinates {
    readonly enemy: GridPosition;
    readonly potion: GridPosition;
    readonly message: GridPosition;
}

export interface GeneratedWilderness {
    readonly region: RegionDefinition;
    readonly metadata: {
        readonly attemptCount: number;
        readonly entranceCoordinate: GridPosition;
        readonly exitCoordinate: GridPosition;
        readonly eventCoordinates: WildernessEventCoordinates;
        readonly width: number;
        readonly height: number;
        readonly graph: WildernessGraph;
        readonly macroLayout: MacroLayout;
        readonly topology: WildernessTopologyMetrics;
        readonly zones: WildernessZoneMetadata;
        readonly assembly: WildernessAssemblyMetadata;
    };
    readonly id: 'wilderness';
    readonly graph: WildernessGraph;
    readonly macroLayout: MacroLayout;
    readonly startZoneId: ZoneId;
    readonly exitZoneId: ZoneId;
    readonly zones: Readonly<Record<ZoneId, WildernessZoneDefinition>>;
    readonly zoneConnectors: Readonly<Record<string, WildernessZoneConnector>>;
}

export interface WildernessValidationResult {
    readonly valid: boolean;
    readonly errors: readonly string[];
}

export const generateWilderness = (seed: string): GeneratedWilderness => {
    const errors: string[] = [];

    for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt += 1) {
        const generated = generateWildernessAttempt(seed, attempt);
        const validation = validateGeneratedWilderness(generated);

        if (validation.valid) {
            return generated;
        }

        errors.push(`Attempt ${attempt}: ${validation.errors.join('; ')}`);
    }

    throw new Error(`Wilderness generation failed after ${MAX_GENERATION_ATTEMPTS} attempts.\n${errors.join('\n')}`);
};

export const generateWildernessGraph = (seed: string): WildernessGraph => {
    return createWildernessGraph(createSeededRandom(`${seed}:wilderness:graph`));
};

export const validateWildernessGraph = (graph: WildernessGraph): WildernessValidationResult => {
    const errors: string[] = [];
    const nodeIds = new Set<string>();

    for (const node of graph.nodes) {
        if (nodeIds.has(node.id)) {
            errors.push(`Duplicate graph node ID: ${node.id}`);
        }

        nodeIds.add(node.id);

        if (!isInterior(node.position)) {
            errors.push(`Graph node is out of bounds: ${node.id}`);
        }
    }

    const entranceNodes = graph.nodes.filter((node) => node.kind === 'entrance');
    const exitNodes = graph.nodes.filter((node) => node.kind === 'exit');

    if (entranceNodes.length !== 1 || entranceNodes[0]?.id !== graph.entranceNodeId) {
        errors.push('Wilderness graph must contain exactly one entrance node.');
    }

    if (exitNodes.length !== 1 || exitNodes[0]?.id !== graph.exitNodeId) {
        errors.push('Wilderness graph must contain exactly one exit node.');
    }

    if (graph.criticalNodeIds[0] !== graph.entranceNodeId || graph.criticalNodeIds[graph.criticalNodeIds.length - 1] !== graph.exitNodeId) {
        errors.push('Critical path must connect the entrance node to the exit node.');
    }

    if (graph.branchNodeIds.length < MIN_BRANCH_COUNT) {
        errors.push(`Wilderness graph must contain at least ${MIN_BRANCH_COUNT} optional branches.`);
    }

    if (graph.deadEndNodeIds.length < 1) {
        errors.push('Wilderness graph must contain at least one intentional dead end.');
    }

    for (const edge of graph.edges) {
        if (!nodeIds.has(edge.fromNodeId) || !nodeIds.has(edge.toNodeId)) {
            errors.push(`Graph edge references an unknown node: ${edge.id}`);
        }

        if (edge.length < 1) {
            errors.push(`Graph edge must have positive length: ${edge.id}`);
        }
    }

    for (const loopNodeId of graph.loopNodeIds) {
        const loopConnections = graph.edges.filter((edge) => edge.kind === 'loop' && (edge.fromNodeId === loopNodeId || edge.toNodeId === loopNodeId));

        if (loopConnections.length !== 2) {
            errors.push(`Loop node must reconnect two graph portions: ${loopNodeId}`);
        }
    }

    for (const [label, nodeId] of Object.entries(graph.eventNodeIds)) {
        if (!nodeIds.has(nodeId)) {
            errors.push(`Event node is missing for ${label}: ${nodeId}`);
        }
    }

    return {
        valid: errors.length === 0,
        errors
    };
};

export const convertWildernessGraphToTileMap = (
    graph: WildernessGraph,
    eventCoordinates: WildernessEventCoordinates
): TileMap => {
    const open = createBlockedGrid();
    const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));

    for (const edge of graph.edges) {
        const from = nodesById.get(edge.fromNodeId);
        const to = nodesById.get(edge.toNodeId);

        if (from === undefined || to === undefined) {
            continue;
        }

        carveOrthogonalCorridor(open, from.position, to.position, edge.kind === 'branch' ? 'vertical-first' : 'horizontal-first');
    }

    for (const node of graph.nodes) {
        if (node.kind === 'branch' || node.kind === 'dead-end' || node.kind === 'loop') {
            carveClearing(open, node.position, node.kind === 'loop' ? 1 : 2);
            continue;
        }

        markOpen(open, node.position);
    }

    addComfortableClearings(open);

    const eventRefs = new Map<string, string>([
        [positionKey(townTransitionCoordinate), TOWN_TRANSITION_EVENT_ID],
        [positionKey(dungeonTransitionCoordinate), DUNGEON_TRANSITION_EVENT_ID],
        [positionKey(eventCoordinates.enemy), ENEMY_EVENT_ID],
        [positionKey(eventCoordinates.potion), POTION_EVENT_ID],
        [positionKey(eventCoordinates.message), MESSAGE_EVENT_ID]
    ]);

    return buildTileMap(open, eventRefs);
};

export const validateGeneratedWilderness = (
    generated: GeneratedWilderness
): WildernessValidationResult => {
    const errors: string[] = [];
    const graphValidation = validateWildernessGraph(generated.metadata.graph);
    const map = generated.region.tileMap;
    const requiredEvents = new Map<string, GridPosition>([
        [TOWN_TRANSITION_EVENT_ID, generated.metadata.assembly.townTransitionCoordinate],
        [DUNGEON_TRANSITION_EVENT_ID, generated.metadata.assembly.dungeonTransitionCoordinate],
        [ENEMY_EVENT_ID, generated.metadata.eventCoordinates.enemy],
        [POTION_EVENT_ID, generated.metadata.eventCoordinates.potion],
        [MESSAGE_EVENT_ID, generated.metadata.eventCoordinates.message]
    ]);

    errors.push(...graphValidation.errors);

    if (!isRectangularTileMap(map)) {
        errors.push('Wilderness map must be rectangular.');
    }

    if (map.width !== generated.metadata.width || map.height !== generated.metadata.height) {
        errors.push('Wilderness metadata dimensions must match the tile map.');
    }

    if (generated.metadata.topology.branchCount < MIN_BRANCH_COUNT) {
        errors.push('Wilderness topology must contain at least two optional branches.');
    }

    if (generated.metadata.topology.deadEndCount < 1) {
        errors.push('Wilderness topology must contain at least one intentional dead end.');
    }

    if (generated.metadata.zones.zoneCount < MIN_ZONE_COUNT || generated.metadata.zones.zoneCount > MAX_ZONE_COUNT) {
        errors.push(`Wilderness zone count must be between ${MIN_ZONE_COUNT} and ${MAX_ZONE_COUNT}.`);
    }

    if (generated.metadata.topology.loopCount !== generated.metadata.graph.loopNodeIds.length) {
        errors.push('Wilderness loop metric must match the graph.');
    }

    if (!areBranchMetricsConsistent(generated.metadata.graph, generated.metadata.topology)) {
        errors.push('Wilderness branch metrics are internally inconsistent.');
    }

    const interiorTiles = map.tiles.flatMap((row, y) => row.map((tile, x) => ({ tile, position: { x, y } })))
        .filter(({ position }) => isMapInterior(map, position));
    const interiorWalkableCount = interiorTiles.filter(({ tile }) => tile.walkable).length;
    const interiorWallCount = interiorTiles.length - interiorWalkableCount;

    if (interiorWallCount < 8) {
        errors.push('Wilderness must contain nonwalkable interior obstacles.');
    }

    if (interiorWalkableCount < 36) {
        errors.push('Wilderness must contain enough open space to navigate comfortably.');
    }

    if (!isWalkable(map, generated.metadata.entranceCoordinate)) {
        errors.push('Wilderness entrance must be walkable.');
    }

    if (!isWalkable(map, generated.metadata.exitCoordinate)) {
        errors.push('Wilderness exit must be walkable.');
    }

    if (!isTileReachable(map, generated.metadata.entranceCoordinate, generated.metadata.exitCoordinate)) {
        errors.push('Wilderness entrance must reach the dungeon exit.');
    }

    const occupied = new Set<string>();
    const requiredEventIds = new Set<string>();

    for (const [eventId, position] of requiredEvents) {
        const key = positionKey(position);

        if (requiredEventIds.has(eventId)) {
            errors.push(`Required event ID is duplicated: ${eventId}`);
        }

        requiredEventIds.add(eventId);

        if (!isInsideMap(map, position)) {
            errors.push(`Required event is out of bounds: ${eventId}`);
            continue;
        }

        if (occupied.has(key)) {
            errors.push(`Required spaces overlap at ${key}.`);
        }

        occupied.add(key);

        if (!isWalkable(map, position)) {
            errors.push(`Required event is not on a walkable tile: ${eventId}`);
        }

        if (!isTileReachable(map, generated.metadata.entranceCoordinate, position)) {
            errors.push(`Required event is unreachable: ${eventId}`);
        }

        if (getTile(map, position)?.eventId !== eventId) {
            errors.push(`Required event tile does not reference ${eventId}.`);
        }
    }

    if (samePosition(generated.metadata.eventCoordinates.enemy, generated.metadata.entranceCoordinate)) {
        errors.push('Enemy event must not be placed on the starting tile.');
    }

    if (getTile(map, generated.metadata.assembly.dungeonTransitionCoordinate)?.eventId !== DUNGEON_TRANSITION_EVENT_ID) {
        errors.push('Dungeon exit must not be blocked by another event.');
    }

    if (countEventOccurrences(map, TOWN_TRANSITION_EVENT_ID) !== 1) {
        errors.push('Wilderness must contain exactly one town entrance transition.');
    }

    if (countEventOccurrences(map, DUNGEON_TRANSITION_EVENT_ID) !== 1) {
        errors.push('Wilderness must contain exactly one dungeon exit transition.');
    }

    for (const [eventName, position] of Object.entries(generated.metadata.eventCoordinates)) {
        if (samePosition(position, generated.metadata.entranceCoordinate) || samePosition(position, generated.metadata.exitCoordinate)) {
            errors.push(`Required event must not occupy the entrance or exit: ${eventName}`);
        }
    }

    if (isCriticalNode(generated.metadata.graph, generated.metadata.graph.eventNodeIds.potion)) {
        errors.push('Potion event must be placed on an optional branch.');
    }

    validateBordersBlocked(map, errors);
    validateNoDisconnectedFloorIslands(map, generated.metadata.entranceCoordinate, errors);
    validateMacroLayout(generated.metadata.graph, generated.metadata.macroLayout, errors);
    validateWildernessZones(generated, errors);
    validateHierarchicalReachability(generated, errors);
    validateWildernessAssembly(generated, errors);

    return {
        valid: errors.length === 0,
        errors
    };
};

export const renderWildernessAscii = (generated: GeneratedWilderness): string => {
    const eventSymbols = new Map<string, string>([
        [TOWN_TRANSITION_EVENT_ID, 'S'],
        [DUNGEON_TRANSITION_EVENT_ID, 'X'],
        [ENEMY_EVENT_ID, 'E'],
        [POTION_EVENT_ID, 'P'],
        [MESSAGE_EVENT_ID, 'M']
    ]);
    const zoneSymbols = new Map<string, string>();

    for (const zone of Object.values(generated.zones)) {
        zoneSymbols.set(positionKey({
            x: zone.metadata.worldX + Math.floor(zone.metadata.worldWidth / 2),
            y: zone.metadata.worldY + Math.floor(zone.metadata.worldHeight / 2)
        }), zone.metadata.criticalPath ? 'c' : 'o');
    }

    const legend = 'Legend: # wall, . floor, c critical-zone center, o optional-zone center, S town, X dungeon, E enemy, P potion, M message';
    const map = generated.region.tileMap.tiles.map((row, y) => {
        return row.map((tile, x) => {
            if (tile.eventId !== undefined) {
                return eventSymbols.get(tile.eventId) ?? '?';
            }

            if (!tile.walkable) {
                return '#';
            }

            return zoneSymbols.get(positionKey({ x, y })) ?? '.';
        }).join('');
    }).join('\n');

    return `${legend}\n${map}`;
};

export const renderWildernessHierarchySummary = (generated: GeneratedWilderness): string => {
    const nodeLines = generated.graph.nodes.map((node) => {
        const macro = generated.macroLayout.positions[node.id] ?? { x: 0, y: 0 };
        const zone = generated.zones[zoneIdForNodeId(node.id)];
        const bounds = zone === undefined
            ? 'bounds=missing'
            : `bounds=(${zone.metadata.worldX},${zone.metadata.worldY},${zone.metadata.worldWidth},${zone.metadata.worldHeight})`;
        return `${zoneIdForNodeId(node.id)} role=${node.role} motif=${node.motif} macro=(${macro.x},${macro.y}) ${bounds} critical=${node.criticalPath} optional=${node.optionalBranch}`;
    });
    const edgeLines = generated.graph.edges.map((edge) => {
        return `${edge.id}: ${zoneIdForNodeId(edge.fromNodeId)} -> ${zoneIdForNodeId(edge.toNodeId)} kind=${edge.kind}`;
    });

    return [
        `Wilderness hierarchy: zones=${generated.metadata.zones.zoneCount}, critical=${generated.metadata.zones.criticalRouteZoneCount}, optional=${generated.metadata.zones.optionalZoneCount}, deadEnds=${generated.metadata.zones.deadEndCount}, loops=${generated.metadata.zones.loopCount}`,
        'Macro layout:',
        ...nodeLines,
        'Macro edges:',
        ...edgeLines
    ].join('\n');
};

export const renderWildernessZoneAscii = (zone: WildernessZoneDefinition): string => {
    const connectorPositions = new Set(zone.connectors.map((connector) => positionKey(connector.position)));
    const legend = 'Legend: # wall, . floor, C connector, E enemy, P potion, M message, S town, X dungeon';

    const map = zone.tileMap.tiles.map((row, y) => {
        return row.map((tile, x) => {
            if (!tile.walkable) {
                return '#';
            }

            if (tile.eventId === ENEMY_EVENT_ID) {
                return 'E';
            }

            if (tile.eventId === POTION_EVENT_ID) {
                return 'P';
            }

            if (tile.eventId === MESSAGE_EVENT_ID) {
                return 'M';
            }

            if (tile.eventId === TOWN_TRANSITION_EVENT_ID) {
                return 'S';
            }

            if (tile.eventId === DUNGEON_TRANSITION_EVENT_ID) {
                return 'X';
            }

            if (connectorPositions.has(positionKey({ x, y }))) {
                return 'C';
            }

            return '.';
        }).join('');
    }).join('\n');

    return [
        legend,
        `Zone ${zone.id}: role=${zone.role}, motif=${zone.motif}, size=${zone.metadata.width}x${zone.metadata.height}, connectors=${zone.metadata.connectorCount}, macro=(${zone.metadata.macroPosition.x},${zone.metadata.macroPosition.y})`,
        map
    ].join('\n');
};

export const findContainingWildernessZone = (
    generated: GeneratedWilderness,
    position: GridPosition
): WildernessZoneDefinition | null => {
    return Object.values(generated.zones).find((zone) => {
        return position.x >= zone.metadata.worldX
            && position.y >= zone.metadata.worldY
            && position.x < zone.metadata.worldX + zone.metadata.worldWidth
            && position.y < zone.metadata.worldY + zone.metadata.worldHeight;
    }) ?? null;
};

const generateWildernessAttempt = (
    seed: string,
    attemptCount: number
): GeneratedWilderness => {
    const random = createSeededRandom(`${seed}:wilderness:graph:${attemptCount}`);
    const graph = createWildernessGraph(random);
    const macroLayout = createMacroLayout(graph);
    const macroEventCoordinates = chooseEventCoordinates(graph);
    const macroTileMap = convertWildernessGraphToTileMap(graph, macroEventCoordinates);
    const topology = calculateTopologyMetrics(graph, macroTileMap);
    const zoneBuild = buildWildernessZones(graph, macroLayout, seed, attemptCount);
    const assembly = assembleWildernessWorld(zoneBuild.zones, graph);
    const startZoneId = zoneIdForNodeId(graph.entranceNodeId);
    const exitZoneId = zoneIdForNodeId(graph.exitNodeId);

    return {
        id: 'wilderness',
        graph,
        macroLayout,
        startZoneId,
        exitZoneId,
        region: {
            ...regions.wilderness,
            tileMap: assembly.tileMap,
            entryPoints: {
                fromTown: { position: assembly.metadata.townEntryCoordinate, facing: 'right' },
                fromDungeon: { position: assembly.metadata.dungeonEntryCoordinate, facing: 'left' }
            }
        },
        metadata: {
            attemptCount,
            entranceCoordinate: assembly.metadata.townEntryCoordinate,
            exitCoordinate: assembly.metadata.dungeonTransitionCoordinate,
            eventCoordinates: assembly.eventCoordinates,
            width: assembly.tileMap.width,
            height: assembly.tileMap.height,
            graph,
            macroLayout,
            topology,
            zones: {
                zoneCount: Object.keys(zoneBuild.zones).length,
                criticalRouteZoneCount: graph.criticalNodeIds.length,
                optionalZoneCount: graph.branchNodeIds.length + graph.loopNodeIds.length,
                deadEndCount: graph.deadEndNodeIds.length,
                convergenceCount: countConvergenceNodes(graph),
                loopCount: graph.loopNodeIds.length,
                connectorCount: Object.keys(zoneBuild.zoneConnectors).length,
                startingZoneId: startZoneId,
                exitZoneId
            },
            assembly: assembly.metadata
        },
        zones: zoneBuild.zones,
        zoneConnectors: zoneBuild.zoneConnectors
    };
};

const createWildernessGraph = (random: SeededRandom): WildernessGraph => {
    const criticalNodes = createCriticalNodes(random);
    const nodes: WildernessGraphNode[] = [...criticalNodes];
    const edges: WildernessGraphEdge[] = createCriticalEdges(criticalNodes);
    const branchNodeIds: string[] = [];
    const deadEndNodeIds: string[] = [];
    const loopNodeIds: string[] = [];
    const occupiedAnchors = new Set(nodes.map((node) => positionKey(node.position)));
    const branchCount = MIN_BRANCH_COUNT;
    const branchSourceIndices = random.shuffle([1, 2, 3]);

    for (let index = 0; index < branchCount; index += 1) {
        const source = criticalNodes[branchSourceIndices[index % branchSourceIndices.length] ?? 1] ?? criticalNodes[1];
        const node = createBranchNode(source, index, random, occupiedAnchors);

        nodes.push(node);
        branchNodeIds.push(node.id);
        deadEndNodeIds.push(node.id);
        edges.push({
            id: `branch-${index}`,
            fromNodeId: source.id,
            toNodeId: node.id,
            kind: 'branch',
            length: manhattanDistance(source.position, node.position)
        });
        occupiedAnchors.add(positionKey(node.position));
    }

    if (random.nextFloat() < LOOP_PROBABILITY) {
        const from = criticalNodes[1 + random.integer(0, 1)] ?? criticalNodes[1];
        const to = criticalNodes[3 + random.integer(0, 1)] ?? criticalNodes[4];
        const loopNode = createLoopNode(from, to, random, occupiedAnchors);

        nodes.push(loopNode);
        loopNodeIds.push(loopNode.id);
        edges.push({
            id: 'loop-a',
            fromNodeId: from.id,
            toNodeId: loopNode.id,
            kind: 'loop',
            length: manhattanDistance(from.position, loopNode.position)
        }, {
            id: 'loop-b',
            fromNodeId: loopNode.id,
            toNodeId: to.id,
            kind: 'loop',
            length: manhattanDistance(loopNode.position, to.position)
        });
    }

    return {
        entranceNodeId: 'entrance',
        exitNodeId: 'exit',
        criticalNodeIds: criticalNodes.map((node) => node.id),
        branchNodeIds,
        deadEndNodeIds,
        loopNodeIds,
        nodes,
        edges,
        eventNodeIds: {
            enemy: criticalNodes[2 + random.integer(0, 1)]?.id ?? 'critical-2',
            potion: branchNodeIds[0] ?? 'branch-0',
            message: branchNodeIds[1] ?? criticalNodes[1]?.id ?? 'critical-1'
        }
    };
};

const createCriticalNodes = (random: SeededRandom): readonly WildernessGraphNode[] => {
    const y = middleRow;
    const positions: readonly GridPosition[] = [
        townTransitionCoordinate,
        { x: random.integer(7, 9), y: y + random.integer(-3, 3) },
        { x: random.integer(17, 21), y: y + random.integer(-4, 4) },
        { x: random.integer(29, 33), y: y + random.integer(-3, 3) },
        dungeonTransitionCoordinate
    ];

    return positions.map((position, index) => {
        if (index === 0) {
            return createGraphNode('entrance', 'entrance', position, true, false);
        }

        if (index === positions.length - 1) {
            return createGraphNode('exit', 'exit', position, true, false);
        }

        return createGraphNode(`critical-${index}`, 'critical', position, true, false);
    });
};

const createCriticalEdges = (criticalNodes: readonly WildernessGraphNode[]): WildernessGraphEdge[] => {
    const edges: WildernessGraphEdge[] = [];

    for (let index = 0; index < criticalNodes.length - 1; index += 1) {
        const from = criticalNodes[index];
        const to = criticalNodes[index + 1];

        if (from === undefined || to === undefined) {
            continue;
        }

        edges.push({
            id: `critical-${index}`,
            fromNodeId: from.id,
            toNodeId: to.id,
            kind: 'critical',
            length: manhattanDistance(from.position, to.position)
        });
    }

    return edges;
};

const createBranchNode = (
    source: WildernessGraphNode,
    index: number,
    random: SeededRandom,
    occupiedAnchors: ReadonlySet<string>
): WildernessGraphNode => {
    const direction = random.choose([-1, 1] as const);
    const length = random.integer(2, 8);
    const xJitter = random.integer(-2, 2);
    const fallback: GridPosition = {
        x: clamp(source.position.x + xJitter, 3, WILDERNESS_WIDTH - 4),
        y: clamp(source.position.y + direction * length, 3, WILDERNESS_HEIGHT - 4)
    };

    for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = {
            x: clamp(source.position.x + xJitter + random.integer(-2, 2), 3, WILDERNESS_WIDTH - 4),
            y: clamp(source.position.y + direction * random.integer(2, 8), 3, WILDERNESS_HEIGHT - 4)
        };

        if (!occupiedAnchors.has(positionKey(candidate))) {
            return {
                ...createGraphNode(`branch-${index}`, 'dead-end', candidate, false, true)
            };
        }
    }

    return {
        ...createGraphNode(`branch-${index}`, 'dead-end', fallback, false, true)
    };
};

const createLoopNode = (
    from: WildernessGraphNode,
    to: WildernessGraphNode,
    random: SeededRandom,
    occupiedAnchors: ReadonlySet<string>
): WildernessGraphNode => {
    const direction = random.choose([-1, 1] as const);
    const midpoint = {
        x: Math.round((from.position.x + to.position.x) / 2),
        y: Math.round((from.position.y + to.position.y) / 2)
    };

    for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = {
            x: clamp(midpoint.x + random.integer(-3, 3), 3, WILDERNESS_WIDTH - 4),
            y: clamp(midpoint.y + direction * random.integer(4, 8), 3, WILDERNESS_HEIGHT - 4)
        };

        if (!occupiedAnchors.has(positionKey(candidate))) {
            return {
                ...createGraphNode('loop-0', 'loop', candidate, false, true)
            };
        }
    }

    return {
        ...createGraphNode('loop-0', 'loop', {
            x: clamp(midpoint.x, 3, WILDERNESS_WIDTH - 4),
            y: clamp(midpoint.y + direction * 5, 3, WILDERNESS_HEIGHT - 4)
        })
    };
};

const createGraphNode = (
    id: MacroNodeId,
    kind: WildernessGraphNodeKind,
    position: GridPosition,
    criticalPath = false,
    optionalBranch = false
): WildernessGraphNode => {
    return {
        id,
        kind,
        position: {
            x: position.x,
            y: position.y
        },
        role: roleForNode(id, kind),
        motif: motifForNode(id, kind),
        criticalPath,
        optionalBranch,
        deadEnd: kind === 'dead-end'
    };
};

const roleForNode = (
    id: MacroNodeId,
    kind: WildernessGraphNodeKind
): ZoneRole => {
    if (kind === 'entrance') {
        return 'entrance';
    }

    if (kind === 'exit') {
        return 'exit';
    }

    if (kind === 'dead-end') {
        return id.endsWith('0') ? 'reward' : 'vista';
    }

    if (kind === 'loop') {
        return 'convergence';
    }

    if (id === 'critical-2') {
        return 'enemy';
    }

    if (id === 'critical-1') {
        return 'fork';
    }

    if (id === 'critical-3') {
        return 'passage';
    }

    return 'passage';
};

const motifForNode = (
    id: MacroNodeId,
    kind: WildernessGraphNodeKind
): ZoneMotif => {
    const role = roleForNode(id, kind);

    switch (role) {
        case 'entrance':
        case 'passage':
            return 'narrow-passage';
        case 'fork':
            return 'fork-hub';
        case 'clearing':
            return 'open-clearing';
        case 'reward':
            return 'reward-pocket';
        case 'vista':
            return 'vista-pocket';
        case 'enemy':
            return 'enemy-arena';
        case 'convergence':
            return 'convergence-space';
        case 'exit':
            return 'dungeon-approach';
    }
};

const chooseEventCoordinates = (graph: WildernessGraph): WildernessEventCoordinates => {
    return {
        enemy: getRequiredGraphNode(graph, graph.eventNodeIds.enemy).position,
        potion: getRequiredGraphNode(graph, graph.eventNodeIds.potion).position,
        message: getRequiredGraphNode(graph, graph.eventNodeIds.message).position
    };
};

const calculateTopologyMetrics = (
    graph: WildernessGraph,
    map: TileMap
): WildernessTopologyMetrics => {
    const branchLengths = graph.edges
        .filter((edge) => edge.kind === 'branch')
        .map((edge) => edge.length);
    const criticalPathLength = graph.edges
        .filter((edge) => edge.kind === 'critical')
        .reduce((total, edge) => total + edge.length, 0);
    const optionalTileCount = [...findReachableTiles(map, townEntryCoordinate)]
        .map(parsePositionKey)
        .filter((position) => !isNearCriticalNodeOrTransition(graph, position)).length;

    return {
        criticalPathLength,
        branchCount: graph.branchNodeIds.length,
        deadEndCount: graph.deadEndNodeIds.length,
        loopCount: graph.loopNodeIds.length,
        longestBranch: Math.max(...branchLengths),
        averageBranchLength: branchLengths.reduce((total, length) => total + length, 0) / branchLengths.length,
        optionalTileCount
    };
};

const createMacroLayout = (graph: WildernessGraph): MacroLayout => {
    const positions: Record<MacroNodeId, MacroPosition> = {};
    const occupied = new Set<string>();

    graph.criticalNodeIds.forEach((nodeId, index) => {
        const position = { x: index * 2, y: 0 };
        positions[nodeId] = position;
        occupied.add(positionKey(position));
    });

    for (const branchNodeId of graph.branchNodeIds) {
        const sourceEdge = graph.edges.find((edge) => edge.kind === 'branch' && edge.toNodeId === branchNodeId);
        const sourcePosition = sourceEdge === undefined ? { x: 2, y: 0 } : positions[sourceEdge.fromNodeId] ?? { x: 2, y: 0 };
        const branchNode = getGraphNode(graph, branchNodeId);
        const sourceNode = sourceEdge === undefined ? null : getGraphNode(graph, sourceEdge.fromNodeId);
        const yDirection = branchNode !== null && sourceNode !== null && branchNode.position.y < sourceNode.position.y ? -1 : 1;
        let position = { x: sourcePosition.x, y: yDirection * 2 };

        while (occupied.has(positionKey(position))) {
            position = { x: position.x, y: position.y + yDirection };
        }

        positions[branchNodeId] = position;
        occupied.add(positionKey(position));
    }

    for (const loopNodeId of graph.loopNodeIds) {
        const loopEdges = graph.edges.filter((edge) => edge.kind === 'loop' && (edge.fromNodeId === loopNodeId || edge.toNodeId === loopNodeId));
        const connectedPositions = loopEdges.flatMap((edge) => {
            return [edge.fromNodeId, edge.toNodeId]
                .filter((nodeId) => nodeId !== loopNodeId)
                .map((nodeId) => positions[nodeId])
                .filter((position): position is MacroPosition => position !== undefined);
        });
        const averageX = connectedPositions.length === 0
            ? 4
            : Math.round(connectedPositions.reduce((total, position) => total + position.x, 0) / connectedPositions.length);
        let position = { x: averageX, y: 0 };

        while (occupied.has(positionKey(position))) {
            position = { x: position.x + 1, y: position.y };
        }

        positions[loopNodeId] = position;
        occupied.add(positionKey(position));
    }

    return { positions };
};

const placeZoneRectangles = (
    graph: WildernessGraph,
    macroLayout: MacroLayout,
    dimensionsByZoneId: ReadonlyMap<ZoneId, ZoneDimensions>
): ReadonlyMap<ZoneId, ZoneWorldRectangle> => {
    const macroPositions = Object.values(macroLayout.positions);
    const minMacroX = Math.min(...macroPositions.map((position) => position.x));
    const minMacroY = Math.min(...macroPositions.map((position) => position.y));
    const rectangles = new Map<ZoneId, ZoneWorldRectangle>();

    for (const node of graph.nodes) {
        const zoneId = zoneIdForNodeId(node.id);
        const dimensions = dimensionsByZoneId.get(zoneId) ?? { width: 20, height: 14 };
        const macroPosition = macroLayout.positions[node.id] ?? { x: 0, y: 0 };

        rectangles.set(zoneId, {
            zoneId,
            x: WORLD_MARGIN + (macroPosition.x - minMacroX) * WORLD_CELL_WIDTH,
            y: WORLD_MARGIN + (macroPosition.y - minMacroY) * WORLD_CELL_HEIGHT,
            width: dimensions.width,
            height: dimensions.height
        });
    }

    return rectangles;
};

const assembleWildernessWorld = (
    zones: Readonly<Record<ZoneId, WildernessZoneDefinition>>,
    graph: WildernessGraph
): {
    readonly tileMap: TileMap;
    readonly eventCoordinates: WildernessEventCoordinates;
    readonly metadata: WildernessAssemblyMetadata;
} => {
    const rectangles = Object.values(zones).map((zone) => {
        return {
            zoneId: zone.id,
            x: zone.metadata.worldX,
            y: zone.metadata.worldY,
            width: zone.metadata.worldWidth,
            height: zone.metadata.worldHeight
        };
    });
    const width = Math.max(...rectangles.map((rectangle) => rectangle.x + rectangle.width)) + WORLD_MARGIN;
    const height = Math.max(...rectangles.map((rectangle) => rectangle.y + rectangle.height)) + WORLD_MARGIN;
    const tiles = Array.from({ length: height }, () => {
        return Array.from({ length: width }, () => wallTile());
    });

    for (const zone of Object.values(zones)) {
        pasteZoneTiles(tiles, zone);
    }

    const corridors = graph.edges.map((edge) => {
        const fromZoneId = zoneIdForNodeId(edge.fromNodeId);
        const toZoneId = zoneIdForNodeId(edge.toNodeId);
        const fromZone = zones[fromZoneId];
        const toZone = zones[toZoneId];
        const fromConnector = fromZone?.connectors.find((connector) => connector.edgeId === edge.id && connector.destinationZoneId === toZoneId);
        const toConnector = toZone?.connectors.find((connector) => connector.edgeId === edge.id && connector.destinationZoneId === fromZoneId);
        const from = fromZone === undefined || fromConnector === undefined ? null : localToGlobal(fromZone, fromConnector.position);
        const to = toZone === undefined || toConnector === undefined ? null : localToGlobal(toZone, toConnector.position);
        const corridorTiles = from === null || to === null ? [] : carveWorldCorridor(tiles, from, to);

        return {
            edgeId: edge.id,
            fromZoneId,
            toZoneId,
            tiles: corridorTiles
        };
    });
    const eventCoordinates = {
        enemy: getRequiredGlobalEventPosition(zones, ENEMY_EVENT_ID),
        potion: getRequiredGlobalEventPosition(zones, POTION_EVENT_ID),
        message: getRequiredGlobalEventPosition(zones, MESSAGE_EVENT_ID)
    };
    const townTransitionCoordinate = getRequiredGlobalEventPosition(zones, TOWN_TRANSITION_EVENT_ID);
    const dungeonTransitionCoordinate = getRequiredGlobalEventPosition(zones, DUNGEON_TRANSITION_EVENT_ID);

    return {
        tileMap: {
            width,
            height,
            tiles
        },
        eventCoordinates,
        metadata: {
            mapWidth: width,
            mapHeight: height,
            zoneRectangles: rectangles,
            corridors,
            townTransitionCoordinate,
            townEntryCoordinate: getInwardGlobalPosition(townTransitionCoordinate, zones[zoneIdForNodeId(graph.entranceNodeId)]),
            dungeonTransitionCoordinate,
            dungeonEntryCoordinate: getInwardGlobalPosition(dungeonTransitionCoordinate, zones[zoneIdForNodeId(graph.exitNodeId)])
        }
    };
};

const pasteZoneTiles = (
    target: Tile[][],
    zone: WildernessZoneDefinition
): void => {
    for (let y = 0; y < zone.tileMap.height; y += 1) {
        for (let x = 0; x < zone.tileMap.width; x += 1) {
            const tile = zone.tileMap.tiles[y]?.[x];
            const targetRow = target[zone.metadata.worldY + y];

            if (tile === undefined || targetRow === undefined) {
                continue;
            }

            targetRow[zone.metadata.worldX + x] = tile.eventId === undefined
                ? (tile.walkable ? floorTile() : wallTile())
                : floorTile(tile.eventId);
        }
    }
};

const carveWorldCorridor = (
    tiles: Tile[][],
    from: GridPosition,
    to: GridPosition
): readonly GridPosition[] => {
    const carved: GridPosition[] = [];
    let current = { ...from };
    const mark = (position: GridPosition): void => {
        const row = tiles[position.y];

        if (row === undefined || row[position.x] === undefined) {
            return;
        }

        if (row[position.x]?.eventId === undefined) {
            row[position.x] = floorTile();
        }

        if (!carved.some((tile) => samePosition(tile, position))) {
            carved.push(position);
        }
    };

    mark(current);

    while (current.x !== to.x) {
        current = { x: current.x + Math.sign(to.x - current.x), y: current.y };
        mark(current);
    }

    while (current.y !== to.y) {
        current = { x: current.x, y: current.y + Math.sign(to.y - current.y) };
        mark(current);
    }

    return carved;
};

const localToGlobal = (
    zone: WildernessZoneDefinition,
    position: GridPosition
): GridPosition => ({
    x: zone.metadata.worldX + position.x,
    y: zone.metadata.worldY + position.y
});

const getRequiredGlobalEventPosition = (
    zones: Readonly<Record<ZoneId, WildernessZoneDefinition>>,
    eventId: string
): GridPosition => {
    for (const zone of Object.values(zones)) {
        const placement = zone.eventPlacements.find((candidate) => candidate.eventId === eventId);

        if (placement !== undefined) {
            return localToGlobal(zone, placement.position);
        }
    }

    throw new Error(`Required Wilderness event was not placed: ${eventId}`);
};

const getInwardGlobalPosition = (
    transitionPosition: GridPosition,
    zone: WildernessZoneDefinition | undefined
): GridPosition => {
    if (zone === undefined) {
        return transitionPosition;
    }

    if (transitionPosition.x <= zone.metadata.worldX + 1) {
        return { x: transitionPosition.x + 1, y: transitionPosition.y };
    }

    if (transitionPosition.x >= zone.metadata.worldX + zone.metadata.worldWidth - 2) {
        return { x: transitionPosition.x - 1, y: transitionPosition.y };
    }

    if (transitionPosition.y <= zone.metadata.worldY + 1) {
        return { x: transitionPosition.x, y: transitionPosition.y + 1 };
    }

    return { x: transitionPosition.x, y: transitionPosition.y - 1 };
};

const chooseZoneDimensions = (
    role: ZoneRole,
    motif: ZoneMotif,
    random: SeededRandom
): ZoneDimensions => {
    if (role === 'reward' || role === 'vista' || motif === 'reward-pocket' || motif === 'vista-pocket') {
        return {
            width: random.integer(14, 18),
            height: random.integer(10, 14)
        };
    }

    if (role === 'passage' || role === 'entrance' || motif === 'narrow-passage') {
        return {
            width: random.integer(18, 28),
            height: random.integer(10, 14)
        };
    }

    if (role === 'fork' || role === 'convergence' || motif === 'fork-hub' || motif === 'convergence-space') {
        return {
            width: random.integer(28, 36),
            height: random.integer(20, 26)
        };
    }

    return {
        width: random.integer(20, 28),
        height: random.integer(14, 20)
    };
};

const getZoneCenter = (dimensions: Pick<ZoneDimensions, 'width' | 'height'>): GridPosition => ({
    x: Math.floor(dimensions.width / 2),
    y: Math.floor(dimensions.height / 2)
});

const carveOrthogonalCorridorWithMarker = (
    open: boolean[][],
    from: GridPosition,
    to: GridPosition,
    order: 'horizontal-first' | 'vertical-first',
    marker: (open: boolean[][], position: GridPosition) => void
): void => {
    let current = { ...from };
    marker(open, current);

    const carveX = (): void => {
        while (current.x !== to.x) {
            current = { x: current.x + Math.sign(to.x - current.x), y: current.y };
            marker(open, current);
        }
    };
    const carveY = (): void => {
        while (current.y !== to.y) {
            current = { x: current.x, y: current.y + Math.sign(to.y - current.y) };
            marker(open, current);
        }
    };

    if (order === 'horizontal-first') {
        carveX();
        carveY();
        return;
    }

    carveY();
    carveX();
};

const getZoneEventPlacements = (
    map: TileMap,
    eventIds: readonly string[]
): readonly EventPlacement[] => {
    return eventIds.flatMap((eventId) => {
        return getEventPositions(map, eventId).map((position) => ({ eventId, position }));
    });
};

const countWalkableTiles = (map: TileMap): number => {
    return map.tiles.reduce((total, row) => {
        return total + row.filter((tile) => tile.walkable).length;
    }, 0);
};

const calculateShortestConnectorDistance = (
    map: TileMap,
    connectors: readonly WildernessZoneConnector[]
): number | null => {
    if (connectors.length < 2) {
        return null;
    }

    let shortest: number | null = null;

    for (let first = 0; first < connectors.length; first += 1) {
        for (let second = first + 1; second < connectors.length; second += 1) {
            const distance = shortestPathDistance(map, connectors[first]?.position, connectors[second]?.position);

            if (distance !== null) {
                shortest = shortest === null ? distance : Math.min(shortest, distance);
            }
        }
    }

    return shortest;
};

const shortestPathDistance = (
    map: TileMap,
    start: GridPosition | undefined,
    target: GridPosition | undefined
): number | null => {
    if (start === undefined || target === undefined || !isWalkable(map, start) || !isWalkable(map, target)) {
        return null;
    }

    const visited = new Set<string>([positionKey(start)]);
    const queue: { readonly position: GridPosition; readonly distance: number }[] = [{ position: start, distance: 0 }];

    while (queue.length > 0) {
        const current = queue.shift();

        if (current === undefined) {
            continue;
        }

        if (samePosition(current.position, target)) {
            return current.distance;
        }

        for (const neighbor of getCardinalNeighbors(current.position)) {
            const key = positionKey(neighbor);

            if (visited.has(key) || !isWalkable(map, neighbor)) {
                continue;
            }

            visited.add(key);
            queue.push({ position: neighbor, distance: current.distance + 1 });
        }
    }

    return null;
};

const directionToZoneEdge = (direction: WildernessZoneDirection): ZoneEdge => {
    switch (direction) {
        case 'up':
            return 'north';
        case 'down':
            return 'south';
        case 'left':
            return 'west';
        case 'right':
            return 'east';
    }
};

const getOppositeZoneEdge = (edge: ZoneEdge): ZoneEdge => {
    switch (edge) {
        case 'north':
            return 'south';
        case 'south':
            return 'north';
        case 'east':
            return 'west';
        case 'west':
            return 'east';
    }
};

const countConvergenceNodes = (graph: WildernessGraph): number => {
    return graph.nodes.filter((node) => {
        const degree = graph.edges.filter((edge) => edge.fromNodeId === node.id || edge.toNodeId === node.id).length;
        return degree >= 3 || node.role === 'convergence';
    }).length;
};

const buildWildernessZones = (
    graph: WildernessGraph,
    macroLayout: MacroLayout,
    seed: string,
    attemptCount: number
): {
    readonly zones: Readonly<Record<string, WildernessZoneDefinition>>;
    readonly zoneConnectors: Readonly<Record<string, WildernessZoneConnector>>;
} => {
    const connectorDraftsByZone = new Map<string, WildernessZoneConnector[]>();
    const zoneConnectors: Record<string, WildernessZoneConnector> = {};
    const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
    const dimensionsByZoneId = new Map(graph.nodes.map((node) => {
        const zoneId = zoneIdForNodeId(node.id);
        const zoneRandom = createSeededRandom(`${seed}:wilderness:zone:${zoneId}:size:${attemptCount}`);

        return [zoneId, chooseZoneDimensions(node.role, node.motif, zoneRandom)];
    }));
    const rectanglesByZoneId = placeZoneRectangles(graph, macroLayout, dimensionsByZoneId);

    for (const edge of graph.edges) {
        const from = nodesById.get(edge.fromNodeId);
        const to = nodesById.get(edge.toNodeId);

        if (from === undefined || to === undefined) {
            continue;
        }

        const direction = getDominantDirection(
            macroLayout.positions[from.id] ?? from.position,
            macroLayout.positions[to.id] ?? to.position
        );
        const fromDimensions = dimensionsByZoneId.get(zoneIdForNodeId(from.id)) ?? chooseZoneDimensions(from.role, from.motif, createSeededRandom(`${seed}:wilderness:zone:${from.id}:fallback`));
        const toDimensions = dimensionsByZoneId.get(zoneIdForNodeId(to.id)) ?? chooseZoneDimensions(to.role, to.motif, createSeededRandom(`${seed}:wilderness:zone:${to.id}:fallback`));
        const forwardDraft = createZoneConnector(edge, from.id, to.id, direction, fromDimensions);
        const backwardDraft = createZoneConnector(edge, to.id, from.id, getOppositeDirection(direction), toDimensions);
        const forwardPlaced = addConnectorDraft(connectorDraftsByZone, forwardDraft, fromDimensions);
        const backwardPlaced = addConnectorDraft(connectorDraftsByZone, backwardDraft, toDimensions);
        const forward = completeConnectorPair(forwardPlaced, backwardPlaced, direction, toDimensions);
        const backward = completeConnectorPair(backwardPlaced, forwardPlaced, getOppositeDirection(direction), fromDimensions);

        replaceConnectorDraft(connectorDraftsByZone, forward);
        replaceConnectorDraft(connectorDraftsByZone, backward);

        zoneConnectors[forward.id] = forward;
        zoneConnectors[backward.id] = backward;
    }

    const zones = Object.fromEntries(graph.nodes.map((node) => {
        const zoneId = zoneIdForNodeId(node.id);
        const connectors = connectorDraftsByZone.get(zoneId) ?? [];
        const dimensions = dimensionsByZoneId.get(zoneId) ?? chooseZoneDimensions(node.role, node.motif, createSeededRandom(`${seed}:wilderness:zone:${zoneId}:fallback`));
        const zoneRandom = createSeededRandom(`${seed}:wilderness:zone:${zoneId}:map:${attemptCount}`);
        const macroPosition = macroLayout.positions[node.id] ?? { x: 0, y: 0 };
        const rectangle = rectanglesByZoneId.get(zoneId) ?? {
            zoneId,
            x: WORLD_MARGIN,
            y: WORLD_MARGIN,
            width: dimensions.width,
            height: dimensions.height
        };

        return [zoneId, createWildernessZone(node, graph, connectors, dimensions, macroPosition, rectangle, zoneRandom, attemptCount)];
    }));

    return {
        zones,
        zoneConnectors
    };
};

const createWildernessZone = (
    node: WildernessGraphNode,
    graph: WildernessGraph,
    connectors: readonly WildernessZoneConnector[],
    dimensions: ZoneDimensions,
    macroPosition: MacroPosition,
    rectangle: ZoneWorldRectangle,
    random: SeededRandom,
    attemptCount: number
): WildernessZoneDefinition => {
    const eventId = getZoneEventId(node.id, graph);
    const tileMap = buildZoneTileMap(connectors, eventId, getOuterTransitionEventId(node.id), node.motif, dimensions, random);
    const eventPlacements = getZoneEventPlacements(tileMap, [
        eventId,
        getOuterTransitionEventId(node.id)
    ].filter((value): value is string => value !== null));
    const walkableTileCount = countWalkableTiles(tileMap);

    return {
        id: zoneIdForNodeId(node.id),
        macroNodeId: node.id,
        role: node.role,
        motif: node.motif,
        displayName: getZoneDisplayName(node),
        tileMap,
        map: tileMap,
        entryPoints: Object.fromEntries(connectors.map((connector) => {
            return [entryPointIdForConnector(connector), inwardPositionForConnectorPosition(connector.position, dimensions)];
        })),
        connectors,
        eventPlacements,
        metadata: {
            role: node.role,
            motif: node.motif,
            width: tileMap.width,
            height: tileMap.height,
            connectorCount: connectors.length,
            criticalPath: node.criticalPath,
            optionalBranch: node.optionalBranch,
            assignedEventIds: eventPlacements.map((placement) => placement.eventId),
            generationAttemptCount: attemptCount,
            walkableTileCount,
            shortestConnectorDistance: calculateShortestConnectorDistance(tileMap, connectors),
            macroPosition,
            worldX: rectangle.x,
            worldY: rectangle.y,
            worldWidth: rectangle.width,
            worldHeight: rectangle.height
        }
    };
};

const buildZoneTileMap = (
    connectors: readonly WildernessZoneConnector[],
    eventId: string | null,
    outerTransitionEventId: string | null,
    motif: ZoneMotif,
    dimensions: ZoneDimensions,
    random: SeededRandom
): TileMap => {
    const center = getZoneCenter(dimensions);
    const open = Array.from({ length: dimensions.height }, () => {
        return Array.from({ length: dimensions.width }, () => false);
    });
    const eventRefs = new Map<string, string>();

    carveZoneMotif(open, center, motif, random);

    for (const connector of connectors) {
        carveOrthogonalCorridorWithMarker(open, center, connector.position, 'horizontal-first', markZoneOpen);
        markZoneOpen(open, connector.position);
        markZoneOpen(open, inwardPositionForConnectorPosition(connector.position, dimensions));
    }

    if (eventId !== null) {
        const eventPosition = chooseZoneEventPosition(open, connectors, motif);
        carveOrthogonalCorridorWithMarker(open, center, eventPosition, 'vertical-first', markZoneOpen);
        markZoneOpen(open, eventPosition);
        eventRefs.set(positionKey(eventPosition), eventId);
    }

    if (outerTransitionEventId !== null) {
        const transitionPosition = outerTransitionEventId === TOWN_TRANSITION_EVENT_ID
            ? connectorPositionForDirection('left', dimensions)
            : connectorPositionForDirection('right', dimensions);

        carveOrthogonalCorridorWithMarker(open, center, transitionPosition, 'horizontal-first', markZoneOpen);
        markZoneOpen(open, transitionPosition);
        markZoneOpen(open, inwardPositionForConnectorPosition(transitionPosition, dimensions));
        eventRefs.set(positionKey(transitionPosition), outerTransitionEventId);
    }

    return {
        width: dimensions.width,
        height: dimensions.height,
        tiles: open.map((row, y) => row.map((isOpen, x) => {
            return isOpen ? floorTile(eventRefs.get(positionKey({ x, y }))) : wallTile();
        }))
    };
};

const carveZoneMotif = (
    open: boolean[][],
    center: GridPosition,
    motif: ZoneMotif,
    random: SeededRandom
): void => {
    const horizontalRadius = motif === 'narrow-passage' ? 2 : motif === 'reward-pocket' || motif === 'vista-pocket' ? 3 : 5;
    const verticalRadius = motif === 'narrow-passage' ? 1 : motif === 'reward-pocket' || motif === 'vista-pocket' ? 2 : 4;

    for (let y = center.y - verticalRadius; y <= center.y + verticalRadius; y += 1) {
        for (let x = center.x - horizontalRadius; x <= center.x + horizontalRadius; x += 1) {
            markZoneOpen(open, { x, y });
        }
    }

    if (motif === 'open-clearing' || motif === 'fork-hub' || motif === 'enemy-arena' || motif === 'convergence-space') {
        for (let index = 0; index < 8; index += 1) {
            carveOrthogonalCorridorWithMarker(open, center, {
                x: clamp(center.x + random.integer(-6, 6), 1, open[0]?.length === undefined ? center.x : open[0].length - 2),
                y: clamp(center.y + random.integer(-4, 4), 1, open.length - 2)
            }, index % 2 === 0 ? 'horizontal-first' : 'vertical-first', markZoneOpen);
        }
    }
};

const chooseZoneEventPosition = (
    open: readonly (readonly boolean[])[],
    connectors: readonly WildernessZoneConnector[],
    motif: ZoneMotif
): GridPosition => {
    const connectorKeys = new Set(connectors.map((connector) => positionKey(connector.position)));
    const width = open[0]?.length ?? 0;
    const height = open.length;
    const center = getZoneCenter({ width, height });
    const candidates: readonly GridPosition[] = [
        motif === 'reward-pocket' || motif === 'vista-pocket'
            ? { x: center.x, y: height - 3 }
            : { x: center.x, y: center.y - 1 },
        { x: center.x + 1, y: center.y },
        { x: center.x - 1, y: center.y },
        { x: center.x, y: center.y + 1 }
    ];

    return candidates.find((candidate) => !connectorKeys.has(positionKey(candidate))) ?? center;
};

const createZoneConnector = (
    edge: WildernessGraphEdge,
    fromNodeId: string,
    toNodeId: string,
    direction: WildernessZoneDirection,
    dimensions: ZoneDimensions
): WildernessZoneConnector => {
    const fromZoneId = zoneIdForNodeId(fromNodeId);
    const toZoneId = zoneIdForNodeId(toNodeId);
    const position = connectorPositionForDirection(direction, dimensions);

    return {
        id: `${fromZoneId}-to-${toZoneId}-${edge.id}`,
        edgeId: edge.id,
        fromZoneId,
        toZoneId,
        edge: directionToZoneEdge(direction),
        position,
        coordinate: position,
        width: 1,
        destinationZoneId: toZoneId,
        destinationConnectorId: '',
        destinationPosition: entryPositionForDirection(getOppositeDirection(direction), dimensions),
        destinationFacing: direction
    };
};

const addConnectorDraft = (
    connectorsByZone: Map<string, WildernessZoneConnector[]>,
    connector: WildernessZoneConnector,
    dimensions: ZoneDimensions
): WildernessZoneConnector => {
    const existing = connectorsByZone.get(connector.fromZoneId) ?? [];
    const placedConnector = placeConnectorInAvailableSlot(connector, existing, dimensions);

    connectorsByZone.set(connector.fromZoneId, [
        ...existing,
        placedConnector
    ]);

    return placedConnector;
};

const replaceConnectorDraft = (
    connectorsByZone: Map<string, WildernessZoneConnector[]>,
    connector: WildernessZoneConnector
): void => {
    const existing = connectorsByZone.get(connector.fromZoneId) ?? [];

    connectorsByZone.set(connector.fromZoneId, existing.map((existingConnector) => {
        return existingConnector.id === connector.id ? connector : existingConnector;
    }));
};

const completeConnectorPair = (
    connector: WildernessZoneConnector,
    destinationConnector: WildernessZoneConnector,
    destinationFacing: WildernessZoneDirection,
    destinationDimensions: ZoneDimensions
): WildernessZoneConnector => ({
    ...connector,
    destinationConnectorId: destinationConnector.id,
    destinationPosition: inwardPositionForConnectorPosition(destinationConnector.position, destinationDimensions),
    destinationFacing
});

type WildernessZoneDirection = 'up' | 'down' | 'left' | 'right';

const getDominantDirection = (
    from: GridPosition,
    to: GridPosition
): WildernessZoneDirection => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;

    if (Math.abs(dx) >= Math.abs(dy)) {
        return dx >= 0 ? 'right' : 'left';
    }

    return dy >= 0 ? 'down' : 'up';
};

const getOppositeDirection = (direction: WildernessZoneDirection): WildernessZoneDirection => {
    switch (direction) {
        case 'up':
            return 'down';
        case 'down':
            return 'up';
        case 'left':
            return 'right';
        case 'right':
            return 'left';
    }
};

const connectorPositionForDirection = (direction: WildernessZoneDirection, dimensions: ZoneDimensions): GridPosition => {
    const center = getZoneCenter(dimensions);

    switch (direction) {
        case 'up':
            return { x: center.x, y: 1 };
        case 'down':
            return { x: center.x, y: dimensions.height - 2 };
        case 'left':
            return { x: 1, y: center.y };
        case 'right':
            return { x: dimensions.width - 2, y: center.y };
    }
};

const entryPositionForDirection = (direction: WildernessZoneDirection, dimensions: ZoneDimensions): GridPosition => {
    const center = getZoneCenter(dimensions);

    switch (direction) {
        case 'up':
            return { x: center.x, y: 2 };
        case 'down':
            return { x: center.x, y: dimensions.height - 3 };
        case 'left':
            return { x: 2, y: center.y };
        case 'right':
            return { x: dimensions.width - 3, y: center.y };
    }
};

const placeConnectorInAvailableSlot = (
    connector: WildernessZoneConnector,
    existing: readonly WildernessZoneConnector[],
    dimensions: ZoneDimensions
): WildernessZoneConnector => {
    const occupied = new Set(existing.map((existingConnector) => positionKey(existingConnector.position)));
    const direction = getConnectorEdgeDirection(connector.position, dimensions);
    const positions = connectorSlotsForDirection(direction, dimensions);
    const position = positions.find((candidate) => !occupied.has(positionKey(candidate))) ?? connector.position;

    return {
        ...connector,
        edge: directionToZoneEdge(direction),
        position,
        coordinate: position,
        destinationPosition: inwardPositionForConnectorPosition(position, dimensions)
    };
};

const getConnectorEdgeDirection = (position: GridPosition, dimensions: ZoneDimensions): WildernessZoneDirection => {
    if (position.y === 1) {
        return 'up';
    }

    if (position.y === dimensions.height - 2) {
        return 'down';
    }

    if (position.x === 1) {
        return 'left';
    }

    return 'right';
};

const connectorSlotsForDirection = (direction: WildernessZoneDirection, dimensions: ZoneDimensions): readonly GridPosition[] => {
    const offsets = [-3, -1, 1, 3];
    const center = getZoneCenter(dimensions);

    switch (direction) {
        case 'up':
            return offsets.map((offset) => ({ x: clamp(center.x + offset, 1, dimensions.width - 2), y: 1 }));
        case 'down':
            return offsets.map((offset) => ({ x: clamp(center.x + offset, 1, dimensions.width - 2), y: dimensions.height - 2 }));
        case 'left':
            return offsets.map((offset) => ({ x: 1, y: clamp(center.y + offset, 1, dimensions.height - 2) }));
        case 'right':
            return offsets.map((offset) => ({ x: dimensions.width - 2, y: clamp(center.y + offset, 1, dimensions.height - 2) }));
    }
};

const inwardPositionForConnectorPosition = (position: GridPosition, dimensions: ZoneDimensions): GridPosition => {
    if (position.y === 1) {
        return { x: position.x, y: 2 };
    }

    if (position.y === dimensions.height - 2) {
        return { x: position.x, y: dimensions.height - 3 };
    }

    if (position.x === 1) {
        return { x: 2, y: position.y };
    }

    return { x: dimensions.width - 3, y: position.y };
};

const markZoneOpen = (
    open: boolean[][],
    position: GridPosition
): void => {
    const width = open[0]?.length ?? 0;
    const height = open.length;

    if (position.x <= 0 || position.y <= 0 || position.x >= width - 1 || position.y >= height - 1) {
        return;
    }

    const row = open[position.y];

    if (row !== undefined) {
        row[position.x] = true;
    }
};

const getZoneEventId = (
    nodeId: string,
    graph: WildernessGraph
): string | null => {
    if (graph.eventNodeIds.enemy === nodeId) {
        return ENEMY_EVENT_ID;
    }

    if (graph.eventNodeIds.potion === nodeId) {
        return POTION_EVENT_ID;
    }

    if (graph.eventNodeIds.message === nodeId) {
        return MESSAGE_EVENT_ID;
    }

    return null;
};

const getOuterTransitionEventId = (nodeId: string): string | null => {
    if (nodeId === 'entrance') {
        return TOWN_TRANSITION_EVENT_ID;
    }

    if (nodeId === 'exit') {
        return DUNGEON_TRANSITION_EVENT_ID;
    }

    return null;
};

const getZoneDisplayName = (node: WildernessGraphNode): string => {
    switch (node.kind) {
        case 'entrance':
            return 'Wilderness Edge';
        case 'exit':
            return 'Dungeon Approach';
        case 'critical':
            return 'Wilderness Trail';
        case 'dead-end':
            return 'Wilderness Clearing';
        case 'loop':
            return 'Wilderness Loop';
        case 'branch':
            return 'Wilderness Branch';
    }
};

const zoneIdForNodeId = (nodeId: string): string => `zone-${nodeId}`;

const entryPointIdForConnector = (connector: WildernessZoneConnector): string => {
    return `from-${connector.toZoneId}`;
};

const createBlockedGrid = (): boolean[][] => {
    return Array.from({ length: WILDERNESS_HEIGHT }, () => {
        return Array.from({ length: WILDERNESS_WIDTH }, () => false);
    });
};

const carveOrthogonalCorridor = (
    open: boolean[][],
    from: GridPosition,
    to: GridPosition,
    order: 'horizontal-first' | 'vertical-first'
): void => {
    let current = { ...from };
    markOpen(open, current);

    const carveX = (): void => {
        while (current.x !== to.x) {
            current = { x: current.x + Math.sign(to.x - current.x), y: current.y };
            markOpen(open, current);
        }
    };
    const carveY = (): void => {
        while (current.y !== to.y) {
            current = { x: current.x, y: current.y + Math.sign(to.y - current.y) };
            markOpen(open, current);
        }
    };

    if (order === 'horizontal-first') {
        carveX();
        carveY();
        return;
    }

    carveY();
    carveX();
};

const carveClearing = (
    open: boolean[][],
    center: GridPosition,
    radius: number
): void => {
    for (let y = center.y - radius; y <= center.y + radius; y += 1) {
        for (let x = center.x - radius; x <= center.x + radius; x += 1) {
            const position = { x, y };

            if (isInterior(position) && manhattanDistance(center, position) <= radius + 1) {
                markOpen(open, position);
            }
        }
    }
};

const addComfortableClearings = (open: boolean[][]): void => {
    for (const position of [
        townTransitionCoordinate,
        townEntryCoordinate,
        dungeonEntryCoordinate,
        dungeonTransitionCoordinate
    ]) {
        markOpen(open, position);

        for (const neighbor of getCardinalNeighbors(position)) {
            if (isInterior(neighbor)) {
                markOpen(open, neighbor);
            }
        }
    }
};

const buildTileMap = (
    open: readonly (readonly boolean[])[],
    eventRefs: ReadonlyMap<string, string>
): TileMap => ({
    width: WILDERNESS_WIDTH,
    height: WILDERNESS_HEIGHT,
    tiles: open.map((row, y) => row.map((isOpen, x) => {
        return isOpen ? floorTile(eventRefs.get(positionKey({ x, y }))) : wallTile();
    }))
});

const markOpen = (
    open: boolean[][],
    position: GridPosition
): void => {
    if (!isInterior(position)) {
        return;
    }

    const row = open[position.y];

    if (row === undefined) {
        return;
    }

    row[position.x] = true;
};

const validateBordersBlocked = (
    map: TileMap,
    errors: string[]
): void => {
    for (let x = 0; x < map.width; x += 1) {
        if (isWalkable(map, { x, y: 0 }) || isWalkable(map, { x, y: map.height - 1 })) {
            errors.push('Wilderness north and south borders must remain blocked.');
            break;
        }
    }

    for (let y = 0; y < map.height; y += 1) {
        if (isWalkable(map, { x: 0, y }) || isWalkable(map, { x: map.width - 1, y })) {
            errors.push('Wilderness west and east borders must remain blocked.');
            break;
        }
    }
};

const validateNoDisconnectedFloorIslands = (
    map: TileMap,
    entrance: GridPosition,
    errors: string[]
): void => {
    const reachable = findReachableTiles(map, entrance);
    let walkableCount = 0;

    for (let y = 0; y < map.height; y += 1) {
        for (let x = 0; x < map.width; x += 1) {
            if (isWalkable(map, { x, y })) {
                walkableCount += 1;
            }
        }
    }

    if (reachable.size !== walkableCount) {
        errors.push('Wilderness must not contain disconnected floor islands.');
    }
};

const validateMacroLayout = (
    graph: WildernessGraph,
    layout: MacroLayout,
    errors: string[]
): void => {
    const coordinates = new Set<string>();

    for (const node of graph.nodes) {
        const position = layout.positions[node.id];

        if (position === undefined) {
            errors.push(`Macro layout is missing node: ${node.id}`);
            continue;
        }

        const key = positionKey(position);

        if (coordinates.has(key)) {
            errors.push(`Macro layout coordinate is duplicated: ${key}`);
        }

        coordinates.add(key);
    }

    for (const edge of graph.edges) {
        const from = layout.positions[edge.fromNodeId];
        const to = layout.positions[edge.toNodeId];

        if (from === undefined || to === undefined) {
            errors.push(`Macro layout edge references missing coordinates: ${edge.id}`);
            continue;
        }

        if (from.x !== to.x && from.y !== to.y) {
            errors.push(`Macro layout edge is not cardinal: ${edge.id}`);
        }
    }
};

const validateWildernessZones = (
    generated: GeneratedWilderness,
    errors: string[]
): void => {
    const zones = generated.zones;
    const zoneIds = new Set(Object.keys(zones));
    const connectorIds = new Set<string>();
    const roles = Object.values(zones).map((zone) => zone.role);

    if (zoneIds.size !== generated.metadata.graph.nodes.length) {
        errors.push('Wilderness must contain one micro-zone for each macro graph node.');
    }

    if (roles.filter((role) => role === 'entrance').length !== 1) {
        errors.push('Wilderness must contain exactly one entrance zone.');
    }

    if (roles.filter((role) => role === 'exit').length !== 1) {
        errors.push('Wilderness must contain exactly one exit zone.');
    }

    if (!roles.includes('passage')) {
        errors.push('Wilderness must contain at least one passage zone.');
    }

    if (!roles.includes('fork') && !roles.includes('convergence')) {
        errors.push('Wilderness must contain at least one fork or convergence zone.');
    }

    if (!zoneIds.has(generated.metadata.zones.startingZoneId)) {
        errors.push('Wilderness starting zone is missing.');
    }

    if (!zoneIds.has(generated.metadata.zones.exitZoneId)) {
        errors.push('Wilderness exit zone is missing.');
    }

    if (Object.keys(generated.zoneConnectors).length !== generated.metadata.graph.edges.length * 2) {
        errors.push('Wilderness zone connector count must match bidirectional graph edges.');
    }

    for (const node of generated.metadata.graph.nodes) {
        if (!zoneIds.has(zoneIdForNodeId(node.id))) {
            errors.push(`Missing micro-zone for graph node: ${node.id}`);
        }
    }

    for (const zone of Object.values(zones)) {
        if (!isRectangularTileMap(zone.tileMap)) {
            errors.push(`Wilderness zone map must be rectangular: ${zone.id}`);
        }

        validateNoDisconnectedFloorIslands(zone.tileMap, getZoneCenter(zone.metadata), errors);

        for (const connector of zone.connectors) {
            if (connectorIds.has(connector.id)) {
                errors.push(`Duplicate wilderness zone connector ID: ${connector.id}`);
            }

            connectorIds.add(connector.id);

            if (!zoneIds.has(connector.toZoneId)) {
                errors.push(`Wilderness connector references missing zone: ${connector.id}`);
            }

            if (generated.zoneConnectors[connector.id] === undefined) {
                errors.push(`Wilderness connector is missing from lookup: ${connector.id}`);
            }

            if (connector.destinationZoneId !== connector.toZoneId) {
                errors.push(`Wilderness connector destination zone is inconsistent: ${connector.id}`);
            }

            if (connector.destinationConnectorId === connector.id) {
                errors.push(`Wilderness connector cannot target itself: ${connector.id}`);
            }

            const destinationZone = zones[connector.destinationZoneId];
            const destinationConnector = destinationZone?.connectors.find((candidate) => candidate.id === connector.destinationConnectorId);

            if (destinationZone === undefined || destinationConnector === undefined) {
                errors.push(`Wilderness connector reciprocal reference is unresolved: ${connector.id}`);
            } else {
                if (destinationConnector.destinationConnectorId !== connector.id) {
                    errors.push(`Wilderness connector reciprocal reference does not point back: ${connector.id}`);
                }

                if (destinationConnector.destinationZoneId !== connector.fromZoneId) {
                    errors.push(`Wilderness connector reciprocal destination zone is invalid: ${connector.id}`);
                }

                if (getOppositeZoneEdge(connector.edge) !== destinationConnector.edge) {
                    errors.push(`Wilderness connector reciprocal edges are not opposite: ${connector.id}`);
                }
            }

            const connectorTile = getTile(zone.tileMap, connector.position);

            if (connectorTile?.walkable !== true) {
                errors.push(`Wilderness connector tile is not walkable: ${connector.id}`);
            }

            if (connectorTile?.eventId !== undefined) {
                errors.push(`Wilderness connector tile must not be an event: ${connector.id}`);
            }

            if (!isWalkable(destinationZone?.tileMap ?? zone.tileMap, connector.destinationPosition)) {
                errors.push(`Wilderness connector destination is not walkable: ${connector.id}`);
            }

            for (const placement of zone.eventPlacements) {
                if (samePosition(placement.position, connector.position)) {
                    errors.push(`Wilderness event overlaps connector: ${placement.eventId}`);
                }
            }
        }

        if (zone.metadata.role !== zone.role || zone.metadata.motif !== zone.motif) {
            errors.push(`Wilderness zone metadata does not match role or motif: ${zone.id}`);
        }
    }

    validateRequiredZoneEvent(generated, ENEMY_EVENT_ID, generated.metadata.graph.eventNodeIds.enemy, errors);
    validateRequiredZoneEvent(generated, POTION_EVENT_ID, generated.metadata.graph.eventNodeIds.potion, errors);
    validateRequiredZoneEvent(generated, MESSAGE_EVENT_ID, generated.metadata.graph.eventNodeIds.message, errors);
    validateRequiredZoneEvent(generated, TOWN_TRANSITION_EVENT_ID, generated.metadata.graph.entranceNodeId, errors);
    validateRequiredZoneEvent(generated, DUNGEON_TRANSITION_EVENT_ID, generated.metadata.graph.exitNodeId, errors);
};

const validateHierarchicalReachability = (
    generated: GeneratedWilderness,
    errors: string[]
): void => {
    const visited = new Set<ZoneId>();
    const queue: ZoneId[] = [generated.startZoneId];

    while (queue.length > 0) {
        const zoneId = queue.shift();

        if (zoneId === undefined || visited.has(zoneId)) {
            continue;
        }

        visited.add(zoneId);
        const zone = generated.zones[zoneId];

        if (zone === undefined) {
            continue;
        }

        for (const connector of zone.connectors) {
            if (!visited.has(connector.destinationZoneId)) {
                queue.push(connector.destinationZoneId);
            }
        }
    }

    if (!visited.has(generated.exitZoneId)) {
        errors.push('Hierarchical Wilderness exit zone is not reachable.');
    }

    if (visited.size !== Object.keys(generated.zones).length) {
        errors.push('Hierarchical Wilderness contains orphan zones.');
    }

    for (const eventNodeId of Object.values(generated.graph.eventNodeIds)) {
        if (!visited.has(zoneIdForNodeId(eventNodeId))) {
            errors.push(`Hierarchical Wilderness required event zone is unreachable: ${eventNodeId}`);
        }
    }
};

const validateWildernessAssembly = (
    generated: GeneratedWilderness,
    errors: string[]
): void => {
    const rectangles = generated.metadata.assembly.zoneRectangles;

    for (let first = 0; first < rectangles.length; first += 1) {
        for (let second = first + 1; second < rectangles.length; second += 1) {
            const firstRectangle = rectangles[first];
            const secondRectangle = rectangles[second];

            if (firstRectangle !== undefined && secondRectangle !== undefined && rectanglesOverlap(firstRectangle, secondRectangle)) {
                errors.push(`Wilderness zone rectangles overlap: ${firstRectangle.zoneId}, ${secondRectangle.zoneId}`);
            }
        }
    }

    if (generated.metadata.assembly.corridors.length !== generated.graph.edges.length) {
        errors.push('Every Wilderness graph edge must have an assembled corridor.');
    }

    for (const corridor of generated.metadata.assembly.corridors) {
        if (corridor.tiles.length === 0) {
            errors.push(`Wilderness corridor is empty: ${corridor.edgeId}`);
            continue;
        }

        const firstTile = corridor.tiles[0];
        const lastTile = corridor.tiles[corridor.tiles.length - 1];

        if (firstTile === undefined || lastTile === undefined) {
            errors.push(`Wilderness corridor has invalid endpoints: ${corridor.edgeId}`);
            continue;
        }

        if (!isWalkable(generated.region.tileMap, firstTile) || !isWalkable(generated.region.tileMap, lastTile)) {
            errors.push(`Wilderness corridor endpoints must be walkable: ${corridor.edgeId}`);
        }

        if (findContainingWildernessZone(generated, firstTile)?.id !== corridor.fromZoneId) {
            errors.push(`Wilderness corridor does not start in its source zone: ${corridor.edgeId}`);
        }

        if (findContainingWildernessZone(generated, lastTile)?.id !== corridor.toZoneId) {
            errors.push(`Wilderness corridor does not end in its destination zone: ${corridor.edgeId}`);
        }
    }

    validateGlobalEventTranslation(generated, ENEMY_EVENT_ID, generated.metadata.eventCoordinates.enemy, errors);
    validateGlobalEventTranslation(generated, POTION_EVENT_ID, generated.metadata.eventCoordinates.potion, errors);
    validateGlobalEventTranslation(generated, MESSAGE_EVENT_ID, generated.metadata.eventCoordinates.message, errors);
    validateGlobalEventTranslation(generated, TOWN_TRANSITION_EVENT_ID, generated.metadata.assembly.townTransitionCoordinate, errors);
    validateGlobalEventTranslation(generated, DUNGEON_TRANSITION_EVENT_ID, generated.metadata.assembly.dungeonTransitionCoordinate, errors);

    const connectorIds = new Set(Object.values(generated.zoneConnectors).map((connector) => connector.id));

    for (const row of generated.region.tileMap.tiles) {
        for (const tile of row) {
            if (tile.eventId !== undefined && connectorIds.has(tile.eventId)) {
                errors.push(`Wilderness assembled map must not contain internal connector event: ${tile.eventId}`);
            }
        }
    }
};

const validateGlobalEventTranslation = (
    generated: GeneratedWilderness,
    eventId: string,
    globalPosition: GridPosition,
    errors: string[]
): void => {
    const zone = findContainingWildernessZone(generated, globalPosition);

    if (zone === null) {
        errors.push(`Wilderness global event is outside all zones: ${eventId}`);
        return;
    }

    const localPosition = {
        x: globalPosition.x - zone.metadata.worldX,
        y: globalPosition.y - zone.metadata.worldY
    };
    const localEvent = getTile(zone.tileMap, localPosition)?.eventId;
    const globalEvent = getTile(generated.region.tileMap, globalPosition)?.eventId;

    if (localEvent !== eventId || globalEvent !== eventId) {
        errors.push(`Wilderness global event translation is invalid: ${eventId}`);
    }
};

const rectanglesOverlap = (
    first: ZoneWorldRectangle,
    second: ZoneWorldRectangle
): boolean => {
    return first.x < second.x + second.width
        && first.x + first.width > second.x
        && first.y < second.y + second.height
        && first.y + first.height > second.y;
};

const validateRequiredZoneEvent = (
    generated: GeneratedWilderness,
    eventId: string,
    nodeId: string,
    errors: string[]
): void => {
    const zone = generated.zones[zoneIdForNodeId(nodeId)];

    if (zone === undefined) {
        errors.push(`Required wilderness zone event has no zone: ${eventId}`);
        return;
    }

    const positions = getEventPositions(zone.tileMap, eventId);

    if (positions.length !== 1) {
        errors.push(`Required wilderness zone event must appear exactly once: ${eventId}`);
        return;
    }

    const position = positions[0];

    if (position !== undefined && !isTileReachable(zone.tileMap, getZoneCenter(zone.metadata), position)) {
        errors.push(`Required wilderness zone event is unreachable: ${eventId}`);
    }
};

const getEventPositions = (
    map: TileMap,
    eventId: string
): readonly GridPosition[] => {
    const positions: GridPosition[] = [];

    for (let y = 0; y < map.height; y += 1) {
        for (let x = 0; x < map.width; x += 1) {
            if (getTile(map, { x, y })?.eventId === eventId) {
                positions.push({ x, y });
            }
        }
    }

    return positions;
};

const areBranchMetricsConsistent = (
    graph: WildernessGraph,
    topology: WildernessTopologyMetrics
): boolean => {
    const branchLengths = graph.edges.filter((edge) => edge.kind === 'branch').map((edge) => edge.length);
    const expectedAverage = branchLengths.reduce((total, length) => total + length, 0) / branchLengths.length;

    return topology.branchCount === graph.branchNodeIds.length
        && topology.deadEndCount === graph.deadEndNodeIds.length
        && topology.longestBranch === Math.max(...branchLengths)
        && Math.abs(topology.averageBranchLength - expectedAverage) < 0.0001;
};

const isCriticalNode = (
    graph: WildernessGraph,
    nodeId: string
): boolean => graph.criticalNodeIds.includes(nodeId);

const isNearCriticalNodeOrTransition = (
    graph: WildernessGraph,
    position: GridPosition
): boolean => {
    if (samePosition(position, townTransitionCoordinate) || samePosition(position, dungeonTransitionCoordinate)) {
        return true;
    }

    return graph.criticalNodeIds.some((nodeId) => {
        const node = getGraphNode(graph, nodeId);
        return node !== null && manhattanDistance(node.position, position) <= 1;
    });
};

const getRequiredGraphNode = (
    graph: WildernessGraph,
    nodeId: string
): WildernessGraphNode => {
    const node = getGraphNode(graph, nodeId);

    if (node === null) {
        throw new Error(`Unknown wilderness graph node: ${nodeId}`);
    }

    return node;
};

const getGraphNode = (
    graph: WildernessGraph,
    nodeId: string
): WildernessGraphNode | null => graph.nodes.find((node) => node.id === nodeId) ?? null;

const getCardinalNeighbors = (position: GridPosition): readonly GridPosition[] => [
    { x: position.x + 1, y: position.y },
    { x: position.x - 1, y: position.y },
    { x: position.x, y: position.y + 1 },
    { x: position.x, y: position.y - 1 }
];

const isWalkable = (map: TileMap, position: GridPosition): boolean => {
    return getTile(map, position)?.walkable ?? false;
};

const countEventOccurrences = (
    map: TileMap,
    eventId: string
): number => {
    return map.tiles.reduce((total, row) => {
        return total + row.filter((tile) => tile.eventId === eventId).length;
    }, 0);
};

const isInterior = (position: GridPosition): boolean => {
    return position.x > 0
        && position.y > 0
        && position.x < WILDERNESS_WIDTH - 1
        && position.y < WILDERNESS_HEIGHT - 1;
};

const isMapInterior = (
    map: TileMap,
    position: GridPosition
): boolean => {
    return position.x > 0
        && position.y > 0
        && position.x < map.width - 1
        && position.y < map.height - 1;
};

const samePosition = (first: GridPosition, second: GridPosition): boolean => {
    return first.x === second.x && first.y === second.y;
};

const manhattanDistance = (first: GridPosition, second: GridPosition): number => {
    return Math.abs(first.x - second.x) + Math.abs(first.y - second.y);
};

const positionKey = (position: GridPosition): string => `${position.x},${position.y}`;

const parsePositionKey = (key: string): GridPosition => {
    const [x, y] = key.split(',').map(Number);
    return {
        x: x ?? 0,
        y: y ?? 0
    };
};

const clamp = (value: number, min: number, max: number): number => {
    return Math.max(min, Math.min(max, value));
};

export const wildernessRequiredEventIds = [
    ENEMY_EVENT_ID,
    POTION_EVENT_ID,
    MESSAGE_EVENT_ID
] as const satisfies readonly EventDefinition['id'][];
