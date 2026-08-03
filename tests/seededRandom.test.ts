import { describe, expect, it } from 'vitest';
import { createSeededRandom } from '../src/generation/seededRandom';

describe('seeded random', () => {
    it('returns floats from zero inclusive to one exclusive', () => {
        const random = createSeededRandom('bounds');

        for (let index = 0; index < 100; index += 1) {
            const value = random.nextFloat();
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThan(1);
        }
    });

    it('returns integers inside inclusive bounds', () => {
        const random = createSeededRandom('integer-bounds');

        for (let index = 0; index < 100; index += 1) {
            const value = random.integer(2, 4);
            expect(value).toBeGreaterThanOrEqual(2);
            expect(value).toBeLessThanOrEqual(4);
            expect(Number.isInteger(value)).toBe(true);
        }
    });

    it('chooses deterministically from an array', () => {
        const first = createSeededRandom('choice').choose(['a', 'b', 'c']);
        const second = createSeededRandom('choice').choose(['a', 'b', 'c']);

        expect(first).toBe(second);
    });

    it('shuffles a copy without mutating input', () => {
        const input = ['a', 'b', 'c', 'd'];
        const shuffled = createSeededRandom('shuffle').shuffle(input);

        expect(input).toEqual(['a', 'b', 'c', 'd']);
        expect(shuffled).toHaveLength(input.length);
        expect([...shuffled].sort()).toEqual([...input].sort());
    });
});
