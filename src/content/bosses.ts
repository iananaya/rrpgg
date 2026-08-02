export interface BossArchetype {
    readonly id: string;
    readonly displayName: string;
    readonly maxHealth: number;
    readonly attackDamage: number;
    readonly description?: string;
    readonly isBoss: true;
}

export const cavernHeart: BossArchetype = {
    id: 'cavern-heart',
    displayName: 'Cavern Heart',
    maxHealth: 9,
    attackDamage: 3,
    description: 'The fixed adventure boss encounter.',
    isBoss: true
};

export const bossArchetypes: readonly BossArchetype[] = [
    cavernHeart
];
