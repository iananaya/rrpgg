import { GameObjects, Input, Scene } from 'phaser';
import { MovementInput } from '../input/MovementInput';
import { Direction, attemptMove } from '../../systems/movement';
import { testRoomMap } from '../../content/testMap';
import { testEvents } from '../../content/testEvents';
import { createInitialRuntimeState, RuntimeState } from '../../state/runtimeState';
import { EventActivation, executeEvent, getFacingTilePosition, getTileEventId, resolveEventForTile } from '../../systems/events';
import { GridPosition, PixelPosition, TILE_SIZE, gridToPixel } from '../../world/grid';
import { Tile } from '../../world/tileMap';

const ROOM_ORIGIN: PixelPosition = {
    x: (1024 - testRoomMap.width * TILE_SIZE) / 2,
    y: (768 - testRoomMap.height * TILE_SIZE) / 2
};

export class GameScene extends Scene {
    private movementInput: MovementInput | null = null;
    private interactionKey: Input.Keyboard.Key | null = null;
    private dismissKeys: Input.Keyboard.Key[] = [];
    private runtimeState: RuntimeState = createInitialRuntimeState();
    private playerPosition: GridPosition = { x: 2, y: 2 };
    private facing: Direction = 'down';
    private playerBody: GameObjects.Rectangle | null = null;
    private facingMarker: GameObjects.Rectangle | null = null;
    private healthText: GameObjects.Text | null = null;
    private eventPanel: GameObjects.Container | null = null;

    constructor() {
        super('GameScene');
    }

    create(): void {
        this.cameras.main.setBackgroundColor('#111318');
        this.drawRoom();
        this.createPlayer();

        if (this.input.keyboard === null) {
            throw new Error('Keyboard input is required for this prototype.');
        }

        this.movementInput = new MovementInput(this.input.keyboard);
        this.interactionKey = this.input.keyboard.addKey(Input.Keyboard.KeyCodes.E);
        this.dismissKeys = [
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.ENTER),
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.SPACE),
            this.input.keyboard.addKey(Input.Keyboard.KeyCodes.ESC)
        ];
        this.createHud();
        this.renderPlayer();
    }

    update(_time: number, _delta: number): void {
        if (this.eventPanel !== null) {
            this.consumeDismissInput();
            return;
        }

        if (this.consumeInteractionInput()) {
            return;
        }

        if (this.movementInput === null) {
            return;
        }

        const direction = this.movementInput.consumeDirection(_time);

        if (direction === null) {
            return;
        }

        const result = attemptMove({
            from: this.playerPosition,
            direction
        }, testRoomMap);

        this.playerPosition = result.position;
        this.facing = result.facing;
        this.renderPlayer();

        if (result.moved) {
            this.tryEventAt(this.playerPosition, 'enter');
        }
    }

    private drawRoom(): void {
        for (let y = 0; y < testRoomMap.height; y += 1) {
            for (let x = 0; x < testRoomMap.width; x += 1) {
                const tilePosition: GridPosition = { x, y };
                const tile = testRoomMap.tiles[y]?.[x];

                if (tile === undefined) {
                    continue;
                }

                const pixel = gridToPixel(tilePosition, TILE_SIZE, ROOM_ORIGIN);

                this.add.rectangle(
                    pixel.x,
                    pixel.y,
                    TILE_SIZE,
                    TILE_SIZE,
                    this.getTileColor(tile)
                );
            }
        }

        this.add.rectangle(
            ROOM_ORIGIN.x + testRoomMap.width * TILE_SIZE / 2,
            ROOM_ORIGIN.y + testRoomMap.height * TILE_SIZE / 2,
            testRoomMap.width * TILE_SIZE,
            testRoomMap.height * TILE_SIZE,
            0x000000,
            0
        ).setStrokeStyle(2, 0x9aa6b8);
    }

    private getTileColor(tile: Tile): number {
        switch (tile.kind) {
            case 'floor':
                return tile.eventId === undefined ? 0x6f765c : 0x7f875f;
            case 'wall':
                return 0x2f3a4a;
        }
    }

    private createPlayer(): void {
        this.playerBody = this.add.rectangle(0, 0, TILE_SIZE - 8, TILE_SIZE - 8, 0xd9d36a);
        this.facingMarker = this.add.rectangle(0, 0, 8, 8, 0x2a2e38);
    }

    private createHud(): void {
        this.healthText = this.add.text(ROOM_ORIGIN.x, ROOM_ORIGIN.y - 32, '', {
            fontFamily: 'Arial',
            fontSize: 18,
            color: '#ffffff'
        });
        this.renderHud();
    }

    private renderHud(): void {
        if (this.healthText === null) {
            return;
        }

        const vitals = this.runtimeState.playerVitals;
        this.healthText.setText(`Health ${vitals.currentHealth}/${vitals.maxHealth} | Interact: E`);
    }

    private renderPlayer(): void {
        if (this.playerBody === null || this.facingMarker === null) {
            return;
        }

        const pixel = gridToPixel(this.playerPosition, TILE_SIZE, ROOM_ORIGIN);

        this.playerBody.setPosition(pixel.x, pixel.y);
        this.facingMarker.setPosition(
            pixel.x + this.getFacingOffset(this.facing).x,
            pixel.y + this.getFacingOffset(this.facing).y
        );
    }

    private consumeInteractionInput(): boolean {
        if (this.interactionKey === null || !Input.Keyboard.JustDown(this.interactionKey)) {
            return false;
        }

        this.tryEventAt(getFacingTilePosition(this.playerPosition, this.facing), 'interact');
        return this.eventPanel !== null;
    }

    private consumeDismissInput(): void {
        if (!this.dismissKeys.some((key) => Input.Keyboard.JustDown(key))) {
            return;
        }

        this.eventPanel?.destroy();
        this.eventPanel = null;
    }

    private tryEventAt(position: GridPosition, activation: EventActivation): void {
        const event = resolveEventForTile(
            getTileEventId(testRoomMap, position),
            testEvents,
            activation,
            this.runtimeState
        );

        if (event === null) {
            return;
        }

        const result = executeEvent(event, this.runtimeState);
        this.runtimeState = result.state;
        this.renderHud();
        this.showEventPanel(result.title, result.message);
    }

    private showEventPanel(title: string, message: string): void {
        this.eventPanel?.destroy();

        const width = 640;
        const height = 150;
        const x = 512;
        const y = 612;
        const background = this.add.rectangle(0, 0, width, height, 0x10151f, 0.94)
            .setStrokeStyle(2, 0xd9d36a);
        const titleText = this.add.text(-width / 2 + 24, -height / 2 + 20, title, {
            fontFamily: 'Arial',
            fontSize: 22,
            color: '#ffffff'
        });
        const bodyText = this.add.text(-width / 2 + 24, -height / 2 + 56, `${message}\n\nPress Enter, Space, or Escape.`, {
            fontFamily: 'Arial',
            fontSize: 16,
            color: '#d8dde8',
            wordWrap: { width: width - 48 }
        });

        this.eventPanel = this.add.container(x, y, [
            background,
            titleText,
            bodyText
        ]);
    }

    private getFacingOffset(direction: Direction): PixelPosition {
        const offset = TILE_SIZE / 2 - 8;

        switch (direction) {
            case 'up':
                return { x: 0, y: -offset };
            case 'down':
                return { x: 0, y: offset };
            case 'left':
                return { x: -offset, y: 0 };
            case 'right':
                return { x: offset, y: 0 };
        }
    }
}
