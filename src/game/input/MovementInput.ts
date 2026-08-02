import { Input } from 'phaser';
import { Direction } from '../../systems/movement';

type KeyMap = Record<Direction, Input.Keyboard.Key[]>;

const INITIAL_REPEAT_DELAY_MS = 260;
const REPEAT_INTERVAL_MS = 140;

export class MovementInput {
    private readonly keys: KeyMap;
    private heldDirection: Direction | null = null;
    private nextRepeatAt = 0;

    constructor(keyboard: Input.Keyboard.KeyboardPlugin) {
        this.keys = {
            up: [
                keyboard.addKey(Input.Keyboard.KeyCodes.UP),
                keyboard.addKey(Input.Keyboard.KeyCodes.W)
            ],
            down: [
                keyboard.addKey(Input.Keyboard.KeyCodes.DOWN),
                keyboard.addKey(Input.Keyboard.KeyCodes.S)
            ],
            left: [
                keyboard.addKey(Input.Keyboard.KeyCodes.LEFT),
                keyboard.addKey(Input.Keyboard.KeyCodes.A)
            ],
            right: [
                keyboard.addKey(Input.Keyboard.KeyCodes.RIGHT),
                keyboard.addKey(Input.Keyboard.KeyCodes.D)
            ]
        };
    }

    consumeDirection(now: number): Direction | null {
        const activeDirections = this.getActiveDirections((key) => key.isDown);

        if (activeDirections.length !== 1) {
            this.heldDirection = null;
            this.nextRepeatAt = 0;
            return null;
        }

        const held = activeDirections[0];

        if (held === undefined) {
            return null;
        }

        const justPressed = this.hasJustPressedKey(held);

        if (justPressed) {
            this.heldDirection = held;
            this.nextRepeatAt = now + INITIAL_REPEAT_DELAY_MS;
            return held;
        }

        if (held !== this.heldDirection) {
            this.heldDirection = held;
            this.nextRepeatAt = now + INITIAL_REPEAT_DELAY_MS;
            return null;
        }

        if (now < this.nextRepeatAt) {
            return null;
        }

        this.nextRepeatAt = now + REPEAT_INTERVAL_MS;
        return held;
    }

    private hasJustPressedKey(direction: Direction): boolean {
        return this.keys[direction].some((key) => Input.Keyboard.JustDown(key));
    }

    private getActiveDirections(isActive: (key: Input.Keyboard.Key) => boolean): Direction[] {
        return Object.entries(this.keys)
            .filter(([, keys]) => keys.some(isActive))
            .map(([direction]) => direction as Direction);
    }
}
