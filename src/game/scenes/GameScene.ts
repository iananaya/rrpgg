import { GameObjects, Scene } from 'phaser';
import { MovementInput } from '../input/MovementInput';
import { Direction, attemptMove } from '../../systems/movement';
import { GridPosition, PixelPosition, RoomBounds, TILE_SIZE, gridToPixel, isBoundaryTile } from '../../world/grid';

const ROOM: RoomBounds = {
    width: 16,
    height: 12
};

const ROOM_ORIGIN: PixelPosition = {
    x: (1024 - ROOM.width * TILE_SIZE) / 2,
    y: (768 - ROOM.height * TILE_SIZE) / 2
};

export class GameScene extends Scene {
    private movementInput: MovementInput | null = null;
    private playerPosition: GridPosition = { x: 2, y: 2 };
    private facing: Direction = 'down';
    private playerBody: GameObjects.Rectangle | null = null;
    private facingMarker: GameObjects.Rectangle | null = null;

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
        this.renderPlayer();
    }

    update(_time: number, _delta: number): void {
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
        }, ROOM);

        this.playerPosition = result.position;
        this.facing = result.facing;
        this.renderPlayer();
    }

    private drawRoom(): void {
        for (let y = 0; y < ROOM.height; y += 1) {
            for (let x = 0; x < ROOM.width; x += 1) {
                const tilePosition: GridPosition = { x, y };
                const pixel = gridToPixel(tilePosition, TILE_SIZE, ROOM_ORIGIN);
                const isWall = isBoundaryTile(tilePosition, ROOM);

                this.add.rectangle(
                    pixel.x,
                    pixel.y,
                    TILE_SIZE,
                    TILE_SIZE,
                    isWall ? 0x2f3a4a : 0x6f765c
                );
            }
        }

        this.add.rectangle(
            ROOM_ORIGIN.x + ROOM.width * TILE_SIZE / 2,
            ROOM_ORIGIN.y + ROOM.height * TILE_SIZE / 2,
            ROOM.width * TILE_SIZE,
            ROOM.height * TILE_SIZE,
            0x000000,
            0
        ).setStrokeStyle(2, 0x9aa6b8);
    }

    private createPlayer(): void {
        this.playerBody = this.add.rectangle(0, 0, TILE_SIZE - 8, TILE_SIZE - 8, 0xd9d36a);
        this.facingMarker = this.add.rectangle(0, 0, 8, 8, 0x2a2e38);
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
