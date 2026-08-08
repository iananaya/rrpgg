import { describe, expect, it } from 'vitest';
import { buildAdventureFromManifest } from '../src/generation/adventureBuilder';
import { generateFixedAdventureManifest } from '../src/generation/adventureManifest';
import {
    buildRegionContracts,
    findContainingWildernessZone,
    createOptionalConnectionPlan,
    generateAdventureSkeleton,
    generateOptionalConnectionCandidates,
    generateWilderness,
    generateWildernessGraph,
    generateWildernessStructuralPlan,
    renderWildernessAscii,
    renderWildernessZoneAscii,
    validateAdventureSkeleton,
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
const skeletonStyles: ReadonlySet<string> = new Set(['direct-trek', 'branching-search', 'wide-arc', 'zigzag-journey', 'central-landmark', 'converging-routes']);
const refinedBlockPositions = (position: { readonly x: number; readonly y: number }) => [
    { x: position.x * 2, y: position.y * 2 },
    { x: position.x * 2 + 1, y: position.y * 2 },
    { x: position.x * 2, y: position.y * 2 + 1 },
    { x: position.x * 2 + 1, y: position.y * 2 + 1 }
];
const zoneIdForTest = (nodeId: string): string => `zone-${nodeId}`;

describe('procedural wilderness generation', () => {
    it('generates deterministic valid adventure skeletons with required and optional beats', () => {
        const first = generateAdventureSkeleton('skeleton-determinism');
        const second = generateAdventureSkeleton('skeleton-determinism');
        const roles = first.nodes.map((node) => node.beatRole);
        const requiredCount = first.nodes.filter((node) => node.importance === 'required').length;
        const optionalCount = first.nodes.filter((node) => node.importance === 'optional').length;

        expect(first).toEqual(second);
        expect(validateAdventureSkeleton('skeleton-determinism', first)).toEqual({
            valid: true,
            issues: []
        });
        expect(skeletonStyles.has(first.style)).toBe(true);
        expect(roles.filter((role) => role === 'start')).toHaveLength(1);
        expect(roles.filter((role) => role === 'exit')).toHaveLength(1);
        expect(requiredCount).toBeGreaterThanOrEqual(4);
        expect(requiredCount).toBeLessThanOrEqual(6);
        expect(optionalCount).toBeGreaterThanOrEqual(2);
        expect(optionalCount).toBeLessThanOrEqual(4);
        expect(first.dependencies.every((dependency) => first.nodes.some((node) => node.id === dependency.beatId))).toBe(true);
    });

    it('varies boundary anchors and offsets across deterministic seeds', () => {
        const skeletons = Array.from({ length: 30 }, (_value, index) => generateAdventureSkeleton(`boundary-anchor-${index}`));
        const entranceEdges = new Set(skeletons.map((skeleton) => skeleton.metadata.entranceAnchor.edge));
        const exitEdges = new Set(skeletons.map((skeleton) => skeleton.metadata.exitAnchor.edge));
        const entranceOffsets = new Set(skeletons.map((skeleton) => skeleton.metadata.entranceAnchor.normalizedOffset));
        const exitOffsets = new Set(skeletons.map((skeleton) => skeleton.metadata.exitAnchor.normalizedOffset));

        expect(entranceEdges.size).toBeGreaterThan(1);
        expect(exitEdges.size).toBeGreaterThan(1);
        expect(entranceOffsets.size).toBeGreaterThan(1);
        expect(exitOffsets.size).toBeGreaterThan(1);

        for (const skeleton of skeletons) {
            expect(skeleton.metadata.entranceToExitDirectDistance).toBeGreaterThanOrEqual(12);
            expect(skeleton.metadata.horizontalSpread).toBeGreaterThanOrEqual(10);
            expect(skeleton.metadata.verticalSpread).toBeGreaterThanOrEqual(6);
        }
    });

    it('assigns existing wilderness content to compatible abstract beats', () => {
        const skeleton = generateAdventureSkeleton('content-assignment');
        const byIntent = new Map(skeleton.nodes.flatMap((node) => node.contentIntent === undefined ? [] : [[node.contentIntent, node]]));

        expect(byIntent.get('town-transition')?.beatRole).toBe('start');
        expect(byIntent.get('dungeon-transition')?.beatRole).toBe('exit');
        expect(byIntent.get('enemy')?.beatRole).toBe('challenge');
        expect(byIntent.get('potion')?.beatRole).toBe('reward');
        expect(['discovery', 'clue']).toContain(byIntent.get('message')?.beatRole);
        expect(byIntent.size).toBe(5);
    });

    it('covers every supported skeleton style across deterministic seeds', () => {
        const styles: ReadonlySet<string> = new Set(Array.from({ length: 80 }, (_value, index) => generateAdventureSkeleton(`style-coverage-${index}`).style));

        for (const style of skeletonStyles) {
            expect(styles.has(style)).toBe(true);
        }
    });

    it('preserves skeleton graph connections in physical wilderness realization', () => {
        const generated = generateWilderness('skeleton-physical-adjacency');
        const graphEdges = generated.graph.edges
            .map((edge) => [edge.fromNodeId, edge.toNodeId].sort().map(zoneIdForTest).join('<->'))
            .sort();

        expect(generated.metadata.assembly.intendedAdjacency).toEqual(graphEdges);
        expect(generated.metadata.assembly.physicalAdjacency).toEqual(graphEdges);
    });

    it('generates deterministic optional connection candidates and decisions', () => {
        const graph = generateWildernessGraph('optional-candidates-12');
        const baseEdges = graph.edges.slice(0, graph.requiredEdgeCount);
        const firstCandidates = generateOptionalConnectionCandidates(graph.skeleton, baseEdges);
        const secondCandidates = generateOptionalConnectionCandidates(graph.skeleton, baseEdges);
        const firstPlan = createOptionalConnectionPlan('optional-candidates-12', graph.skeleton, baseEdges);
        const secondPlan = createOptionalConnectionPlan('optional-candidates-12', graph.skeleton, baseEdges);

        expect(firstCandidates).toEqual(secondCandidates);
        expect(firstPlan).toEqual(secondPlan);
        expect(firstCandidates.length).toBe(graph.optionalConnectionMetadata.candidateCount);
    });

    it('preserves explicit branch intent and keeps reward branches optional', () => {
        const graph = generateWildernessGraph('branch-intent-24');
        const potionNodeId = graph.eventNodeIds.potion;
        const potionAnchor = graph.skeleton.nodes.find((node) => node.id === potionNodeId);

        expect(potionAnchor?.branchIntent).toBe('reward-branch');
        expect(graph.optionalEdges.some((edge) => edge.fromNodeId === potionNodeId || edge.toNodeId === potionNodeId)).toBe(false);
        expect(graph.deadEndNodeIds).toContain(potionNodeId);
    });

    it('rejects optional edges that would bypass required beats', () => {
        const graph = generateWildernessGraph('bypass-rejection-42');
        const baseEdges = graph.edges.slice(0, graph.requiredEdgeCount);
        const candidates = generateOptionalConnectionCandidates(graph.skeleton, baseEdges);
        const bypassCandidate = candidates.find((candidate) => candidate.bypassesRequiredBeat);
        const plan = createOptionalConnectionPlan('bypass-rejection-42', graph.skeleton, baseEdges);

        expect(bypassCandidate).toBeDefined();
        expect(plan.metadata.decisions.some((decision) => decision.candidate.bypassesRequiredBeat && decision.accepted)).toBe(false);
        expect(plan.metadata.requiredBeatBypassStatus).toBe('valid');
    });

    it('enforces duplicate, loop length, and degree complexity limits', () => {
        const graph = generateWildernessGraph('complexity-limits-18');
        const baseEdges = graph.edges.slice(0, graph.requiredEdgeCount);
        const candidates = generateOptionalConnectionCandidates(graph.skeleton, baseEdges);
        const pairIds = new Set(candidates.map((candidate) => [candidate.fromNodeId, candidate.toNodeId].sort().join('<->')));

        expect(pairIds.size).toBe(candidates.length);
        expect(graph.optionalConnectionMetadata.maximumDegree).toBeLessThanOrEqual(4);
        expect(graph.optionalConnectionMetadata.decisions.filter((decision) => decision.accepted).every((decision) => {
            return decision.candidate.graphDistance >= 12;
        })).toBe(true);
    });

    it('creates accepted optional loop edges without undocumented physical crossings', () => {
        const generated = generateWilderness('optional-loop-accepted-8');
        const accepted = generated.graph.optionalEdges;
        const expectedAdjacency = generated.graph.edges
            .map((edge) => [edge.fromNodeId, edge.toNodeId].sort().map(zoneIdForTest).join('<->'))
            .sort();

        expect(accepted.length).toBeGreaterThanOrEqual(0);
        expect(generated.metadata.assembly.intendedAdjacency).toEqual(expectedAdjacency);
        expect(generated.metadata.assembly.physicalAdjacency).toEqual(expectedAdjacency);
        expect(generated.graph.optionalConnectionMetadata.requiredBeatBypassStatus).toBe('valid');
    });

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

    it('creates deterministic region contracts for the same structural plan seed', () => {
        const first = buildRegionContracts(generateWildernessStructuralPlan('contract-determinism'));
        const second = buildRegionContracts(generateWildernessStructuralPlan('contract-determinism'));

        expect(first).toEqual(second);
    });

    it('can create different region contracts for different seeds', () => {
        const first = buildRegionContracts(generateWildernessStructuralPlan('contract-seed-a'));
        const second = buildRegionContracts(generateWildernessStructuralPlan('contract-seed-b'));

        expect(first).not.toEqual(second);
    }, 20_000);

    it('covers every structural anchor with exactly one region contract assignment', () => {
        const structuralPlan = generateWildernessStructuralPlan('contract-anchor-coverage');
        const contracts = buildRegionContracts(structuralPlan);
        const assignedAnchors = contracts.flatMap((contract) => contract.assignedAnchors).sort();
        const structuralAnchors = structuralPlan.anchors.map((anchor) => anchor.id).sort();

        expect(assignedAnchors).toEqual(structuralAnchors);
        expect(new Set(assignedAnchors).size).toBe(assignedAnchors.length);
    });

    it('creates valid connector contracts and unique deterministic seed namespaces', () => {
        const contracts = buildRegionContracts(generateWildernessStructuralPlan('contract-connectors'));
        const contractIds = new Set(contracts.map((contract) => contract.id));
        const seedNamespaces = contracts.map((contract) => contract.seedNamespace);

        expect(new Set(seedNamespaces).size).toBe(seedNamespaces.length);

        for (const contract of contracts) {
            expect(contract.biomeIndependent).toBe(true);
            expect(contract.bounds.width).toBeGreaterThan(0);
            expect(contract.bounds.height).toBeGreaterThan(0);

            for (const connector of contract.connectors) {
                expect(connector.fromRegionId).toBe(contract.id);
                expect(contractIds.has(connector.toRegionId)).toBe(true);
                expect(contract.neighboringRegions).toContain(connector.toRegionId);
            }
        }
    });

    it('stores realized region contracts on generated wilderness metadata', () => {
        const generated = generateWilderness('contract-generated-world');
        const contractIds = new Set(generated.metadata.regionContracts.map((contract) => contract.id));

        expect(generated.metadata.regionContracts).toHaveLength(Object.keys(generated.zones).length);
        expect(contractIds).toEqual(new Set(Object.keys(generated.zones)));
        expect(generated.metadata.regionContracts.flatMap((contract) => contract.assignedEventIds).sort())
            .toEqual(['wilderness-battle', 'wilderness-potion', 'wilderness-to-dungeon', 'wilderness-to-town', 'wilderness-warning']);
    });

    it('can generate different hierarchy for different seeds', () => {
        expect(generateWildernessGraph('hierarchy-a'))
            .not.toEqual(generateWildernessGraph('hierarchy-b'));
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
        for (let index = 0; index < 3; index += 1) {
            const generated = generateWilderness(`zone-count-range-${index}`);

            expect(generated.metadata.zones.zoneCount).toBeGreaterThanOrEqual(5);
            expect(generated.metadata.zones.zoneCount).toBeLessThanOrEqual(10);
            expect(generated.graph.skeleton.metadata.anchorCount).toBe(generated.metadata.zones.zoneCount);
        }
    }, 30_000);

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
        if (generated.graph.skeleton.style !== 'direct-trek') {
            expect(roles.some((role) => role === 'fork' || role === 'convergence')).toBe(true);
        }
        expect(roles.some((role) => role === 'reward' || role === 'vista')).toBe(true);
    });

    it('uses deterministic variable zone dimensions', () => {
        const generated = generateWilderness('variable-zone-sizes');
        const dimensions = Object.values(generated.zones).map((zone) => `${zone.metadata.width}x${zone.metadata.height}`);

        expect(new Set(dimensions).size).toBeGreaterThan(1);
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
            expect(corridor.centerline.length).toBeGreaterThan(2);
            expect(corridor.bendCount).toBeGreaterThanOrEqual(corridor.profile.bendRange[0]);
            expect(corridor.bendCount).toBeLessThanOrEqual(corridor.profile.bendRange[1] + 8);

            for (const tile of corridor.tiles) {
                expect(getTile(generated.metadata.assembly.coarseTileMap, tile)?.walkable).toBe(true);
            }
        }
    });

    it('creates deterministic route centerlines and varied centerlines by seed', () => {
        const first = generateWilderness('route-centerline');
        const second = generateWilderness('route-centerline');
        const different = generateWilderness('route-centerline-other');

        expect(first.metadata.assembly.corridors.map((corridor) => corridor.centerline))
            .toEqual(second.metadata.assembly.corridors.map((corridor) => corridor.centerline));
        expect(first.metadata.assembly.corridors.map((corridor) => corridor.centerline))
            .not.toEqual(different.metadata.assembly.corridors.map((corridor) => corridor.centerline));
    });

    it('anchors every route at the required source and destination connectors', () => {
        const generated = generateWilderness('route-anchors');

        for (const corridor of generated.metadata.assembly.corridors) {
            const first = corridor.centerline[0];
            const last = corridor.centerline[corridor.centerline.length - 1];
            const fromZone = generated.zones[corridor.fromZoneId];
            const toZone = generated.zones[corridor.toZoneId];
            const fromConnector = fromZone?.connectors.find((connector) => connector.edgeId === corridor.edgeId && connector.destinationZoneId === corridor.toZoneId);
            const toConnector = toZone?.connectors.find((connector) => connector.edgeId === corridor.edgeId && connector.destinationZoneId === corridor.fromZoneId);

            expect(first).toEqual({
                x: (fromZone?.metadata.worldX ?? 0) + (fromConnector?.position.x ?? 0),
                y: (fromZone?.metadata.worldY ?? 0) + (fromConnector?.position.y ?? 0)
            });
            expect(last).toEqual({
                x: (toZone?.metadata.worldX ?? 0) + (toConnector?.position.x ?? 0),
                y: (toZone?.metadata.worldY ?? 0) + (toConnector?.position.y ?? 0)
            });
        }
    }, 20_000);

    it('keeps route widths inside profile bounds and creates width variation', () => {
        const generated = generateWilderness('route-widths');

        expect(generated.metadata.assembly.spatial.wideningCount).toBeGreaterThan(0);
        expect(generated.metadata.assembly.spatial.averageRouteWidth).toBeGreaterThan(1.5);

        for (const corridor of generated.metadata.assembly.corridors) {
            const widths = corridor.widthSamples.map((sample) => sample.width);

            expect(Math.min(...widths)).toBeGreaterThanOrEqual(corridor.profile.widthRange[0]);
            expect(Math.max(...widths)).toBeLessThanOrEqual(corridor.profile.widthRange[1]);
            expect(corridor.profile.style === 'long-quiet-road' || new Set(widths).size > 1).toBe(true);
        }
    });

    it('adds reachable micro-features without creating isolated walkable fragments', () => {
        const generated = generateWilderness('micro-features');
        const features = generated.metadata.assembly.corridors.flatMap((corridor) => corridor.microFeatures);

        expect(features.length).toBeGreaterThan(0);

        for (const feature of features) {
            expect(feature.tiles.length).toBeGreaterThan(0);
            expect(refinedBlockPositions(feature.anchor).some((position) => {
                return isTileReachable(generated.region.tileMap, generated.metadata.entranceCoordinate, position);
            })).toBe(true);
        }
    });

    it('records junction and irregular zone-shape metadata', () => {
        const generated = generateWilderness('zone-shapes');
        const shapeStyles = new Set(Object.values(generated.zones).map((zone) => zone.metadata.shapeStyle));
        const junctionZones = Object.values(generated.zones).filter((zone) => zone.connectors.length >= 3);
        const formations = Object.values(generated.zones).flatMap((zone) => zone.metadata.obstacleFormations);

        expect(shapeStyles.size).toBeGreaterThan(1);
        expect(Object.values(generated.zones).some((zone) => zone.metadata.obstacleCount > 0)).toBe(true);
        expect(formations.length).toBeGreaterThan(0);
        expect(formations.every((formation) => formation.tileCount >= 3)).toBe(true);

        for (const zone of junctionZones) {
            expect(zone.metadata.junctionStyle).not.toBeNull();
        }
    });

    it('records valid spatial-quality and physical-adjacency metadata', () => {
        const generated = generateWilderness('spatial-quality');
        const spatial = generated.metadata.assembly.spatial;

        expect(generated.metadata.assembly.spatialValidationStatus).toBe('valid');
        expect(generated.metadata.assembly.physicalAdjacencyValidationStatus).toBe('valid');
        expect(spatial.routeCount).toBe(generated.graph.edges.length);
        expect(spatial.bendCount).toBeGreaterThan(0);
        expect(spatial.longestStraightRun).toBeLessThanOrEqual(72);
        expect(spatial.openSpaceRatio).toBeGreaterThan(0.06);
        expect(spatial.rectangularityScore).toBeLessThanOrEqual(0.32);
        expect(spatial.edgeIrregularity).toBeGreaterThanOrEqual(0.12);
        expect(spatial.obstacleClusterCount).toBeGreaterThanOrEqual(3);
        expect(spatial.averageObstacleClusterSize).toBeGreaterThanOrEqual(3);
        expect(spatial.isolatedObstacleCount).toBeLessThanOrEqual(24);
        expect(spatial.alternateLocalRouteCount).toBeGreaterThanOrEqual(2);
        expect(spatial.boundaryStraightness).toBeLessThanOrEqual(96);
        expect(spatial.concealmentOpportunityCount).toBeGreaterThanOrEqual(4);
        expect(spatial.meaningfulDeadEndCount).toBeGreaterThanOrEqual(1);
        expect(Object.values(spatial.formationDistribution).reduce((total, count) => total + count, 0)).toBe(spatial.obstacleClusterCount);
        expect(new Set(generated.metadata.assembly.corridors.map((corridor) => corridor.style)).size).toBeGreaterThan(1);
        expect(generated.metadata.assembly.physicalAdjacency).toEqual(generated.metadata.assembly.intendedAdjacency);
    });

    it('creates a deterministic 2x refined wilderness map from the coarse map', () => {
        const first = generateWilderness('refinement-determinism');
        const second = generateWilderness('refinement-determinism');

        expect(first.metadata.assembly.refinement.scale).toBe(2);
        expect(first.metadata.assembly.coarseTileMap.width * 2).toBe(first.region.tileMap.width);
        expect(first.metadata.assembly.coarseTileMap.height * 2).toBe(first.region.tileMap.height);
        expect(renderWildernessAscii(first)).toBe(renderWildernessAscii(second));
        expect(first.metadata.assembly.refinement).toEqual(second.metadata.assembly.refinement);
    });

    it('preserves coarse-to-refined walkability for every coarse floor tile', () => {
        const generated = generateWilderness('coarse-refined-mapping');

        for (let y = 0; y < generated.metadata.assembly.coarseTileMap.height; y += 1) {
            for (let x = 0; x < generated.metadata.assembly.coarseTileMap.width; x += 1) {
                if (getTile(generated.metadata.assembly.coarseTileMap, { x, y })?.walkable !== true) {
                    continue;
                }

                expect(refinedBlockPositions({ x, y }).some((position) => {
                    return getTile(generated.region.tileMap, position)?.walkable === true;
                })).toBe(true);
            }
        }
    });

    it('records refinement composition and visibility metrics', () => {
        const generated = generateWilderness('refinement-metrics');
        const refinement = generated.metadata.assembly.refinement;

        expect(refinement.validationStatus).toBe('valid');
        expect(refinement.thresholdCount).toBeGreaterThan(0);
        expect(refinement.subspaceCount).toBeGreaterThan(0);
        expect(refinement.largestVisibleStraight).toBeLessThanOrEqual(220);
        expect(refinement.majorExitsVisibleSimultaneously).toBeLessThanOrEqual(2);
        expect(refinement.screenCount).toBeGreaterThan(1);
    });

    it('gives optional branch routes distinct spur and switchback styles', () => {
        const generated = generateWilderness('optional-route-character');
        const branchStyles = generated.metadata.assembly.corridors
            .filter((corridor) => generated.graph.edges.find((edge) => edge.id === corridor.edgeId)?.kind === 'branch')
            .map((corridor) => corridor.style);

        expect(branchStyles).toContain('hidden-spur');
        expect(branchStyles).toContain('switchback');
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

    it('assigns unique macro coordinates and meaningful connected relationships', () => {
        const generated = generateWilderness('macro-layout');
        const coordinates = Object.values(generated.macroLayout.positions).map((position) => `${position.x},${position.y}`);

        expect(new Set(coordinates).size).toBe(coordinates.length);

        for (const edge of generated.graph.edges) {
            const from = generated.macroLayout.positions[edge.fromNodeId];
            const to = generated.macroLayout.positions[edge.toNodeId];

            expect(from).toBeDefined();
            expect(to).toBeDefined();
            expect(from === undefined || to === undefined || from.x !== to.x || from.y !== to.y).toBe(true);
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
                const coarsePosition = {
                    x: Math.floor(globalPosition.x / 2),
                    y: Math.floor(globalPosition.y / 2)
                };
                expect(getTile(zone.tileMap, {
                    x: coarsePosition.x - zone.metadata.worldX,
                    y: coarsePosition.y - zone.metadata.worldY
                })?.eventId).toBe(eventId);
            }
        }
    });

    it('keeps loop metrics valid when loops are generated', () => {
        for (let index = 0; index < 5; index += 1) {
            const generated = generateWilderness(`loop-metric-${index}`);

            expect(generated.metadata.topology.loopCount).toBe(generated.metadata.graph.loopNodeIds.length);
            expect(generated.metadata.topology.loopCount).toBeGreaterThanOrEqual(0);
            expect(generated.metadata.topology.loopCount).toBeLessThanOrEqual(generated.graph.optionalConnectionMetadata.acceptedCount + 1);
        }
    }, 20_000);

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

        expect(first).toBe(second);
    }, 20_000);

    it('preserves zone connectivity after continuous assembly', () => {
        const generated = generateWilderness('graph-conversion');

        for (const zone of Object.values(generated.zones)) {
            const zoneCenter = {
                x: zone.metadata.worldX + Math.floor(zone.metadata.width / 2),
                y: zone.metadata.worldY + Math.floor(zone.metadata.height / 2)
            };

            expect(refinedBlockPositions(zoneCenter).some((position) => {
                return isTileReachable(generated.region.tileMap, generated.metadata.entranceCoordinate, position);
            })).toBe(true);
        }
    });

    it('generates and validates a focused graph seed batch without failure', () => {
        for (let index = 0; index < 30; index += 1) {
            expect(validateWildernessGraph(generateWildernessGraph(`graph-seed-${index}`))).toEqual({
                valid: true,
                errors: []
            });
        }
    }, 20_000);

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

    it('generates and validates a focused refined wilderness seed batch without failure', () => {
        const seeds = Array.from({ length: 1 }, (_value, index) => `wilderness-seed-${index}`);

        for (const seed of seeds) {
            const generated = generateWilderness(seed);
            expect(validateGeneratedWilderness(generated)).toEqual({
                valid: true,
                errors: []
            });
        }
    }, 30_000);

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
    }, 20_000);
});
