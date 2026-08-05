import { describe, expect, it } from 'vitest';
import { generateAdventure } from '../src/generation/adventurePipeline';
import { biomeIds, biomeProfiles, getBiomeProfile, validateBiomeProfile } from '../src/generation/biomeProfiles';
import { buildAdventureFromManifest } from '../src/generation/adventureBuilder';
import { generateFixedAdventureManifest } from '../src/generation/adventureManifest';
import { interpretWildernessTerrain, validateTerrainInterpretation } from '../src/generation/terrainInterpreter';
import { generateAdventureSkeleton, generateWilderness, renderWildernessAscii } from '../src/generation/wildernessGenerator';
import { isTileReachable } from '../src/world/pathfinding';

const expectAdventure = (seed: string, biome: 'forest' | 'mountain') => {
    const result = generateAdventure(seed, biome);

    if (!result.ok) {
        throw new Error(result.issues.map((issue) => `${issue.rule}: ${issue.message}`).join('\n'));
    }

    return result.adventure;
};

describe('biome profiles and terrain interpretation', () => {
    it('defines immutable unique biome profiles with required sections', () => {
        expect(new Set(biomeIds).size).toBe(2);
        expect(biomeIds).toEqual(['forest', 'mountain']);

        for (const biomeId of biomeIds) {
            const profile = getBiomeProfile(biomeId);

            expect(Object.isFrozen(profile)).toBe(true);
            expect('exploration' in profile).toBe(false);
            expect(profile.routes).toBeDefined();
            expect(profile.spaces).toBeDefined();
            expect(profile.formations).toBeDefined();
            expect(profile.terrain).toBeDefined();
            expect(profile.landmarks).toBeDefined();
            expect(profile.validation).toBeDefined();
            expect(validateBiomeProfile(profile)).toEqual([]);
        }
    });

    it('rejects an invalid profile shape', () => {
        const invalid = {
            ...getBiomeProfile('forest'),
            displayName: '',
            routes: {
                ...getBiomeProfile('forest').routes,
                styleWeights: {
                    ...getBiomeProfile('forest').routes.styleWeights,
                    'winding-trail': 0,
                    'broad-path': 0,
                    'tight-passage': 0,
                    switchback: 0,
                    'meandering-route': 0,
                    'crossroads-approach': 0,
                    'hidden-spur': 0,
                    'long-quiet-road': 0
                }
            }
        };

        expect(validateBiomeProfile(invalid).length).toBeGreaterThan(0);
    });

    it('generates deterministic Forest and Mountain adventures by seed and biome', () => {
        const firstForest = expectAdventure('biome-determinism', 'forest');
        const secondForest = expectAdventure('biome-determinism', 'forest');
        const firstMountain = expectAdventure('biome-determinism', 'mountain');
        const secondMountain = expectAdventure('biome-determinism', 'mountain');

        expect(firstForest.manifest.wildernessBiomeId).toBe('forest');
        expect(firstMountain.manifest.wildernessBiomeId).toBe('mountain');
        expect(renderWildernessAscii(firstForest.wilderness)).toBe(renderWildernessAscii(secondForest.wilderness));
        expect(renderWildernessAscii(firstMountain.wilderness)).toBe(renderWildernessAscii(secondMountain.wilderness));
        expect(firstForest.wildernessTerrain.metadata.terrainTagDistribution).toEqual(secondForest.wildernessTerrain.metadata.terrainTagDistribution);
        expect(firstMountain.wildernessTerrain.metadata.terrainTagDistribution).toEqual(secondMountain.wildernessTerrain.metadata.terrainTagDistribution);
    }, 30_000);

    it('preserves structural identity across Forest and Mountain for the same seed', () => {
        const forest = expectAdventure('cross-biome-structure', 'forest');
        const mountain = expectAdventure('cross-biome-structure', 'mountain');

        expect(forest.wilderness.metadata.structuralPlanId).toBe(mountain.wilderness.metadata.structuralPlanId);
        expect(forest.wilderness.metadata.structuralSignature).toBe(mountain.wilderness.metadata.structuralSignature);
        expect(forest.wilderness.metadata.structuralPlan.skeleton.style).toBe(mountain.wilderness.metadata.structuralPlan.skeleton.style);
        expect(forest.wilderness.metadata.structuralPlan.anchors).toEqual(mountain.wilderness.metadata.structuralPlan.anchors);
        expect(forest.wilderness.metadata.structuralPlan.requiredEdges).toEqual(mountain.wilderness.metadata.structuralPlan.requiredEdges);
        expect(forest.wilderness.metadata.structuralPlan.optionalEdges).toEqual(mountain.wilderness.metadata.structuralPlan.optionalEdges);
        expect(forest.wilderness.metadata.structuralPlan.eventAssignments).toEqual(mountain.wilderness.metadata.structuralPlan.eventAssignments);
        expect(forest.wilderness.metadata.structuralPlan.dependencies).toEqual(mountain.wilderness.metadata.structuralPlan.dependencies);
        expect(forest.wilderness.metadata.realizationId).not.toBe(mountain.wilderness.metadata.realizationId);
        expect(forest.wildernessTerrain.metadata.terrainTagDistribution).not.toEqual(mountain.wildernessTerrain.metadata.terrainTagDistribution);
    }, 30_000);

    it('keeps structural signatures stable across a representative cross-biome comparison set', () => {
        const seeds = Array.from({ length: 3 }, (_value, index) => `cross-biome-set-${index}`);

        for (const seed of seeds) {
            const forest = expectAdventure(seed, 'forest');
            const mountain = expectAdventure(seed, 'mountain');

            expect(forest.wilderness.metadata.structuralPlanId).toBe(mountain.wilderness.metadata.structuralPlanId);
            expect(forest.wilderness.metadata.structuralSignature).toBe(mountain.wilderness.metadata.structuralSignature);
            expect(forest.wilderness.metadata.structuralPlan.eventAssignments).toEqual(mountain.wilderness.metadata.structuralPlan.eventAssignments);
        }
    }, 60_000);

    it('allows the same fixed skeleton to be interpreted by both profiles', () => {
        const skeleton = generateAdventureSkeleton('shared-skeleton-fixture');
        const forest = generateWilderness('shared-skeleton-fixture', getBiomeProfile('forest'));
        const mountain = generateWilderness('shared-skeleton-fixture', getBiomeProfile('mountain'));
        const forestTerrain = interpretWildernessTerrain(forest, getBiomeProfile('forest'));
        const mountainTerrain = interpretWildernessTerrain(mountain, getBiomeProfile('mountain'));

        expect(skeleton.startNodeId).toBe('entrance');
        expect(forestTerrain.metadata.biomeId).toBe('forest');
        expect(mountainTerrain.metadata.biomeId).toBe('mountain');
        expect(forestTerrain.metadata.terrainTagDistribution['dense-grove']).toBeGreaterThan(0);
        expect(mountainTerrain.metadata.terrainTagDistribution['cliff-mass']).toBeGreaterThan(0);
    });

    it('gives every refined tile a deterministic descriptor without changing walkability or reachability', () => {
        const adventure = expectAdventure('terrain-descriptors', 'mountain');
        const terrainErrors = validateTerrainInterpretation(adventure.wilderness, adventure.wildernessTerrain);

        expect(terrainErrors).toEqual([]);
        expect(Object.keys(adventure.wildernessTerrain.descriptors)).toHaveLength(adventure.wilderness.region.tileMap.width * adventure.wilderness.region.tileMap.height);
        expect(isTileReachable(adventure.wilderness.region.tileMap, adventure.wilderness.metadata.entranceCoordinate, adventure.wilderness.metadata.eventCoordinates.enemy)).toBe(true);
    });

    it('keeps Forest and Mountain terrain tags separated', () => {
        const forest = expectAdventure('tag-separation', 'forest').wildernessTerrain.metadata.terrainTagDistribution;
        const mountain = expectAdventure('tag-separation', 'mountain').wildernessTerrain.metadata.terrainTagDistribution;

        expect(forest['dense-grove']).toBeGreaterThan(0);
        expect(forest['cliff-mass']).toBe(0);
        expect(mountain['cliff-mass']).toBeGreaterThan(0);
        expect(mountain['dense-grove']).toBe(0);
    }, 30_000);

    it('reflects Mountain switchback and bottleneck preferences over a deterministic seed set', () => {
        const seeds = Array.from({ length: 4 }, (_value, index) => `biome-metric-${index}`);
        const totals = seeds.reduce((accumulator, seed) => {
            const forest = expectAdventure(seed, 'forest');
            const mountain = expectAdventure(seed, 'mountain');

            return {
                forestSwitchbacks: accumulator.forestSwitchbacks + forest.wilderness.metadata.assembly.spatial.routeStyleDistribution.switchback,
                mountainSwitchbacks: accumulator.mountainSwitchbacks + mountain.wilderness.metadata.assembly.spatial.routeStyleDistribution.switchback,
                forestBottlenecks: accumulator.forestBottlenecks + forest.wildernessTerrain.metadata.bottleneckCount,
                mountainBottlenecks: accumulator.mountainBottlenecks + mountain.wildernessTerrain.metadata.bottleneckCount
            };
        }, {
            forestSwitchbacks: 0,
            mountainSwitchbacks: 0,
            forestBottlenecks: 0,
            mountainBottlenecks: 0
        });

        expect(totals.mountainSwitchbacks).toBeGreaterThanOrEqual(totals.forestSwitchbacks);
        expect(totals.mountainBottlenecks).toBeGreaterThan(0);
    }, 60_000);

    it('stores selected biome in the manifest and built adventure', () => {
        const manifest = generateFixedAdventureManifest('manifest-biome', '2026-01-01T00:00:00.000Z', 'mountain');
        const built = buildAdventureFromManifest(manifest);

        expect(manifest.wildernessBiomeId).toBe('mountain');
        expect(built.wildernessTerrain.metadata.biomeId).toBe('mountain');
        expect(biomeProfiles[manifest.wildernessBiomeId].displayName).toBe('Mountain');
    });
});
