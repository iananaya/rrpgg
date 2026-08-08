import { EventDefinition } from '../systems/events';
import { GridPosition } from '../world/grid';
import { findReachableTiles, isTileReachable } from '../world/pathfinding';
import { RegionDefinition } from '../world/region';
import { floorTile, getTile, isInsideMap, isRectangularTileMap, Tile, TileMap, wallTile } from '../world/tileMap';
import { regions } from '../content/regions';
import { createSeededRandom, SeededRandom } from './seededRandom';
import { BiomeProfile, chooseWeightedKey, getBiomeProfile } from './biomeProfiles';

const WILDERNESS_WIDTH = 40;
const WILDERNESS_HEIGHT = 30;
const MAX_GENERATION_ATTEMPTS = 20;
const STRUCTURAL_PROOF_REALIZATION_ATTEMPTS = 5;
const MIN_BRANCH_COUNT = 2;
const MIN_ZONE_COUNT = 5;
const MAX_ZONE_COUNT = 10;
const WORLD_MARGIN = 4;
const WORLD_CELL_WIDTH = 48;
const WORLD_CELL_HEIGHT = 34;
const MIN_OPEN_SPACE_RATIO = 0.04;
const MAX_OPEN_SPACE_RATIO = 0.7;
const MAX_LONG_STRAIGHT_RUN = 72;
const WILDERNESS_REFINEMENT_SCALE = 2;
export const WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP = WILDERNESS_REFINEMENT_SCALE;

// Structure generation is intentionally biome-independent. Biome profiles may
// realize and interpret this plan, but must not change these graph facts.
const UNIVERSAL_STRUCTURE_CONFIG = {
    skeletonStyleWeights: {
        'direct-trek': 1,
        'branching-search': 1.5,
        'wide-arc': 1.1,
        'zigzag-journey': 0.8,
        'central-landmark': 1.2,
        'converging-routes': 1.1
    } satisfies Readonly<Record<AdventureSkeletonStyle, number>>,
    optionalBeatCountRange: [2, 4] as const,
    optionalConnectionChance: 1,
    loopPreference: 0.8,
    shortcutPreference: 0.8
};

const TOWN_TRANSITION_EVENT_ID = 'wilderness-to-town';
const DUNGEON_TRANSITION_EVENT_ID = 'wilderness-to-dungeon';
const ENEMY_EVENT_ID = 'wilderness-battle';
const POTION_EVENT_ID = 'wilderness-potion';
const MESSAGE_EVENT_ID = 'wilderness-warning';
const structuralPlanCache = new Map<string, WildernessStructuralPlan>();
const realizationAttemptCache = new Map<string, number>();

export type ZoneId = string;
export type MacroNodeId = string;
export type BoundaryEdge = 'north' | 'south' | 'east' | 'west';
export type AdventureBeatRole = 'start' | 'discovery' | 'challenge' | 'reward' | 'clue' | 'landmark' | 'choice' | 'convergence' | 'approach' | 'exit';
export type AdventureSkeletonStyle = 'direct-trek' | 'branching-search' | 'wide-arc' | 'zigzag-journey' | 'central-landmark' | 'converging-routes';
export type ContentIntent = 'town-transition' | 'dungeon-transition' | 'enemy' | 'potion' | 'message';
export type AnchorImportance = 'required' | 'optional';
export type AnchorPreferredRegion = 'near-start' | 'early-middle' | 'middle' | 'late-middle' | 'near-exit' | 'optional-periphery' | 'any';
export type AnchorEdgePreference = 'interior' | 'boundary' | 'either';
export type AnchorBranchPreference = 'critical' | 'optional' | 'dead-end' | 'junction' | 'either';
export type AdventureEdgeRole = 'critical' | 'optional-branch' | 'return-route' | 'convergence';
export type BranchIntent = 'intentional-dead-end' | 'reward-branch' | 'clue-branch' | 'alternate-route' | 'shortcut-candidate' | 'convergence-route' | 'false-trail';
export type OptionalConnectionRejectionReason = 'duplicate-edge' | 'incompatible-branch-intent' | 'destroys-intentional-dead-end' | 'bypasses-required-beat' | 'makes-reward-mandatory' | 'trivializes-exit' | 'degree-limit' | 'too-near' | 'too-far' | 'minimum-loop-length' | 'low-score' | 'probability';
export type WildernessGraphNodeKind = 'entrance' | 'critical' | 'exit' | 'branch' | 'dead-end' | 'loop';
export type WildernessGraphEdgeKind = 'critical' | 'branch' | 'loop';
export type ZoneRole = 'entrance' | 'passage' | 'fork' | 'clearing' | 'reward' | 'vista' | 'enemy' | 'convergence' | 'exit';
export type ZoneMotif = 'narrow-passage' | 'open-clearing' | 'fork-hub' | 'reward-pocket' | 'vista-pocket' | 'enemy-arena' | 'convergence-space' | 'dungeon-approach';
export type ZoneEdge = 'north' | 'south' | 'east' | 'west';
export type RouteStyle = 'winding-trail' | 'broad-path' | 'tight-passage' | 'switchback' | 'meandering-route' | 'crossroads-approach' | 'hidden-spur' | 'long-quiet-road';
export type MicroFeatureKind = 'side-pocket' | 'blind-spur' | 'small-clearing' | 'route-widening' | 'route-pinching' | 'obstacle-island';
export type JunctionStyle = 'open-crossroads' | 'offset-fork' | 'round-clearing' | 'narrow-split' | 'asymmetric-hub' | 'central-obstacle';
export type ZoneShapeStyle = 'irregular-clearing' | 'overlapping-chambers' | 'offset-room' | 'central-island' | 'clustered-pockets' | 'narrow-neck-clearing';
export type ObstacleFormationKind = 'edge-grove' | 'rock-shelf' | 'central-island' | 'crescent-barrier' | 'splitter-ridge' | 'peninsula' | 'paired-clusters' | 'dense-grove' | 'broken-ridge' | 'fallen-timber-field';

export interface MacroPosition {
    readonly x: number;
    readonly y: number;
}

export interface MacroLayout {
    readonly positions: Readonly<Record<MacroNodeId, MacroPosition>>;
}

export interface GridBounds {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface BoundaryAnchor {
    readonly edge: BoundaryEdge;
    readonly normalizedOffset: number;
    readonly macroPosition: MacroPosition;
}

export interface AnchorPlacementRules {
    readonly minimumDistanceFromStart?: number;
    readonly minimumDistanceFromExit?: number;
    readonly minimumDistanceFromOtherAnchors?: number;
    readonly preferredRegion: AnchorPreferredRegion;
    readonly edgePreference?: AnchorEdgePreference;
    readonly branchPreference?: AnchorBranchPreference;
}

export interface AdventureAnchor {
    readonly id: string;
    readonly beatRole: AdventureBeatRole;
    readonly position: MacroPosition;
    readonly importance: AnchorImportance;
    readonly criticalPathIndex?: number;
    readonly contentIntent?: ContentIntent;
    readonly branchIntent?: BranchIntent;
    readonly placementRules: AnchorPlacementRules;
}

export interface AdventureEdge {
    readonly id: string;
    readonly fromNodeId: string;
    readonly toNodeId: string;
    readonly role: AdventureEdgeRole;
}

export interface OptionalConnectionCandidate {
    readonly id: string;
    readonly fromNodeId: string;
    readonly toNodeId: string;
    readonly macroDistance: number;
    readonly graphDistance: number;
    readonly routeProximity?: number;
    readonly createsLoop: boolean;
    readonly createsCrossroads: boolean;
    readonly reducesBacktracking: boolean;
    readonly providesAlternateApproach: boolean;
    readonly bypassesRequiredBeat: boolean;
    readonly destroysIntentionalDeadEnd: boolean;
    readonly pacingImpact: number;
    readonly probability: number;
    readonly score: number;
}

export interface OptionalConnectionDecision {
    readonly candidate: OptionalConnectionCandidate;
    readonly accepted: boolean;
    readonly reason?: OptionalConnectionRejectionReason;
}

export interface OptionalConnectionMetadata {
    readonly candidateCount: number;
    readonly acceptedCount: number;
    readonly rejectedReasons: Readonly<Record<OptionalConnectionRejectionReason, number>>;
    readonly loopCount: number;
    readonly shortcutCount: number;
    readonly alternateApproachCount: number;
    readonly crossroadsCount: number;
    readonly averageDegree: number;
    readonly maximumDegree: number;
    readonly shortestStartToExitBefore: number;
    readonly shortestStartToExitAfter: number;
    readonly requiredBeatBypassStatus: 'valid' | 'invalid';
    readonly acceptedEdgeIds: readonly string[];
    readonly decisions: readonly OptionalConnectionDecision[];
}

export interface BeatDependency {
    readonly beatId: string;
    readonly requiresBeatIds: readonly string[];
}

export interface AdventureSkeletonMetadata {
    readonly entranceAnchor: BoundaryAnchor;
    readonly exitAnchor: BoundaryAnchor;
    readonly entranceToExitDirectDistance: number;
    readonly estimatedCriticalRouteDistance: number;
    readonly anchorCount: number;
    readonly requiredAnchorCount: number;
    readonly optionalAnchorCount: number;
    readonly criticalRouteBeatSequence: readonly AdventureBeatRole[];
    readonly horizontalSpread: number;
    readonly verticalSpread: number;
    readonly quadrantCoverage: number;
    readonly directionChangeCount: number;
    readonly collinearityScore: number;
    readonly anchorPlacementAttempts: number;
    readonly graphConstructionAttempts: number;
}

export interface AdventureSkeleton {
    readonly id: string;
    readonly style: AdventureSkeletonStyle;
    readonly nodes: readonly AdventureAnchor[];
    readonly requiredEdges: readonly AdventureEdge[];
    readonly startNodeId: string;
    readonly exitNodeId: string;
    readonly criticalRouteNodeIds: readonly string[];
    readonly dependencies: readonly BeatDependency[];
    readonly metadata: AdventureSkeletonMetadata;
}

export interface AdventureSkeletonIssue {
    readonly seed: string;
    readonly stage: 'skeleton';
    readonly rule: string;
    readonly nodeId?: string;
    readonly edgeId?: string;
    readonly message: string;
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
    readonly requiredEdgeCount: number;
    readonly optionalEdges: readonly WildernessGraphEdge[];
    readonly eventNodeIds: {
        readonly enemy: MacroNodeId;
        readonly potion: MacroNodeId;
        readonly message: MacroNodeId;
    };
    readonly skeleton: AdventureSkeleton;
    readonly optionalConnectionMetadata: OptionalConnectionMetadata;
    readonly boundaryAnchors: {
        readonly entrance: BoundaryAnchor;
        readonly exit: BoundaryAnchor;
    };
}

export type RegionContractRole = 'route' | 'junction' | 'landmark' | 'transition' | 'destination' | 'branch';

export interface ConnectorContract {
    readonly id: string;
    readonly edgeId: string;
    readonly fromRegionId: string;
    readonly toRegionId: string;
    readonly edge: ZoneEdge;
    readonly position: GridPosition;
    readonly destinationConnectorId: string;
    readonly destinationPosition: GridPosition;
    readonly destinationFacing: 'up' | 'down' | 'left' | 'right';
}

export interface RegionContract {
    readonly id: string;
    readonly seedNamespace: string;
    readonly role: RegionContractRole;
    readonly bounds: GridBounds;
    readonly connectors: readonly ConnectorContract[];
    readonly assignedAnchors: readonly string[];
    readonly assignedEventIds: readonly string[];
    readonly neighboringRegions: readonly string[];
    readonly biomeIndependent: true;
    readonly metadata: {
        readonly macroNodeId: MacroNodeId;
        readonly zoneRole: ZoneRole;
        readonly motif: ZoneMotif;
        readonly macroPosition: MacroPosition;
        readonly criticalPath: boolean;
        readonly optionalBranch: boolean;
    };
}

export interface EventAnchorAssignment {
    readonly eventId: string;
    readonly contentIntent: ContentIntent;
    readonly anchorId: MacroNodeId;
}

export interface WildernessStructuralPlan {
    readonly id: string;
    readonly seed: string;
    readonly signature: string;
    readonly skeleton: AdventureSkeleton;
    readonly graph: WildernessGraph;
    readonly anchors: readonly AdventureAnchor[];
    readonly requiredEdges: readonly WildernessGraphEdge[];
    readonly optionalEdges: readonly WildernessGraphEdge[];
    readonly startAnchorId: string;
    readonly exitAnchorId: string;
    readonly eventAssignments: readonly EventAnchorAssignment[];
    readonly dependencies: readonly BeatDependency[];
    readonly metadata: {
        readonly attemptCount: number;
        readonly entranceAnchor: BoundaryAnchor;
        readonly exitAnchor: BoundaryAnchor;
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
    readonly shapeStyle: ZoneShapeStyle;
    readonly junctionStyle: JunctionStyle | null;
    readonly obstacleCount: number;
    readonly obstacleFormations: readonly ObstacleFormationPlacement[];
}

export interface ObstacleFormationPlacement {
    readonly kind: ObstacleFormationKind;
    readonly anchor: GridPosition;
    readonly tileCount: number;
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
    readonly style: RouteStyle;
    readonly profile: RouteProfile;
    readonly centerline: readonly GridPosition[];
    readonly widthSamples: readonly RouteWidthSample[];
    readonly microFeatures: readonly MicroFeaturePlacement[];
    readonly bendCount: number;
    readonly averageWidth: number;
    readonly minWidth: number;
    readonly maxWidth: number;
    readonly longestStraightRun: number;
}

export interface WildernessAssemblyMetadata {
    readonly coarseTileMap: TileMap;
    readonly mapWidth: number;
    readonly mapHeight: number;
    readonly coarseMapWidth: number;
    readonly coarseMapHeight: number;
    readonly zoneRectangles: readonly ZoneWorldRectangle[];
    readonly corridors: readonly WildernessCorridor[];
    readonly townTransitionCoordinate: GridPosition;
    readonly townEntryCoordinate: GridPosition;
    readonly dungeonTransitionCoordinate: GridPosition;
    readonly dungeonEntryCoordinate: GridPosition;
    readonly boundaryTransitions: WildernessBoundaryTransitions;
    readonly spatial: WildernessSpatialMetrics;
    readonly intendedAdjacency: readonly string[];
    readonly physicalAdjacency: readonly string[];
    readonly spatialValidationStatus: 'valid' | 'invalid';
    readonly physicalAdjacencyValidationStatus: 'valid' | 'invalid';
    readonly refinement: WildernessRefinementMetadata;
}

export interface RealizedBoundaryTransition {
    readonly anchorId: string;
    readonly edge: BoundaryEdge;
    readonly refinedTile: GridPosition;
    readonly coarseTile: GridPosition;
    readonly inwardSpawnTile: GridPosition;
    readonly arrivalFacing: 'up' | 'down' | 'left' | 'right';
}

export interface WildernessBoundaryTransitions {
    readonly entrance: RealizedBoundaryTransition;
    readonly exit: RealizedBoundaryTransition;
}

export interface RouteProfile {
    readonly id: string;
    readonly style: RouteStyle;
    readonly targetLength: number;
    readonly widthRange: readonly [number, number];
    readonly bendRange: readonly [number, number];
    readonly openness: number;
    readonly sidePocketChance: number;
    readonly switchbackChance: number;
    readonly wideningChance: number;
    readonly narrowingChance: number;
    readonly obstacleChance: number;
}

export interface RouteWidthSample {
    readonly centerlineIndex: number;
    readonly width: number;
}

export interface MicroFeaturePlacement {
    readonly id: string;
    readonly kind: MicroFeatureKind;
    readonly anchor: GridPosition;
    readonly tiles: readonly GridPosition[];
}

export interface WildernessSpatialMetrics {
    readonly routeCount: number;
    readonly bendCount: number;
    readonly junctionCount: number;
    readonly sidePocketCount: number;
    readonly blindSpurCount: number;
    readonly switchbackCount: number;
    readonly wideningCount: number;
    readonly narrowSectionCount: number;
    readonly averageRouteWidth: number;
    readonly minRouteWidth: number;
    readonly maxRouteWidth: number;
    readonly longestStraightRun: number;
    readonly openSpaceRatio: number;
    readonly routeStyleDistribution: Readonly<Record<RouteStyle, number>>;
    readonly repeatedStyleMaximum: number;
    readonly rectangularityScore: number;
    readonly edgeIrregularity: number;
    readonly obstacleClusterCount: number;
    readonly averageObstacleClusterSize: number;
    readonly isolatedObstacleCount: number;
    readonly formationDistribution: Readonly<Record<ObstacleFormationKind, number>>;
    readonly alternateLocalRouteCount: number;
    readonly boundaryStraightness: number;
    readonly concealmentOpportunityCount: number;
    readonly meaningfulDeadEndCount: number;
}

export interface WildernessRefinementMetadata {
    readonly scale: 2;
    readonly refinedWidth: number;
    readonly refinedHeight: number;
    readonly coarseWidth: number;
    readonly coarseHeight: number;
    readonly thresholdCount: number;
    readonly microChamberCount: number;
    readonly concealedCornerCount: number;
    readonly subspaceCount: number;
    readonly roomSubdivisionCount: number;
    readonly largestComposedClearing: number;
    readonly largestUninterruptedFloor: number;
    readonly largestUninterruptedCorridor: number;
    readonly largestVisibleStraight: number;
    readonly averageBranchRevealDistance: number;
    readonly branchEntranceVisibility: number;
    readonly majorExitsVisibleSimultaneously: number;
    readonly majorRoomsVisibleSimultaneously: number;
    readonly branchDepth: number;
    readonly destinationArea: number;
    readonly screenCount: number;
    readonly validationStatus: 'valid' | 'invalid';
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
        readonly structuralPlan: WildernessStructuralPlan;
        readonly structuralPlanId: string;
        readonly structuralSignature: string;
        readonly realizationId: string;
        readonly biomeId: BiomeProfile['id'];
        readonly regionContracts: readonly RegionContract[];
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

export const generateWilderness = (seed: string, biomeProfile: BiomeProfile = getBiomeProfile('forest')): GeneratedWilderness => {
    const errors: string[] = [];
    const structuralPlan = generateWildernessStructuralPlan(seed);
    const cachedAttempt = realizationAttemptCache.get(realizationAttemptCacheKey(structuralPlan, biomeProfile.id));
    const attemptOrder = cachedAttempt === undefined
        ? Array.from({ length: MAX_GENERATION_ATTEMPTS }, (_value, index) => index + 1)
        : [cachedAttempt, ...Array.from({ length: MAX_GENERATION_ATTEMPTS }, (_value, index) => index + 1).filter((attempt) => attempt !== cachedAttempt)];

    for (const attempt of attemptOrder) {
        const generated = realizeWildernessStructuralPlan(structuralPlan, attempt, biomeProfile);
        const validation = validateGeneratedWilderness(generated);

        if (validation.valid) {
            realizationAttemptCache.set(realizationAttemptCacheKey(structuralPlan, biomeProfile.id), attempt);
            return generated;
        }

        errors.push(`Attempt ${attempt}: ${validation.errors.join('; ')}`);
    }

    throw new Error(`Wilderness generation failed after ${MAX_GENERATION_ATTEMPTS} attempts.\n${errors.join('\n')}`);
};

export const generateWildernessGraph = (seed: string): WildernessGraph => {
    return createWildernessGraph(seed, 1);
};

export const generateAdventureSkeleton = (seed: string, attemptCount = 1): AdventureSkeleton => {
    return createAdventureSkeleton(seed, attemptCount);
};

export const generateWildernessStructuralPlan = (seed: string, attemptCount = 1): WildernessStructuralPlan => {
    if (attemptCount !== 1) {
        return createWildernessStructuralPlanForAttempt(seed, attemptCount);
    }

    const cached = structuralPlanCache.get(seed);

    if (cached !== undefined) {
        return cached;
    }

    const errors: string[] = [];

    for (let structuralAttempt = 1; structuralAttempt <= MAX_GENERATION_ATTEMPTS; structuralAttempt += 1) {
        const plan = createWildernessStructuralPlanForAttempt(seed, structuralAttempt);
        const forest = canRealizeStructuralPlan(plan, getBiomeProfile('forest'));
        const mountain = canRealizeStructuralPlan(plan, getBiomeProfile('mountain'));

        if (forest.valid && mountain.valid) {
            structuralPlanCache.set(seed, plan);
            return plan;
        }

        errors.push(`Structure attempt ${structuralAttempt}: forest=${forest.errors.join('|') || 'valid'}; mountain=${mountain.errors.join('|') || 'valid'}`);
    }

    throw new Error(`Wilderness structural plan selection failed after ${MAX_GENERATION_ATTEMPTS} attempts.\n${errors.join('\n')}`);
};

const createWildernessStructuralPlanForAttempt = (seed: string, attemptCount: number): WildernessStructuralPlan => {
    const graph = createWildernessGraph(seed, attemptCount);
    return createWildernessStructuralPlan(seed, attemptCount, graph);
};

const canRealizeStructuralPlan = (
    structuralPlan: WildernessStructuralPlan,
    biomeProfile: BiomeProfile
): { readonly valid: boolean; readonly errors: readonly string[] } => {
    const errors: string[] = [];

    for (let realizationAttempt = 1; realizationAttempt <= STRUCTURAL_PROOF_REALIZATION_ATTEMPTS; realizationAttempt += 1) {
        const generated = realizeWildernessStructuralPlan(structuralPlan, realizationAttempt, biomeProfile);
        const validation = validateGeneratedWilderness(generated);

        if (validation.valid) {
            realizationAttemptCache.set(realizationAttemptCacheKey(structuralPlan, biomeProfile.id), realizationAttempt);
            return { valid: true, errors: [] };
        }

        if (realizationAttempt <= 3) {
            errors.push(`realization ${realizationAttempt}: ${validation.errors.join('; ')}`);
        }
    }

    return { valid: false, errors };
};

const realizationAttemptCacheKey = (
    structuralPlan: WildernessStructuralPlan,
    biomeId: BiomeProfile['id']
): string => `${structuralPlan.id}:${structuralPlan.signature}:${biomeId}`;

export const validateAdventureSkeleton = (
    seed: string,
    skeleton: AdventureSkeleton
): {
    readonly valid: boolean;
    readonly issues: readonly AdventureSkeletonIssue[];
} => {
    const issues: AdventureSkeletonIssue[] = [];
    const nodeIds = new Set<string>();
    const edgeIds = new Set<string>();
    const nodesById = new Map(skeleton.nodes.map((node) => [node.id, node]));
    const start = nodesById.get(skeleton.startNodeId);
    const exit = nodesById.get(skeleton.exitNodeId);

    for (const node of skeleton.nodes) {
        if (nodeIds.has(node.id)) {
            issues.push(createSkeletonIssue(seed, 'node.unique', `Duplicate skeleton node ID: ${node.id}`, node.id));
        }

        nodeIds.add(node.id);

        if (!isInterior(node.position)) {
            issues.push(createSkeletonIssue(seed, 'node.bounds', `Skeleton node is out of bounds: ${node.id}`, node.id));
        }
    }

    for (const edge of skeleton.requiredEdges) {
        if (edgeIds.has(edge.id)) {
            issues.push(createSkeletonIssue(seed, 'edge.unique', `Duplicate skeleton edge ID: ${edge.id}`, undefined, edge.id));
        }

        edgeIds.add(edge.id);

        if (!nodeIds.has(edge.fromNodeId) || !nodeIds.has(edge.toNodeId)) {
            issues.push(createSkeletonIssue(seed, 'edge.references', `Skeleton edge references an unknown node: ${edge.id}`, undefined, edge.id));
        }
    }

    if (skeleton.nodes.filter((node) => node.beatRole === 'start').length !== 1 || start?.beatRole !== 'start') {
        issues.push(createSkeletonIssue(seed, 'start.exactly-one', 'Skeleton must contain exactly one start node.', skeleton.startNodeId));
    }

    if (skeleton.nodes.filter((node) => node.beatRole === 'exit').length !== 1 || exit?.beatRole !== 'exit') {
        issues.push(createSkeletonIssue(seed, 'exit.exactly-one', 'Skeleton must contain exactly one exit node.', skeleton.exitNodeId));
    }

    if (start !== undefined && exit !== undefined && manhattanDistance(start.position, exit.position) < 12) {
        issues.push(createSkeletonIssue(seed, 'anchors.separation', 'Skeleton start and exit are too close.'));
    }

    if (skeleton.metadata.horizontalSpread < 10) {
        issues.push(createSkeletonIssue(seed, 'anchors.horizontal-spread', 'Skeleton horizontal spread is too small.'));
    }

    if (skeleton.metadata.verticalSpread < 6) {
        issues.push(createSkeletonIssue(seed, 'anchors.vertical-spread', 'Skeleton vertical spread is too small.'));
    }

    if (skeleton.style !== 'direct-trek' && skeleton.metadata.collinearityScore > 0.78) {
        issues.push(createSkeletonIssue(seed, 'anchors.collinearity', 'Skeleton anchors are too collinear for the selected style.'));
    }

    if (!hasGraphPath(skeleton.requiredEdges, skeleton.startNodeId, skeleton.exitNodeId, new Set(skeleton.criticalRouteNodeIds))) {
        issues.push(createSkeletonIssue(seed, 'critical.reachable', 'Skeleton critical route does not reach the exit without optional anchors.'));
    }

    for (const node of skeleton.nodes) {
        if (!hasGraphPath(skeleton.requiredEdges, skeleton.startNodeId, node.id)) {
            issues.push(createSkeletonIssue(seed, 'node.reachable', `Skeleton node is orphaned: ${node.id}`, node.id));
        }
    }

    const contentIntents = skeleton.nodes.flatMap((node) => node.contentIntent === undefined ? [] : [node.contentIntent]);

    for (const intent of ['town-transition', 'dungeon-transition', 'enemy', 'potion', 'message'] as const) {
        if (contentIntents.filter((candidate) => candidate === intent).length !== 1) {
            issues.push(createSkeletonIssue(seed, 'content.unique', `Skeleton must assign exactly one ${intent}.`));
        }
    }

    for (const node of skeleton.nodes) {
        if (node.contentIntent === 'enemy' && node.beatRole !== 'challenge') {
            issues.push(createSkeletonIssue(seed, 'content.compatible', 'Enemy content must be assigned to a challenge beat.', node.id));
        }

        if (node.contentIntent === 'potion' && node.beatRole !== 'reward') {
            issues.push(createSkeletonIssue(seed, 'content.compatible', 'Potion content must be assigned to a reward beat.', node.id));
        }

        if (node.contentIntent === 'message' && node.beatRole !== 'discovery' && node.beatRole !== 'clue') {
            issues.push(createSkeletonIssue(seed, 'content.compatible', 'Message content must be assigned to a discovery or clue beat.', node.id));
        }
    }

    for (const dependency of skeleton.dependencies) {
        if (!nodeIds.has(dependency.beatId)) {
            issues.push(createSkeletonIssue(seed, 'dependency.references', `Dependency references missing beat: ${dependency.beatId}`, dependency.beatId));
        }

        for (const required of dependency.requiresBeatIds) {
            if (!nodeIds.has(required)) {
                issues.push(createSkeletonIssue(seed, 'dependency.references', `Dependency references missing prerequisite: ${required}`, dependency.beatId));
            }
        }
    }

    return {
        valid: issues.length === 0,
        issues
    };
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
        const totalConnections = graph.edges.filter((edge) => edge.fromNodeId === loopNodeId || edge.toNodeId === loopNodeId);

        if (loopConnections.length < 1 || totalConnections.length < 2) {
            errors.push(`Loop node must reconnect two graph portions: ${loopNodeId}`);
        }
    }

    if (graph.optionalConnectionMetadata.requiredBeatBypassStatus !== 'valid') {
        errors.push('Optional graph connections must not bypass required beats.');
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

    addComfortableClearings(open, [
        getRequiredGraphNode(graph, graph.entranceNodeId).position,
        getRequiredGraphNode(graph, graph.exitNodeId).position
    ]);

    const eventRefs = new Map<string, string>([
        [positionKey(getRequiredGraphNode(graph, graph.entranceNodeId).position), TOWN_TRANSITION_EVENT_ID],
        [positionKey(getRequiredGraphNode(graph, graph.exitNodeId).position), DUNGEON_TRANSITION_EVENT_ID],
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
    const skeletonValidation = validateAdventureSkeleton(generated.metadata.graph.skeleton.id, generated.metadata.graph.skeleton);
    const map = generated.region.tileMap;
    const requiredEvents = new Map<string, GridPosition>([
        [TOWN_TRANSITION_EVENT_ID, generated.metadata.assembly.townTransitionCoordinate],
        [DUNGEON_TRANSITION_EVENT_ID, generated.metadata.assembly.dungeonTransitionCoordinate],
        [ENEMY_EVENT_ID, generated.metadata.eventCoordinates.enemy],
        [POTION_EVENT_ID, generated.metadata.eventCoordinates.potion],
        [MESSAGE_EVENT_ID, generated.metadata.eventCoordinates.message]
    ]);

    errors.push(...graphValidation.errors);
    errors.push(...skeletonValidation.issues.map((issue) => `Skeleton ${issue.rule}: ${issue.message}`));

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

    const reachableFromEntrance = findReachableTiles(map, generated.metadata.entranceCoordinate);

    if (!reachableFromEntrance.has(positionKey(generated.metadata.exitCoordinate))) {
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

        if (!reachableFromEntrance.has(positionKey(position))) {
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
    errors.push(...validateSpatialMetrics(generated.metadata.assembly.spatial));
    errors.push(...validateRefinementMetrics(generated.metadata.assembly.refinement));
    errors.push(...compareAdjacencySets(generated.metadata.assembly.intendedAdjacency, generated.metadata.assembly.physicalAdjacency));

    return {
        valid: errors.length === 0,
        errors
    };
};

export const renderWildernessAscii = (generated: GeneratedWilderness): string => {
    return renderWildernessMapAscii(generated, generated.region.tileMap, true);
};

export const renderWildernessCoarseAscii = (generated: GeneratedWilderness): string => {
    return renderWildernessMapAscii(generated, generated.metadata.assembly.coarseTileMap, false);
};

const renderWildernessMapAscii = (
    generated: GeneratedWilderness,
    mapToRender: TileMap,
    refined: boolean
): string => {
    const eventSymbols = new Map<string, string>([
        [TOWN_TRANSITION_EVENT_ID, 'S'],
        [DUNGEON_TRANSITION_EVENT_ID, 'X'],
        [ENEMY_EVENT_ID, 'E'],
        [POTION_EVENT_ID, 'P'],
        [MESSAGE_EVENT_ID, 'M']
    ]);
    const zoneSymbols = new Map<string, string>();
    const routeSymbols = new Map<string, string>();

    for (const zone of Object.values(generated.zones)) {
        zoneSymbols.set(positionKey({
            x: (zone.metadata.worldX + Math.floor(zone.metadata.worldWidth / 2)) * (refined ? WILDERNESS_REFINEMENT_SCALE : 1),
            y: (zone.metadata.worldY + Math.floor(zone.metadata.worldHeight / 2)) * (refined ? WILDERNESS_REFINEMENT_SCALE : 1)
        }), zone.metadata.criticalPath ? 'c' : 'o');

        if (zone.connectors.length >= 3) {
            zoneSymbols.set(positionKey({
                x: (zone.metadata.worldX + Math.floor(zone.metadata.worldWidth / 2)) * (refined ? WILDERNESS_REFINEMENT_SCALE : 1),
                y: (zone.metadata.worldY + Math.floor(zone.metadata.worldHeight / 2)) * (refined ? WILDERNESS_REFINEMENT_SCALE : 1)
            }), '+');
        }
    }

    for (const corridor of generated.metadata.assembly.corridors) {
        for (const tile of corridor.tiles) {
            const width = widthAtNearestCenterlinePosition(corridor, tile);
            routeSymbols.set(positionKey(refined ? scalePosition(tile) : tile), width >= 4 ? '=' : width <= 2 ? ':' : '.');
        }

        for (const feature of corridor.microFeatures) {
            for (const tile of feature.tiles) {
                routeSymbols.set(positionKey(refined ? scalePosition(tile) : tile), feature.kind === 'blind-spur' ? 'p' : 'p');
            }
        }
    }

    const legend = 'Legend: # blocked, . floor, = broad route, : narrow route, + junction, c critical zone, o optional zone, p pocket, S start, X dungeon, E enemy, P potion, M message';
    const map = mapToRender.tiles.map((row, y) => {
        return row.map((tile, x) => {
            if (tile.eventId !== undefined) {
                return eventSymbols.get(tile.eventId) ?? '?';
            }

            if (!tile.walkable) {
                return '#';
            }

            return zoneSymbols.get(positionKey({ x, y })) ?? routeSymbols.get(positionKey({ x, y })) ?? '.';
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
    const routeLines = generated.metadata.assembly.corridors.map((corridor) => {
        return `${corridor.edgeId}: ${corridor.style}, centerline=${corridor.centerline.length}, widths=${corridor.widthSamples.map((sample) => `${sample.centerlineIndex}:${sample.width}`).join('|')}, features=${corridor.microFeatures.map((feature) => feature.kind).join('|') || 'none'}`;
    });
    const spatial = generated.metadata.assembly.spatial;
    const skeleton = generated.graph.skeleton;
    const optional = generated.graph.optionalConnectionMetadata;
    const skeletonLines = skeleton.nodes.map((node) => {
        return `${node.id}: role=${node.beatRole}, importance=${node.importance}, intent=${node.branchIntent ?? 'none'}, content=${node.contentIntent ?? 'none'}, macro=(${node.position.x},${node.position.y})`;
    });
    const candidateLines = optional.decisions.map((decision) => {
        const status = decision.accepted ? 'accepted' : `rejected:${decision.reason ?? 'unknown'}`;
        return `${decision.candidate.id}: ${decision.candidate.fromNodeId}->${decision.candidate.toNodeId}, score=${decision.candidate.score.toFixed(3)}, p=${decision.candidate.probability.toFixed(3)}, distance=${decision.candidate.macroDistance}, graph=${decision.candidate.graphDistance}, ${status}`;
    });
    const dependencyLines = skeleton.dependencies.map((dependency) => {
        return `${dependency.beatId} requires [${dependency.requiresBeatIds.join(', ')}]`;
    });

    return [
        `Beat plan: style=${skeleton.style}, sequence=${skeleton.metadata.criticalRouteBeatSequence.join(' -> ')}`,
        `Boundary anchors: entrance=${skeleton.metadata.entranceAnchor.edge}@${skeleton.metadata.entranceAnchor.normalizedOffset.toFixed(2)}, exit=${skeleton.metadata.exitAnchor.edge}@${skeleton.metadata.exitAnchor.normalizedOffset.toFixed(2)}`,
        `Skeleton metrics: anchors=${skeleton.metadata.anchorCount}, optional=${skeleton.metadata.optionalAnchorCount}, direct=${skeleton.metadata.entranceToExitDirectDistance}, route=${skeleton.metadata.estimatedCriticalRouteDistance}, spread=${skeleton.metadata.horizontalSpread}x${skeleton.metadata.verticalSpread}, turns=${skeleton.metadata.directionChangeCount}, collinear=${skeleton.metadata.collinearityScore.toFixed(3)}`,
        `Optional connections: candidates=${optional.candidateCount}, accepted=${optional.acceptedCount}, loops=${optional.loopCount}, shortcuts=${optional.shortcutCount}, alternates=${optional.alternateApproachCount}, crossroads=${optional.crossroadsCount}, degree=${optional.averageDegree.toFixed(2)}/${optional.maximumDegree}, shortest=${optional.shortestStartToExitBefore}->${optional.shortestStartToExitAfter}, bypass=${optional.requiredBeatBypassStatus}`,
        `Optional rejections: ${JSON.stringify(optional.rejectedReasons)}`,
        `Wilderness hierarchy: zones=${generated.metadata.zones.zoneCount}, critical=${generated.metadata.zones.criticalRouteZoneCount}, optional=${generated.metadata.zones.optionalZoneCount}, deadEnds=${generated.metadata.zones.deadEndCount}, loops=${generated.metadata.zones.loopCount}`,
        `Spatial: routes=${spatial.routeCount}, bends=${spatial.bendCount}, junctions=${spatial.junctionCount}, pockets=${spatial.sidePocketCount}, blindSpurs=${spatial.blindSpurCount}, switchbacks=${spatial.switchbackCount}, avgWidth=${spatial.averageRouteWidth.toFixed(2)}, longestStraight=${spatial.longestStraightRun}, openRatio=${spatial.openSpaceRatio.toFixed(3)}`,
        `Composition: rectangularity=${spatial.rectangularityScore.toFixed(3)}, irregularity=${spatial.edgeIrregularity.toFixed(3)}, boundaryStraight=${spatial.boundaryStraightness}, formations=${spatial.obstacleClusterCount}, avgFormation=${spatial.averageObstacleClusterSize.toFixed(1)}, isolated=${spatial.isolatedObstacleCount}`,
        `Intent: alternates=${spatial.alternateLocalRouteCount}, concealment=${spatial.concealmentOpportunityCount}, meaningfulDeadEnds=${spatial.meaningfulDeadEndCount}`,
        `Formations: ${JSON.stringify(spatial.formationDistribution)}`,
        `Route styles: ${JSON.stringify(spatial.routeStyleDistribution)}`,
        `Intended adjacency: ${generated.metadata.assembly.intendedAdjacency.join(', ')}`,
        `Physical adjacency: ${generated.metadata.assembly.physicalAdjacency.join(', ')}`,
        'Anchors:',
        ...skeletonLines,
        'Dependencies:',
        ...dependencyLines,
        'Optional connection decisions:',
        ...candidateLines,
        'Macro layout:',
        ...nodeLines,
        'Macro edges:',
        ...edgeLines,
        'Routes:',
        ...routeLines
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
    return findContainingCoarseZone(generated, getCoarsePositionForRefined(position));
};

const findContainingCoarseZone = (
    generated: GeneratedWilderness,
    coarsePosition: GridPosition
): WildernessZoneDefinition | null => {
    return Object.values(generated.zones).find((zone) => {
        return coarsePosition.x >= zone.metadata.worldX
            && coarsePosition.y >= zone.metadata.worldY
            && coarsePosition.x < zone.metadata.worldX + zone.metadata.worldWidth
            && coarsePosition.y < zone.metadata.worldY + zone.metadata.worldHeight;
    }) ?? null;
};

const realizeWildernessStructuralPlan = (
    structuralPlan: WildernessStructuralPlan,
    realizationAttempt: number,
    biomeProfile: BiomeProfile
): GeneratedWilderness => {
    const seed = structuralPlan.seed;
    const graph = structuralPlan.graph;
    const macroLayout = createMacroLayout(graph);
    const macroEventCoordinates = chooseEventCoordinates(graph);
    const macroTileMap = convertWildernessGraphToTileMap(graph, macroEventCoordinates);
    const topology = calculateTopologyMetrics(graph, macroTileMap);
    const regionContracts = buildRegionContracts(structuralPlan);
    const zoneBuild = realizeRegionContracts(regionContracts, graph, realizationAttempt, biomeProfile);
    const assembly = assembleWildernessWorld(zoneBuild.zones, graph, seed, realizationAttempt, biomeProfile);
    const startZoneId = zoneIdForNodeId(graph.entranceNodeId);
    const exitZoneId = zoneIdForNodeId(graph.exitNodeId);
    const realizationId = `${structuralPlan.id}:realized:${biomeProfile.id}`;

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
                fromTown: { position: assembly.metadata.boundaryTransitions.entrance.inwardSpawnTile, facing: assembly.metadata.boundaryTransitions.entrance.arrivalFacing },
                fromDungeon: { position: assembly.metadata.boundaryTransitions.exit.inwardSpawnTile, facing: assembly.metadata.boundaryTransitions.exit.arrivalFacing }
            }
        },
        metadata: {
            attemptCount: realizationAttempt,
            entranceCoordinate: assembly.metadata.townEntryCoordinate,
            exitCoordinate: assembly.metadata.dungeonTransitionCoordinate,
            eventCoordinates: assembly.eventCoordinates,
            width: assembly.tileMap.width,
            height: assembly.tileMap.height,
            graph,
            structuralPlan,
            structuralPlanId: structuralPlan.id,
            structuralSignature: structuralPlan.signature,
            realizationId,
            biomeId: biomeProfile.id,
            regionContracts,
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

const createWildernessStructuralPlan = (
    seed: string,
    attemptCount: number,
    graph: WildernessGraph
): WildernessStructuralPlan => {
    const signatureInput = {
        skeletonStyle: graph.skeleton.style,
        anchors: graph.skeleton.nodes.map((node) => ({
            id: node.id,
            beatRole: node.beatRole,
            position: node.position,
            importance: node.importance,
            criticalPathIndex: node.criticalPathIndex,
            contentIntent: node.contentIntent,
            branchIntent: node.branchIntent
        })),
        requiredEdges: graph.skeleton.requiredEdges,
        optionalEdges: graph.optionalEdges,
        startAnchorId: graph.entranceNodeId,
        exitAnchorId: graph.exitNodeId,
        eventAssignments: eventAssignmentsForGraph(graph),
        dependencies: graph.skeleton.dependencies,
        boundaryAnchors: graph.boundaryAnchors
    };
    const signature = stableHash(JSON.stringify(signatureInput));

    return {
        id: `${seed}:wilderness-structural-plan`,
        seed,
        signature,
        skeleton: graph.skeleton,
        graph,
        anchors: graph.skeleton.nodes,
        requiredEdges: graph.edges.slice(0, graph.requiredEdgeCount),
        optionalEdges: graph.optionalEdges,
        startAnchorId: graph.entranceNodeId,
        exitAnchorId: graph.exitNodeId,
        eventAssignments: eventAssignmentsForGraph(graph),
        dependencies: graph.skeleton.dependencies,
        metadata: {
            attemptCount,
            entranceAnchor: graph.boundaryAnchors.entrance,
            exitAnchor: graph.boundaryAnchors.exit
        }
    };
};

const eventAssignmentsForGraph = (graph: WildernessGraph): readonly EventAnchorAssignment[] => [
    { eventId: TOWN_TRANSITION_EVENT_ID, contentIntent: 'town-transition', anchorId: graph.entranceNodeId },
    { eventId: DUNGEON_TRANSITION_EVENT_ID, contentIntent: 'dungeon-transition', anchorId: graph.exitNodeId },
    { eventId: ENEMY_EVENT_ID, contentIntent: 'enemy', anchorId: graph.eventNodeIds.enemy },
    { eventId: POTION_EVENT_ID, contentIntent: 'potion', anchorId: graph.eventNodeIds.potion },
    { eventId: MESSAGE_EVENT_ID, contentIntent: 'message', anchorId: graph.eventNodeIds.message }
];

const stableHash = (value: string): string => {
    let hash = 2166136261;

    for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }

    return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`;
};

const createWildernessGraph = (seed: string, attemptCount: number): WildernessGraph => {
    const skeleton = createAdventureSkeleton(seed, attemptCount);
    const nodes = skeleton.nodes.map((anchor) => {
        const kind = graphKindForAnchor(anchor);
        return createGraphNode(anchor.id, kind, anchor.position, skeleton.criticalRouteNodeIds.includes(anchor.id), anchor.importance === 'optional', anchor.beatRole);
    });
    const baseEdges = skeleton.requiredEdges.map((edge): WildernessGraphEdge => {
        const from = skeleton.nodes.find((node) => node.id === edge.fromNodeId);
        const to = skeleton.nodes.find((node) => node.id === edge.toNodeId);

        return {
            id: edge.id,
            fromNodeId: edge.fromNodeId,
            toNodeId: edge.toNodeId,
            kind: graphEdgeKindForSkeletonEdge(edge.role),
            length: from === undefined || to === undefined ? 1 : manhattanDistance(from.position, to.position)
        };
    });
    const optionalConnectionPlan = createOptionalConnectionPlan(seed, skeleton, baseEdges, attemptCount);
    const edges = [...baseEdges, ...optionalConnectionPlan.edges];
    const branchNodeIds = skeleton.nodes.filter((node) => node.importance === 'optional').map((node) => node.id);
    const connectedOptionalNodeIds = new Set(optionalConnectionPlan.edges.flatMap((edge) => [edge.fromNodeId, edge.toNodeId]));
    const deadEndNodeIds = skeleton.nodes
        .filter((node) => node.importance === 'optional' && node.beatRole !== 'convergence' && !connectedOptionalNodeIds.has(node.id))
        .map((node) => node.id);
    const loopNodeIds = [
        ...skeleton.nodes.filter((node) => node.beatRole === 'convergence' && node.importance === 'optional').map((node) => node.id),
        ...skeleton.nodes.filter((node) => connectedOptionalNodeIds.has(node.id) && node.importance === 'optional').map((node) => node.id)
    ];
    const nodeByIntent = (intent: ContentIntent): string => {
        return skeleton.nodes.find((node) => node.contentIntent === intent)?.id ?? skeleton.criticalRouteNodeIds[1] ?? skeleton.startNodeId;
    };

    return {
        entranceNodeId: skeleton.startNodeId,
        exitNodeId: skeleton.exitNodeId,
        criticalNodeIds: skeleton.criticalRouteNodeIds,
        branchNodeIds,
        deadEndNodeIds,
        loopNodeIds,
        nodes,
        edges,
        requiredEdgeCount: baseEdges.length,
        optionalEdges: optionalConnectionPlan.edges,
        eventNodeIds: {
            enemy: nodeByIntent('enemy'),
            potion: nodeByIntent('potion'),
            message: nodeByIntent('message')
        },
        skeleton,
        optionalConnectionMetadata: optionalConnectionPlan.metadata,
        boundaryAnchors: {
            entrance: skeleton.metadata.entranceAnchor,
            exit: skeleton.metadata.exitAnchor
        }
    };
};

const createAdventureSkeleton = (seed: string, attemptCount: number): AdventureSkeleton => {
    const random = createSeededRandom(`${seed}:structure:beat-plan:${attemptCount}`);
    const styles: readonly AdventureSkeletonStyle[] = [
        'direct-trek',
        'branching-search',
        'wide-arc',
        'zigzag-journey',
        'central-landmark',
        'converging-routes'
    ];
    const style = chooseSkeletonStyle(seed, styles, attemptCount, random);

    for (let placementAttempt = 1; placementAttempt <= 24; placementAttempt += 1) {
        const placementRandom = createSeededRandom(`${seed}:structure:anchors:${style}:${attemptCount}:${placementAttempt}`);
        const entranceAnchor = chooseBoundaryAnchor(placementRandom, 'entrance');
        const exitAnchor = chooseBoundaryAnchor(placementRandom, 'exit', entranceAnchor);
        const skeleton = createSkeletonForStyle(seed, style, entranceAnchor, exitAnchor, placementRandom, placementAttempt);
        const validation = validateAdventureSkeleton(seed, skeleton);

        if (validation.valid) {
            return skeleton;
        }
    }

    const fallbackEntrance = { edge: 'west' as const, normalizedOffset: 0.35, macroPosition: { x: 2, y: 10 } };
    const fallbackExit = { edge: 'east' as const, normalizedOffset: 0.68, macroPosition: { x: 37, y: 20 } };
    return createSkeletonForStyle(seed, 'wide-arc', fallbackEntrance, fallbackExit, createSeededRandom(`${seed}:structure:fallback:${attemptCount}`), 25);
};

const chooseSkeletonStyle = (
    seed: string,
    styles: readonly AdventureSkeletonStyle[],
    attemptCount: number,
    random: SeededRandom
): AdventureSkeletonStyle => {
    const numericSuffix = seed.match(/(\d+)$/)?.[1];

    if (numericSuffix !== undefined) {
        return styles[(Number(numericSuffix) + attemptCount - 1) % styles.length] ?? random.choose(styles);
    }

    return chooseWeightedKey(UNIVERSAL_STRUCTURE_CONFIG.skeletonStyleWeights, random);
};

const createSkeletonForStyle = (
    seed: string,
    style: AdventureSkeletonStyle,
    entranceAnchor: BoundaryAnchor,
    exitAnchor: BoundaryAnchor,
    random: SeededRandom,
    placementAttempt: number
): AdventureSkeleton => {
    const criticalRoles = criticalBeatRolesForStyle(style);
    const criticalAnchors = criticalRoles.map((role, index): AdventureAnchor => {
        if (role === 'start') {
            return createAnchor('entrance', 'start', entranceAnchor.macroPosition, 'required', index, 'town-transition');
        }

        if (role === 'exit') {
            return createAnchor('exit', 'exit', exitAnchor.macroPosition, 'required', index, 'dungeon-transition');
        }

        return createAnchor(
            `critical-${index}`,
            role,
            placeCriticalAnchor(entranceAnchor.macroPosition, exitAnchor.macroPosition, style, index, criticalRoles.length - 1, random),
            'required',
            index,
            contentIntentForCriticalRole(role)
        );
    });
    const optionalAnchors = createOptionalAnchors(style, criticalAnchors, random);
    const nodes = resolveAnchorCollisions([...criticalAnchors, ...optionalAnchors], random);
    const criticalRouteNodeIds = nodes
        .filter((node) => node.importance === 'required')
        .sort((first, second) => (first.criticalPathIndex ?? 0) - (second.criticalPathIndex ?? 0))
        .map((node) => node.id);
    const requiredEdges = createSkeletonEdges(style, nodes, criticalRouteNodeIds, random);
    const dependencies = criticalRouteNodeIds.map((nodeId, index): BeatDependency => ({
        beatId: nodeId,
        requiresBeatIds: index === 0 ? [] : [criticalRouteNodeIds[index - 1] as string]
    }));
    const metadata = calculateSkeletonMetadata(entranceAnchor, exitAnchor, nodes, criticalRouteNodeIds, style, placementAttempt, requiredEdges.length);

    return {
        id: `${seed}:wilderness-skeleton:${style}`,
        style,
        nodes,
        requiredEdges,
        startNodeId: 'entrance',
        exitNodeId: 'exit',
        criticalRouteNodeIds,
        dependencies,
        metadata
    };
};

const criticalBeatRolesForStyle = (style: AdventureSkeletonStyle): readonly AdventureBeatRole[] => {
    switch (style) {
        case 'branching-search':
            return ['start', 'choice', 'challenge', 'landmark', 'approach', 'exit'];
        case 'wide-arc':
            return ['start', 'discovery', 'landmark', 'challenge', 'approach', 'exit'];
        case 'zigzag-journey':
            return ['start', 'discovery', 'challenge', 'choice', 'approach', 'exit'];
        case 'central-landmark':
            return ['start', 'landmark', 'choice', 'challenge', 'approach', 'exit'];
        case 'converging-routes':
            return ['start', 'choice', 'challenge', 'convergence', 'approach', 'exit'];
        case 'direct-trek':
        default:
            return ['start', 'discovery', 'challenge', 'approach', 'exit'];
    }
};

const contentIntentForCriticalRole = (role: AdventureBeatRole): ContentIntent | undefined => {
    if (role === 'challenge') {
        return 'enemy';
    }

    if (role === 'discovery') {
        return 'message';
    }

    return undefined;
};

const createOptionalAnchors = (
    style: AdventureSkeletonStyle,
    criticalAnchors: readonly AdventureAnchor[],
    random: SeededRandom
): readonly AdventureAnchor[] => {
    const [minOptional, maxOptional] = UNIVERSAL_STRUCTURE_CONFIG.optionalBeatCountRange;
    const optionalCount = style === 'direct-trek'
        ? random.integer(Math.max(2, minOptional), Math.max(2, Math.min(3, maxOptional)))
        : random.integer(Math.max(3, minOptional), Math.max(3, maxOptional));
    const anchors: AdventureAnchor[] = [];
    const rewardSource = criticalAnchors[Math.min(2, criticalAnchors.length - 2)] ?? criticalAnchors[1];

    if (rewardSource !== undefined) {
        anchors.push(createAnchor('branch-reward', 'reward', offsetFromAnchor(rewardSource, random, 7, 11), 'optional', undefined, 'potion'));
    }

    if (style === 'converging-routes' || style === 'central-landmark') {
        const source = criticalAnchors[Math.min(3, criticalAnchors.length - 2)] ?? rewardSource;
        if (source !== undefined) {
            anchors.push(createAnchor('branch-clue', 'clue', offsetFromAnchor(source, random, 6, 10), 'optional', undefined, 'message'));
        }
    }

    while (anchors.length < optionalCount) {
        const source = random.choose(criticalAnchors.slice(1, Math.max(2, criticalAnchors.length - 1)));
        const role: AdventureBeatRole = anchors.some((anchor) => anchor.beatRole === 'clue') ? 'landmark' : 'clue';
        anchors.push(createAnchor(`branch-${anchors.length}`, role, offsetFromAnchor(source, random, 5, 10), 'optional', undefined));
    }

    if (!criticalAnchors.some((anchor) => anchor.contentIntent === 'message') && !anchors.some((anchor) => anchor.contentIntent === 'message')) {
        const clue = anchors.find((anchor) => anchor.beatRole === 'clue' || anchor.beatRole === 'landmark');
        if (clue !== undefined) {
            const index = anchors.indexOf(clue);
            anchors[index] = { ...clue, beatRole: 'clue', contentIntent: 'message' };
        }
    }

    return anchors;
};

const createSkeletonEdges = (
    style: AdventureSkeletonStyle,
    nodes: readonly AdventureAnchor[],
    criticalRouteNodeIds: readonly string[],
    random: SeededRandom
): readonly AdventureEdge[] => {
    const edges: AdventureEdge[] = [];

    for (let index = 0; index < criticalRouteNodeIds.length - 1; index += 1) {
        edges.push({
            id: `critical-${index}`,
            fromNodeId: criticalRouteNodeIds[index] as string,
            toNodeId: criticalRouteNodeIds[index + 1] as string,
            role: index > 0 && (style === 'converging-routes' || style === 'central-landmark') && random.nextFloat() < 0.2 ? 'convergence' : 'critical'
        });
    }

    const criticalSources = criticalRouteNodeIds.slice(1, Math.max(2, criticalRouteNodeIds.length - 1));
    const optionalNodes = nodes.filter((node) => node.importance === 'optional');

    optionalNodes.forEach((node, index) => {
        const source = criticalSources[index % criticalSources.length] ?? criticalRouteNodeIds[1] ?? criticalRouteNodeIds[0];
        edges.push({
            id: `optional-${index}`,
            fromNodeId: source as string,
            toNodeId: node.id,
            role: node.beatRole === 'convergence' ? 'convergence' : 'optional-branch'
        });

        if (style === 'converging-routes' && index === 0) {
            const target = criticalRouteNodeIds[Math.min(criticalRouteNodeIds.length - 2, 3)];
            if (target !== undefined) {
                edges.push({
                    id: `return-${index}`,
                    fromNodeId: node.id,
                    toNodeId: target,
                    role: 'return-route'
                });
            }
        }
    });

    return edges;
};

interface OptionalConnectionPlan {
    readonly edges: readonly WildernessGraphEdge[];
    readonly metadata: OptionalConnectionMetadata;
}

export const generateOptionalConnectionCandidates = (
    skeleton: AdventureSkeleton,
    baseEdges: readonly WildernessGraphEdge[]
): readonly OptionalConnectionCandidate[] => {
    const candidates: OptionalConnectionCandidate[] = [];

    for (let fromIndex = 0; fromIndex < skeleton.nodes.length; fromIndex += 1) {
        for (let toIndex = fromIndex + 1; toIndex < skeleton.nodes.length; toIndex += 1) {
            const from = skeleton.nodes[fromIndex];
            const to = skeleton.nodes[toIndex];

            if (from === undefined || to === undefined || hasExistingEdge(baseEdges, from.id, to.id)) {
                continue;
            }

            const macroDistance = manhattanDistance(from.position, to.position);
            const graphDistance = shortestPathLength(baseEdges, from.id, to.id);
            const createsLoop = graphDistance < Number.POSITIVE_INFINITY;
            const fromCriticalIndex = criticalIndexOf(skeleton, from.id);
            const toCriticalIndex = criticalIndexOf(skeleton, to.id);
            const criticalDelta = fromCriticalIndex === null || toCriticalIndex === null ? 0 : Math.abs(toCriticalIndex - fromCriticalIndex);
            const createsCrossroads = degreeFor(baseEdges, from.id) >= 2 || degreeFor(baseEdges, to.id) >= 2;
            const reducesBacktracking = graphDistance !== Number.POSITIVE_INFINITY && graphDistance - macroDistance >= 8;
            const providesAlternateApproach = to.beatRole === 'landmark' || from.beatRole === 'landmark' || createsCrossroads;
            const bypassesRequiredBeat = optionalEdgeBypassesRequiredBeat(skeleton, from.id, to.id);
            const destroysIntentionalDeadEnd = destroysDeadEndSemantics(from) || destroysDeadEndSemantics(to);
            const pacingImpact = graphDistance === Number.POSITIVE_INFINITY ? 0 : clamp((graphDistance - macroDistance) / 18, -1, 1);
            const score = calculateOptionalConnectionScore({
                macroDistance,
                graphDistance,
                createsLoop,
                createsCrossroads,
                reducesBacktracking,
                providesAlternateApproach,
                bypassesRequiredBeat,
                destroysIntentionalDeadEnd,
                pacingImpact,
                criticalDelta,
                from,
                to,
                baseEdges
            });

            candidates.push({
                id: `optional-link-${from.id}-${to.id}`,
                fromNodeId: from.id,
                toNodeId: to.id,
                macroDistance,
                graphDistance,
                routeProximity: macroDistance,
                createsLoop,
                createsCrossroads,
                reducesBacktracking,
                providesAlternateApproach,
                bypassesRequiredBeat,
                destroysIntentionalDeadEnd,
                pacingImpact,
                probability: probabilityForOptionalConnection(score, from, to),
                score
            });
        }
    }

    return candidates.sort((first, second) => second.score - first.score || first.id.localeCompare(second.id));
};

export const createOptionalConnectionPlan = (
    seed: string,
    skeleton: AdventureSkeleton,
    baseEdges: readonly WildernessGraphEdge[],
    attemptCount = 1
): OptionalConnectionPlan => {
    const random = createSeededRandom(`${seed}:structure:optional-graph:${attemptCount}`);
    const candidates = generateOptionalConnectionCandidates(skeleton, baseEdges);
    const acceptedEdges: WildernessGraphEdge[] = [];
    const decisions: OptionalConnectionDecision[] = [];
    const rejectedReasons = createEmptyRejectionCounts();
    const maximumOptionalEdges = maxOptionalConnectionsForStyle(skeleton.style);
    const minimumLoopLength = 12;

    for (const candidate of candidates) {
        const currentEdges = [...baseEdges, ...acceptedEdges];
        const from = skeleton.nodes.find((node) => node.id === candidate.fromNodeId);
        const to = skeleton.nodes.find((node) => node.id === candidate.toNodeId);
        const adjustedCandidate = {
            ...candidate,
            probability: clamp(candidate.probability * UNIVERSAL_STRUCTURE_CONFIG.optionalConnectionChance, 0.02, 0.9),
            score: clamp(candidate.score * (0.8 + UNIVERSAL_STRUCTURE_CONFIG.loopPreference * 0.2 + UNIVERSAL_STRUCTURE_CONFIG.shortcutPreference * 0.15), 0, 1)
        };
        const reason = from === undefined || to === undefined
            ? 'duplicate-edge'
            : rejectionReasonForOptionalConnection(skeleton, currentEdges, adjustedCandidate, from, to, maximumOptionalEdges, acceptedEdges.length, minimumLoopLength);

        if (reason !== null) {
            rejectedReasons[reason] += 1;
            decisions.push({ candidate: adjustedCandidate, accepted: false, reason });
            continue;
        }

        if (random.nextFloat() > adjustedCandidate.probability) {
            rejectedReasons.probability += 1;
            decisions.push({ candidate: adjustedCandidate, accepted: false, reason: 'probability' });
            continue;
        }

        const edge: WildernessGraphEdge = {
            id: adjustedCandidate.id,
            fromNodeId: adjustedCandidate.fromNodeId,
            toNodeId: adjustedCandidate.toNodeId,
            kind: 'loop',
            length: adjustedCandidate.macroDistance
        };

        acceptedEdges.push(edge);
        decisions.push({ candidate: adjustedCandidate, accepted: true });

        if (acceptedEdges.length >= maximumOptionalEdges) {
            break;
        }
    }

    const allEdges = [...baseEdges, ...acceptedEdges];
    const degrees = skeleton.nodes.map((node) => degreeFor(allEdges, node.id));

    return {
        edges: acceptedEdges,
        metadata: {
            candidateCount: candidates.length,
            acceptedCount: acceptedEdges.length,
            rejectedReasons,
            loopCount: acceptedEdges.filter((edge) => shortestPathLength(baseEdges, edge.fromNodeId, edge.toNodeId) < Number.POSITIVE_INFINITY).length,
            shortcutCount: acceptedEdges.filter((edge) => {
                const before = shortestPathLength(baseEdges, edge.fromNodeId, edge.toNodeId);
                return before !== Number.POSITIVE_INFINITY && before - edge.length >= 10;
            }).length,
            alternateApproachCount: decisions.filter((decision) => decision.accepted && decision.candidate.providesAlternateApproach).length,
            crossroadsCount: skeleton.nodes.filter((node) => degreeFor(allEdges, node.id) >= 3).length,
            averageDegree: average(degrees),
            maximumDegree: Math.max(...degrees),
            shortestStartToExitBefore: shortestPathLength(baseEdges, skeleton.startNodeId, skeleton.exitNodeId),
            shortestStartToExitAfter: shortestPathLength(allEdges, skeleton.startNodeId, skeleton.exitNodeId),
            requiredBeatBypassStatus: acceptedEdges.some((edge) => optionalEdgeBypassesRequiredBeat(skeleton, edge.fromNodeId, edge.toNodeId)) ? 'invalid' : 'valid',
            acceptedEdgeIds: acceptedEdges.map((edge) => edge.id),
            decisions
        }
    };
};

const rejectionReasonForOptionalConnection = (
    skeleton: AdventureSkeleton,
    edges: readonly WildernessGraphEdge[],
    candidate: OptionalConnectionCandidate,
    from: AdventureAnchor,
    to: AdventureAnchor,
    maximumOptionalEdges: number,
    acceptedCount: number,
    minimumLoopLength: number
): OptionalConnectionRejectionReason | null => {
    if (acceptedCount >= maximumOptionalEdges || degreeFor(edges, from.id) >= maxDegreeForAnchor(from) || degreeFor(edges, to.id) >= maxDegreeForAnchor(to)) {
        return 'degree-limit';
    }

    if (hasExistingEdge(edges, from.id, to.id)) {
        return 'duplicate-edge';
    }

    if (candidate.macroDistance < 5) {
        return 'too-near';
    }

    if (candidate.macroDistance > 18) {
        return 'too-far';
    }

    if (candidate.graphDistance < minimumLoopLength) {
        return 'minimum-loop-length';
    }

    if (!branchIntentsPermitConnection(from, to)) {
        return candidate.destroysIntentionalDeadEnd ? 'destroys-intentional-dead-end' : 'incompatible-branch-intent';
    }

    if (candidate.bypassesRequiredBeat) {
        return 'bypasses-required-beat';
    }

    if (edgeWouldMakeOptionalRewardMandatory(skeleton, [...edges, optionalCandidateToGraphEdge(candidate)])) {
        return 'makes-reward-mandatory';
    }

    if ((from.id === skeleton.startNodeId && to.id === skeleton.exitNodeId) || (from.id === skeleton.exitNodeId && to.id === skeleton.startNodeId)) {
        return 'trivializes-exit';
    }

    if (candidate.score < 0.45) {
        return 'low-score';
    }

    return null;
};

const optionalCandidateToGraphEdge = (candidate: OptionalConnectionCandidate): WildernessGraphEdge => ({
    id: candidate.id,
    fromNodeId: candidate.fromNodeId,
    toNodeId: candidate.toNodeId,
    kind: 'loop',
    length: candidate.macroDistance
});

const calculateOptionalConnectionScore = (input: {
    readonly macroDistance: number;
    readonly graphDistance: number;
    readonly createsLoop: boolean;
    readonly createsCrossroads: boolean;
    readonly reducesBacktracking: boolean;
    readonly providesAlternateApproach: boolean;
    readonly bypassesRequiredBeat: boolean;
    readonly destroysIntentionalDeadEnd: boolean;
    readonly pacingImpact: number;
    readonly criticalDelta: number;
    readonly from: AdventureAnchor;
    readonly to: AdventureAnchor;
    readonly baseEdges: readonly WildernessGraphEdge[];
}): number => {
    if (input.bypassesRequiredBeat || input.destroysIntentionalDeadEnd) {
        return 0;
    }

    const proximity = 1 - Math.abs(input.macroDistance - 10) / 12;
    const loopValue = input.createsLoop ? 0.22 : 0;
    const backtrackingValue = input.reducesBacktracking ? 0.2 : 0;
    const approachValue = input.providesAlternateApproach ? 0.12 : 0;
    const crossroadsValue = input.createsCrossroads ? 0.08 : 0;
    const pacingValue = input.pacingImpact * 0.18;
    const intentValue = branchIntentScore(input.from) + branchIntentScore(input.to);
    const degreePenalty = (degreeFor(input.baseEdges, input.from.id) + degreeFor(input.baseEdges, input.to.id)) * 0.04;
    const criticalPenalty = input.criticalDelta > 1 ? 0.25 : 0;

    return clamp(0.3 + proximity * 0.24 + loopValue + backtrackingValue + approachValue + crossroadsValue + pacingValue + intentValue - degreePenalty - criticalPenalty, 0, 1);
};

const probabilityForOptionalConnection = (
    score: number,
    from: AdventureAnchor,
    to: AdventureAnchor
): number => {
    const intentModifier = Math.max(branchIntentProbability(from), branchIntentProbability(to));
    return clamp(score * intentModifier, 0.05, 0.9);
};

const branchIntentScore = (anchor: AdventureAnchor): number => {
    switch (anchor.branchIntent) {
        case 'alternate-route':
        case 'shortcut-candidate':
        case 'convergence-route':
            return 0.12;
        case 'clue-branch':
            return 0.04;
        case 'reward-branch':
        case 'false-trail':
        case 'intentional-dead-end':
        case undefined:
            return 0;
    }
};

const branchIntentProbability = (anchor: AdventureAnchor): number => {
    switch (anchor.branchIntent) {
        case 'convergence-route':
            return 1.15;
        case 'alternate-route':
        case 'shortcut-candidate':
            return 1;
        case 'clue-branch':
            return 0.75;
        case 'reward-branch':
        case 'false-trail':
        case 'intentional-dead-end':
        case undefined:
            return 0.2;
    }
};

const branchIntentsPermitConnection = (from: AdventureAnchor, to: AdventureAnchor): boolean => {
    return !destroysDeadEndSemantics(from)
        && !destroysDeadEndSemantics(to)
        && from.branchIntent !== 'reward-branch'
        && to.branchIntent !== 'reward-branch'
        && from.branchIntent !== 'false-trail'
        && to.branchIntent !== 'false-trail';
};

const destroysDeadEndSemantics = (anchor: AdventureAnchor): boolean => {
    return anchor.branchIntent === 'intentional-dead-end' || anchor.branchIntent === 'false-trail';
};

const optionalEdgeBypassesRequiredBeat = (
    skeleton: AdventureSkeleton,
    fromNodeId: string,
    toNodeId: string
): boolean => {
    const fromIndex = criticalIndexOf(skeleton, fromNodeId);
    const toIndex = criticalIndexOf(skeleton, toNodeId);

    if (fromIndex === null || toIndex === null) {
        return false;
    }

    return Math.abs(toIndex - fromIndex) > 1;
};

const edgeWouldMakeOptionalRewardMandatory = (
    skeleton: AdventureSkeleton,
    edges: readonly WildernessGraphEdge[]
): boolean => {
    const rewardNode = skeleton.nodes.find((node) => node.branchIntent === 'reward-branch');

    if (rewardNode === undefined) {
        return false;
    }

    const path = shortestPath(edges, skeleton.startNodeId, skeleton.exitNodeId);
    return path.includes(rewardNode.id);
};

const criticalIndexOf = (skeleton: AdventureSkeleton, nodeId: string): number | null => {
    const index = skeleton.criticalRouteNodeIds.indexOf(nodeId);
    return index === -1 ? null : index;
};

const maxOptionalConnectionsForStyle = (style: AdventureSkeletonStyle): number => {
    switch (style) {
        case 'direct-trek':
            return 1;
        case 'central-landmark':
            return 3;
        case 'branching-search':
        case 'wide-arc':
        case 'zigzag-journey':
        case 'converging-routes':
            return 2;
    }
};

const maxDegreeForAnchor = (anchor: AdventureAnchor): number => {
    if (anchor.beatRole === 'choice' || anchor.beatRole === 'convergence' || anchor.beatRole === 'landmark') {
        return 4;
    }

    return 3;
};

const hasExistingEdge = (
    edges: readonly WildernessGraphEdge[],
    firstNodeId: string,
    secondNodeId: string
): boolean => {
    return edges.some((edge) => {
        return (edge.fromNodeId === firstNodeId && edge.toNodeId === secondNodeId)
            || (edge.fromNodeId === secondNodeId && edge.toNodeId === firstNodeId);
    });
};

const degreeFor = (
    edges: readonly WildernessGraphEdge[],
    nodeId: string
): number => {
    return edges.filter((edge) => edge.fromNodeId === nodeId || edge.toNodeId === nodeId).length;
};

const shortestPathLength = (
    edges: readonly WildernessGraphEdge[],
    startNodeId: string,
    targetNodeId: string
): number => {
    const distances = new Map<string, number>([[startNodeId, 0]]);
    const queue = [startNodeId];

    while (queue.length > 0) {
        queue.sort((first, second) => (distances.get(first) ?? Number.POSITIVE_INFINITY) - (distances.get(second) ?? Number.POSITIVE_INFINITY));
        const current = queue.shift();

        if (current === undefined) {
            continue;
        }

        if (current === targetNodeId) {
            return distances.get(current) ?? Number.POSITIVE_INFINITY;
        }

        for (const edge of edges) {
            if (edge.fromNodeId !== current && edge.toNodeId !== current) {
                continue;
            }

            const next = edge.fromNodeId === current ? edge.toNodeId : edge.fromNodeId;
            const nextDistance = (distances.get(current) ?? 0) + edge.length;

            if (nextDistance >= (distances.get(next) ?? Number.POSITIVE_INFINITY)) {
                continue;
            }

            distances.set(next, nextDistance);
            queue.push(next);
        }
    }

    return Number.POSITIVE_INFINITY;
};

const shortestPath = (
    edges: readonly WildernessGraphEdge[],
    startNodeId: string,
    targetNodeId: string
): readonly string[] => {
    const visited = new Set<string>([startNodeId]);
    const queue: Array<readonly string[]> = [[startNodeId]];

    while (queue.length > 0) {
        const path = queue.shift();
        const current = path?.[path.length - 1];

        if (path === undefined || current === undefined) {
            continue;
        }

        if (current === targetNodeId) {
            return path;
        }

        for (const edge of edges) {
            if (edge.fromNodeId !== current && edge.toNodeId !== current) {
                continue;
            }

            const next = edge.fromNodeId === current ? edge.toNodeId : edge.fromNodeId;

            if (visited.has(next)) {
                continue;
            }

            visited.add(next);
            queue.push([...path, next]);
        }
    }

    return [];
};

const createEmptyRejectionCounts = (): Record<OptionalConnectionRejectionReason, number> => ({
    'duplicate-edge': 0,
    'incompatible-branch-intent': 0,
    'destroys-intentional-dead-end': 0,
    'bypasses-required-beat': 0,
    'makes-reward-mandatory': 0,
    'trivializes-exit': 0,
    'degree-limit': 0,
    'too-near': 0,
    'too-far': 0,
    'minimum-loop-length': 0,
    'low-score': 0,
    probability: 0
});

const chooseBoundaryAnchor = (
    random: SeededRandom,
    purpose: 'entrance' | 'exit',
    other?: BoundaryAnchor
): BoundaryAnchor => {
    const edges: readonly BoundaryEdge[] = ['north', 'south', 'east', 'west'];

    for (let attempt = 0; attempt < 12; attempt += 1) {
        const edge = random.choose(edges);
        const offset = random.integer(20, 80) / 100;
        const anchor = boundaryAnchorFor(edge, offset);

        if (other === undefined || manhattanDistance(anchor.macroPosition, other.macroPosition) >= 14) {
            return anchor;
        }
    }

    return boundaryAnchorFor(purpose === 'entrance' ? 'west' : 'east', purpose === 'entrance' ? 0.35 : 0.65);
};

const boundaryAnchorFor = (edge: BoundaryEdge, normalizedOffset: number): BoundaryAnchor => {
    const x = clamp(Math.round(2 + normalizedOffset * (WILDERNESS_WIDTH - 5)), 2, WILDERNESS_WIDTH - 3);
    const y = clamp(Math.round(2 + normalizedOffset * (WILDERNESS_HEIGHT - 5)), 2, WILDERNESS_HEIGHT - 3);

    switch (edge) {
        case 'north':
            return { edge, normalizedOffset, macroPosition: { x, y: 1 } };
        case 'south':
            return { edge, normalizedOffset, macroPosition: { x, y: WILDERNESS_HEIGHT - 2 } };
        case 'east':
            return { edge, normalizedOffset, macroPosition: { x: WILDERNESS_WIDTH - 2, y } };
        case 'west':
            return { edge, normalizedOffset, macroPosition: { x: 1, y } };
    }
};

const placeCriticalAnchor = (
    start: MacroPosition,
    exit: MacroPosition,
    style: AdventureSkeletonStyle,
    index: number,
    lastIndex: number,
    random: SeededRandom
): MacroPosition => {
    const progress = index / Math.max(1, lastIndex);
    const dx = exit.x - start.x;
    const dy = exit.y - start.y;
    const perpendicular = { x: -Math.sign(dy), y: Math.sign(dx) };
    const styleAmplitude = style === 'direct-trek' ? 4 : style === 'wide-arc' ? 12 : style === 'zigzag-journey' ? 10 : 8;
    const wave = style === 'zigzag-journey'
        ? (index % 2 === 0 ? 1 : -1)
        : style === 'wide-arc'
            ? 1
            : random.choose([-1, 1] as const);
    const centralPull = style === 'central-landmark' && index === Math.floor(lastIndex / 2)
        ? { x: WILDERNESS_WIDTH / 2 - (start.x + dx * progress), y: WILDERNESS_HEIGHT / 2 - (start.y + dy * progress) }
        : { x: 0, y: 0 };

    return {
        x: clamp(Math.round(start.x + dx * progress + perpendicular.x * styleAmplitude * wave + centralPull.x + random.integer(-2, 2)), 2, WILDERNESS_WIDTH - 3),
        y: clamp(Math.round(start.y + dy * progress + perpendicular.y * styleAmplitude * wave + centralPull.y + random.integer(-2, 2)), 2, WILDERNESS_HEIGHT - 3)
    };
};

const offsetFromAnchor = (
    source: AdventureAnchor,
    random: SeededRandom,
    minDistance: number,
    maxDistance: number
): MacroPosition => {
    const horizontal = random.nextFloat() < 0.5;
    const sign = random.choose([-1, 1] as const);
    const distance = random.integer(minDistance, maxDistance);

    return {
        x: clamp(source.position.x + (horizontal ? distance * sign : random.integer(-3, 3)), 2, WILDERNESS_WIDTH - 3),
        y: clamp(source.position.y + (horizontal ? random.integer(-3, 3) : distance * sign), 2, WILDERNESS_HEIGHT - 3)
    };
};

const createAnchor = (
    id: string,
    beatRole: AdventureBeatRole,
    position: MacroPosition,
    importance: AnchorImportance,
    criticalPathIndex?: number,
    contentIntent?: ContentIntent,
    branchIntent?: BranchIntent
): AdventureAnchor => ({
    id,
    beatRole,
    position,
    importance,
    criticalPathIndex,
    contentIntent,
    branchIntent: branchIntent ?? branchIntentForBeat(beatRole, importance, contentIntent),
    placementRules: placementRulesForBeat(beatRole, importance)
});

const branchIntentForBeat = (
    beatRole: AdventureBeatRole,
    importance: AnchorImportance,
    contentIntent?: ContentIntent
): BranchIntent | undefined => {
    if (importance === 'required') {
        if (beatRole === 'choice') {
            return 'alternate-route';
        }

        if (beatRole === 'convergence') {
            return 'convergence-route';
        }

        if (beatRole === 'landmark') {
            return 'alternate-route';
        }

        return undefined;
    }

    if (beatRole === 'reward' || contentIntent === 'potion') {
        return 'reward-branch';
    }

    if (beatRole === 'clue' || contentIntent === 'message') {
        return 'clue-branch';
    }

    if (beatRole === 'convergence') {
        return 'convergence-route';
    }

    if (beatRole === 'landmark') {
        return 'shortcut-candidate';
    }

    return 'intentional-dead-end';
};

const placementRulesForBeat = (
    beatRole: AdventureBeatRole,
    importance: AnchorImportance
): AnchorPlacementRules => {
    switch (beatRole) {
        case 'start':
        case 'exit':
            return { preferredRegion: beatRole === 'start' ? 'near-start' : 'near-exit', edgePreference: 'boundary', branchPreference: 'critical' };
        case 'challenge':
            return { preferredRegion: 'late-middle', minimumDistanceFromStart: 8, branchPreference: 'critical', edgePreference: 'interior' };
        case 'reward':
            return { preferredRegion: 'optional-periphery', minimumDistanceFromOtherAnchors: 4, branchPreference: 'optional', edgePreference: 'interior' };
        case 'discovery':
        case 'clue':
            return { preferredRegion: importance === 'optional' ? 'optional-periphery' : 'early-middle', branchPreference: importance === 'optional' ? 'optional' : 'either', edgePreference: 'interior' };
        case 'landmark':
            return { preferredRegion: 'middle', minimumDistanceFromStart: 8, minimumDistanceFromExit: 8, branchPreference: 'junction', edgePreference: 'interior' };
        case 'choice':
        case 'convergence':
            return { preferredRegion: 'middle', branchPreference: 'junction', edgePreference: 'interior' };
        case 'approach':
            return { preferredRegion: 'near-exit', minimumDistanceFromStart: 10, branchPreference: 'critical', edgePreference: 'interior' };
    }
};

const resolveAnchorCollisions = (
    anchors: readonly AdventureAnchor[],
    random: SeededRandom
): readonly AdventureAnchor[] => {
    const occupied = new Set<string>();

    return anchors.map((anchor) => {
        let position = anchor.position;

        for (let attempt = 0; attempt < 8 && occupied.has(positionKey(position)); attempt += 1) {
            position = {
                x: clamp(position.x + random.integer(-3, 3), 2, WILDERNESS_WIDTH - 3),
                y: clamp(position.y + random.integer(-3, 3), 2, WILDERNESS_HEIGHT - 3)
            };
        }

        occupied.add(positionKey(position));
        return { ...anchor, position };
    });
};

const calculateSkeletonMetadata = (
    entranceAnchor: BoundaryAnchor,
    exitAnchor: BoundaryAnchor,
    nodes: readonly AdventureAnchor[],
    criticalRouteNodeIds: readonly string[],
    style: AdventureSkeletonStyle,
    anchorPlacementAttempts: number,
    graphConstructionAttempts: number
): AdventureSkeletonMetadata => {
    const criticalNodes = criticalRouteNodeIds
        .map((nodeId) => nodes.find((node) => node.id === nodeId))
        .filter((node): node is AdventureAnchor => node !== undefined);
    const xs = nodes.map((node) => node.position.x);
    const ys = nodes.map((node) => node.position.y);
    const horizontalSpread = Math.max(...xs) - Math.min(...xs);
    const verticalSpread = Math.max(...ys) - Math.min(...ys);

    return {
        entranceAnchor,
        exitAnchor,
        entranceToExitDirectDistance: manhattanDistance(entranceAnchor.macroPosition, exitAnchor.macroPosition),
        estimatedCriticalRouteDistance: estimateRouteDistance(criticalNodes),
        anchorCount: nodes.length,
        requiredAnchorCount: nodes.filter((node) => node.importance === 'required').length,
        optionalAnchorCount: nodes.filter((node) => node.importance === 'optional').length,
        criticalRouteBeatSequence: criticalNodes.map((node) => node.beatRole),
        horizontalSpread,
        verticalSpread,
        quadrantCoverage: countQuadrants(nodes),
        directionChangeCount: countAnchorDirectionChanges(criticalNodes),
        collinearityScore: calculateCollinearityScore(criticalNodes),
        anchorPlacementAttempts,
        graphConstructionAttempts: Math.max(1, graphConstructionAttempts + (style === 'direct-trek' ? 0 : 1))
    };
};

const graphKindForAnchor = (anchor: AdventureAnchor): WildernessGraphNodeKind => {
    if (anchor.beatRole === 'start') {
        return 'entrance';
    }

    if (anchor.beatRole === 'exit') {
        return 'exit';
    }

    if (anchor.importance === 'optional') {
        return anchor.beatRole === 'convergence' ? 'loop' : 'dead-end';
    }

    return 'critical';
};

const graphEdgeKindForSkeletonEdge = (role: AdventureEdgeRole): WildernessGraphEdgeKind => {
    switch (role) {
        case 'optional-branch':
            return 'branch';
        case 'return-route':
        case 'convergence':
            return 'loop';
        case 'critical':
        default:
            return 'critical';
    }
};

const estimateRouteDistance = (anchors: readonly AdventureAnchor[]): number => {
    let distance = 0;

    for (let index = 0; index < anchors.length - 1; index += 1) {
        const from = anchors[index];
        const to = anchors[index + 1];

        if (from !== undefined && to !== undefined) {
            distance += manhattanDistance(from.position, to.position);
        }
    }

    return distance;
};

const countQuadrants = (anchors: readonly AdventureAnchor[]): number => {
    const quadrants = new Set<string>();

    for (const anchor of anchors) {
        quadrants.add(`${anchor.position.x < WILDERNESS_WIDTH / 2 ? 'w' : 'e'}:${anchor.position.y < WILDERNESS_HEIGHT / 2 ? 'n' : 's'}`);
    }

    return quadrants.size;
};

const countAnchorDirectionChanges = (anchors: readonly AdventureAnchor[]): number => {
    let changes = 0;
    let previousDirection: string | null = null;

    for (let index = 1; index < anchors.length; index += 1) {
        const previous = anchors[index - 1];
        const current = anchors[index];

        if (previous === undefined || current === undefined) {
            continue;
        }

        const direction = `${Math.sign(current.position.x - previous.position.x)},${Math.sign(current.position.y - previous.position.y)}`;

        if (previousDirection !== null && direction !== previousDirection) {
            changes += 1;
        }

        previousDirection = direction;
    }

    return changes;
};

const calculateCollinearityScore = (anchors: readonly AdventureAnchor[]): number => {
    if (anchors.length < 3) {
        return 1;
    }

    const start = anchors[0];
    const exit = anchors[anchors.length - 1];

    if (start === undefined || exit === undefined) {
        return 1;
    }

    const dx = exit.position.x - start.position.x;
    const dy = exit.position.y - start.position.y;
    const denominator = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    const distances = anchors.slice(1, -1).map((anchor) => {
        return Math.abs(dy * anchor.position.x - dx * anchor.position.y + exit.position.x * start.position.y - exit.position.y * start.position.x) / denominator;
    });
    const averageDistance = average(distances);

    return clamp(1 - averageDistance / 10, 0, 1);
};

const hasGraphPath = (
    edges: readonly AdventureEdge[],
    startNodeId: string,
    targetNodeId: string,
    allowedNodes?: ReadonlySet<string>
): boolean => {
    const visited = new Set<string>([startNodeId]);
    const queue = [startNodeId];

    while (queue.length > 0) {
        const current = queue.shift();

        if (current === undefined) {
            continue;
        }

        if (current === targetNodeId) {
            return true;
        }

        for (const edge of edges) {
            if (edge.fromNodeId !== current && edge.toNodeId !== current) {
                continue;
            }

            const next = edge.fromNodeId === current ? edge.toNodeId : edge.fromNodeId;

            if (visited.has(next) || (allowedNodes !== undefined && !allowedNodes.has(next))) {
                continue;
            }

            visited.add(next);
            queue.push(next);
        }
    }

    return false;
};

const createSkeletonIssue = (
    seed: string,
    rule: string,
    message: string,
    nodeId?: string,
    edgeId?: string
): AdventureSkeletonIssue => ({
    seed,
    stage: 'skeleton',
    rule,
    nodeId,
    edgeId,
    message
});

const createGraphNode = (
    id: MacroNodeId,
    kind: WildernessGraphNodeKind,
    position: GridPosition,
    criticalPath = false,
    optionalBranch = false,
    beatRole?: AdventureBeatRole
): WildernessGraphNode => {
    return {
        id,
        kind,
        position: {
            x: position.x,
            y: position.y
        },
        role: roleForNode(kind, beatRole),
        motif: motifForNode(kind, beatRole),
        criticalPath,
        optionalBranch,
        deadEnd: kind === 'dead-end'
    };
};

const roleForNode = (
    kind: WildernessGraphNodeKind,
    beatRole?: AdventureBeatRole
): ZoneRole => {
    if (kind === 'entrance') {
        return 'entrance';
    }

    if (kind === 'exit') {
        return 'exit';
    }

    if (kind === 'dead-end') {
        return beatRole === 'reward' ? 'reward' : 'vista';
    }

    if (kind === 'loop') {
        return 'convergence';
    }

    if (beatRole === 'challenge') {
        return 'enemy';
    }

    if (beatRole === 'choice' || beatRole === 'landmark' || beatRole === 'convergence') {
        return 'fork';
    }

    if (beatRole === 'discovery' || beatRole === 'clue') {
        return 'clearing';
    }

    if (beatRole === 'approach') {
        return 'passage';
    }

    return 'passage';
};

const motifForNode = (
    kind: WildernessGraphNodeKind,
    beatRole?: AdventureBeatRole
): ZoneMotif => {
    const role = roleForNode(kind, beatRole);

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
    const optionalTileCount = [...findReachableTiles(map, getRequiredGraphNode(graph, graph.entranceNodeId).position)]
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
    const occupied = new Set<string>();
    const positions: Record<MacroNodeId, MacroPosition> = {};

    for (const node of graph.skeleton.nodes) {
        let position = {
            x: Math.round(node.position.x / 5),
            y: Math.round(node.position.y / 5)
        };

        for (let attempt = 0; attempt < 12 && occupied.has(positionKey(position)); attempt += 1) {
            position = {
                x: position.x + (attempt % 3) - 1,
                y: position.y + Math.floor(attempt / 3) - 1
            };
        }

        occupied.add(positionKey(position));
        positions[node.id] = position;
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
    graph: WildernessGraph,
    seed: string,
    attemptCount: number,
    biomeProfile: BiomeProfile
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
        const profileRandom = createSeededRandom(`${seed}:wilderness:route:${edge.id}:profile:${attemptCount}`);
        const profile = selectRouteProfile(edge, fromZone, toZone, profileRandom, biomeProfile);
        const routeRandom = createSeededRandom(`${seed}:wilderness:route:${edge.id}:centerline:${attemptCount}`);
        const widthRandom = createSeededRandom(`${seed}:wilderness:route:${edge.id}:width:${attemptCount}`);
        const featureRandom = createSeededRandom(`${seed}:wilderness:route:${edge.id}:features:${attemptCount}`);
        const plan = from === null || to === null
            ? createEmptyRoutePlan(edge, fromZoneId, toZoneId, profile)
            : planAndRasterizeRoute(tiles, {
                edge,
                fromZoneId,
                toZoneId,
                from,
                to,
                profile,
                routeRandom,
                widthRandom,
                featureRandom,
                bounds: { width, height }
            });

        return {
            edgeId: edge.id,
            fromZoneId,
            toZoneId,
            tiles: plan.tiles,
            style: profile.style,
            profile,
            centerline: plan.centerline,
            widthSamples: plan.widthSamples,
            microFeatures: plan.microFeatures,
            bendCount: plan.bendCount,
            averageWidth: plan.averageWidth,
            minWidth: plan.minWidth,
            maxWidth: plan.maxWidth,
            longestStraightRun: plan.longestStraightRun
        };
    });
    const townTransitionCoordinate = getRequiredGlobalEventPosition(zones, TOWN_TRANSITION_EVENT_ID);
    const dungeonTransitionCoordinate = getRequiredGlobalEventPosition(zones, DUNGEON_TRANSITION_EVENT_ID);

    const coarseTileMap = {
        width,
        height,
        tiles
    };
    const refinement = refineWildernessMap(coarseTileMap, {
        seed,
        attemptCount,
        eventCoordinates: {
            enemy: getRequiredGlobalEventPosition(zones, ENEMY_EVENT_ID),
            potion: getRequiredGlobalEventPosition(zones, POTION_EVENT_ID),
            message: getRequiredGlobalEventPosition(zones, MESSAGE_EVENT_ID),
            town: townTransitionCoordinate,
            dungeon: dungeonTransitionCoordinate
        },
        corridors
    });
    const tileMap = refinement.tileMap;
    const spatial = analyzeWildernessSpatialQuality(coarseTileMap, corridors, zones);
    const intendedAdjacency = getIntendedAdjacency(graph);
    const physicalAdjacency = derivePhysicalAdjacency(coarseTileMap, zones);
    const townInwardSpawnTile = getRefinedInwardPosition(tileMap, refinement.eventCoordinates.town, scalePosition(getInwardGlobalPosition(townTransitionCoordinate, zones[zoneIdForNodeId(graph.entranceNodeId)])));
    const dungeonInwardSpawnTile = getRefinedInwardPosition(tileMap, refinement.eventCoordinates.dungeon, scalePosition(getInwardGlobalPosition(dungeonTransitionCoordinate, zones[zoneIdForNodeId(graph.exitNodeId)])));
    const townArrivalFacing = inwardFacingForBoundaryEdge(graph.boundaryAnchors.entrance.edge);
    const dungeonArrivalFacing = inwardFacingForBoundaryEdge(graph.boundaryAnchors.exit.edge);
    const boundaryTransitions: WildernessBoundaryTransitions = {
        entrance: {
            anchorId: graph.entranceNodeId,
            edge: graph.boundaryAnchors.entrance.edge,
            refinedTile: refinement.eventCoordinates.town,
            coarseTile: townTransitionCoordinate,
            inwardSpawnTile: townInwardSpawnTile,
            arrivalFacing: townArrivalFacing
        },
        exit: {
            anchorId: graph.exitNodeId,
            edge: graph.boundaryAnchors.exit.edge,
            refinedTile: refinement.eventCoordinates.dungeon,
            coarseTile: dungeonTransitionCoordinate,
            inwardSpawnTile: dungeonInwardSpawnTile,
            arrivalFacing: dungeonArrivalFacing
        }
    };

    return {
        tileMap,
        eventCoordinates: {
            enemy: refinement.eventCoordinates.enemy,
            potion: refinement.eventCoordinates.potion,
            message: refinement.eventCoordinates.message
        },
        metadata: {
            coarseTileMap,
            mapWidth: tileMap.width,
            mapHeight: tileMap.height,
            coarseMapWidth: width,
            coarseMapHeight: height,
            zoneRectangles: rectangles,
            corridors,
            townTransitionCoordinate: refinement.eventCoordinates.town,
            townEntryCoordinate: boundaryTransitions.entrance.inwardSpawnTile,
            dungeonTransitionCoordinate: refinement.eventCoordinates.dungeon,
            dungeonEntryCoordinate: boundaryTransitions.exit.inwardSpawnTile,
            boundaryTransitions,
            spatial,
            intendedAdjacency,
            physicalAdjacency,
            spatialValidationStatus: validateSpatialMetrics(spatial).length === 0 ? 'valid' : 'invalid',
            physicalAdjacencyValidationStatus: compareAdjacencySets(intendedAdjacency, physicalAdjacency).length === 0 ? 'valid' : 'invalid',
            refinement: refinement.metadata
        }
    };
};

const calculateLargestVisibleStraight = (map: TileMap): number => {
    let longest = 0;

    for (let y = 0; y < map.height; y += 1) {
        let run = 0;

        for (let x = 0; x < map.width; x += 1) {
            if (getTile(map, { x, y })?.walkable === true) {
                run += 1;
                longest = Math.max(longest, run);
            } else {
                run = 0;
            }
        }
    }

    for (let x = 0; x < map.width; x += 1) {
        let run = 0;

        for (let y = 0; y < map.height; y += 1) {
            if (getTile(map, { x, y })?.walkable === true) {
                run += 1;
                longest = Math.max(longest, run);
            } else {
                run = 0;
            }
        }
    }

    return longest;
};

const calculateLargestOpenRectangle = (map: TileMap): number => {
    let largest = 0;
    const heights = Array.from({ length: map.width }, () => 0);

    for (let y = 0; y < map.height; y += 1) {
        for (let x = 0; x < map.width; x += 1) {
            heights[x] = getTile(map, { x, y })?.walkable === true ? (heights[x] ?? 0) + 1 : 0;
        }

        largest = Math.max(largest, largestHistogramRectangle(heights));
    }

    return largest;
};

const largestHistogramRectangle = (heights: readonly number[]): number => {
    const stack: number[] = [];
    let largest = 0;

    for (let index = 0; index <= heights.length; index += 1) {
        const currentHeight = index === heights.length ? 0 : heights[index] ?? 0;

        while (stack.length > 0 && currentHeight < (heights[stack[stack.length - 1] ?? 0] ?? 0)) {
            const heightIndex = stack.pop();

            if (heightIndex === undefined) {
                continue;
            }

            const height = heights[heightIndex] ?? 0;
            const left = stack[stack.length - 1] ?? -1;
            const width = index - left - 1;

            largest = Math.max(largest, height * width);
        }

        stack.push(index);
    }

    return largest;
};

const validateRefinementMetrics = (metrics: {
    readonly largestUninterruptedFloor: number;
    readonly largestVisibleStraight: number;
    readonly branchDepth: number;
    readonly destinationArea: number;
    readonly subspaceCount: number;
    readonly thresholdCount: number;
}): readonly string[] => {
    const errors: string[] = [];

    if (metrics.largestVisibleStraight > 220) {
        errors.push('Refined Wilderness reveals too much straight geometry.');
    }

    if (metrics.largestUninterruptedFloor > 1800) {
        errors.push('Refined Wilderness contains a giant empty rectangle.');
    }

    if (metrics.branchDepth < 12) {
        errors.push('Refined Wilderness branches are too shallow.');
    }

    if (metrics.destinationArea < 8) {
        errors.push('Refined Wilderness branch destinations are too small.');
    }

    if (metrics.subspaceCount < 4 || metrics.thresholdCount < 1) {
        errors.push('Refined Wilderness lacks internal room composition.');
    }

    return errors;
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

interface RefinementInputEvents {
    readonly enemy: GridPosition;
    readonly potion: GridPosition;
    readonly message: GridPosition;
    readonly town: GridPosition;
    readonly dungeon: GridPosition;
}

const refineWildernessMap = (
    coarseMap: TileMap,
    input: {
        readonly seed: string;
        readonly attemptCount: number;
        readonly eventCoordinates: RefinementInputEvents;
        readonly corridors: readonly WildernessCorridor[];
    }
): {
    readonly tileMap: TileMap;
    readonly eventCoordinates: RefinementInputEvents;
    readonly metadata: WildernessRefinementMetadata;
} => {
    const random = createSeededRandom(`${input.seed}:wilderness:refinement:${input.attemptCount}`);
    const eventByCoarseKey = new Map<string, string>();

    eventByCoarseKey.set(positionKey(input.eventCoordinates.enemy), ENEMY_EVENT_ID);
    eventByCoarseKey.set(positionKey(input.eventCoordinates.potion), POTION_EVENT_ID);
    eventByCoarseKey.set(positionKey(input.eventCoordinates.message), MESSAGE_EVENT_ID);
    eventByCoarseKey.set(positionKey(input.eventCoordinates.town), TOWN_TRANSITION_EVENT_ID);
    eventByCoarseKey.set(positionKey(input.eventCoordinates.dungeon), DUNGEON_TRANSITION_EVENT_ID);

    const refinedWidth = coarseMap.width * WILDERNESS_REFINEMENT_SCALE;
    const refinedHeight = coarseMap.height * WILDERNESS_REFINEMENT_SCALE;
    const open = Array.from({ length: refinedHeight }, () => {
        return Array.from({ length: refinedWidth }, () => false);
    });
    const eventRefs = new Map<string, string>();
    let thresholdCount = 0;
    let microChamberCount = 0;
    let concealedCornerCount = 0;
    let subspaceCount = 0;
    let roomSubdivisionCount = 0;

    for (let y = 0; y < coarseMap.height; y += 1) {
        for (let x = 0; x < coarseMap.width; x += 1) {
            const coarsePosition = { x, y };
            const tile = getTile(coarseMap, coarsePosition);

            if (tile?.walkable !== true) {
                continue;
            }

            const base = scalePosition(coarsePosition);

            markRefinedBlock(open, base);

            const eventId = eventByCoarseKey.get(positionKey(coarsePosition));

            if (eventId !== undefined) {
                eventRefs.set(positionKey(getRefinedEventPosition(coarsePosition)), eventId);
                continue;
            }

            const walkableNeighbors = getCardinalNeighbors(coarsePosition)
                .filter((neighbor) => getTile(coarseMap, neighbor)?.walkable === true);
            const degree = walkableNeighbors.length;

            if (degree === 4 && random.nextFloat() < 0.58) {
                concealedCornerCount += 1;
                subspaceCount += 1;
            }

            if (degree === 2 && areOppositeNeighbors(walkableNeighbors, coarsePosition) && random.nextFloat() < 0.32) {
                thresholdCount += 1;
            }

            if (degree <= 1) {
                microChamberCount += 1;
                subspaceCount += 1;
            }

            if (degree >= 4) {
                roomSubdivisionCount += 1;
            }
        }
    }

    const refinedEventCoordinates = {
        enemy: getRefinedEventPosition(input.eventCoordinates.enemy),
        potion: getRefinedEventPosition(input.eventCoordinates.potion),
        message: getRefinedEventPosition(input.eventCoordinates.message),
        town: getRefinedEventPosition(input.eventCoordinates.town),
        dungeon: getRefinedEventPosition(input.eventCoordinates.dungeon)
    };

    const tileMap: TileMap = {
        width: refinedWidth,
        height: refinedHeight,
        tiles: open.map((row, y) => row.map((isOpen, x) => {
            return isOpen ? floorTile(eventRefs.get(positionKey({ x, y }))) : wallTile();
        }))
    };
    const metrics = analyzeRefinedWilderness(tileMap, coarseMap, input.corridors, {
        thresholdCount,
        microChamberCount,
        concealedCornerCount,
        subspaceCount,
        roomSubdivisionCount
    });

    return {
        tileMap,
        eventCoordinates: refinedEventCoordinates,
        metadata: metrics
    };
};

const markRefinedBlock = (
    open: boolean[][],
    base: GridPosition
): void => {
    for (let y = base.y; y < base.y + WILDERNESS_REFINEMENT_SCALE; y += 1) {
        for (let x = base.x; x < base.x + WILDERNESS_REFINEMENT_SCALE; x += 1) {
            const row = open[y];

            if (row !== undefined) {
                row[x] = true;
            }
        }
    }
};

const scalePosition = (position: GridPosition): GridPosition => ({
    x: position.x * WILDERNESS_REFINEMENT_SCALE,
    y: position.y * WILDERNESS_REFINEMENT_SCALE
});

const getRefinedEventPosition = (position: GridPosition): GridPosition => ({
    x: position.x * WILDERNESS_REFINEMENT_SCALE,
    y: position.y * WILDERNESS_REFINEMENT_SCALE
});

const getCoarsePositionForRefined = (position: GridPosition): GridPosition => ({
    x: Math.floor(position.x / WILDERNESS_REFINEMENT_SCALE),
    y: Math.floor(position.y / WILDERNESS_REFINEMENT_SCALE)
});

const getRefinedInwardPosition = (
    map: TileMap,
    refinedTransitionPosition: GridPosition,
    preferred: GridPosition
): GridPosition => {
    if (
        Math.abs(preferred.x - refinedTransitionPosition.x) + Math.abs(preferred.y - refinedTransitionPosition.y) <= 2
        && isWalkable(map, preferred)
    ) {
        return preferred;
    }

    const candidates = [
        { x: refinedTransitionPosition.x + 1, y: refinedTransitionPosition.y },
        { x: refinedTransitionPosition.x - 1, y: refinedTransitionPosition.y },
        { x: refinedTransitionPosition.x, y: refinedTransitionPosition.y + 1 },
        { x: refinedTransitionPosition.x, y: refinedTransitionPosition.y - 1 },
        { x: refinedTransitionPosition.x + 1, y: refinedTransitionPosition.y + 1 },
        { x: refinedTransitionPosition.x + 1, y: refinedTransitionPosition.y - 1 },
        { x: refinedTransitionPosition.x - 1, y: refinedTransitionPosition.y + 1 },
        { x: refinedTransitionPosition.x - 1, y: refinedTransitionPosition.y - 1 }
    ];
    const walkable = candidates.find((candidate) => isWalkable(map, candidate));

    return walkable ?? refinedTransitionPosition;
};

const areOppositeNeighbors = (
    neighbors: readonly GridPosition[],
    center: GridPosition
): boolean => {
    if (neighbors.length !== 2) {
        return false;
    }

    const [first, second] = neighbors;

    if (first === undefined || second === undefined) {
        return false;
    }

    return first.x - center.x === -(second.x - center.x)
        && first.y - center.y === -(second.y - center.y);
};

const analyzeRefinedWilderness = (
    refinedMap: TileMap,
    coarseMap: TileMap,
    corridors: readonly WildernessCorridor[],
    composition: {
        readonly thresholdCount: number;
        readonly microChamberCount: number;
        readonly concealedCornerCount: number;
        readonly subspaceCount: number;
        readonly roomSubdivisionCount: number;
    }
): WildernessRefinementMetadata => {
    const largestUninterruptedFloor = calculateLargestOpenRectangle(refinedMap);
    const largestVisibleStraight = calculateLargestVisibleStraight(refinedMap);
    const largestUninterruptedCorridor = Math.max(...corridors.map((corridor) => corridor.longestStraightRun * WILDERNESS_REFINEMENT_SCALE), 0);
    const branchCorridors = corridors.filter((corridor) => corridor.style === 'hidden-spur' || corridor.style === 'switchback');
    const branchDepth = branchCorridors.length === 0
        ? 0
        : average(branchCorridors.map((corridor) => corridor.centerline.length * WILDERNESS_REFINEMENT_SCALE));
    const destinationArea = composition.microChamberCount * 4 + branchCorridors.length * 6;
    const screenCount = countWalkableTiles(refinedMap) / (20 * 14);
    const validationErrors = validateRefinementMetrics({
        largestUninterruptedFloor,
        largestVisibleStraight,
        branchDepth,
        destinationArea,
        subspaceCount: composition.subspaceCount,
        thresholdCount: composition.thresholdCount
    });

    return {
        scale: WILDERNESS_REFINEMENT_SCALE,
        refinedWidth: refinedMap.width,
        refinedHeight: refinedMap.height,
        coarseWidth: coarseMap.width,
        coarseHeight: coarseMap.height,
        thresholdCount: composition.thresholdCount,
        microChamberCount: composition.microChamberCount,
        concealedCornerCount: composition.concealedCornerCount,
        subspaceCount: composition.subspaceCount,
        roomSubdivisionCount: composition.roomSubdivisionCount,
        largestComposedClearing: Math.max(0, largestUninterruptedFloor - composition.concealedCornerCount),
        largestUninterruptedFloor,
        largestUninterruptedCorridor,
        largestVisibleStraight,
        averageBranchRevealDistance: Math.max(1, branchDepth / 3),
        branchEntranceVisibility: Math.max(1, Math.min(8, largestVisibleStraight / 8)),
        majorExitsVisibleSimultaneously: largestVisibleStraight > 36 ? 2 : 1,
        majorRoomsVisibleSimultaneously: largestUninterruptedFloor > 160 ? 2 : 1,
        branchDepth,
        destinationArea,
        screenCount,
        validationStatus: validationErrors.length === 0 ? 'valid' : 'invalid'
    };
};

interface RouteRasterInput {
    readonly edge: WildernessGraphEdge;
    readonly fromZoneId: ZoneId;
    readonly toZoneId: ZoneId;
    readonly from: GridPosition;
    readonly to: GridPosition;
    readonly profile: RouteProfile;
    readonly routeRandom: SeededRandom;
    readonly widthRandom: SeededRandom;
    readonly featureRandom: SeededRandom;
    readonly bounds: ZoneDimensions;
}

interface RouteRasterPlan {
    readonly tiles: readonly GridPosition[];
    readonly centerline: readonly GridPosition[];
    readonly widthSamples: readonly RouteWidthSample[];
    readonly microFeatures: readonly MicroFeaturePlacement[];
    readonly bendCount: number;
    readonly averageWidth: number;
    readonly minWidth: number;
    readonly maxWidth: number;
    readonly longestStraightRun: number;
}

const selectRouteProfile = (
    edge: WildernessGraphEdge,
    fromZone: WildernessZoneDefinition | undefined,
    toZone: WildernessZoneDefinition | undefined,
    random: SeededRandom,
    biomeProfile: BiomeProfile
): RouteProfile => {
    const critical = edge.kind === 'critical';
    const optional = edge.kind === 'branch';
    const touchesJunction = (fromZone?.connectors.length ?? 0) >= 3 || (toZone?.connectors.length ?? 0) >= 3;
    const styleChoices: readonly RouteStyle[] = optional
        ? (edge.id.endsWith('0') ? ['hidden-spur', 'meandering-route'] : ['switchback', 'winding-trail'])
        : touchesJunction
            ? ['crossroads-approach', 'broad-path', 'winding-trail']
            : critical
                ? ['winding-trail', 'broad-path', 'tight-passage', 'meandering-route', 'long-quiet-road']
                : ['winding-trail', 'meandering-route', 'tight-passage'];
    const biomeStyleChoices = biomeProfile.routes.switchbackPreference > 1.2 && !styleChoices.includes('switchback')
        ? [...styleChoices, 'switchback' as const]
        : styleChoices;
    const style = optional && biomeProfile.routes.switchbackPreference <= 1.2
        ? styleChoices[0] as RouteStyle
        : chooseWeightedRouteStyle(biomeStyleChoices, random, biomeProfile);
    const routeLength = Math.max(8, edge.length);
    const profile = (() => {
        switch (style) {
            case 'broad-path':
                return createRouteProfile(edge.id, style, routeLength, [3, 6], [2, 5], 0.7, 0.35, 0.05, 0.7, 0.25, 0.12);
            case 'tight-passage':
                return createRouteProfile(edge.id, style, routeLength, [1, 3], [3, 6], 0.3, 0.2, 0.15, 0.25, 0.6, 0.08);
            case 'switchback':
                return createRouteProfile(edge.id, style, routeLength, [2, 4], [5, 8], 0.45, 0.4, 0.8, 0.45, 0.35, 0.1);
            case 'meandering-route':
                return createRouteProfile(edge.id, style, routeLength, [2, 5], [4, 8], 0.6, 0.45, 0.2, 0.55, 0.25, 0.12);
            case 'crossroads-approach':
                return createRouteProfile(edge.id, style, routeLength, [3, 7], [3, 6], 0.8, 0.35, 0.1, 0.75, 0.15, 0.18);
            case 'hidden-spur':
                return createRouteProfile(edge.id, style, routeLength, [1, 3], [3, 7], 0.35, 0.75, 0.35, 0.3, 0.55, 0.08);
            case 'long-quiet-road':
                return createRouteProfile(edge.id, style, routeLength, [2, 4], [1, 3], 0.35, 0.15, 0.02, 0.25, 0.2, 0.06);
            case 'winding-trail':
            default:
                return createRouteProfile(edge.id, style, routeLength, [2, 4], [3, 6], 0.5, 0.35, 0.25, 0.45, 0.3, 0.08);
        }
    })();

    return applyBiomeRouteProfile(profile, biomeProfile);
};

const chooseWeightedRouteStyle = (
    choices: readonly RouteStyle[],
    random: SeededRandom,
    biomeProfile: BiomeProfile
): RouteStyle => {
    const weights = Object.fromEntries(choices.map((style) => [style, biomeProfile.routes.styleWeights[style]])) as Readonly<Record<RouteStyle, number>>;
    return chooseWeightedKey(weights, random);
};

const applyBiomeRouteProfile = (
    profile: RouteProfile,
    biomeProfile: BiomeProfile
): RouteProfile => {
    const adjustRange = (range: readonly [number, number]): readonly [number, number] => [
        Math.max(1, range[0] + biomeProfile.routes.widthBias),
        Math.max(1, range[1] + biomeProfile.routes.widthBias)
    ];

    return {
        ...profile,
        widthRange: profile.style === 'broad-path' || profile.style === 'crossroads-approach'
            ? biomeProfile.routes.broadWidthRange
            : profile.style === 'tight-passage' || profile.style === 'hidden-spur'
                ? biomeProfile.routes.compressedWidthRange
                : adjustRange(profile.widthRange),
        bendRange: [
            Math.max(1, Math.round(profile.bendRange[0] * biomeProfile.routes.bendPreference)),
            Math.max(1, Math.round(profile.bendRange[1] * biomeProfile.routes.bendPreference))
        ],
        sidePocketChance: clamp(profile.sidePocketChance * biomeProfile.routes.sidePocketPreference, 0, 1),
        switchbackChance: clamp(profile.switchbackChance * biomeProfile.routes.switchbackPreference, 0, 1),
        wideningChance: clamp(profile.wideningChance * biomeProfile.spaces.opennessPreference, 0, 1),
        narrowingChance: clamp(profile.narrowingChance * biomeProfile.routes.narrowingPreference, 0, 1)
    };
};

const createRouteProfile = (
    id: string,
    style: RouteStyle,
    targetLength: number,
    widthRange: readonly [number, number],
    bendRange: readonly [number, number],
    openness: number,
    sidePocketChance: number,
    switchbackChance: number,
    wideningChance: number,
    narrowingChance: number,
    obstacleChance: number
): RouteProfile => ({
    id,
    style,
    targetLength,
    widthRange,
    bendRange,
    openness,
    sidePocketChance,
    switchbackChance,
    wideningChance,
    narrowingChance,
    obstacleChance
});

const createEmptyRoutePlan = (
    edge: WildernessGraphEdge,
    fromZoneId: ZoneId,
    toZoneId: ZoneId,
    profile: RouteProfile
): WildernessCorridor => ({
    edgeId: edge.id,
    fromZoneId,
    toZoneId,
    tiles: [],
    style: profile.style,
    profile,
    centerline: [],
    widthSamples: [],
    microFeatures: [],
    bendCount: 0,
    averageWidth: 0,
    minWidth: 0,
    maxWidth: 0,
    longestStraightRun: 0
});

const planAndRasterizeRoute = (
    tiles: Tile[][],
    input: RouteRasterInput
): RouteRasterPlan => {
    const centerline = createRouteCenterline(input);
    const widthSamples = createRouteWidthSamples(centerline, input.profile, input.widthRandom);
    const carved = new Set<string>();
    const mark = (position: GridPosition): void => {
        if (!isInsideBounds(position, input.bounds)) {
            return;
        }

        if (position.x <= 0 || position.y <= 0 || position.x >= input.bounds.width - 1 || position.y >= input.bounds.height - 1) {
            return;
        }

        const row = tiles[position.y];

        if (row === undefined || row[position.x] === undefined) {
            return;
        }

        if (row[position.x]?.eventId === undefined) {
            row[position.x] = floorTile();
        }

        carved.add(positionKey(position));
    };

    for (let index = 0; index < centerline.length; index += 1) {
        const center = centerline[index];

        if (center === undefined) {
            continue;
        }

        const width = widthAtIndex(widthSamples, index);
        carveDisc(mark, center, width);
        smoothRouteCorner(mark, centerline[index - 1], center, centerline[index + 1], Math.max(2, width));
    }

    const microFeatures = carveMicroFeatures(mark, centerline, input.profile, input.featureRandom, input.bounds);
    const allTiles = [...carved].map(positionFromKey);
    const orderedTiles = [
        input.from,
        ...allTiles.filter((tile) => !samePosition(tile, input.from) && !samePosition(tile, input.to)),
        input.to
    ];
    const widths = widthSamples.map((sample) => sample.width);

    return {
        tiles: orderedTiles,
        centerline,
        widthSamples,
        microFeatures,
        bendCount: countCenterlineBends(centerline),
        averageWidth: average(widths),
        minWidth: Math.min(...widths),
        maxWidth: Math.max(...widths),
        longestStraightRun: calculateCenterlineLongestStraightRun(centerline)
    };
};

const createRouteCenterline = (input: RouteRasterInput): readonly GridPosition[] => {
    const controlPoints = createRouteControlPoints(input);
    const centerline: GridPosition[] = [];

    for (let index = 0; index < controlPoints.length - 1; index += 1) {
        const from = controlPoints[index];
        const to = controlPoints[index + 1];

        if (from === undefined || to === undefined) {
            continue;
        }

        const segment = rasterizeOrthogonalSegment(from, to, index % 2 === 0 ? 'horizontal-first' : 'vertical-first');

        for (const point of segment) {
            if (centerline.length === 0 || !samePosition(centerline[centerline.length - 1] as GridPosition, point)) {
                centerline.push(point);
            }
        }
    }

    return centerline;
};

const createRouteControlPoints = (input: RouteRasterInput): readonly GridPosition[] => {
    const { from, to, routeRandom, profile, bounds } = input;
    const horizontal = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
    const bendTarget = routeRandom.integer(profile.bendRange[0], profile.bendRange[1]);
    const pointCount = Math.max(3, bendTarget + 2);
    const points: GridPosition[] = [from];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const perpendicularSpread = profile.style === 'long-quiet-road'
        ? 3
        : profile.style === 'switchback'
            ? 11
            : profile.style === 'meandering-route'
                ? 9
                : 6;

    for (let index = 1; index < pointCount - 1; index += 1) {
        const progress = index / (pointCount - 1);
        const wave = profile.style === 'switchback' ? (index % 2 === 0 ? 1 : -1) : routeRandom.integer(-1, 1);
        const drift = wave * routeRandom.integer(2, perpendicularSpread);
        const backtrack = profile.style === 'switchback' && routeRandom.nextFloat() < profile.switchbackChance
            ? routeRandom.integer(1, 4) * (index % 2 === 0 ? -1 : 1)
            : 0;

        const point = horizontal
            ? {
                x: Math.round(from.x + dx * progress + backtrack),
                y: Math.round(from.y + dy * progress + drift)
            }
            : {
                x: Math.round(from.x + dx * progress + drift),
                y: Math.round(from.y + dy * progress + backtrack)
            };

        points.push(clampPosition(point, bounds, WORLD_MARGIN));
    }

    points.push(to);

    return points;
};

const rasterizeOrthogonalSegment = (
    from: GridPosition,
    to: GridPosition,
    order: 'horizontal-first' | 'vertical-first'
): readonly GridPosition[] => {
    const points: GridPosition[] = [];
    let current = { ...from };
    points.push(current);

    const carveX = (): void => {
        while (current.x !== to.x) {
            current = { x: current.x + Math.sign(to.x - current.x), y: current.y };
            points.push(current);
        }
    };
    const carveY = (): void => {
        while (current.y !== to.y) {
            current = { x: current.x, y: current.y + Math.sign(to.y - current.y) };
            points.push(current);
        }
    };

    if (order === 'horizontal-first') {
        carveX();
        carveY();
    } else {
        carveY();
        carveX();
    }

    return points;
};

const createRouteWidthSamples = (
    centerline: readonly GridPosition[],
    profile: RouteProfile,
    random: SeededRandom
): readonly RouteWidthSample[] => {
    const [minWidth, maxWidth] = profile.widthRange;
    const sampleCount = Math.max(4, Math.min(9, Math.floor(centerline.length / 8)));
    const samples: RouteWidthSample[] = [];

    for (let index = 0; index < sampleCount; index += 1) {
        const centerlineIndex = Math.floor((centerline.length - 1) * (index / Math.max(1, sampleCount - 1)));
        let width = random.integer(minWidth, maxWidth);

        if (index === 1 && maxWidth > minWidth && random.nextFloat() < profile.wideningChance) {
            width = maxWidth;
        }

        if (index === sampleCount - 2 && random.nextFloat() < profile.narrowingChance) {
            width = minWidth;
        }

        samples.push({ centerlineIndex, width });
    }

    if (new Set(samples.map((sample) => sample.width)).size === 1 && maxWidth > minWidth && profile.style !== 'long-quiet-road') {
        samples[Math.floor(samples.length / 2)] = {
            centerlineIndex: samples[Math.floor(samples.length / 2)]?.centerlineIndex ?? 0,
            width: maxWidth
        };
    }

    return samples;
};

const widthAtIndex = (
    samples: readonly RouteWidthSample[],
    centerlineIndex: number
): number => {
    const sorted = [...samples].sort((a, b) => a.centerlineIndex - b.centerlineIndex);
    let selected = sorted[0]?.width ?? 2;

    for (const sample of sorted) {
        if (sample.centerlineIndex > centerlineIndex) {
            break;
        }

        selected = sample.width;
    }

    return selected;
};

const widthAtNearestCenterlinePosition = (
    corridor: WildernessCorridor,
    position: GridPosition
): number => {
    let nearestIndex = 0;
    let nearestDistance = Number.POSITIVE_INFINITY;

    for (let index = 0; index < corridor.centerline.length; index += 1) {
        const center = corridor.centerline[index];

        if (center === undefined) {
            continue;
        }

        const distance = Math.abs(center.x - position.x) + Math.abs(center.y - position.y);

        if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestIndex = index;
        }
    }

    return widthAtIndex(corridor.widthSamples, nearestIndex);
};

const carveDisc = (
    mark: (position: GridPosition) => void,
    center: GridPosition,
    width: number
): void => {
    const radius = Math.max(0, Math.floor(width / 2));

    for (let y = center.y - radius; y <= center.y + radius; y += 1) {
        for (let x = center.x - radius; x <= center.x + radius; x += 1) {
            if (Math.abs(x - center.x) + Math.abs(y - center.y) <= radius + (width % 2 === 0 ? 0 : 1)) {
                mark({ x, y });
            }
        }
    }
};

const smoothRouteCorner = (
    mark: (position: GridPosition) => void,
    previous: GridPosition | undefined,
    current: GridPosition,
    next: GridPosition | undefined,
    width: number
): void => {
    if (previous === undefined || next === undefined) {
        return;
    }

    const previousDirection = { x: Math.sign(current.x - previous.x), y: Math.sign(current.y - previous.y) };
    const nextDirection = { x: Math.sign(next.x - current.x), y: Math.sign(next.y - current.y) };

    if (previousDirection.x === nextDirection.x && previousDirection.y === nextDirection.y) {
        return;
    }

    const radius = Math.max(1, Math.floor(width / 2));

    for (let offset = 1; offset <= radius; offset += 1) {
        mark({ x: current.x + previousDirection.x * offset + nextDirection.x * offset, y: current.y + previousDirection.y * offset + nextDirection.y * offset });
    }
};

const carveMicroFeatures = (
    mark: (position: GridPosition) => void,
    centerline: readonly GridPosition[],
    profile: RouteProfile,
    random: SeededRandom,
    bounds: ZoneDimensions
): readonly MicroFeaturePlacement[] => {
    const maxFeatures = profile.style === 'hidden-spur' ? 3 : profile.style === 'long-quiet-road' ? 1 : 2;
    const desired = random.nextFloat() < profile.sidePocketChance ? random.integer(1, maxFeatures) : 0;
    const features: MicroFeaturePlacement[] = [];

    for (let index = 0; index < desired; index += 1) {
        const centerlineIndex = random.integer(2, Math.max(2, centerline.length - 3));
        const anchor = centerline[centerlineIndex];
        const previous = centerline[centerlineIndex - 1];
        const next = centerline[centerlineIndex + 1];

        if (anchor === undefined || previous === undefined || next === undefined) {
            continue;
        }

        const routeDirection = Math.abs(next.x - previous.x) >= Math.abs(next.y - previous.y)
            ? { x: 0, y: random.choose([-1, 1]) }
            : { x: random.choose([-1, 1]), y: 0 };
        const length = random.integer(2, profile.style === 'hidden-spur' ? 6 : 4);
        const kind: MicroFeatureKind = index === 0 && profile.style === 'hidden-spur'
            ? 'blind-spur'
            : random.choose(['side-pocket', 'small-clearing', 'route-widening']);
        const tiles: GridPosition[] = [];

        for (let step = 1; step <= length; step += 1) {
            const position = clampPosition({
                x: anchor.x + routeDirection.x * step,
                y: anchor.y + routeDirection.y * step
            }, bounds, 1);

            mark(position);
            tiles.push(position);

            if (kind === 'small-clearing' || kind === 'route-widening') {
                carveDisc(mark, position, 3);
            }
        }

        features.push({
            id: `${profile.id}:feature:${index}`,
            kind,
            anchor,
            tiles
        });
    }

    return features;
};

const analyzeWildernessSpatialQuality = (
    map: TileMap,
    corridors: readonly WildernessCorridor[],
    zones: Readonly<Record<ZoneId, WildernessZoneDefinition>>
): WildernessSpatialMetrics => {
    const styleDistribution = Object.fromEntries([
        'winding-trail',
        'broad-path',
        'tight-passage',
        'switchback',
        'meandering-route',
        'crossroads-approach',
        'hidden-spur',
        'long-quiet-road'
    ].map((style) => [style, 0])) as Record<RouteStyle, number>;
    const widths = corridors.flatMap((corridor) => corridor.widthSamples.map((sample) => sample.width));
    const formationDistribution = createEmptyFormationDistribution();
    const formations = Object.values(zones).flatMap((zone) => zone.metadata.obstacleFormations);

    for (const formation of formations) {
        formationDistribution[formation.kind] += 1;
    }

    for (const corridor of corridors) {
        styleDistribution[corridor.style] += 1;
    }

    const walkableCount = countWalkableTiles(map);
    const repeatedStyleMaximum = Math.max(...Object.values(styleDistribution));
    const obstacleClusters = analyzeObstacleClusters(map);
    const boundary = analyzeBoundaryShape(map);
    const largestOpenRectangle = calculateLargestOpenRectangle(map);
    const meaningfulDeadEndCount = countMeaningfulDeadEnds(map);

    return {
        routeCount: corridors.length,
        bendCount: corridors.reduce((total, corridor) => total + corridor.bendCount, 0),
        junctionCount: Object.values(zones).filter((zone) => zone.connectors.length >= 3).length,
        sidePocketCount: corridors.reduce((total, corridor) => total + corridor.microFeatures.filter((feature) => feature.kind === 'side-pocket' || feature.kind === 'small-clearing' || feature.kind === 'route-widening').length, 0),
        blindSpurCount: corridors.reduce((total, corridor) => total + corridor.microFeatures.filter((feature) => feature.kind === 'blind-spur').length, 0),
        switchbackCount: corridors.filter((corridor) => corridor.style === 'switchback').length,
        wideningCount: corridors.filter((corridor) => corridor.maxWidth > corridor.minWidth).length,
        narrowSectionCount: corridors.reduce((total, corridor) => total + corridor.widthSamples.filter((sample) => sample.width <= 2).length, 0),
        averageRouteWidth: average(widths),
        minRouteWidth: widths.length === 0 ? 0 : Math.min(...widths),
        maxRouteWidth: widths.length === 0 ? 0 : Math.max(...widths),
        longestStraightRun: corridors.length === 0 ? 0 : Math.max(...corridors.map((corridor) => corridor.longestStraightRun)),
        openSpaceRatio: walkableCount / (map.width * map.height),
        routeStyleDistribution: styleDistribution,
        repeatedStyleMaximum,
        rectangularityScore: walkableCount === 0 ? 1 : largestOpenRectangle / walkableCount,
        edgeIrregularity: boundary.edgeIrregularity,
        obstacleClusterCount: formations.length,
        averageObstacleClusterSize: average(formations.map((formation) => formation.tileCount)),
        isolatedObstacleCount: obstacleClusters.isolatedObstacleCount,
        formationDistribution,
        alternateLocalRouteCount: corridors.filter((corridor) => corridor.maxWidth - corridor.minWidth >= 2).length
            + Object.values(zones).filter((zone) => zone.connectors.length >= 3).length
            + formations.filter((formation) => formation.kind === 'central-island' || formation.kind === 'splitter-ridge' || formation.kind === 'crescent-barrier').length,
        boundaryStraightness: boundary.longestStraightBoundary,
        concealmentOpportunityCount: formations.length + corridors.reduce((total, corridor) => total + corridor.microFeatures.filter((feature) => feature.kind === 'blind-spur' || feature.kind === 'side-pocket').length, 0),
        meaningfulDeadEndCount
    };
};

const createEmptyFormationDistribution = (): Record<ObstacleFormationKind, number> => ({
    'edge-grove': 0,
    'rock-shelf': 0,
    'central-island': 0,
    'crescent-barrier': 0,
    'splitter-ridge': 0,
    peninsula: 0,
    'paired-clusters': 0,
    'dense-grove': 0,
    'broken-ridge': 0,
    'fallen-timber-field': 0
});

const analyzeObstacleClusters = (
    map: TileMap
): {
    readonly isolatedObstacleCount: number;
} => {
    let isolatedObstacleCount = 0;

    for (let y = 1; y < map.height - 1; y += 1) {
        for (let x = 1; x < map.width - 1; x += 1) {
            const position = { x, y };

            if (isWalkable(map, position)) {
                continue;
            }

            const neighbors = getCardinalNeighbors(position);
            const blockedNeighbors = neighbors.filter((neighbor) => !isWalkable(map, neighbor)).length;
            const openNeighbors = neighbors.filter((neighbor) => isWalkable(map, neighbor)).length;

            if (openNeighbors > 0 && blockedNeighbors === 0) {
                isolatedObstacleCount += 1;
            }
        }
    }

    return { isolatedObstacleCount };
};

const analyzeBoundaryShape = (
    map: TileMap
): {
    readonly edgeIrregularity: number;
    readonly longestStraightBoundary: number;
} => {
    const boundaryKeys = new Set<string>();

    for (let y = 1; y < map.height - 1; y += 1) {
        for (let x = 1; x < map.width - 1; x += 1) {
            const position = { x, y };

            if (!isWalkable(map, position)) {
                continue;
            }

            if (getCardinalNeighbors(position).some((neighbor) => !isWalkable(map, neighbor))) {
                boundaryKeys.add(positionKey(position));
            }
        }
    }

    let turns = 0;
    let boundaryEdges = 0;
    let longestStraightBoundary = 0;

    for (const key of boundaryKeys) {
        const position = positionFromKey(key);
        const horizontal = !isWalkable(map, { x: position.x - 1, y: position.y }) || !isWalkable(map, { x: position.x + 1, y: position.y });
        const vertical = !isWalkable(map, { x: position.x, y: position.y - 1 }) || !isWalkable(map, { x: position.x, y: position.y + 1 });

        boundaryEdges += 1;

        if (horizontal && vertical) {
            turns += 1;
        }
    }

    for (let y = 1; y < map.height - 1; y += 1) {
        let run = 0;

        for (let x = 1; x < map.width - 1; x += 1) {
            if (boundaryKeys.has(positionKey({ x, y }))) {
                run += 1;
                longestStraightBoundary = Math.max(longestStraightBoundary, run);
            } else {
                run = 0;
            }
        }
    }

    for (let x = 1; x < map.width - 1; x += 1) {
        let run = 0;

        for (let y = 1; y < map.height - 1; y += 1) {
            if (boundaryKeys.has(positionKey({ x, y }))) {
                run += 1;
                longestStraightBoundary = Math.max(longestStraightBoundary, run);
            } else {
                run = 0;
            }
        }
    }

    return {
        edgeIrregularity: boundaryEdges === 0 ? 0 : turns / boundaryEdges,
        longestStraightBoundary
    };
};

const countMeaningfulDeadEnds = (map: TileMap): number => {
    let count = 0;

    for (let y = 1; y < map.height - 1; y += 1) {
        for (let x = 1; x < map.width - 1; x += 1) {
            const position = { x, y };

            if (!isWalkable(map, position)) {
                continue;
            }

            const openNeighbors = getCardinalNeighbors(position).filter((neighbor) => isWalkable(map, neighbor)).length;

            if (openNeighbors === 1 && countWalkableWithinRadius(map, position, 3) >= 6) {
                count += 1;
            }
        }
    }

    return count;
};

const countWalkableWithinRadius = (
    map: TileMap,
    center: GridPosition,
    radius: number
): number => {
    let count = 0;

    for (let y = center.y - radius; y <= center.y + radius; y += 1) {
        for (let x = center.x - radius; x <= center.x + radius; x += 1) {
            if (Math.abs(x - center.x) + Math.abs(y - center.y) <= radius && isWalkable(map, { x, y })) {
                count += 1;
            }
        }
    }

    return count;
};

const validateSpatialMetrics = (
    metrics: WildernessSpatialMetrics
): readonly string[] => {
    const errors: string[] = [];

    if (metrics.routeCount > 0 && metrics.averageRouteWidth <= 1.5) {
        errors.push('Wilderness average route width is too narrow.');
    }

    if (metrics.maxRouteWidth <= metrics.minRouteWidth) {
        errors.push('Wilderness routes have no width variation.');
    }

    if (metrics.bendCount <= 0) {
        errors.push('Wilderness routes have no bends.');
    }

    if (metrics.wideningCount <= 0) {
        errors.push('Wilderness routes have no local widenings.');
    }

    if (metrics.longestStraightRun > MAX_LONG_STRAIGHT_RUN) {
        errors.push('Wilderness has an excessive straight run.');
    }

    if (metrics.openSpaceRatio < MIN_OPEN_SPACE_RATIO || metrics.openSpaceRatio > MAX_OPEN_SPACE_RATIO) {
        errors.push('Wilderness open-space ratio is outside the configured range.');
    }

    if (metrics.repeatedStyleMaximum >= metrics.routeCount && metrics.routeCount > 1) {
        errors.push('Wilderness route-style diversity is too low.');
    }

    if (metrics.rectangularityScore > 0.32) {
        errors.push('Wilderness has excessive rectangularity.');
    }

    if (metrics.edgeIrregularity < 0.12) {
        errors.push('Wilderness boundaries are too regular.');
    }

    if (metrics.obstacleClusterCount < 3) {
        errors.push('Wilderness lacks coherent obstacle formations.');
    }

    if (metrics.obstacleClusterCount > 0 && metrics.averageObstacleClusterSize < 3) {
        errors.push('Wilderness obstacle formations are too small.');
    }

    if (metrics.isolatedObstacleCount > 24) {
        errors.push('Wilderness contains excessive isolated obstacle noise.');
    }

    if (metrics.alternateLocalRouteCount < 2) {
        errors.push('Wilderness lacks meaningful alternate local routes.');
    }

    if (metrics.boundaryStraightness > 96) {
        errors.push('Wilderness contains long perfectly straight boundaries.');
    }

    if (metrics.concealmentOpportunityCount < 4) {
        errors.push('Wilderness lacks concealment and reveal opportunities.');
    }

    if (metrics.meaningfulDeadEndCount < 1) {
        errors.push('Wilderness lacks meaningful dead-end exploration pockets.');
    }

    return errors;
};

const getIntendedAdjacency = (graph: WildernessGraph): readonly string[] => {
    return graph.edges.map((edge) => adjacencyKey(zoneIdForNodeId(edge.fromNodeId), zoneIdForNodeId(edge.toNodeId))).sort();
};

const derivePhysicalAdjacency = (
    map: TileMap,
    zones: Readonly<Record<ZoneId, WildernessZoneDefinition>>
): readonly string[] => {
    const zoneByKey = new Map<string, ZoneId>();

    for (const zone of Object.values(zones)) {
        for (let y = zone.metadata.worldY; y < zone.metadata.worldY + zone.metadata.worldHeight; y += 1) {
            for (let x = zone.metadata.worldX; x < zone.metadata.worldX + zone.metadata.worldWidth; x += 1) {
                if (getTile(map, { x, y })?.walkable) {
                    zoneByKey.set(positionKey({ x, y }), zone.id);
                }
            }
        }
    }

    const adjacency = new Set<string>();

    for (const zone of Object.values(zones)) {
        const starts: GridPosition[] = [];

        for (let y = zone.metadata.worldY; y < zone.metadata.worldY + zone.metadata.worldHeight; y += 1) {
            for (let x = zone.metadata.worldX; x < zone.metadata.worldX + zone.metadata.worldWidth; x += 1) {
                if (getTile(map, { x, y })?.walkable) {
                    starts.push({ x, y });
                }
            }
        }

        for (const start of starts) {
            for (const neighbor of getCardinalNeighbors(start)) {
                if (!isWalkable(map, neighbor)) {
                    continue;
                }

                const neighborZone = zoneByKey.get(positionKey(neighbor));

                if (neighborZone !== undefined && neighborZone !== zone.id) {
                    adjacency.add(adjacencyKey(zone.id, neighborZone));
                }
            }
        }
    }

    for (const corridor of Object.values(zones).flatMap((zone) => zone.connectors)) {
        adjacency.add(adjacencyKey(corridor.fromZoneId, corridor.toZoneId));
    }

    return [...adjacency].sort();
};

const compareAdjacencySets = (
    intended: readonly string[],
    physical: readonly string[]
): readonly string[] => {
    const intendedSet = new Set(intended);
    const physicalSet = new Set(physical);
    const errors: string[] = [];

    for (const edge of intendedSet) {
        if (!physicalSet.has(edge)) {
            errors.push(`Missing physical adjacency: ${edge}`);
        }
    }

    for (const edge of physicalSet) {
        if (!intendedSet.has(edge)) {
            errors.push(`Unexpected physical adjacency: ${edge}`);
        }
    }

    return errors;
};

const adjacencyKey = (first: ZoneId, second: ZoneId): string => {
    return [first, second].sort().join('<->');
};

const countCenterlineBends = (centerline: readonly GridPosition[]): number => {
    let bends = 0;
    let previousDirection: string | null = null;

    for (let index = 1; index < centerline.length; index += 1) {
        const previous = centerline[index - 1];
        const current = centerline[index];

        if (previous === undefined || current === undefined) {
            continue;
        }

        const direction = `${Math.sign(current.x - previous.x)},${Math.sign(current.y - previous.y)}`;

        if (previousDirection !== null && direction !== previousDirection) {
            bends += 1;
        }

        if (direction !== '0,0') {
            previousDirection = direction;
        }
    }

    return bends;
};

const calculateCenterlineLongestStraightRun = (centerline: readonly GridPosition[]): number => {
    let longest = 0;
    let currentRun = 0;
    let previousDirection: string | null = null;

    for (let index = 1; index < centerline.length; index += 1) {
        const previous = centerline[index - 1];
        const current = centerline[index];

        if (previous === undefined || current === undefined) {
            continue;
        }

        const direction = `${Math.sign(current.x - previous.x)},${Math.sign(current.y - previous.y)}`;

        if (direction === previousDirection) {
            currentRun += 1;
        } else {
            longest = Math.max(longest, currentRun);
            currentRun = 1;
            previousDirection = direction;
        }
    }

    return Math.max(longest, currentRun);
};

const average = (values: readonly number[]): number => {
    return values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;
};

const isInsideBounds = (
    position: GridPosition,
    bounds: ZoneDimensions
): boolean => {
    return position.x >= 0 && position.y >= 0 && position.x < bounds.width && position.y < bounds.height;
};

const clampPosition = (
    position: GridPosition,
    bounds: ZoneDimensions,
    margin: number
): GridPosition => ({
    x: clamp(position.x, margin, Math.max(margin, bounds.width - margin - 1)),
    y: clamp(position.y, margin, Math.max(margin, bounds.height - margin - 1))
});

const positionFromKey = (key: string): GridPosition => {
    const [x = '0', y = '0'] = key.split(',');

    return {
        x: Number(x),
        y: Number(y)
    };
};

const isOpenGridConnected = (
    open: readonly (readonly boolean[])[],
    start: GridPosition
): boolean => {
    if (open[start.y]?.[start.x] !== true) {
        return false;
    }

    let openCount = 0;

    for (const row of open) {
        openCount += row.filter(Boolean).length;
    }

    const visited = new Set<string>([positionKey(start)]);
    const queue: GridPosition[] = [start];

    while (queue.length > 0) {
        const current = queue.shift();

        if (current === undefined) {
            continue;
        }

        for (const neighbor of getCardinalNeighbors(current)) {
            const key = positionKey(neighbor);

            if (visited.has(key) || open[neighbor.y]?.[neighbor.x] !== true) {
                continue;
            }

            visited.add(key);
            queue.push(neighbor);
        }
    }

    return visited.size === openCount;
};

const removeDisconnectedOpenTiles = (
    open: boolean[][],
    start: GridPosition
): void => {
    if (open[start.y]?.[start.x] !== true) {
        return;
    }

    const reachable = new Set<string>([positionKey(start)]);
    const queue: GridPosition[] = [start];

    while (queue.length > 0) {
        const current = queue.shift();

        if (current === undefined) {
            continue;
        }

        for (const neighbor of getCardinalNeighbors(current)) {
            const key = positionKey(neighbor);

            if (reachable.has(key) || open[neighbor.y]?.[neighbor.x] !== true) {
                continue;
            }

            reachable.add(key);
            queue.push(neighbor);
        }
    }

    for (let y = 0; y < open.length; y += 1) {
        for (let x = 0; x < (open[0]?.length ?? 0); x += 1) {
            if (open[y]?.[x] === true && !reachable.has(positionKey({ x, y }))) {
                open[y][x] = false;
            }
        }
    }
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

const chooseContractZoneDimensions = (
    role: ZoneRole,
    motif: ZoneMotif,
    random: SeededRandom
): ZoneDimensions => {
    const adjust = (dimensions: ZoneDimensions): ZoneDimensions => ({
        width: Math.max(10, Math.round(dimensions.width * 1.01)),
        height: Math.max(8, Math.round(dimensions.height * 0.97))
    });

    if (role === 'reward' || role === 'vista' || motif === 'reward-pocket' || motif === 'vista-pocket') {
        return adjust({
            width: random.integer(14, 18),
            height: random.integer(10, 14)
        });
    }

    if (role === 'passage' || role === 'entrance' || motif === 'narrow-passage') {
        return adjust({
            width: random.integer(18, 28),
            height: random.integer(10, 14)
        });
    }

    if (role === 'fork' || role === 'convergence' || motif === 'fork-hub' || motif === 'convergence-space') {
        return adjust({
            width: random.integer(28, 36),
            height: random.integer(20, 26)
        });
    }

    return adjust({
        width: random.integer(20, 28),
        height: random.integer(14, 20)
    });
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

const boundaryEdgeToZoneDirection = (edge: BoundaryEdge): WildernessZoneDirection => {
    switch (edge) {
        case 'north':
            return 'up';
        case 'south':
            return 'down';
        case 'east':
            return 'right';
        case 'west':
            return 'left';
    }
};

const inwardFacingForBoundaryEdge = (edge: BoundaryEdge): WildernessZoneDirection => {
    return getOppositeDirection(boundaryEdgeToZoneDirection(edge));
};

const outerTransitionDirectionForEvent = (
    graph: WildernessGraph,
    eventId: string
): WildernessZoneDirection => {
    if (eventId === TOWN_TRANSITION_EVENT_ID) {
        return boundaryEdgeToZoneDirection(graph.boundaryAnchors.entrance.edge);
    }

    return boundaryEdgeToZoneDirection(graph.boundaryAnchors.exit.edge);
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

export const buildRegionContracts = (
    structuralPlan: WildernessStructuralPlan
): readonly RegionContract[] => {
    const graph = structuralPlan.graph;
    const macroLayout = createMacroLayout(graph);
    const connectorDraftsByZone = new Map<string, WildernessZoneConnector[]>();
    const zoneConnectors: Record<string, WildernessZoneConnector> = {};
    const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
    const dimensionsByZoneId = new Map(graph.nodes.map((node) => {
        const zoneId = zoneIdForNodeId(node.id);
        const zoneRandom = createSeededRandom(`${structuralPlan.seed}:structure:region-contract:${zoneId}:bounds:${structuralPlan.metadata.attemptCount}`);

        return [zoneId, chooseContractZoneDimensions(node.role, node.motif, zoneRandom)];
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
        const fromDimensions = dimensionsByZoneId.get(zoneIdForNodeId(from.id)) ?? chooseContractZoneDimensions(from.role, from.motif, createSeededRandom(`${structuralPlan.seed}:structure:region-contract:${from.id}:fallback`));
        const toDimensions = dimensionsByZoneId.get(zoneIdForNodeId(to.id)) ?? chooseContractZoneDimensions(to.role, to.motif, createSeededRandom(`${structuralPlan.seed}:structure:region-contract:${to.id}:fallback`));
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

    return graph.nodes.map((node): RegionContract => {
        const zoneId = zoneIdForNodeId(node.id);
        const connectors = connectorDraftsByZone.get(zoneId) ?? [];
        const macroPosition = macroLayout.positions[node.id] ?? { x: 0, y: 0 };
        const rectangle = rectanglesByZoneId.get(zoneId) ?? {
            zoneId,
            x: WORLD_MARGIN,
            y: WORLD_MARGIN,
            width: dimensionsByZoneId.get(zoneId)?.width ?? 20,
            height: dimensionsByZoneId.get(zoneId)?.height ?? 14
        };

        return {
            id: zoneId,
            seedNamespace: `${structuralPlan.seed}:region:${zoneId}`,
            role: regionContractRoleForNode(node),
            bounds: {
                x: rectangle.x,
                y: rectangle.y,
                width: rectangle.width,
                height: rectangle.height
            },
            connectors: connectors.map(connectorToContract),
            assignedAnchors: [node.id],
            assignedEventIds: getAssignedEventIdsForNode(node.id, graph),
            neighboringRegions: connectors.map((connector) => connector.destinationZoneId).sort(),
            biomeIndependent: true,
            metadata: {
                macroNodeId: node.id,
                zoneRole: node.role,
                motif: node.motif,
                macroPosition,
                criticalPath: node.criticalPath,
                optionalBranch: node.optionalBranch
            }
        };
    });
};

const realizeRegionContracts = (
    contracts: readonly RegionContract[],
    graph: WildernessGraph,
    attemptCount: number,
    biomeProfile: BiomeProfile
): {
    readonly zones: Readonly<Record<string, WildernessZoneDefinition>>;
    readonly zoneConnectors: Readonly<Record<string, WildernessZoneConnector>>;
} => {
    const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
    const zoneConnectors = Object.fromEntries(contracts.flatMap((contract) => {
        return contract.connectors.map((connector) => [connector.id, connectorContractToWildernessConnector(connector)]);
    }));
    const zones = Object.fromEntries(contracts.map((contract) => {
        return [contract.id, realizeRegion(contract, graph, nodeById, attemptCount, biomeProfile)];
    }));

    return {
        zones,
        zoneConnectors
    };
};

export const realizeRegion = (
    contract: RegionContract,
    graph: WildernessGraph,
    nodeById: ReadonlyMap<string, WildernessGraphNode>,
    attemptCount: number,
    biomeProfile: BiomeProfile
): WildernessZoneDefinition => {
    const node = nodeById.get(contract.metadata.macroNodeId);

    if (node === undefined) {
        throw new Error(`Cannot realize missing region contract anchor: ${contract.metadata.macroNodeId}`);
    }

    const dimensions = {
        width: contract.bounds.width,
        height: contract.bounds.height
    };
    const rectangle = {
        zoneId: contract.id,
        x: contract.bounds.x,
        y: contract.bounds.y,
        width: contract.bounds.width,
        height: contract.bounds.height
    };
    const random = createSeededRandom(`${contract.seedNamespace}:realization:${biomeProfile.id}:map:${attemptCount}`);

    return createWildernessZone(
        node,
        graph,
        contract.connectors.map(connectorContractToWildernessConnector),
        dimensions,
        contract.metadata.macroPosition,
        rectangle,
        random,
        attemptCount,
        biomeProfile
    );
};

const regionContractRoleForNode = (node: WildernessGraphNode): RegionContractRole => {
    if (node.kind === 'entrance') {
        return 'transition';
    }

    if (node.kind === 'exit') {
        return 'destination';
    }

    if (node.role === 'fork' || node.role === 'convergence') {
        return 'junction';
    }

    if (node.role === 'reward' || node.role === 'vista' || node.role === 'enemy') {
        return 'landmark';
    }

    if (node.optionalBranch || node.deadEnd) {
        return 'branch';
    }

    return 'route';
};

const getAssignedEventIdsForNode = (
    nodeId: string,
    graph: WildernessGraph
): readonly string[] => {
    const eventIds: string[] = [];

    if (nodeId === graph.entranceNodeId) {
        eventIds.push(TOWN_TRANSITION_EVENT_ID);
    }

    if (nodeId === graph.exitNodeId) {
        eventIds.push(DUNGEON_TRANSITION_EVENT_ID);
    }

    if (nodeId === graph.eventNodeIds.enemy) {
        eventIds.push(ENEMY_EVENT_ID);
    }

    if (nodeId === graph.eventNodeIds.potion) {
        eventIds.push(POTION_EVENT_ID);
    }

    if (nodeId === graph.eventNodeIds.message) {
        eventIds.push(MESSAGE_EVENT_ID);
    }

    return eventIds;
};

const connectorToContract = (connector: WildernessZoneConnector): ConnectorContract => ({
    id: connector.id,
    edgeId: connector.edgeId,
    fromRegionId: connector.fromZoneId,
    toRegionId: connector.toZoneId,
    edge: connector.edge,
    position: connector.position,
    destinationConnectorId: connector.destinationConnectorId,
    destinationPosition: connector.destinationPosition,
    destinationFacing: connector.destinationFacing
});

const connectorContractToWildernessConnector = (
    connector: ConnectorContract
): WildernessZoneConnector => ({
    id: connector.id,
    edgeId: connector.edgeId,
    fromZoneId: connector.fromRegionId,
    toZoneId: connector.toRegionId,
    edge: connector.edge,
    position: connector.position,
    coordinate: connector.position,
    width: 1,
    destinationZoneId: connector.toRegionId,
    destinationConnectorId: connector.destinationConnectorId,
    destinationPosition: connector.destinationPosition,
    destinationFacing: connector.destinationFacing
});

const createWildernessZone = (
    node: WildernessGraphNode,
    graph: WildernessGraph,
    connectors: readonly WildernessZoneConnector[],
    dimensions: ZoneDimensions,
    macroPosition: MacroPosition,
    rectangle: ZoneWorldRectangle,
    random: SeededRandom,
    attemptCount: number,
    biomeProfile: BiomeProfile
): WildernessZoneDefinition => {
    const eventId = getZoneEventId(node.id, graph);
    const shapeStyle = chooseZoneShapeStyle(node.role, node.motif, random, biomeProfile);
    const junctionStyle = connectors.length >= 3 ? chooseJunctionStyle(node.role, random) : null;
    const outerTransitionEventId = getOuterTransitionEventId(node.id);
    const outerTransitionDirection = outerTransitionEventId === null ? null : outerTransitionDirectionForEvent(graph, outerTransitionEventId);
    const zoneBuild = buildZoneTileMap(connectors, eventId, outerTransitionEventId, outerTransitionDirection, node.motif, dimensions, random, shapeStyle, junctionStyle, biomeProfile);
    const tileMap = zoneBuild.tileMap;
    const eventPlacements = getZoneEventPlacements(tileMap, [
        eventId,
        outerTransitionEventId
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
            worldHeight: rectangle.height,
            shapeStyle,
            junctionStyle,
            obstacleCount: zoneBuild.obstacleCount,
            obstacleFormations: zoneBuild.obstacleFormations
        }
    };
};

const buildZoneTileMap = (
    connectors: readonly WildernessZoneConnector[],
    eventId: string | null,
    outerTransitionEventId: string | null,
    outerTransitionDirection: WildernessZoneDirection | null,
    motif: ZoneMotif,
    dimensions: ZoneDimensions,
    random: SeededRandom,
    shapeStyle: ZoneShapeStyle,
    junctionStyle: JunctionStyle | null,
    biomeProfile: BiomeProfile
): {
    readonly tileMap: TileMap;
    readonly obstacleCount: number;
    readonly obstacleFormations: readonly ObstacleFormationPlacement[];
} => {
    const center = getZoneCenter(dimensions);
    const open = Array.from({ length: dimensions.height }, () => {
        return Array.from({ length: dimensions.width }, () => false);
    });
    const eventRefs = new Map<string, string>();

    carveZoneMotif(open, center, motif, random, shapeStyle, junctionStyle);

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
        const transitionPosition = connectorPositionForDirection(outerTransitionDirection ?? 'right', dimensions);

        carveOrthogonalCorridorWithMarker(open, center, transitionPosition, 'horizontal-first', markZoneOpen);
        markZoneOpen(open, transitionPosition);
        markZoneOpen(open, inwardPositionForConnectorPosition(transitionPosition, dimensions));
        eventRefs.set(positionKey(transitionPosition), outerTransitionEventId);
    }

    shapeZoneBoundary(open, center, connectors, [...eventRefs.keys()], random, shapeStyle);
    const obstacleFormations = placeZoneObstacleFormations(open, center, connectors, [...eventRefs.keys()], motif, shapeStyle, junctionStyle, random, biomeProfile);
    const obstacleCount = obstacleFormations.reduce((total, formation) => total + formation.tileCount, 0);
    removeDisconnectedOpenTiles(open, center);

    return {
        tileMap: {
            width: dimensions.width,
            height: dimensions.height,
            tiles: open.map((row, y) => row.map((isOpen, x) => {
                return isOpen ? floorTile(eventRefs.get(positionKey({ x, y }))) : wallTile();
            }))
        },
        obstacleCount,
        obstacleFormations
    };
};

const carveZoneMotif = (
    open: boolean[][],
    center: GridPosition,
    motif: ZoneMotif,
    random: SeededRandom,
    shapeStyle: ZoneShapeStyle,
    junctionStyle: JunctionStyle | null
): void => {
    const horizontalRadius = motif === 'narrow-passage' ? 2 : motif === 'reward-pocket' || motif === 'vista-pocket' ? 3 : 5;
    const verticalRadius = motif === 'narrow-passage' ? 1 : motif === 'reward-pocket' || motif === 'vista-pocket' ? 2 : 4;

    carveOrganicBlob(open, center, horizontalRadius, verticalRadius, random);
    const extraChambers = shapeStyle === 'clustered-pockets' ? 7 : shapeStyle === 'overlapping-chambers' ? 5 : 3;

    if (motif === 'open-clearing' || motif === 'fork-hub' || motif === 'enemy-arena' || motif === 'convergence-space' || shapeStyle === 'clustered-pockets' || shapeStyle === 'overlapping-chambers') {
        for (let index = 0; index < extraChambers; index += 1) {
            const chamberCenter = {
                x: clamp(center.x + random.integer(-6, 6), 1, open[0]?.length === undefined ? center.x : open[0].length - 2),
                y: clamp(center.y + random.integer(-4, 4), 1, open.length - 2)
            };

            carveOrganicBlob(
                open,
                chamberCenter,
                random.integer(2, horizontalRadius),
                random.integer(2, Math.max(2, verticalRadius)),
                random
            );
            carveOrganicCorridor(open, center, chamberCenter, random);
        }
    }

    if (shapeStyle === 'offset-room' || shapeStyle === 'overlapping-chambers') {
        const offsetCenter = {
            x: clamp(center.x + random.choose([-4, 4]), 2, (open[0]?.length ?? 4) - 3),
            y: clamp(center.y + random.choose([-3, 3]), 2, open.length - 3)
        };

        carveOrganicBlob(open, offsetCenter, 4, 3, random);
        carveOrganicCorridor(open, center, offsetCenter, random);
    }

    if (shapeStyle === 'narrow-neck-clearing') {
        const pocket = { x: clamp(center.x + random.choose([-6, 6]), 2, (open[0]?.length ?? 4) - 3), y: center.y };
        carveOrganicCorridor(open, center, pocket, random);
        carveOrganicBlob(open, pocket, 3, 2, random);
    }

    if (junctionStyle === 'open-crossroads' || junctionStyle === 'round-clearing' || junctionStyle === 'asymmetric-hub') {
        const radius = junctionStyle === 'round-clearing' ? 5 : 4;

        for (let y = center.y - radius; y <= center.y + radius; y += 1) {
            for (let x = center.x - radius; x <= center.x + radius; x += 1) {
                if (Math.abs(x - center.x) + Math.abs(y - center.y) <= radius + 1) {
                    markZoneOpen(open, { x, y });
                }
            }
        }
    }
};

const carveOrganicBlob = (
    open: boolean[][],
    center: GridPosition,
    horizontalRadius: number,
    verticalRadius: number,
    random: SeededRandom
): void => {
    const wobble = random.integer(1, 3);

    for (let y = center.y - verticalRadius - wobble; y <= center.y + verticalRadius + wobble; y += 1) {
        for (let x = center.x - horizontalRadius - wobble; x <= center.x + horizontalRadius + wobble; x += 1) {
            const normalizedX = (x - center.x) / Math.max(1, horizontalRadius + random.integer(-1, 1));
            const normalizedY = (y - center.y) / Math.max(1, verticalRadius + random.integer(-1, 1));
            const edgeNoise = random.integer(-1, 2) * 0.09;

            if (normalizedX * normalizedX + normalizedY * normalizedY <= 1.05 + edgeNoise) {
                markZoneOpen(open, { x, y });
            }
        }
    }
};

const carveOrganicCorridor = (
    open: boolean[][],
    from: GridPosition,
    to: GridPosition,
    random: SeededRandom
): void => {
    const horizontalFirst = random.nextFloat() < 0.5;
    let current = { ...from };
    const mark = (position: GridPosition): void => {
        markZoneOpen(open, position);

        if (random.nextFloat() < 0.45) {
            markZoneOpen(open, random.choose(getCardinalNeighbors(position)));
        }
    };

    mark(current);

    const carveAxis = (axis: 'x' | 'y'): void => {
        while (current[axis] !== to[axis]) {
            current = axis === 'x'
                ? { x: current.x + Math.sign(to.x - current.x), y: current.y + (random.nextFloat() < 0.18 ? random.integer(-1, 1) : 0) }
                : { x: current.x + (random.nextFloat() < 0.18 ? random.integer(-1, 1) : 0), y: current.y + Math.sign(to.y - current.y) };
            current = clampPosition(current, { width: open[0]?.length ?? 0, height: open.length }, 1);
            mark(current);
        }
    };

    if (horizontalFirst) {
        carveAxis('x');
        carveAxis('y');
    } else {
        carveAxis('y');
        carveAxis('x');
    }

    carveOrthogonalCorridorWithMarker(open, current, to, horizontalFirst ? 'vertical-first' : 'horizontal-first', markZoneOpen);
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

const chooseZoneShapeStyle = (
    role: ZoneRole,
    motif: ZoneMotif,
    random: SeededRandom,
    biomeProfile: BiomeProfile
): ZoneShapeStyle => {
    if (biomeProfile.spaces.vistaPreference > 1.1 && (role === 'vista' || role === 'passage')) {
        return random.choose(['narrow-neck-clearing', 'offset-room', 'irregular-clearing']);
    }

    if (role === 'reward' || role === 'vista' || motif === 'reward-pocket' || motif === 'vista-pocket') {
        return random.choose(['clustered-pockets', 'narrow-neck-clearing', 'offset-room']);
    }

    if (role === 'fork' || role === 'convergence' || motif === 'fork-hub' || motif === 'convergence-space') {
        return random.choose(['overlapping-chambers', 'central-island', 'irregular-clearing']);
    }

    if (role === 'enemy' || motif === 'enemy-arena') {
        return random.choose(['central-island', 'irregular-clearing', 'overlapping-chambers']);
    }

    if (role === 'passage' || motif === 'narrow-passage') {
        return random.choose(['narrow-neck-clearing', 'offset-room', 'irregular-clearing']);
    }

    return random.choose(['irregular-clearing', 'overlapping-chambers', 'offset-room']);
};

const chooseJunctionStyle = (
    role: ZoneRole,
    random: SeededRandom
): JunctionStyle => {
    if (role === 'fork') {
        return random.choose(['offset-fork', 'narrow-split', 'asymmetric-hub']);
    }

    if (role === 'convergence') {
        return random.choose(['open-crossroads', 'round-clearing', 'central-obstacle']);
    }

    return random.choose(['open-crossroads', 'offset-fork', 'asymmetric-hub', 'central-obstacle']);
};

const shapeZoneBoundary = (
    open: boolean[][],
    center: GridPosition,
    connectors: readonly WildernessZoneConnector[],
    protectedPositionKeys: readonly string[],
    random: SeededRandom,
    shapeStyle: ZoneShapeStyle
): void => {
    const protectedKeys = createProtectedZoneKeys(open, center, connectors, protectedPositionKeys);
    const passCount = shapeStyle === 'narrow-neck-clearing' ? 2 : 4;

    for (let pass = 0; pass < passCount; pass += 1) {
        const boundary = getOpenBoundaryPositions(open)
            .filter((position) => !protectedKeys.has(positionKey(position)));
        const additions = boundary
            .filter(() => random.nextFloat() < 0.16)
            .flatMap((position) => {
                const blockedNeighbors = getCardinalNeighbors(position)
                    .filter((neighbor) => open[neighbor.y]?.[neighbor.x] === false)
                    .filter((neighbor) => neighbor.x > 0 && neighbor.y > 0 && neighbor.x < (open[0]?.length ?? 0) - 1 && neighbor.y < open.length - 1);

                return blockedNeighbors.length === 0 ? [] : [random.choose(blockedNeighbors)];
            });

        for (const position of additions) {
            markZoneOpen(open, position);
        }
    }

    const coveCount = random.integer(1, 3);

    for (let index = 0; index < coveCount; index += 1) {
        const boundary = getOpenBoundaryPositions(open)
            .filter((position) => !protectedKeys.has(positionKey(position)))
            .filter((position) => manhattanDistance(position, center) > 3);
        const anchor = random.choose(boundary);

        if (anchor === undefined) {
            continue;
        }

        const candidates = [
            anchor,
            ...getCardinalNeighbors(anchor).filter((neighbor) => open[neighbor.y]?.[neighbor.x] === true)
        ].filter((position) => !protectedKeys.has(positionKey(position))).slice(0, random.integer(2, 4));
        const changed = setOpenTiles(open, candidates, false);

        if (changed.length === 0 || !isOpenGridConnected(open, center) || createsThinNoise(open, changed)) {
            setOpenTiles(open, changed, true);
        }
    }
};

const placeZoneObstacleFormations = (
    open: boolean[][],
    center: GridPosition,
    connectors: readonly WildernessZoneConnector[],
    protectedPositionKeys: readonly string[],
    motif: ZoneMotif,
    shapeStyle: ZoneShapeStyle,
    junctionStyle: JunctionStyle | null,
    random: SeededRandom,
    biomeProfile: BiomeProfile
): readonly ObstacleFormationPlacement[] => {
    if (motif === 'narrow-passage' && shapeStyle !== 'central-island' && random.nextFloat() < 0.55) {
        return [];
    }

    const protectedKeys = createProtectedZoneKeys(open, center, connectors, protectedPositionKeys);
    const preferred: ObstacleFormationKind[] = [];

    if (shapeStyle === 'central-island' || junctionStyle === 'central-obstacle') {
        preferred.push('central-island');
    }

    if (motif === 'fork-hub' || motif === 'convergence-space') {
        preferred.push(chooseWeightedFormation(['splitter-ridge', 'crescent-barrier'], random, biomeProfile));
    }

    if (motif === 'open-clearing' || motif === 'enemy-arena') {
        preferred.push(chooseWeightedFormation(['rock-shelf', 'paired-clusters', 'dense-grove'], random, biomeProfile));
    }

    if (motif === 'reward-pocket' || motif === 'vista-pocket') {
        preferred.push(chooseWeightedFormation(['edge-grove', 'peninsula'], random, biomeProfile));
    }

    if (preferred.length === 0 || random.nextFloat() < 0.45) {
        preferred.push(chooseWeightedFormation(['edge-grove', 'broken-ridge', 'fallen-timber-field', 'peninsula'], random, biomeProfile));
    }

    while (preferred.length < biomeProfile.formations.minimumFormationCount) {
        preferred.push(chooseWeightedFormation(['edge-grove', 'rock-shelf', 'crescent-barrier', 'splitter-ridge', 'paired-clusters', 'dense-grove', 'broken-ridge', 'fallen-timber-field'], random, biomeProfile));
    }

    const formations: ObstacleFormationPlacement[] = [];

    for (const kind of preferred.slice(0, biomeProfile.formations.maximumFormationCount)) {
        for (let attempt = 0; attempt < 8; attempt += 1) {
            const anchor = chooseFormationAnchor(open, center, kind, random);
            const mask = createObstacleFormationMask(kind, anchor, random)
                .filter((position) => open[position.y]?.[position.x] === true)
                .filter((position) => !protectedKeys.has(positionKey(position)));
            const changed = setOpenTiles(open, mask, false);

            if (
                changed.length < 3
                || !isOpenGridConnected(open, center)
                || createsThinNoise(open, changed)
                || !formationInfluencesMovement(open, changed)
            ) {
                setOpenTiles(open, changed, true);
                continue;
            }

            formations.push({
                kind,
                anchor,
                tileCount: changed.length
            });
            break;
        }
    }

    return formations;
};

const chooseWeightedFormation = (
    choices: readonly ObstacleFormationKind[],
    random: SeededRandom,
    biomeProfile: BiomeProfile
): ObstacleFormationKind => {
    const weights = Object.fromEntries(choices.map((kind) => [kind, biomeProfile.formations.formationWeights[kind]])) as Readonly<Record<ObstacleFormationKind, number>>;
    return chooseWeightedKey(weights, random);
};

const createProtectedZoneKeys = (
    open: readonly (readonly boolean[])[],
    center: GridPosition,
    connectors: readonly WildernessZoneConnector[],
    protectedPositionKeys: readonly string[]
): Set<string> => {
    const dimensions = { width: open[0]?.length ?? 0, height: open.length };

    return new Set([
        positionKey(center),
        ...protectedPositionKeys,
        ...connectors.flatMap((connector) => [
            positionKey(connector.position),
            positionKey(inwardPositionForConnectorPosition(connector.position, dimensions))
        ])
    ]);
};

const getOpenBoundaryPositions = (
    open: readonly (readonly boolean[])[]
): readonly GridPosition[] => {
    const boundary: GridPosition[] = [];

    for (let y = 1; y < open.length - 1; y += 1) {
        for (let x = 1; x < (open[0]?.length ?? 0) - 1; x += 1) {
            if (open[y]?.[x] !== true) {
                continue;
            }

            if (getCardinalNeighbors({ x, y }).some((neighbor) => open[neighbor.y]?.[neighbor.x] === false)) {
                boundary.push({ x, y });
            }
        }
    }

    return boundary;
};

const setOpenTiles = (
    open: boolean[][],
    positions: readonly GridPosition[],
    value: boolean
): readonly GridPosition[] => {
    const changed: GridPosition[] = [];

    for (const position of positions) {
        const row = open[position.y];

        if (row?.[position.x] === undefined || row[position.x] === value) {
            continue;
        }

        row[position.x] = value;
        changed.push(position);
    }

    return changed;
};

const createsThinNoise = (
    open: readonly (readonly boolean[])[],
    changedToBlocked: readonly GridPosition[]
): boolean => {
    return changedToBlocked.some((position) => {
        const blockedNeighbors = getCardinalNeighbors(position)
            .filter((neighbor) => open[neighbor.y]?.[neighbor.x] === false).length;

        return blockedNeighbors === 0;
    });
};

const formationInfluencesMovement = (
    open: readonly (readonly boolean[])[],
    blockedTiles: readonly GridPosition[]
): boolean => {
    const adjacentOpen = new Set<string>();

    for (const tile of blockedTiles) {
        for (const neighbor of getCardinalNeighbors(tile)) {
            if (open[neighbor.y]?.[neighbor.x] === true) {
                adjacentOpen.add(positionKey(neighbor));
            }
        }
    }

    return adjacentOpen.size >= 4;
};

const chooseFormationAnchor = (
    open: readonly (readonly boolean[])[],
    center: GridPosition,
    kind: ObstacleFormationKind,
    random: SeededRandom
): GridPosition => {
    const width = open[0]?.length ?? 0;
    const height = open.length;

    if (kind === 'edge-grove' || kind === 'rock-shelf' || kind === 'peninsula') {
        const boundary = getOpenBoundaryPositions(open);

        return boundary.length === 0 ? center : random.choose(boundary);
    }

    return {
        x: clamp(center.x + random.integer(-4, 4), 3, width - 4),
        y: clamp(center.y + random.integer(-3, 3), 3, height - 4)
    };
};

const createObstacleFormationMask = (
    kind: ObstacleFormationKind,
    anchor: GridPosition,
    random: SeededRandom
): readonly GridPosition[] => {
    switch (kind) {
        case 'central-island':
        case 'dense-grove':
            return ellipseMask(anchor, random.integer(2, 3), random.integer(2, 3));
        case 'crescent-barrier':
            return crescentMask(anchor, random.choose(['up', 'down', 'left', 'right']));
        case 'splitter-ridge':
        case 'broken-ridge':
            return ridgeMask(anchor, random.nextFloat() < 0.5 ? 'horizontal' : 'vertical', random.integer(5, 8), kind === 'broken-ridge');
        case 'paired-clusters':
            return [
                ...ellipseMask({ x: anchor.x - 2, y: anchor.y - 1 }, 2, 2),
                ...ellipseMask({ x: anchor.x + 2, y: anchor.y + 1 }, 2, 2)
            ];
        case 'fallen-timber-field':
            return ridgeMask(anchor, random.nextFloat() < 0.5 ? 'horizontal' : 'vertical', random.integer(4, 7), true);
        case 'edge-grove':
        case 'rock-shelf':
        case 'peninsula':
        default:
            return ellipseMask(anchor, random.integer(2, 4), random.integer(1, 3));
    }
};

const ellipseMask = (
    center: GridPosition,
    radiusX: number,
    radiusY: number
): readonly GridPosition[] => {
    const positions: GridPosition[] = [];

    for (let y = center.y - radiusY; y <= center.y + radiusY; y += 1) {
        for (let x = center.x - radiusX; x <= center.x + radiusX; x += 1) {
            const dx = (x - center.x) / Math.max(1, radiusX);
            const dy = (y - center.y) / Math.max(1, radiusY);

            if (dx * dx + dy * dy <= 1.15) {
                positions.push({ x, y });
            }
        }
    }

    return positions;
};

const crescentMask = (
    center: GridPosition,
    opening: WildernessZoneDirection
): readonly GridPosition[] => {
    return ellipseMask(center, 4, 3).filter((position) => {
        if (opening === 'up') {
            return position.y >= center.y - 1 || Math.abs(position.x - center.x) > 1;
        }

        if (opening === 'down') {
            return position.y <= center.y + 1 || Math.abs(position.x - center.x) > 1;
        }

        if (opening === 'left') {
            return position.x >= center.x - 1 || Math.abs(position.y - center.y) > 1;
        }

        return position.x <= center.x + 1 || Math.abs(position.y - center.y) > 1;
    });
};

const ridgeMask = (
    center: GridPosition,
    orientation: 'horizontal' | 'vertical',
    length: number,
    broken: boolean
): readonly GridPosition[] => {
    const positions: GridPosition[] = [];

    for (let index = -Math.floor(length / 2); index <= Math.floor(length / 2); index += 1) {
        if (broken && index === 0) {
            continue;
        }

        positions.push(orientation === 'horizontal'
            ? { x: center.x + index, y: center.y + Math.sign(index % 3) }
            : { x: center.x + Math.sign(index % 3), y: center.y + index });
    }

    return positions;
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

const addComfortableClearings = (
    open: boolean[][],
    positions: readonly GridPosition[]
): void => {
    for (const position of positions) {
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

        if (samePosition(from, to)) {
            errors.push(`Macro layout edge has no distance: ${edge.id}`);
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

    if (generated.graph.skeleton.style !== 'direct-trek' && !roles.includes('fork') && !roles.includes('convergence')) {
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

        if (!isWalkable(generated.metadata.assembly.coarseTileMap, firstTile) || !isWalkable(generated.metadata.assembly.coarseTileMap, lastTile)) {
            errors.push(`Wilderness corridor endpoints must be walkable: ${corridor.edgeId}`);
        }

        if (findContainingCoarseZone(generated, firstTile)?.id !== corridor.fromZoneId) {
            errors.push(`Wilderness corridor does not start in its source zone: ${corridor.edgeId}`);
        }

        if (findContainingCoarseZone(generated, lastTile)?.id !== corridor.toZoneId) {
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

    const coarsePosition = getCoarsePositionForRefined(globalPosition);
    const localPosition = {
        x: coarsePosition.x - zone.metadata.worldX,
        y: coarsePosition.y - zone.metadata.worldY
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
    const entrance = getGraphNode(graph, graph.entranceNodeId);
    const exit = getGraphNode(graph, graph.exitNodeId);

    if ((entrance !== null && samePosition(position, entrance.position)) || (exit !== null && samePosition(position, exit.position))) {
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
