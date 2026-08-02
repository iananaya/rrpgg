import { describe, expect, it } from 'vitest';
import { testEvents } from '../src/content/testEvents';
import { testRoomMap } from '../src/content/testMap';
import { createInitialRuntimeState, RuntimeState } from '../src/state/runtimeState';
import {
    executeEvent,
    findEventById,
    getFacingTilePosition,
    healToMaximum,
    resolveEventForTile
} from '../src/systems/events';

const stateWithConsumed = (eventId: string): RuntimeState => ({
    playerVitals: {
        currentHealth: 6,
        maxHealth: 10
    },
    events: {
        consumedEventIds: new Set([eventId])
    }
});

describe('event definitions', () => {
    it('looks up an event by ID', () => {
        expect(findEventById(testEvents, 'room-note')?.type).toBe('message');
    });

    it('rejects an unknown event ID safely', () => {
        expect(findEventById(testEvents, 'missing-event')).toBeNull();
        expect(resolveEventForTile('missing-event', testEvents, 'enter', createInitialRuntimeState())).toBeNull();
    });
});

describe('event runtime behavior', () => {
    it('consumes one-time events', () => {
        const event = findEventById(testEvents, 'room-note');

        if (event === null) {
            throw new Error('Expected room-note event.');
        }

        const result = executeEvent(event, createInitialRuntimeState());

        expect(result.state.events.consumedEventIds.has('room-note')).toBe(true);
        expect(resolveEventForTile('room-note', testEvents, 'enter', result.state)).toBeNull();
    });

    it('allows repeatable events to resolve repeatedly', () => {
        const initialState = createInitialRuntimeState();
        const first = resolveEventForTile('healing-spring', testEvents, 'enter', initialState);

        if (first === null) {
            throw new Error('Expected healing-spring event.');
        }

        const result = executeEvent(first, initialState);
        const second = resolveEventForTile('healing-spring', testEvents, 'enter', result.state);

        expect(first.repeatable).toBe(true);
        expect(result.state.events.consumedEventIds.has('healing-spring')).toBe(false);
        expect(second?.id).toBe('healing-spring');
    });

    it('does not resolve an event with the wrong activation mode', () => {
        expect(resolveEventForTile('north-exit-test', testEvents, 'enter', createInitialRuntimeState())).toBeNull();
        expect(resolveEventForTile('north-exit-test', testEvents, 'interact', createInitialRuntimeState())?.type)
            .toBe('transition-test');
    });

    it('does not resolve a consumed one-time event', () => {
        expect(resolveEventForTile('room-note', testEvents, 'enter', stateWithConsumed('room-note'))).toBeNull();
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
        const messageTile = testRoomMap.tiles[2]?.[3];
        const transitionTile = testRoomMap.tiles[2]?.[11];

        expect(messageTile?.eventId).toBe('room-note');
        expect(transitionTile?.eventId).toBe('north-exit-test');
    });
});
