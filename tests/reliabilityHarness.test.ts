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

    it('generates 5,000 structurally valid adventures without failures', () => {
        const stats = runReliabilityHarness({
            count: 5000,
            seedPrefix: 'reliability-5000'
        });

        expect(stats.seedsAttempted).toBe(5000);
        expect(stats.successfulAdventures).toBe(5000);
        expect(stats.failedAdventures).toBe(0);
        expect(stats.failures).toEqual([]);
        expect(stats.failureReasonsByRule).toEqual({});
        expect(stats.maximumRetriesObserved).toBeLessThan(20);
    }, 60000);
});
