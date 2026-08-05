import { describe, expect, it } from 'vitest';
import { createSequentialSeeds, runReliabilityHarness } from '../src/generation/reliabilityHarness';

describe('adventure generation reliability harness', () => {
    it('supports supplied seed lists', () => {
        const stats = runReliabilityHarness({
            seeds: ['supplied-a', 'supplied-b']
        });

        expect(stats.seedsAttempted).toBe(2);
        expect(stats.successfulAdventures).toBe(2);
        expect(stats.failedAdventures).toBe(0);
    });

    it('supports sequential generated seeds', () => {
        expect(createSequentialSeeds(3, 'seq')).toEqual([
            'seq-0',
            'seq-1',
            'seq-2'
        ]);
    });

    it('generates structurally valid adventures for a representative batch', () => {
        const stats = runReliabilityHarness({
            count: 50,
            seedPrefix: 'reliability-batch'
        });

        expect(stats.seedsAttempted).toBe(50);
        expect(stats.successfulAdventures).toBe(50);
        expect(stats.failedAdventures).toBe(0);
        expect(stats.failures).toEqual([]);
        expect(stats.failureReasonsByRule).toEqual({});
        expect(stats.maximumRetriesObserved).toBeLessThan(20);
        expect(stats.biomeSplit).toEqual({
            forest: 25,
            mountain: 25
        });
    }, 90_000);

    it('creates the deterministic 5,000-seed reliability set used by the command-line harness', () => {
        const seeds = createSequentialSeeds(5_000, 'reliability-5000');

        expect(seeds).toHaveLength(5_000);
        expect(seeds[0]).toBe('reliability-5000-0');
        expect(seeds[4_999]).toBe('reliability-5000-4999');
    });
});
