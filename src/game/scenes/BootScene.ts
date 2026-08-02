import { Scene } from 'phaser';

export class BootScene extends Scene {
    constructor() {
        super('BootScene');
    }

    create(): void {
        this.cameras.main.setBackgroundColor('#151a24');
    }
}
