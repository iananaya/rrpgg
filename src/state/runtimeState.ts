export interface PlayerVitals {
    readonly currentHealth: number;
    readonly maxHealth: number;
}

export interface EventRuntimeState {
    readonly consumedEventIds: ReadonlySet<string>;
}

export interface RuntimeState {
    readonly playerVitals: PlayerVitals;
    readonly events: EventRuntimeState;
}

export const createInitialRuntimeState = (): RuntimeState => ({
    playerVitals: {
        currentHealth: 6,
        maxHealth: 10
    },
    events: {
        consumedEventIds: new Set()
    }
});
