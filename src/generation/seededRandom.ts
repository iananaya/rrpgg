export interface SeededRandom {
    readonly nextFloat: () => number;
    readonly integer: (minInclusive: number, maxInclusive: number) => number;
    readonly choose: <T>(items: readonly T[]) => T;
    readonly shuffle: <T>(items: readonly T[]) => T[];
}

const hashSeed = (seed: string): number => {
    let hash = 2166136261;

    for (let index = 0; index < seed.length; index += 1) {
        hash ^= seed.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }

    return hash >>> 0;
};

export const createSeededRandom = (seed: string): SeededRandom => {
    let state = hashSeed(seed.length === 0 ? 'default-seed' : seed);

    const nextUint32 = (): number => {
        state += 0x6d2b79f5;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return (value ^ (value >>> 14)) >>> 0;
    };

    const nextFloat = (): number => nextUint32() / 4294967296;

    const integer = (minInclusive: number, maxInclusive: number): number => {
        if (!Number.isInteger(minInclusive) || !Number.isInteger(maxInclusive)) {
            throw new Error('Random integer bounds must be whole numbers.');
        }

        if (maxInclusive < minInclusive) {
            throw new Error('Random integer maximum must be greater than or equal to minimum.');
        }

        return minInclusive + Math.floor(nextFloat() * (maxInclusive - minInclusive + 1));
    };

    const choose = <T>(items: readonly T[]): T => {
        if (items.length === 0) {
            throw new Error('Cannot choose from an empty array.');
        }

        return items[integer(0, items.length - 1)];
    };

    const shuffle = <T>(items: readonly T[]): T[] => {
        const copy = [...items];

        for (let index = copy.length - 1; index > 0; index -= 1) {
            const swapIndex = integer(0, index);
            const value = copy[index];
            copy[index] = copy[swapIndex] as T;
            copy[swapIndex] = value as T;
        }

        return copy;
    };

    return {
        nextFloat,
        integer,
        choose,
        shuffle
    };
};
