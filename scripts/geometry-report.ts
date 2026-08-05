import { generateWilderness, validateGeneratedWilderness } from '../src/generation/wildernessGenerator';
import { BiomeId, getBiomeProfile } from '../src/generation/biomeProfiles';

interface GeometryFailure {
    readonly seed: string;
    readonly errors: readonly string[];
}

const countArg = process.argv.find((arg) => arg.startsWith('--count='));
const seedsArg = process.argv.find((arg) => arg.startsWith('--seeds='));
const prefixArg = process.argv.find((arg) => arg.startsWith('--prefix='));
const count = countArg === undefined ? 150 : Number(countArg.slice('--count='.length));
const seeds = seedsArg === undefined
    ? Array.from({ length: count }, (_value, index) => `${prefixArg === undefined ? 'geometry-quick' : prefixArg.slice('--prefix='.length)}-${index}`)
    : seedsArg.slice('--seeds='.length).split(',').map((seed) => seed.trim()).filter((seed) => seed.length > 0);

const failures: GeometryFailure[] = [];
let successfulMaps = 0;
let totalGenerationTimeMs = 0;
let totalRetries = 0;
let maximumRetriesObserved = 0;
let slowestSeed = 'none';
let slowestGenerationTimeMs = 0;
let totalRectangularityScore = 0;
let totalEdgeIrregularity = 0;
let totalObstacleClusterCount = 0;
let totalObstacleClusterSize = 0;
let totalIsolatedObstacleCount = 0;
let totalAlternateLocalRouteCount = 0;
let totalBoundaryStraightness = 0;
let totalConcealmentOpportunityCount = 0;
let totalMeaningfulDeadEndCount = 0;
let totalSkeletonDirectDistance = 0;
let totalSkeletonRouteDistance = 0;
let totalSkeletonHorizontalSpread = 0;
let totalSkeletonVerticalSpread = 0;
let totalSkeletonDirectionChanges = 0;
let totalSkeletonCollinearity = 0;
let totalOptionalCandidateCount = 0;
let totalAcceptedOptionalEdgeCount = 0;
let totalOptionalLoopCount = 0;
let totalShortcutCount = 0;
let totalCrossroadsCount = 0;
const skeletonStyleCounts = new Map<string, number>();
const entranceEdgeCounts = new Map<string, number>();
const exitEdgeCounts = new Map<string, number>();
const failureReasons = new Map<string, number>();
const biomeCounts = new Map<string, number>();
const crossBiomeComparisonCount = 50;
let crossBiomeComparisonSuccesses = 0;
const crossBiomeComparisonFailures: string[] = [];

for (const seed of seeds) {
    const startedAt = performance.now();

    try {
        const biomeId: BiomeId = seed.endsWith('-forest') ? 'forest' : seed.endsWith('-mountain') ? 'mountain' : (successfulMaps + failures.length) % 2 === 0 ? 'forest' : 'mountain';
        const wilderness = generateWilderness(seed, getBiomeProfile(biomeId));
        const elapsedMs = performance.now() - startedAt;
        const validation = validateGeneratedWilderness(wilderness);

        totalGenerationTimeMs += elapsedMs;

        if (elapsedMs > slowestGenerationTimeMs) {
            slowestGenerationTimeMs = elapsedMs;
            slowestSeed = seed;
        }

        if (!validation.valid) {
            failures.push({ seed, errors: validation.errors });

            for (const error of validation.errors) {
                failureReasons.set(error, (failureReasons.get(error) ?? 0) + 1);
            }

            continue;
        }

        successfulMaps += 1;
        biomeCounts.set(biomeId, (biomeCounts.get(biomeId) ?? 0) + 1);
        const spatial = wilderness.metadata.assembly.spatial;
        const retries = wilderness.metadata.attemptCount - 1;
        totalRetries += retries;
        maximumRetriesObserved = Math.max(maximumRetriesObserved, retries);
        totalRectangularityScore += spatial.rectangularityScore;
        totalEdgeIrregularity += spatial.edgeIrregularity;
        totalObstacleClusterCount += spatial.obstacleClusterCount;
        totalObstacleClusterSize += spatial.averageObstacleClusterSize;
        totalIsolatedObstacleCount += spatial.isolatedObstacleCount;
        totalAlternateLocalRouteCount += spatial.alternateLocalRouteCount;
        totalBoundaryStraightness += spatial.boundaryStraightness;
        totalConcealmentOpportunityCount += spatial.concealmentOpportunityCount;
        totalMeaningfulDeadEndCount += spatial.meaningfulDeadEndCount;
        const skeleton = wilderness.graph.skeleton;
        totalSkeletonDirectDistance += skeleton.metadata.entranceToExitDirectDistance;
        totalSkeletonRouteDistance += skeleton.metadata.estimatedCriticalRouteDistance;
        totalSkeletonHorizontalSpread += skeleton.metadata.horizontalSpread;
        totalSkeletonVerticalSpread += skeleton.metadata.verticalSpread;
        totalSkeletonDirectionChanges += skeleton.metadata.directionChangeCount;
        totalSkeletonCollinearity += skeleton.metadata.collinearityScore;
        skeletonStyleCounts.set(skeleton.style, (skeletonStyleCounts.get(skeleton.style) ?? 0) + 1);
        entranceEdgeCounts.set(skeleton.metadata.entranceAnchor.edge, (entranceEdgeCounts.get(skeleton.metadata.entranceAnchor.edge) ?? 0) + 1);
        exitEdgeCounts.set(skeleton.metadata.exitAnchor.edge, (exitEdgeCounts.get(skeleton.metadata.exitAnchor.edge) ?? 0) + 1);
        const optional = wilderness.graph.optionalConnectionMetadata;
        totalOptionalCandidateCount += optional.candidateCount;
        totalAcceptedOptionalEdgeCount += optional.acceptedCount;
        totalOptionalLoopCount += optional.loopCount;
        totalShortcutCount += optional.shortcutCount;
        totalCrossroadsCount += optional.crossroadsCount;
    } catch (error) {
        const elapsedMs = performance.now() - startedAt;
        totalGenerationTimeMs += elapsedMs;
        const message = error instanceof Error ? error.message : String(error);

        failures.push({ seed, errors: [message] });
        failureReasons.set(message, (failureReasons.get(message) ?? 0) + 1);
    }
}

for (let index = 0; index < crossBiomeComparisonCount; index += 1) {
    const seed = `geometry-cross-biome-${index}`;

    try {
        const forest = generateWilderness(seed, getBiomeProfile('forest'));
        const mountain = generateWilderness(seed, getBiomeProfile('mountain'));

        if (
            forest.metadata.structuralPlanId !== mountain.metadata.structuralPlanId
            || forest.metadata.structuralSignature !== mountain.metadata.structuralSignature
            || JSON.stringify(forest.metadata.structuralPlan.anchors) !== JSON.stringify(mountain.metadata.structuralPlan.anchors)
            || JSON.stringify(forest.metadata.structuralPlan.requiredEdges) !== JSON.stringify(mountain.metadata.structuralPlan.requiredEdges)
            || JSON.stringify(forest.metadata.structuralPlan.optionalEdges) !== JSON.stringify(mountain.metadata.structuralPlan.optionalEdges)
            || JSON.stringify(forest.metadata.structuralPlan.eventAssignments) !== JSON.stringify(mountain.metadata.structuralPlan.eventAssignments)
        ) {
            crossBiomeComparisonFailures.push(`${seed}: structural identity mismatch`);
            continue;
        }

        crossBiomeComparisonSuccesses += 1;
    } catch (error) {
        crossBiomeComparisonFailures.push(`${seed}: ${error instanceof Error ? error.message : String(error)}`);
    }
}

console.log([
    `Geometry seeds attempted: ${seeds.length}`,
    `Successful wilderness maps: ${successfulMaps}`,
    `Failed wilderness maps: ${failures.length}`,
    `Biome split: ${JSON.stringify(Object.fromEntries(biomeCounts))}`,
    `Wilderness retries: ${totalRetries}`,
    `Maximum retries observed: ${maximumRetriesObserved}`,
    `Average generation time: ${(seeds.length === 0 ? 0 : totalGenerationTimeMs / seeds.length).toFixed(3)}ms`,
    `Slowest seed: ${slowestSeed} (${slowestGenerationTimeMs.toFixed(3)}ms)`,
    `Average rectangularity score: ${(successfulMaps === 0 ? 0 : totalRectangularityScore / successfulMaps).toFixed(3)}`,
    `Average edge irregularity: ${(successfulMaps === 0 ? 0 : totalEdgeIrregularity / successfulMaps).toFixed(3)}`,
    `Average obstacle formation count: ${(successfulMaps === 0 ? 0 : totalObstacleClusterCount / successfulMaps).toFixed(3)}`,
    `Average obstacle formation size: ${(successfulMaps === 0 ? 0 : totalObstacleClusterSize / successfulMaps).toFixed(3)}`,
    `Total isolated obstacle count: ${totalIsolatedObstacleCount}`,
    `Average alternate local routes: ${(successfulMaps === 0 ? 0 : totalAlternateLocalRouteCount / successfulMaps).toFixed(3)}`,
    `Average boundary straightness: ${(successfulMaps === 0 ? 0 : totalBoundaryStraightness / successfulMaps).toFixed(3)}`,
    `Average concealment opportunities: ${(successfulMaps === 0 ? 0 : totalConcealmentOpportunityCount / successfulMaps).toFixed(3)}`,
    `Average meaningful dead ends: ${(successfulMaps === 0 ? 0 : totalMeaningfulDeadEndCount / successfulMaps).toFixed(3)}`,
    `Skeleton styles: ${JSON.stringify(Object.fromEntries(skeletonStyleCounts))}`,
    `Skeleton entrance edges: ${JSON.stringify(Object.fromEntries(entranceEdgeCounts))}`,
    `Skeleton exit edges: ${JSON.stringify(Object.fromEntries(exitEdgeCounts))}`,
    `Average skeleton direct distance: ${(successfulMaps === 0 ? 0 : totalSkeletonDirectDistance / successfulMaps).toFixed(3)}`,
    `Average skeleton route distance: ${(successfulMaps === 0 ? 0 : totalSkeletonRouteDistance / successfulMaps).toFixed(3)}`,
    `Average skeleton spread: ${(successfulMaps === 0 ? 0 : totalSkeletonHorizontalSpread / successfulMaps).toFixed(3)}x${(successfulMaps === 0 ? 0 : totalSkeletonVerticalSpread / successfulMaps).toFixed(3)}`,
    `Average skeleton direction changes: ${(successfulMaps === 0 ? 0 : totalSkeletonDirectionChanges / successfulMaps).toFixed(3)}`,
    `Average skeleton collinearity: ${(successfulMaps === 0 ? 0 : totalSkeletonCollinearity / successfulMaps).toFixed(3)}`,
    `Average optional candidates: ${(successfulMaps === 0 ? 0 : totalOptionalCandidateCount / successfulMaps).toFixed(3)}`,
    `Average accepted optional edges: ${(successfulMaps === 0 ? 0 : totalAcceptedOptionalEdgeCount / successfulMaps).toFixed(3)}`,
    `Total optional loops: ${totalOptionalLoopCount}`,
    `Total shortcuts: ${totalShortcutCount}`,
    `Total crossroads: ${totalCrossroadsCount}`,
    `Cross-biome comparison seeds: ${crossBiomeComparisonCount}`,
    `Cross-biome structural matches: ${crossBiomeComparisonSuccesses}`,
    `Cross-biome structural failures: ${crossBiomeComparisonFailures.length}`,
    `Failure reasons: ${JSON.stringify(Object.fromEntries(failureReasons))}`
].join('\n'));

if (failures.length > 0 || crossBiomeComparisonFailures.length > 0) {
    console.error('\nFailures:');

    for (const failure of failures) {
        console.error(`${failure.seed}: ${failure.errors.join('; ')}`);
    }

    for (const failure of crossBiomeComparisonFailures) {
        console.error(failure);
    }

    process.exitCode = 1;
}
