import { describe, expect, it } from 'vitest';
import { generateWilderness } from '../src/generation/wildernessGenerator';
import { getBiomeProfile } from '../src/generation/biomeProfiles';
import {
    calculateMinimapCameraFootprint,
    coarseToMinimapPosition,
    createWildernessMinimapData,
    fitMinimapDimensions,
    nextMinimapMode,
    refinedToCoarsePosition
} from '../src/generation/wildernessMinimap';

describe('wilderness minimap data', () => {
    it('converts refined coordinates to coarse coordinates', () => {
        expect(refinedToCoarsePosition({ x: 9, y: 12 }, 2)).toEqual({ x: 4, y: 6 });
    });

    it('fits coarse dimensions while preserving aspect ratio', () => {
        const dimensions = fitMinimapDimensions(90, 60, 180, 150);

        expect(dimensions).toEqual({
            width: 180,
            height: 120,
            scale: 2
        });
    });

    it('converts coarse coordinates into minimap marker coordinates inside bounds', () => {
        const dimensions = fitMinimapDimensions(90, 60, 180, 150);
        const marker = coarseToMinimapPosition({ x: 89, y: 59 }, dimensions);

        expect(marker.x).toBeGreaterThan(0);
        expect(marker.y).toBeGreaterThan(0);
        expect(marker.x).toBeLessThanOrEqual(dimensions.width);
        expect(marker.y).toBeLessThanOrEqual(dimensions.height);
    });

    it('calculates a camera footprint in minimap coordinates', () => {
        const minimap = fitMinimapDimensions(100, 80, 200, 160);
        const footprint = calculateMinimapCameraFootprint({
            scrollX: 320,
            scrollY: 160,
            viewportWidth: 1024,
            viewportHeight: 768,
            zoom: 1.6,
            tileSize: 32,
            refinementScale: 2,
            minimap,
            coarseWidth: 100,
            coarseHeight: 80
        });

        expect(footprint.x).toBeGreaterThanOrEqual(0);
        expect(footprint.y).toBeGreaterThanOrEqual(0);
        expect(footprint.width).toBeGreaterThan(0);
        expect(footprint.height).toBeGreaterThan(0);
        expect(footprint.x + footprint.width).toBeLessThanOrEqual(minimap.width + footprint.width);
    });

    it('creates deterministic minimap data with entrance, exit, and event markers', () => {
        const first = createWildernessMinimapData(generateWilderness('minimap-same-seed'));
        const second = createWildernessMinimapData(generateWilderness('minimap-same-seed'));
        const markerKinds = new Set(first.markers.map((marker) => marker.kind));

        expect(first.staticSignature).toBe(second.staticSignature);
        expect(markerKinds.has('entrance')).toBe(true);
        expect(markerKinds.has('exit')).toBe(true);
        expect(markerKinds.has('enemy')).toBe(true);
        expect(markerKinds.has('potion')).toBe(true);
        expect(markerKinds.has('message')).toBe(true);
        expect(first.requiredEdges.length).toBeGreaterThan(0);
        expect(first.optionalEdges.length).toBeGreaterThanOrEqual(0);
    });

    it('places entrance and exit markers from authoritative realized boundary transitions', () => {
        const wilderness = generateWilderness('minimap-transition-source', getBiomeProfile('mountain'));
        const minimap = createWildernessMinimapData(wilderness);
        const entrance = minimap.markers.find((marker) => marker.id === 'entrance');
        const exit = minimap.markers.find((marker) => marker.id === 'exit');

        expect(entrance?.coarsePosition).toEqual(wilderness.metadata.assembly.boundaryTransitions.entrance.coarseTile);
        expect(entrance?.refinedPosition).toEqual(wilderness.metadata.assembly.boundaryTransitions.entrance.refinedTile);
        expect(entrance?.structuralAnchorId).toBe(wilderness.metadata.assembly.boundaryTransitions.entrance.anchorId);
        expect(exit?.coarsePosition).toEqual(wilderness.metadata.assembly.boundaryTransitions.exit.coarseTile);
        expect(exit?.refinedPosition).toEqual(wilderness.metadata.assembly.boundaryTransitions.exit.refinedTile);
        expect(exit?.structuralAnchorId).toBe(wilderness.metadata.assembly.boundaryTransitions.exit.anchorId);
        expect(entrance?.coarsePosition).toEqual(refinedToCoarsePosition(wilderness.metadata.assembly.boundaryTransitions.entrance.refinedTile));
        expect(exit?.coarsePosition).toEqual(refinedToCoarsePosition(wilderness.metadata.assembly.boundaryTransitions.exit.refinedTile));
    });

    it('keeps structural marker anchors consistent across biomes for the same seed', () => {
        const forest = generateWilderness('minimap-cross-biome', getBiomeProfile('forest'));
        const mountain = generateWilderness('minimap-cross-biome', getBiomeProfile('mountain'));
        const forestMinimap = createWildernessMinimapData(forest);
        const mountainMinimap = createWildernessMinimapData(mountain);

        expect(forest.metadata.structuralSignature).toBe(mountain.metadata.structuralSignature);
        expect(forestMinimap.markers.find((marker) => marker.id === 'entrance')?.structuralAnchorId)
            .toBe(mountainMinimap.markers.find((marker) => marker.id === 'entrance')?.structuralAnchorId);
        expect(forestMinimap.markers.find((marker) => marker.id === 'exit')?.structuralAnchorId)
            .toBe(mountainMinimap.markers.find((marker) => marker.id === 'exit')?.structuralAnchorId);
    });

    it('carries region contract references for minimap internals', () => {
        const wilderness = generateWilderness('minimap-contracts');
        const minimap = createWildernessMinimapData(wilderness);

        expect(minimap.regionContracts.map((contract) => contract.id).sort())
            .toEqual(wilderness.metadata.regionContracts.map((contract) => contract.id).sort());
        expect(minimap.regionContracts.every((contract) => contract.assignedAnchors.length > 0)).toBe(true);
    });

    it('can produce different minimap signatures for different seeds', () => {
        const first = createWildernessMinimapData(generateWilderness('minimap-a'));
        const second = createWildernessMinimapData(generateWilderness('minimap-b'));

        expect(first.staticSignature).not.toBe(second.staticSignature);
    });

    it('cycles minimap modes through every development mode', () => {
        expect([
            nextMinimapMode('off'),
            nextMinimapMode('structure'),
            nextMinimapMode('events'),
            nextMinimapMode('diagnostic')
        ]).toEqual(['structure', 'events', 'diagnostic', 'off']);
    });
});
