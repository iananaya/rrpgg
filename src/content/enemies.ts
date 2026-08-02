export interface EnemyArchetype {
    readonly id: string;
    readonly displayName: string;
    readonly maxHealth: number;
    readonly attackDamage: number;
    readonly description?: string;
}

export const trailSlime: EnemyArchetype = {
    id: 'trail-slime',
    displayName: 'Trail Slime',
    maxHealth: 6,
    attackDamage: 2,
    description: 'A small hostile creature blocking the trail.'
};

export const enemyArchetypes: readonly EnemyArchetype[] = [
    trailSlime
];
