import { describe, expect, it } from 'vitest';
import { testEvents } from '../src/content/testEvents';
import { regions } from '../src/content/regions';
import { createInitialRuntimeState, RuntimeState } from '../src/state/runtimeState';
import {
    executeEvent,
    findEventById,
    getFacingTilePosition,
    healToMaximum,
    resolveEventForTile
} from '../src/systems/events';

const stateWithConsumed = (eventId: string): RuntimeState => ({
    ...createInitialRuntimeState(),
    currentRegionId: 'town',
    playerPosition: { x: 2, y: 5 },
    facing: 'right',
    events: {
        consumedEventIds: new Set([eventId])
    }
});

describe('event definitions', () => {
    it('looks up an event by ID', () => {
        expect(findEventById(testEvents, 'wilderness-warning')?.type).toBe('message');
    });

    it('rejects an unknown event ID safely', () => {
        expect(findEventById(testEvents, 'missing-event')).toBeNull();
        expect(resolveEventForTile('missing-event', testEvents, 'enter', createInitialRuntimeState())).toBeNull();
    });
});

describe('event runtime behavior', () => {
    it('consumes one-time events', () => {
        const event = findEventById(testEvents, 'wilderness-warning');

        if (event === null) {
            throw new Error('Expected wilderness-warning event.');
        }

        const result = executeEvent(event, createInitialRuntimeState());

        expect(result.state.events.consumedEventIds.has('wilderness-warning')).toBe(true);
        expect(resolveEventForTile('wilderness-warning', testEvents, 'enter', result.state)).toBeNull();
    });

    it('allows repeatable events to resolve repeatedly', () => {
        const initialState = createInitialRuntimeState();
        const first = resolveEventForTile('town-heal', testEvents, 'enter', initialState);

        if (first === null) {
            throw new Error('Expected town-heal event.');
        }

        const result = executeEvent(first, initialState);
        const second = resolveEventForTile('town-heal', testEvents, 'enter', result.state);

        expect(first.repeatable).toBe(true);
        expect(result.state.events.consumedEventIds.has('town-heal')).toBe(false);
        expect(second?.id).toBe('town-heal');
    });

    it('picks up a one-time potion event', () => {
        const event = findEventById(testEvents, 'wilderness-potion');

        if (event === null) {
            throw new Error('Expected wilderness-potion event.');
        }

        const result = executeEvent(event, createInitialRuntimeState());

        expect(result.state.inventory.potionQuantity).toBe(1);
        expect(result.state.events.consumedEventIds.has('wilderness-potion')).toBe(true);
        expect(resolveEventForTile('wilderness-potion', testEvents, 'enter', result.state)).toBeNull();
    });

    it('does not resolve an event with the wrong activation mode', () => {
        expect(resolveEventForTile('dungeon-warning', testEvents, 'enter', createInitialRuntimeState())).toBeNull();
        expect(resolveEventForTile('dungeon-warning', testEvents, 'interact', createInitialRuntimeState())?.type)
            .toBe('message');
    });

    it('does not resolve a consumed one-time event', () => {
        expect(resolveEventForTile('wilderness-warning', testEvents, 'enter', stateWithConsumed('wilderness-warning'))).toBeNull();
    });

    it('determines the tile in front of the player', () => {
        expect(getFacingTilePosition({ x: 4, y: 4 }, 'up')).toEqual({ x: 4, y: 3 });
        expect(getFacingTilePosition({ x: 4, y: 4 }, 'right')).toEqual({ x: 5, y: 4 });
    });

    it('heals without exceeding maximum health', () => {
        expect(healToMaximum({ currentHealth: 4, maxHealth: 10 })).toEqual({
            currentHealth: 10,
            maxHealth: 10
        });
        expect(healToMaximum({ currentHealth: 10, maxHealth: 10 })).toEqual({
            currentHealth: 10,
            maxHealth: 10
        });
    });

    it('resolves event references from map tiles', () => {
        const messageTile = regions.wilderness.tileMap.tiles[2]?.[6];
        const potionTile = regions.wilderness.tileMap.tiles[8]?.[9];
        const transitionTile = regions.town.tileMap.tiles[5]?.[14];

        expect(messageTile?.eventId).toBe('wilderness-warning');
        expect(potionTile?.eventId).toBe('wilderness-potion');
        expect(transitionTile?.eventId).toBe('town-to-wilderness');
    });
});
