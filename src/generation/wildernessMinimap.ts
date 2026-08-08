import { GridPosition, PixelPosition } from '../world/grid';
import {
    GeneratedWilderness,
    WildernessGraphEdge,
    WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP
} from './wildernessGenerator';

export type MinimapMode = 'off' | 'structure' | 'events' | 'diagnostic';

export interface MinimapDimensions {
    readonly width: number;
    readonly height: number;
    readonly scale: number;
}

export interface MinimapMarker {
    readonly id: string;
    readonly kind: 'entrance' | 'exit' | 'enemy' | 'potion' | 'message' | 'anchor' | 'junction';
    readonly coarsePosition: GridPosition;
    readonly refinedPosition?: GridPosition;
    readonly structuralAnchorId?: string;
    readonly minimapPosition: PixelPosition;
}

export interface MinimapEdge {
    readonly id: string;
    readonly kind: WildernessGraphEdge['kind'];
    readonly from: PixelPosition;
    readonly to: PixelPosition;
}

export interface CameraFootprintInput {
    readonly scrollX: number;
    readonly scrollY: number;
    readonly viewportWidth: number;
    readonly viewportHeight: number;
    readonly zoom: number;
    readonly tileSize: number;
    readonly refinementScale: number;
    readonly minimap: MinimapDimensions;
    readonly coarseWidth: number;
    readonly coarseHeight: number;
}

export interface MinimapRectangle {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface WildernessMinimapData {
    readonly coarseWidth: number;
    readonly coarseHeight: number;
    readonly dimensions: MinimapDimensions;
    readonly walkable: readonly GridPosition[];
    readonly blocked: readonly GridPosition[];
    readonly markers: readonly MinimapMarker[];
    readonly regionContracts: readonly {
        readonly id: string;
        readonly role: string;
        readonly bounds: {
            readonly x: number;
            readonly y: number;
            readonly width: number;
            readonly height: number;
        };
        readonly assignedAnchors: readonly string[];
    }[];
    readonly requiredEdges: readonly MinimapEdge[];
    readonly optionalEdges: readonly MinimapEdge[];
    readonly staticSignature: string;
}

const MINIMAP_MAX_WIDTH = 180;
const MINIMAP_MAX_HEIGHT = 150;

export const nextMinimapMode = (mode: MinimapMode): MinimapMode => {
    switch (mode) {
        case 'off':
            return 'structure';
        case 'structure':
            return 'events';
        case 'events':
            return 'diagnostic';
        case 'diagnostic':
            return 'off';
    }
};

export const fitMinimapDimensions = (
    coarseWidth: number,
    coarseHeight: number,
    maxWidth = MINIMAP_MAX_WIDTH,
    maxHeight = MINIMAP_MAX_HEIGHT
): MinimapDimensions => {
    const scale = Math.max(1, Math.floor(Math.min(maxWidth / coarseWidth, maxHeight / coarseHeight)));

    return {
        width: coarseWidth * scale,
        height: coarseHeight * scale,
        scale
    };
};

export const refinedToCoarsePosition = (
    position: GridPosition,
    refinementScale = WILDERNESS_REFINEMENT_SCALE_FOR_MINIMAP
): GridPosition => ({
    x: Math.floor(position.x / refinementScale),
    y: Math.floor(position.y / refinementScale)
});

export const coarseToMinimapPosition = (
    position: GridPosition,
    minimap: MinimapDimensions
): PixelPosition => ({
    x: clamp(Math.floor(position.x * minimap.scale + minimap.scale / 2), 0, minimap.width),
    y: clamp(Math.floor(position.y * minimap.scale + minimap.scale / 2), 0, minimap.height)
});

export const calculateMinimapCameraFootprint = (
    input: CameraFootprintInput
): MinimapRectangle => {
    const visibleWorldWidth = input.viewportWidth / Math.max(input.zoom, 0.01);
    const visibleWorldHeight = input.viewportHeight / Math.max(input.zoom, 0.01);
    const leftTile = input.scrollX / input.tileSize;
    const topTile = input.scrollY / input.tileSize;
    const widthTiles = visibleWorldWidth / input.tileSize;
    const heightTiles = visibleWorldHeight / input.tileSize;
    const coarseLeft = leftTile / input.refinementScale;
    const coarseTop = topTile / input.refinementScale;
    const coarseWidth = widthTiles / input.refinementScale;
    const coarseHeight = heightTiles / input.refinementScale;

    return {
        x: clamp(coarseLeft * input.minimap.scale, 0, input.minimap.width),
        y: clamp(coarseTop * input.minimap.scale, 0, input.minimap.height),
        width: clamp(coarseWidth * input.minimap.scale, 1, input.minimap.width),
        height: clamp(coarseHeight * input.minimap.scale, 1, input.minimap.height)
    };
};

export const createWildernessMinimapData = (
    wilderness: GeneratedWilderness,
    maxWidth = MINIMAP_MAX_WIDTH,
    maxHeight = MINIMAP_MAX_HEIGHT
): WildernessMinimapData => {
    const coarseMap = wilderness.metadata.assembly.coarseTileMap;
    const dimensions = fitMinimapDimensions(coarseMap.width, coarseMap.height, maxWidth, maxHeight);
    const walkable: GridPosition[] = [];
    const blocked: GridPosition[] = [];

    for (let y = 0; y < coarseMap.height; y += 1) {
        for (let x = 0; x < coarseMap.width; x += 1) {
            const position = { x, y };
            const target = coarseMap.tiles[y]?.[x]?.walkable === true ? walkable : blocked;
            target.push(position);
        }
    }

    const markerInputs: Array<Omit<MinimapMarker, 'minimapPosition'>> = [
        {
            id: 'entrance',
            kind: 'entrance',
            coarsePosition: wilderness.metadata.assembly.boundaryTransitions.entrance.coarseTile,
            refinedPosition: wilderness.metadata.assembly.boundaryTransitions.entrance.refinedTile,
            structuralAnchorId: wilderness.metadata.assembly.boundaryTransitions.entrance.anchorId
        },
        {
            id: 'exit',
            kind: 'exit',
            coarsePosition: wilderness.metadata.assembly.boundaryTransitions.exit.coarseTile,
            refinedPosition: wilderness.metadata.assembly.boundaryTransitions.exit.refinedTile,
            structuralAnchorId: wilderness.metadata.assembly.boundaryTransitions.exit.anchorId
        },
        { id: 'enemy', kind: 'enemy', coarsePosition: refinedToCoarsePosition(wilderness.metadata.eventCoordinates.enemy) },
        { id: 'potion', kind: 'potion', coarsePosition: refinedToCoarsePosition(wilderness.metadata.eventCoordinates.potion) },
        { id: 'message', kind: 'message', coarsePosition: refinedToCoarsePosition(wilderness.metadata.eventCoordinates.message) },
        ...wilderness.graph.nodes.map((node) => ({
            id: `anchor-${node.id}`,
            kind: degreeFor(wilderness.graph.edges, node.id) >= 3 ? 'junction' as const : 'anchor' as const,
            coarsePosition: zoneCenterCoarse(wilderness, node.id)
        }))
    ];
    const markers = markerInputs.map((marker): MinimapMarker => ({
        ...marker,
        minimapPosition: coarseToMinimapPosition(marker.coarsePosition, dimensions)
    }));
    const requiredEdges = wilderness.graph.edges
        .filter((_edge, index) => index < wilderness.graph.requiredEdgeCount)
        .map((edge) => createMinimapEdge(edge, wilderness, dimensions));
    const optionalEdges = wilderness.graph.optionalEdges.map((edge) => createMinimapEdge(edge, wilderness, dimensions));

    return {
        coarseWidth: coarseMap.width,
        coarseHeight: coarseMap.height,
        dimensions,
        walkable,
        blocked,
        markers,
        regionContracts: wilderness.metadata.regionContracts.map((contract) => ({
            id: contract.id,
            role: contract.role,
            bounds: contract.bounds,
            assignedAnchors: contract.assignedAnchors
        })),
        requiredEdges,
        optionalEdges,
        staticSignature: [
            coarseMap.width,
            coarseMap.height,
            wilderness.metadata.structuralPlanId,
            wilderness.metadata.structuralSignature,
            walkable.map((position) => `${position.x},${position.y}`).join('|'),
            markers.map((marker) => `${marker.id}:${marker.structuralAnchorId ?? 'none'}:${marker.coarsePosition.x},${marker.coarsePosition.y}:${marker.refinedPosition?.x ?? 'n'},${marker.refinedPosition?.y ?? 'n'}`).join('|'),
            optionalEdges.map((edge) => edge.id).join('|')
        ].join(';')
    };
};

const createMinimapEdge = (
    edge: WildernessGraphEdge,
    wilderness: GeneratedWilderness,
    dimensions: MinimapDimensions
): MinimapEdge => ({
    id: edge.id,
    kind: edge.kind,
    from: coarseToMinimapPosition(zoneCenterCoarse(wilderness, edge.fromNodeId), dimensions),
    to: coarseToMinimapPosition(zoneCenterCoarse(wilderness, edge.toNodeId), dimensions)
});

const zoneCenterCoarse = (
    wilderness: GeneratedWilderness,
    nodeId: string
): GridPosition => {
    const zone = wilderness.zones[`zone-${nodeId}`];

    if (zone === undefined) {
        return { x: 0, y: 0 };
    }

    return {
        x: zone.metadata.worldX + Math.floor(zone.metadata.worldWidth / 2),
        y: zone.metadata.worldY + Math.floor(zone.metadata.worldHeight / 2)
    };
};

const degreeFor = (
    edges: readonly WildernessGraphEdge[],
    nodeId: string
): number => edges.filter((edge) => edge.fromNodeId === nodeId || edge.toNodeId === nodeId).length;

const clamp = (value: number, min: number, max: number): number => {
    return Math.max(min, Math.min(max, value));
};
