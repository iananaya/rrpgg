import { AUTO, Game, Scale, Types } from 'phaser';
import { BootScene } from './scenes/BootScene';

const config: Types.Core.GameConfig = {
    type: AUTO,
    width: 1024,
    height: 768,
    parent: 'game-container',
    backgroundColor: '#151a24',
    scale: {
        mode: Scale.FIT,
        autoCenter: Scale.CENTER_BOTH
    },
    scene: [
        BootScene
    ]
};

const StartGame = (parent: string): Game => {
    return new Game({ ...config, parent });
}

export default StartGame;
