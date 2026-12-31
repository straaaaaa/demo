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
        this._lastSyncCheck = 0;
    }

    playBGM(key,volume=1) {
        this.stopSong();

        this.bgm = this.scene.sound.add(key, { loop: true });
        this.bgm.setVolume(volume);
        this.bgm.play();
    }

    playSong(instKey,voicesKey = {},volume = 1) {
        this.stopSong();

        this.bgm = this.scene.sound.add(instKey,{loop: false,volume});

        this.voices = {};
        if (voicesKey?.player && this.scene.cache.audio.exists(voicesKey.player)) this.voices.player = this.scene.sound.add(voicesKey.player,{loop:false,volume});
        if (voicesKey?.opponent && this.scene.cache.audio.exists(voicesKey.opponent)) this.voices.opponent = this.scene.sound.add(voicesKey.opponent,{loop:false,volume});
        this.bgm.play();
        this.voices.player?.play();
        this.voices.opponent?.play();
    }

    setVoicesVolume(volume,target = "player") {
        this.voices?.[target]?.setVolume(volume);
    }

    getTime() {
        return this.bgm ? this.bgm.seek * 1000 : 0;
    }

    seek(ms) {
        const sec = ms / 1000;
        if (this.bgm) this.bgm.seek = sec;
        if (this.voices.player) this.voices.player.seek = sec;
        if (this.voices.opponent) this.voices.opponent.seek = sec;
    }

    update() {
        if (!this.bgm ||!this.voices.player) return;

        const now = performance.now();
        if (now - this._lastSyncCheck < 500) return;
        this._lastSyncCheck = now;

        const instTime = this.bgm.seek * 1000;

        for (const vocal of Object.values(this.voices)) {
            const vocalTime = vocal.seek * 1000;
            const diff = vocalTime - instTime;
            const absDiff = Math.abs(diff)

            if (absDiff < 20) continue;

            if (absDiff > 60) {
                vocal.seek = this.bgm.seek;
                continue;
            }

            vocal.seek -= diff / 1000 * 0.5
        }
    }

    stopSong() {
        if (this.bgm) {
            this.bgm.stop();
            this.bgm = null;
        }
        this.voices?.player?.stop();
        this.voices?.opponent?.stop();
        this.voices = {};
    }

    pauseSong() {
        if (this.bgm) {
            this.bgm.pause();
        }
        this.voices?.player?.pause();
        this.voices?.opponent?.pause();
    }

    resumeSong() {
        if (this.bgm) {
            this.bgm.resume();
        }
        this.voices?.player?.resume();
        this.voices?.opponent?.resume();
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
        this.voices = {};
    }
}

export class Conductor {
    constructor(audioSystem) {
        this.audio = audioSystem;
        this.songPosition = 0;

        this.segments = [];
        this.segmentIndex = 0;

        this.curBPM = 100;
        this.stepCrochet = 60000/(100*4);

        this.curStep = 0;
        this.curBeat = 0;

        this.lastStep = -Infinity;
        this.lastBeat = -Infinity;

        this.step = false;
        this.beat = false;
    }

    update(customTime = null) {
        if (customTime) {
            this.songPosition = customTime;
        } else {
            this.songPosition = this.audio.getTime();
        }        

        this.step = false;
        this.beat = false;

        while (
            this.segmentIndex + 1 < this.segments.length &&
            this.songPosition >= this.segments[this.segmentIndex + 1].startTime
        ) {
            this.segmentIndex++;
        }

        const seg = this.segments[this.segmentIndex];

        if (!seg) return;

        this.curBPM = seg.bpm;
        this.stepCrochet = seg.stepCrochet;

        this.curStep = seg.timeToStep(this.songPosition);
        this.curBeat = Math.floor(this.curStep / 4);

        if (this.curStep > this.lastStep) this.step = true;
        if (this.curBeat > this.lastBeat) this.beat = true;

        this.lastStep = this.curStep;
        this.lastBeat = this.curBeat;
    }

    setChangeBPM(segments) {
        this.reset();
        this.segments = segments;
        
        if (segments[0]) {
            this.curBPM = segments[0].bpm;
            this.stepCrochet = segments[0].stepCrochet;
        }
    }

    reset() {
        this.songPosition = 0;
        this.segmentIndex = 0;
        this.curStep = 0;
        this.curBeat = 0;

        this.lastStep = -Infinity;
        this.lastBeat = -Infinity;

        this.step = false;
        this.beat = false;
    }
}

export class EventBus {
    constructor() {
        this.listeners = {}
    }

    on(type, fn) {
        (this.listeners[type] ??= []).push(fn)
    }

    emit(type, payload) {
        for (const fn of this.listeners[type] ?? []) {
            fn(payload)
        }
    }

    clear() {
        this.listeners = {};
    }
}

export class Timeline {
    constructor(conductor, bus) {
        this.conductor = conductor;
        this.bus = bus;
        
        this.events = [];
        this.index = 0;
    }

    addEvent(time,type,v1,v2) {
        this.events.push({
            time: time,
            type: type,
            v1: v1,
            v2: v2
        });

        this.events.sort((a, b) => a.time - b.time);
    }

    setEvents(events) {
        this.events = events;
        this.reset();
    }

    update() {
        const songTime = this.conductor.songPosition;
        while (
            this.index < this.events.length &&
            this.events[this.index].time <= songTime
        ) {
            const e = this.events[this.index];
            
            this.bus.emit(e.type,[e.v1,e.v2]);
            this.index++;
        }
    }

    reset() {
        this.index = 0;
    }
}