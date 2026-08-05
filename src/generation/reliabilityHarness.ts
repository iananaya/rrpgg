import { generateAdventure, GenerationIssue } from './adventurePipeline';
import { BiomeId } from './biomeProfiles';
import { RouteStyle } from './wildernessGenerator';

export interface ReliabilityHarnessOptions {
    readonly count?: number;
    readonly seeds?: readonly string[];
    readonly seedPrefix?: string;
}

export interface ReliabilityFailure {
    readonly seed: string;
    readonly issues: readonly GenerationIssue[];
}

export interface ReliabilityStats {
    readonly seedsAttempted: number;
    readonly successfulAdventures: number;
    readonly failedAdventures: number;
    readonly wildernessRetryCount: number;
    readonly dungeonRetryCount: number;
    readonly maximumRetriesObserved: number;
    readonly averageGenerationTimeMs: number;
    readonly slowestSeed: string | null;
    readonly slowestGenerationTimeMs: number;
    readonly failureReasonsByRule: Readonly<Record<string, number>>;
    readonly routeStyleDistribution: Readonly<Record<RouteStyle, number>>;
    readonly averageBendCount: number;
    readonly averageRouteWidth: number;
    readonly averageLongestStraightRun: number;
    readonly averageMicroFeatureCount: number;
    readonly averageRefinedLargestVisibleStraight: number;
    readonly averageRefinedThresholdCount: number;
    readonly averageRefinedSubspaceCount: number;
    readonly averageRectangularityScore: number;
    readonly averageEdgeIrregularity: number;
    readonly averageObstacleClusterCount: number;
    readonly averageObstacleClusterSize: number;
    readonly totalIsolatedObstacleCount: number;
    readonly averageAlternateLocalRouteCount: number;
    readonly averageBoundaryStraightness: number;
    readonly averageConcealmentOpportunityCount: number;
    readonly averageMeaningfulDeadEndCount: number;
    readonly biomeSplit: Readonly<Record<BiomeId, number>>;
    readonly averageOptionalCandidateCount: number;
    readonly averageAcceptedOptionalEdgeCount: number;
    readonly totalOptionalLoopCount: number;
    readonly totalShortcutCount: number;
    readonly totalCrossroadsCount: number;
    readonly failures: readonly ReliabilityFailure[];
}

export const createSequentialSeeds = (
    count: number,
    seedPrefix = 'reliability-seed'
): readonly string[] => {
    return Array.from({ length: count }, (_value, index) => `${seedPrefix}-${index}`);
};

export const runReliabilityHarness = (
    options: ReliabilityHarnessOptions
): ReliabilityStats => {
    const seeds = options.seeds ?? createSequentialSeeds(options.count ?? 100, options.seedPrefix);
    const failures: ReliabilityFailure[] = [];
    const failureReasons = new Map<string, number>();
    let successfulAdventures = 0;
    let wildernessRetryCount = 0;
    let dungeonRetryCount = 0;
    let maximumRetriesObserved = 0;
    let totalGenerationTimeMs = 0;
    let totalBendCount = 0;
    let totalAverageRouteWidth = 0;
    let totalLongestStraightRun = 0;
    let totalMicroFeatureCount = 0;
    let totalRefinedLargestVisibleStraight = 0;
    let totalRefinedThresholdCount = 0;
    let totalRefinedSubspaceCount = 0;
    let totalRectangularityScore = 0;
    let totalEdgeIrregularity = 0;
    let totalObstacleClusterCount = 0;
    let totalObstacleClusterSize = 0;
    let totalIsolatedObstacleCount = 0;
    let totalAlternateLocalRouteCount = 0;
    let totalBoundaryStraightness = 0;
    let totalConcealmentOpportunityCount = 0;
    let totalMeaningfulDeadEndCount = 0;
    let totalOptionalCandidateCount = 0;
    let totalAcceptedOptionalEdgeCount = 0;
    let totalOptionalLoopCount = 0;
    let totalShortcutCount = 0;
    let totalCrossroadsCount = 0;
    let slowestSeed: string | null = null;
    let slowestGenerationTimeMs = 0;
    const routeStyleDistribution = createEmptyRouteStyleDistribution();
    const biomeSplit: Record<BiomeId, number> = {
        forest: 0,
        mountain: 0
    };

    for (const [index, seed] of seeds.entries()) {
        const startedAt = performance.now();
        const biomeId: BiomeId = index % 2 === 0 ? 'forest' : 'mountain';
        const result = generateAdventure(seed, biomeId);
        const elapsedMs = performance.now() - startedAt;

        totalGenerationTimeMs += elapsedMs;

        if (elapsedMs > slowestGenerationTimeMs) {
            slowestGenerationTimeMs = elapsedMs;
            slowestSeed = seed;
        }

        if (!result.ok) {
            failures.push({
                seed,
                issues: result.issues
            });

            for (const issue of result.issues) {
                failureReasons.set(issue.rule, (failureReasons.get(issue.rule) ?? 0) + 1);
            }

            continue;
        }

        successfulAdventures += 1;
        biomeSplit[result.adventure.manifest.wildernessBiomeId] += 1;
        const wildernessRetries = result.diagnostics.wildernessAttempts - 1;
        const dungeonRetries = result.diagnostics.dungeonAttempts - 1;

        wildernessRetryCount += wildernessRetries;
        dungeonRetryCount += dungeonRetries;
        maximumRetriesObserved = Math.max(maximumRetriesObserved, wildernessRetries, dungeonRetries);

        const spatial = result.adventure.wilderness.metadata.assembly.spatial;
        const refinement = result.adventure.wilderness.metadata.assembly.refinement;
        const optionalConnections = result.adventure.wilderness.graph.optionalConnectionMetadata;

        totalBendCount += spatial.bendCount;
        totalAverageRouteWidth += spatial.averageRouteWidth;
        totalLongestStraightRun += spatial.longestStraightRun;
        totalMicroFeatureCount += spatial.sidePocketCount + spatial.blindSpurCount;
        totalRefinedLargestVisibleStraight += refinement.largestVisibleStraight;
        totalRefinedThresholdCount += refinement.thresholdCount;
        totalRefinedSubspaceCount += refinement.subspaceCount;
        totalRectangularityScore += spatial.rectangularityScore;
        totalEdgeIrregularity += spatial.edgeIrregularity;
        totalObstacleClusterCount += spatial.obstacleClusterCount;
        totalObstacleClusterSize += spatial.averageObstacleClusterSize;
        totalIsolatedObstacleCount += spatial.isolatedObstacleCount;
        totalAlternateLocalRouteCount += spatial.alternateLocalRouteCount;
        totalBoundaryStraightness += spatial.boundaryStraightness;
        totalConcealmentOpportunityCount += spatial.concealmentOpportunityCount;
        totalMeaningfulDeadEndCount += spatial.meaningfulDeadEndCount;
        totalOptionalCandidateCount += optionalConnections.candidateCount;
        totalAcceptedOptionalEdgeCount += optionalConnections.acceptedCount;
        totalOptionalLoopCount += optionalConnections.loopCount;
        totalShortcutCount += optionalConnections.shortcutCount;
        totalCrossroadsCount += optionalConnections.crossroadsCount;

        for (const [style, count] of Object.entries(spatial.routeStyleDistribution)) {
            routeStyleDistribution[style as RouteStyle] += count;
        }
    }

    return {
        seedsAttempted: seeds.length,
        successfulAdventures,
        failedAdventures: failures.length,
        wildernessRetryCount,
        dungeonRetryCount,
        maximumRetriesObserved,
        averageGenerationTimeMs: seeds.length === 0 ? 0 : totalGenerationTimeMs / seeds.length,
        slowestSeed,
        slowestGenerationTimeMs,
        failureReasonsByRule: Object.fromEntries(failureReasons),
        routeStyleDistribution,
        averageBendCount: successfulAdventures === 0 ? 0 : totalBendCount / successfulAdventures,
        averageRouteWidth: successfulAdventures === 0 ? 0 : totalAverageRouteWidth / successfulAdventures,
        averageLongestStraightRun: successfulAdventures === 0 ? 0 : totalLongestStraightRun / successfulAdventures,
        averageMicroFeatureCount: successfulAdventures === 0 ? 0 : totalMicroFeatureCount / successfulAdventures,
        averageRefinedLargestVisibleStraight: successfulAdventures === 0 ? 0 : totalRefinedLargestVisibleStraight / successfulAdventures,
        averageRefinedThresholdCount: successfulAdventures === 0 ? 0 : totalRefinedThresholdCount / successfulAdventures,
        averageRefinedSubspaceCount: successfulAdventures === 0 ? 0 : totalRefinedSubspaceCount / successfulAdventures,
        averageRectangularityScore: successfulAdventures === 0 ? 0 : totalRectangularityScore / successfulAdventures,
        averageEdgeIrregularity: successfulAdventures === 0 ? 0 : totalEdgeIrregularity / successfulAdventures,
        averageObstacleClusterCount: successfulAdventures === 0 ? 0 : totalObstacleClusterCount / successfulAdventures,
        averageObstacleClusterSize: successfulAdventures === 0 ? 0 : totalObstacleClusterSize / successfulAdventures,
        totalIsolatedObstacleCount,
        averageAlternateLocalRouteCount: successfulAdventures === 0 ? 0 : totalAlternateLocalRouteCount / successfulAdventures,
        averageBoundaryStraightness: successfulAdventures === 0 ? 0 : totalBoundaryStraightness / successfulAdventures,
        averageConcealmentOpportunityCount: successfulAdventures === 0 ? 0 : totalConcealmentOpportunityCount / successfulAdventures,
        averageMeaningfulDeadEndCount: successfulAdventures === 0 ? 0 : totalMeaningfulDeadEndCount / successfulAdventures,
        biomeSplit,
        averageOptionalCandidateCount: successfulAdventures === 0 ? 0 : totalOptionalCandidateCount / successfulAdventures,
        averageAcceptedOptionalEdgeCount: successfulAdventures === 0 ? 0 : totalAcceptedOptionalEdgeCount / successfulAdventures,
        totalOptionalLoopCount,
        totalShortcutCount,
        totalCrossroadsCount,
        failures
    };
};

export const formatReliabilityReport = (stats: ReliabilityStats): string => {
    return [
        `Seeds attempted: ${stats.seedsAttempted}`,
        `Successful adventures: ${stats.successfulAdventures}`,
        `Failed adventures: ${stats.failedAdventures}`,
        `Biome split: ${JSON.stringify(stats.biomeSplit)}`,
        `Wilderness retries: ${stats.wildernessRetryCount}`,
        `Dungeon retries: ${stats.dungeonRetryCount}`,
        `Maximum retries observed: ${stats.maximumRetriesObserved}`,
        `Average generation time: ${stats.averageGenerationTimeMs.toFixed(3)}ms`,
        `Slowest seed: ${stats.slowestSeed ?? 'none'} (${stats.slowestGenerationTimeMs.toFixed(3)}ms)`,
        `Failure reasons: ${JSON.stringify(stats.failureReasonsByRule)}`,
        `Route style distribution: ${JSON.stringify(stats.routeStyleDistribution)}`,
        `Average bend count: ${stats.averageBendCount.toFixed(3)}`,
        `Average route width: ${stats.averageRouteWidth.toFixed(3)}`,
        `Average longest straight run: ${stats.averageLongestStraightRun.toFixed(3)}`,
        `Average micro-feature count: ${stats.averageMicroFeatureCount.toFixed(3)}`,
        `Average refined largest visible straight: ${stats.averageRefinedLargestVisibleStraight.toFixed(3)}`,
        `Average refined threshold count: ${stats.averageRefinedThresholdCount.toFixed(3)}`,
        `Average refined subspace count: ${stats.averageRefinedSubspaceCount.toFixed(3)}`,
        `Average rectangularity score: ${stats.averageRectangularityScore.toFixed(3)}`,
        `Average edge irregularity: ${stats.averageEdgeIrregularity.toFixed(3)}`,
        `Average obstacle formation count: ${stats.averageObstacleClusterCount.toFixed(3)}`,
        `Average obstacle formation size: ${stats.averageObstacleClusterSize.toFixed(3)}`,
        `Total isolated obstacle count: ${stats.totalIsolatedObstacleCount}`,
        `Average alternate local routes: ${stats.averageAlternateLocalRouteCount.toFixed(3)}`,
        `Average boundary straightness: ${stats.averageBoundaryStraightness.toFixed(3)}`,
        `Average concealment opportunities: ${stats.averageConcealmentOpportunityCount.toFixed(3)}`,
        `Average meaningful dead ends: ${stats.averageMeaningfulDeadEndCount.toFixed(3)}`,
        `Average optional candidates: ${stats.averageOptionalCandidateCount.toFixed(3)}`,
        `Average accepted optional edges: ${stats.averageAcceptedOptionalEdgeCount.toFixed(3)}`,
        `Total optional loops: ${stats.totalOptionalLoopCount}`,
        `Total shortcuts: ${stats.totalShortcutCount}`,
        `Total crossroads: ${stats.totalCrossroadsCount}`
    ].join('\n');
};

const createEmptyRouteStyleDistribution = (): Record<RouteStyle, number> => ({
    'winding-trail': 0,
    'broad-path': 0,
    'tight-passage': 0,
    switchback: 0,
    'meandering-route': 0,
    'crossroads-approach': 0,
    'hidden-spur': 0,
    'long-quiet-road': 0
});
