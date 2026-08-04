import { generateAdventure, GenerationIssue } from './adventurePipeline';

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
    let slowestSeed: string | null = null;
    let slowestGenerationTimeMs = 0;

    for (const seed of seeds) {
        const startedAt = performance.now();
        const result = generateAdventure(seed);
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
        const wildernessRetries = result.diagnostics.wildernessAttempts - 1;
        const dungeonRetries = result.diagnostics.dungeonAttempts - 1;

        wildernessRetryCount += wildernessRetries;
        dungeonRetryCount += dungeonRetries;
        maximumRetriesObserved = Math.max(maximumRetriesObserved, wildernessRetries, dungeonRetries);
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
        failures
    };
};

export const formatReliabilityReport = (stats: ReliabilityStats): string => {
    return [
        `Seeds attempted: ${stats.seedsAttempted}`,
        `Successful adventures: ${stats.successfulAdventures}`,
        `Failed adventures: ${stats.failedAdventures}`,
        `Wilderness retries: ${stats.wildernessRetryCount}`,
        `Dungeon retries: ${stats.dungeonRetryCount}`,
        `Maximum retries observed: ${stats.maximumRetriesObserved}`,
        `Average generation time: ${stats.averageGenerationTimeMs.toFixed(3)}ms`,
        `Slowest seed: ${stats.slowestSeed ?? 'none'} (${stats.slowestGenerationTimeMs.toFixed(3)}ms)`,
        `Failure reasons: ${JSON.stringify(stats.failureReasonsByRule)}`
    ].join('\n');
};
