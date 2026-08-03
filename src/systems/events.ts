import { PlayerVitals, RuntimeState } from '../state/runtimeState';
import { healingPotion } from '../content/items';
import { addPotion } from './inventory';
import { GridPosition } from '../world/grid';
import { RegionId } from '../world/region';
import { TileMap, getTile } from '../world/tileMap';
import { Direction, getAdjacentPosition } from './movement';

export type EventType = 'message' | 'heal' | 'transition-test' | 'potion-pickup' | 'battle';
export type EventActivation = 'enter' | 'interact';

export interface EventDefinition {
    readonly id: string;
    readonly type: EventType;
    readonly activation: EventActivation;
    readonly repeatable: boolean;
    readonly title: string;
    readonly message: string;
    readonly transition?: TransitionTarget;
    readonly enemyId?: string;
}

export interface TransitionTarget {
    readonly destinationRegionId: RegionId;
    readonly destinationEntryPointId: string;
    readonly destinationFacing: Direction;
}

export interface EventExecutionResult {
    readonly state: RuntimeState;
    readonly title: string;
    readonly message: string;
    readonly consumed: boolean;
    readonly transition?: TransitionTarget;
}

export const findEventById = (
    events: readonly EventDefinition[],
    eventId: string
): EventDefinition | null => {
    return events.find((event) => event.id === eventId) ?? null;
};

export const hasConsumedEvent = (state: RuntimeState, eventId: string): boolean => {
    return state.events.consumedEventIds.has(eventId);
};

export const getFacingTilePosition = (position: GridPosition, direction: Direction): GridPosition => {
    return getAdjacentPosition(position, direction);
};

export const healToMaximum = (vitals: PlayerVitals): PlayerVitals => ({
    currentHealth: vitals.maxHealth,
    maxHealth: vitals.maxHealth
});

export const resolveEventForTile = (
    eventId: string | undefined,
    events: readonly EventDefinition[],
    activation: EventActivation,
    state: RuntimeState
): EventDefinition | null => {
    if (eventId === undefined) {
        return null;
    }

    const event = findEventById(events, eventId);

    if (event === null || event.activation !== activation) {
        return null;
    }

    if (!event.repeatable && hasConsumedEvent(state, event.id)) {
        return null;
    }

    return event;
};

export const executeEvent = (
    event: EventDefinition,
    state: RuntimeState
): EventExecutionResult => {
    const consumedEventIds = event.repeatable
        ? state.events.consumedEventIds
        : new Set([...state.events.consumedEventIds, event.id]);

    if (event.type === 'heal') {
        const before = state.playerVitals.currentHealth;
        const playerVitals = healToMaximum(state.playerVitals);

        return {
            state: {
                ...state,
                playerVitals,
                events: { consumedEventIds }
            },
            title: event.title,
            message: `${event.message}\nHealth: ${before}/${playerVitals.maxHealth} -> ${playerVitals.currentHealth}/${playerVitals.maxHealth}`,
            consumed: !event.repeatable,
            ...(event.transition === undefined ? {} : { transition: event.transition })
        };
    }

    if (event.type === 'potion-pickup') {
        const inventory = addPotion(state.inventory, 1);

        return {
            state: {
                ...state,
                inventory,
                events: { consumedEventIds },
                run: {
                    ...state.run,
                    potionsCollected: state.run.potionsCollected + 1
                }
            },
            title: event.title,
            message: `${event.message}\nReceived: ${healingPotion.displayName}\nPotions: ${state.inventory.potionQuantity} -> ${inventory.potionQuantity}`,
            consumed: !event.repeatable,
            ...(event.transition === undefined ? {} : { transition: event.transition })
        };
    }

    return {
        state: {
            ...state,
            events: { consumedEventIds }
        },
        title: event.title,
        message: event.message,
        consumed: !event.repeatable,
        ...(event.transition === undefined ? {} : { transition: event.transition })
    };
};

export const getTileEventId = (
    map: TileMap,
    position: GridPosition
): string | undefined => {
    return getTile(map, position)?.eventId;
};
