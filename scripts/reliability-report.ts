import { formatReliabilityReport, runReliabilityHarness } from '../src/generation/reliabilityHarness';

const countArg = process.argv.find((arg) => arg.startsWith('--count='));
const seedsArg = process.argv.find((arg) => arg.startsWith('--seeds='));
const prefixArg = process.argv.find((arg) => arg.startsWith('--prefix='));
const count = countArg === undefined ? 500 : Number(countArg.slice('--count='.length));
const seeds = seedsArg === undefined
    ? undefined
    : seedsArg.slice('--seeds='.length).split(',').map((seed) => seed.trim()).filter((seed) => seed.length > 0);
const seedPrefix = prefixArg === undefined ? 'reliability-medium' : prefixArg.slice('--prefix='.length);

const stats = runReliabilityHarness({
    count: seeds === undefined ? count : undefined,
    seeds,
    seedPrefix
});

console.log(formatReliabilityReport(stats));

if (stats.failedAdventures > 0) {
    console.error('\nFailures:');

    for (const failure of stats.failures) {
        console.error(`${failure.seed}: ${failure.issues.map((issue) => `${issue.rule} ${issue.message}`).join('; ')}`);
    }

    process.exitCode = 1;
}
