export class MenuCursor extends Phaser.Events.EventEmitter {
    constructor({
        rows = 1,
        cols = 1,
        loop = true
    }) {
        super();
        this.rows = rows;
        this.cols = cols;
        this.loop = loop;

        this.row = 0;
        this.col = 0;
    }

    move (dx,dy) {
        let r = this.row + dy;
        let c = this.col + dx;

        if (this.loop) {
            r = (r + this.rows) % this.rows;
            c = (c + this.cols) % this.cols;
        } else {
            r = Phaser.Math.Clamp(r,0,this.rows-1);
            c = Phaser.Math.Clamp(c,0,this.cols-1);
        }

        this.row = r;
        this.col = c;

        this.emit('move', this.index, this.row, this.col);
    }

    get index() {
        return this.row * this.cols + this.col;
    }
}

export class InputManager {
    constructor(scene) {
        this.scene = scene;
        this.keyboard = scene.input.keyboard;

        this.keyCache = {};

        this.repeatTimers = {};
    }
    getKeys(action) {
        const options = this.scene.registry.get("options");
        const keybind = options.controls;
        const keys = keybind?.[action].value;
        if (!keys) return [];

        return keys.map(code => {
            if (!this.keyCache[code]) {
                this.keyCache[code] = this.keyboard.addKey(code);
            }
            return this.keyCache[code];
        })
    }

    wasPressed(action) {
            return this.getKeys(action)
                .some(key =>Phaser.Input.Keyboard.JustDown(key));
    }

    isDown(action) {
        return this.getKeys(action)
                .some(key =>key.isDown);
    }

    isReleased(action) {
        return this.getKeys(action)
            .some(key => Phaser.Input.Keyboard.JustUp(key));
    }

    isRepeated(action, delay = 500, interval = 100) {
        const keys = this.getKeys(action);
        const isAnyDown = keys.some(key => key.isDown);

        if (!isAnyDown) {
            delete this.repeatTimers[action];
            return false;
        }

        const currentTime = this.scene.time.now;

        if (!this.repeatTimers[action]) {
            this.repeatTimers[action] = currentTime + delay;
            return true;
        }

        if (currentTime >= this.repeatTimers[action]) {
            this.repeatTimers[action] += interval;
            return true;
        }

        return false;
    }
}

export class SoundManager {
    constructor(scene) {
        this.scene = scene;
        this.bgm = null;
        this.voices = {};
    }

    playBGM(key,volume=1) {
        if (this.bgm) this.bgm.stop();

        this.bgm = this.scene.sound.add(key, { loop: true });
        this.bgm.setVolume(volume);
        this.bgm.play();
    }

    playSong(instKey,voicesKey = {},volume = 1) {
        this.stopSong();

        this.bgm = this.scene.sound.add(instKey,{loop: false,volume});

        this.voices = {};
        this.voices.player = this.scene.sound.add(voicesKey?.player,{loop:false,volume});
        if (Object.hasOwn(voicesKey,"opponent")) this.voices.opponent = this.scene.sound.add(voicesKey?.opponent,{loop:false,volume});
        this.bgm.play();
        this.voices.player?.play();
        this.voices.opponent?.play();
    }

    setVoicesVolume(volume) {
        if (this.voices.player) this.voices.player.setVolume(volume);
    }

    stopSong() {
        if (this.bgm) {
            this.bgm.stop();
            this.bgm = null;
        }
        if (this.voices.player) {
            this.voices.player.stop();
        }
        if (this.voices.opponent) {
            this.voices.opponent.stop();
        }
        this.voices = {};
    }

    playSE(key,volume=1) {
        this.scene.sound.play(key, {
            volume: volume
        });
    }

    updateVolume(volume) {
        if (this.bgm) {
            this.bgm.setVolume(volume);
        }
    }

    stopAll() {
        this.scene.sound.stopAll();
        this.bgm = null;
    }
}