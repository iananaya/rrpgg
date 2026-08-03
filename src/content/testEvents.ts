import { EventDefinition } from '../systems/events';

export const testEvents: readonly EventDefinition[] = [
    {
        id: 'town-heal',
        type: 'heal',
        activation: 'enter',
        repeatable: true,
        title: 'Town Well',
        message: 'The town well restores your health.'
    },
    {
        id: 'town-to-wilderness',
        type: 'transition-test',
        activation: 'enter',
        repeatable: true,
        title: 'Town Gate',
        message: 'You leave town for the wilderness.',
        transition: {
            destinationRegionId: 'wilderness',
            destinationEntryPointId: 'fromTown',
            destinationFacing: 'right'
        }
    },
    {
        id: 'wilderness-to-town',
        type: 'transition-test',
        activation: 'enter',
        repeatable: true,
        title: 'Road to Town',
        message: 'You return to town.',
        transition: {
            destinationRegionId: 'town',
            destinationEntryPointId: 'fromWilderness',
            destinationFacing: 'left'
        }
    },
    {
        id: 'wilderness-warning',
        type: 'message',
        activation: 'enter',
        repeatable: false,
        title: 'Bent Trail Marker',
        message: 'The trail marker points toward an old dungeon.'
    },
    {
        id: 'wilderness-potion',
        type: 'potion-pickup',
        activation: 'enter',
        repeatable: false,
        title: 'Found Supplies',
        message: 'You find a useful potion beside the trail.'
    },
    {
        id: 'wilderness-battle',
        type: 'battle',
        activation: 'enter',
        repeatable: false,
        title: 'Trail Ambush',
        message: 'A hostile creature blocks the trail.',
        enemyId: 'trail-slime'
    },
    {
        id: 'wilderness-to-dungeon',
        type: 'transition-test',
        activation: 'enter',
        repeatable: true,
        title: 'Dungeon Approach',
        message: 'You enter the dungeon.',
        transition: {
            destinationRegionId: 'dungeon',
            destinationEntryPointId: 'fromWilderness',
            destinationFacing: 'right'
        }
    },
    {
        id: 'dungeon-to-wilderness',
        type: 'transition-test',
        activation: 'enter',
        repeatable: true,
        title: 'Dungeon Exit',
        message: 'You step back into the wilderness.',
        transition: {
            destinationRegionId: 'wilderness',
            destinationEntryPointId: 'fromDungeon',
            destinationFacing: 'left'
        }
    },
    {
        id: 'dungeon-warning',
        type: 'message',
        activation: 'interact',
        repeatable: false,
        title: 'Cracked Warning',
        message: 'A warning is carved into the stone: something waits ahead.'
    },
    {
        id: 'dungeon-potion',
        type: 'potion-pickup',
        activation: 'enter',
        repeatable: false,
        title: 'Dusty Cache',
        message: 'You find a potion tucked behind a loose stone.'
    },
    {
        id: 'dungeon-to-boss',
        type: 'transition-test',
        activation: 'enter',
        repeatable: true,
        title: 'Deep Door',
        message: 'You pass into the boss room. The route is one-way for this prototype.',
        transition: {
            destinationRegionId: 'boss-room',
            destinationEntryPointId: 'fromDungeon',
            destinationFacing: 'right'
        }
    },
    {
        id: 'boss-battle',
        type: 'battle',
        activation: 'enter',
        repeatable: false,
        title: 'Boss Encounter',
        message: 'The boss battle begins.',
        enemyId: 'cavern-heart'
    }
];
