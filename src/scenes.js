import {SaveManager} from "./storage.js";
import {PhantommuffText} from "./basicObjects.js";
import {MenuCursor,InputManager,SoundManager,Conductor,EventBus,Timeline} from "./managers.js";
import {loadAndGetJson,waitUntilLoaded,checkFileExists,newAssetsExist,BPMSegment,normalizeChart} from './loaderUtils.js';

export class BootScene extends Phaser.Scene {
    constructor() {
        super({key: "BootScene"});
    }

    preload() {
        this.load.atlas("phantommuff","assets/font/phantommuff.png","assets/font/phantommuff.json");
        this.load.json("options","assets/data/options.json");
    }

    create() {
        const newFontFace = new FontFace('vcr', 'url(./assets/font/VCR_OSD_MONO.ttf)');
        document.fonts.add(newFontFace);
        newFontFace.load().then(() => {
            this.add.text(640,360,"CLICK TO START",{
            fontFamily: "vcr",
            fontSize: "74px",
            fill: "#f0f0f0"
        }).setOrigin(0.5,0.5);
        this.input.once("pointerdown",async () => {
            if (this.sound.context.state === "suspended") {
                await this.sound.context.resume();
            }
            const saved = SaveManager.loadOptions();

            if (saved) {
                this.registry.set("options",saved);
            } else {
                const options = this.cache.json.get("options");
                SaveManager.saveOptions(options);
                this.registry.set("options",options);
            }
            this.scene.start("IntroScene");
        })
        });
    }
}

export class DebugScene extends Phaser.Scene {
    constructor() {
        super({key: "DebugScene"});
    }

    create() {
        const textStyle = {
            fontFamily: 'Arial',
            fontSize: '18px',
            fill: '#ffffff',
        };
        const fps = this.game.loop.actualFps;
        this.debugText = this.add.text(10, 10,"", textStyle);
    }

    updateDebugText() {
        const fps = this.game.loop.actualFps;

        let memory = "N/A";
        if (performance.memory) {
            const used = performance.memory.usedJSHeapSize / 1048576;
            const total = performance.memory.totalJSHeapSize / 1048576;
            memory = `${used.toFixed(1)}MB / ${total.toFixed(1)}MB`;
        }

        this.debugText.setText([
            `FPS: ${fps.toFixed(1)}`,
            `Memory: ${memory}`
        ]);
    }

    update(time,delta) {
        this.updateDebugText();
    }
}

export class FNFScene extends Phaser.Scene {
    constructor(key) {
        super({key: key});
    }

    async create() {
        this.createCommon();
        await this.onCreate();
    }

    createCommon() {
        this.updateAble = [];
        this._currentFollowUpdate = null;
        this.input.setDefaultCursor("none");
        this.inputManager = new InputManager(this);
        const sound = this.registry.get("soundManager");
        if (sound) {
            sound.scene = this;
            this.soundManager = sound;
        } else {
            this.soundManager = new SoundManager(this);
            this.registry.set("soundManager",this.soundManager);
        }

        const options = this.registry.get("options");

        this.changeFPS(options.graphics.Fps.value,options.graphics.VSync.value);

        const FpsCounter = options?.graphics?.FpsCounter?.value;
        if (!this.scene.isActive("DebugScene")) {
            this.scene.launch("DebugScene");
        }
        if (!FpsCounter) {
            this.scene.sleep("DebugScene");
        } else {
            this.scene.wake("DebugScene");
            this.scene.bringToTop("DebugScene");
        }
    }

    async onCreate() {}

    update(time,delta) {
        this.updateCommon(time,delta);
        this.onUpdate(time,delta);
    }

    updateCommon(time,delta) {
        for (const obj of this.updateAble) {
            obj.update(time,delta);
        }
    }

    onUpdate(time,delta) {};

    changeFPS(targetFps,VSync=true) {
        const loop = this.game.loop;

        if (loop.target === targetFps) {
            return;
        }

        loop.stop();

        Phaser.Core.TimeStep.call(loop, this.game, {
            target: targetFps,
            limit: targetFps,
            forceSetTimeOut: !VSync
        });

        loop.resetDelta();

        loop.start(this.game.step.bind(this.game));
    }

    lerp(a, b, ratio) {
        return a + (b - a) * ratio;
    }

    bound(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    addCameraFollow(obj, distance = { x: 0, y: 0 }, speed = 0.16) {
        const array = Array.isArray(obj) ? obj : [obj];
    
        array.forEach(item => {
            if (item._followTween) {
                this.events.off("update", item._followTween);
                item._followTween = null;
            }
        });
    
        const targetPositions = array.map(item => ({ 
            x: (item.x || 0) + distance.x, 
            y: (item.y || 0) + distance.y 
        }));
    
        const updateCameraFollow = (time, delta) => {
            let allArrived = true;
    
            array.forEach((item, index) => {
                const target = targetPositions[index];
                const actualSpeed = Math.min((delta / 1000) * (speed * 60), 1);
    
                item.x = Phaser.Math.Linear(item.x, target.x, actualSpeed);
                item.y = Phaser.Math.Linear(item.y, target.y, actualSpeed);
    
                const distX = Math.abs(target.x - item.x);
                const distY = Math.abs(target.y - item.y);
                if (distX > 0.1 || distY > 0.1) {
                    allArrived = false;
                }
            });
    
            if (allArrived) {
                this.events.off("update", updateCameraFollow);
                array.forEach((item, index) => {
                    item.x = targetPositions[index].x;
                    item.y = targetPositions[index].y;
                    if (item._followTween === updateCameraFollow) {
                        item._followTween = null;
                    }
                });
            }
        }
    
        array.forEach(item => {
            item._followTween = updateCameraFollow;
        });
    
        this.events.on("update", updateCameraFollow);
    }


    addMenuCursor(texts=[],cols=1,type="v-slice",x=90,y=360,followCamera=true,distance=160,xDistance=350) {
        //typeには3つある斜めに並ぶv-slice,垂直に並ぶstatic
        const rows = Math.ceil(texts.length / cols);
        const cursor = new MenuCursor({rows: rows,cols:cols});
        cursor.lock = false;
        let yoffset = rows+distance/2;
        if (!followCamera) yoffset = 0;
        texts.forEach((text,i) => {
            const currentRow = Math.floor(i / cols);
            const currentCol = i % cols;
            text.y = currentRow*distance+y-yoffset;
            if (type === "v-slice") {
                text.x = x + (currentCol * xDistance) + (currentRow * 20);
            } else {
                text.x = x + (currentCol * xDistance);
            }
            text.targetY = text.y;
            text.targetX = text.x;
        });
        let firstTime = true;
        if (!followCamera) {
            firstTime = false;
        }
        const updateCursor = (time, delta) => {
            if (!cursor.lock) {
                let moved = false;
                let direction = 0;
                if (this.inputManager.isRepeated("down")) {
                    cursor.move(0,1);
                    this.soundManager.playSE("scrollMenu");
                    moved = true;
                    direction = 1;
                }
                if (this.inputManager.isRepeated("up")) {
                    cursor.move(0,-1);
                    this.soundManager.playSE("scrollMenu");
                    moved = true;
                    direction = -1;
                }
                if (followCamera && moved || firstTime) {
                    firstTime = false;
                    const currentGridIndex = cursor.row * cols;
                    const nextText = texts[currentGridIndex];

                    this.events.emit("moveCursor",cursor.index);

                    if (nextText) {
                        const diffY = y - nextText.y;

                        let diffX = 0;
                        if (type === "v-slice") {
                            diffX = x - nextText.x;
                        }
                        this.addCameraFollow(texts,{x: diffX,y: diffY });
                    }
                }
                if (cols !== 1) {
                    if (this.inputManager.isRepeated("right")) {
                        cursor.move(1,0);
                        this.soundManager.playSE("scrollMenu");
                    }
                    if (this.inputManager.isRepeated("left")) {
                        cursor.move(-1,0);
                        this.soundManager.playSE("scrollMenu");
                    }
                }
            }
            if (this.inputManager.wasPressed("accept")) {
                if (cursor.index < texts.length) {
                    this.events.emit("cursorAccepted",cursor.index);
                }
            }
        }
        this.events.on("update",updateCursor);

        cursor.destroy = () => {
            this.events.off("update",updateCursor);
        }

        return cursor;
    }

    drawText(x,y,text,type,originX,originY,scale,distance) {
        const textObj = new PhantommuffText(
            this,
            x,
            y,
            text,
            type,
            originX,
            originY,
            scale,
            distance
        );
        this.updateAble.push(textObj);
        return textObj;
    }

    startTransition(scene,initData,callback) {
        const transition = this.add.container(0, -1520).setDepth(2000);

        const gradient = this.add.graphics();

        for (let i = 0; i < 100; i++) {
            const alpha = 1 - (i / 100);
            gradient.fillStyle(0x000000, alpha);
            gradient.fillRect(0, i * 8, 1280, 8);
        }

        const black = this.add.rectangle(
            640,
            -360,
            1280,
            720,
            0x000000
        );

        transition.add([black, gradient]);

        this.tweens.add({
            targets: transition,
            y: 720,
            duration: 800,
            ease: "Linear",
            onComplete: async () => {
                if (typeof callback === "function") {
                    await callback();
                }

                this.scene.start(scene,initData);
            }
        });
    }

    enterTransition() {
        const transition = this.add.container(0, -800).setDepth(2000);

        const gradient = this.add.graphics();

        for (let i = 0; i < 100; i++) {
            const alpha = i / 100;
            gradient.fillStyle(0x000000, alpha);
            gradient.fillRect(0, i * 8, 1280, 8);
        }

        const black = this.add.rectangle(
            640,
            1160,
            1280,
            720,
            0x000000
        );

        transition.add([gradient, black]);

        this.tweens.add({
            targets: transition,
            y: 720,
            duration: 800,
            ease: "Linear",
            onComplete: () => {
                transition.destroy();
            }
        });
    }

}

export class IntroScene extends FNFScene {
    constructor() {
        super("IntroScene");
    }
    preload() {
        this.load.audio("freakyMenu","assets/music/freakyMenu.mp3");
        this.load.json("text","assets/data/text.json");
        this.load.image("newgrounds_logo","assets/images/newgrounds_logo.png");
        this.load.atlas("gfDanceTitle","assets/images/gfDanceTitle.png","assets/data/gfDanceTitle.json");
        this.load.atlas("logoBumpin","assets/images/logoBumpin.png","assets/data/logoBumpin.json");
        this.load.atlas("titleEnter","assets/images/titleEnter.png","assets/data/titleEnter.json");
        this.load.audio("confirmMenu","assets/sounds/confirmMenu.mp3");
        this.load.audio("scrollMenu","assets/sounds/scrollMenu.mp3");
        this.load.audio("cancelMenu","assets/sounds/cancelMenu.mp3");
    }

    onCreate() {
        this.soundManager.playBGM("freakyMenu");

        this.textsSprite = [];

        const randomTexts = this.cache.json.get("text");
        const index = Math.floor(Math.random() * randomTexts.splashText.length);
        const randomText = randomTexts.splashText[index];
        this.texts = [
            "The Funkin' Crew Inc.--presents",
            "In association--with--NewGrounds",
            randomText,
            "Friday--Night--Funkin"
        ]
        this.count = 0;
        this.interval = 0.588;
    }

    onUpdate(time,delta) {
        if (!this.soundManager.bgm) return;
        if (this.inputManager.wasPressed("accept")) {
            this.scene.start("TitleScene");
            return;
        }
        const current = this.soundManager.bgm.seek;
        while((this.count) * this.interval < current) {
            if (this.count === 16) {
                this.scene.start("TitleScene");
                return;
            }
            this.displayNextText();
            this.count ++;
        }
    }

    displayNextText() {
        const section = num => ((num) >> 2);
        const sectionIndex = section(this.count);
        if (!this.texts[sectionIndex]) return;
        const texts = this.texts[sectionIndex].split("--");
        let textIndex = (this.count-1) % 4;
        if (textIndex === 3) {
            this.clear();
            return;
        }
        if (texts.length === 2) {
            switch(textIndex) {
                case 1:
                    return;
                case 2:
                    textIndex--;
            }
        }
        const startY = 200;
        const y = startY + (textIndex*60);
        const text = texts[textIndex]
        if (!text) return;
        if (text === "NewGrounds") {
            const logo = this.add.image(640,y+60,"newgrounds_logo");
            logo.setOrigin(0.5,0);
            logo.setScale(0.8);
            this.textsSprite.push(logo);
        }
        
        const textSprite = this.drawText(640,y,text,"bold");
        if (textSprite) {
            this.textsSprite.push(textSprite);
        }
    }

    clear() {
        for (const text of this.textsSprite) {
            text.destroy();
        }
        this.textsSprite = [];
    }
}

export class TitleScene extends FNFScene {
    constructor() {
        super("TitleScene");
    }

    onCreate() {
        if (!this.anims.exists('gfDanceLeft')) {
            const generateGfFrames = (indices) => {
                return indices.map(index => {
                    const frameNumber = String(index).padStart(4, '0');
                    return { key: 'gfDanceTitle', frame: `gfDance${frameNumber}` };
                });
            };

            const leftIndices = [30, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
            const rightIndices = [15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29];
            const safeLeftIndices = leftIndices.map(idx => idx > 29 ? 0 : idx);

            this.anims.create({
                key: 'gfDanceLeft',
                frames: generateGfFrames(safeLeftIndices),
                frameRate: 24,
                repeat: 0
            });

            this.anims.create({
                key: 'gfDanceRight',
                frames: generateGfFrames(rightIndices),
                frameRate: 24,
                repeat: 0
            });
        }

        if (!this.anims.exists('logoBump')) {
            this.anims.create({
                key: 'logoBump',
                frames: this.anims.generateFrameNames('logoBumpin', {
                    prefix: 'logo bumpin',
                    start: 0,
                    end: 14,
                    zeroPad: 4
                }),
                frameRate: 24,
                repeat: 0
            });
        }

        this.logo = this.add.sprite(-150, -100, "logoBumpin").setOrigin(0, 0);

        this.logo.play('logoBump');

        this.gf = this.add.sprite(512, 40, "gfDanceTitle").setOrigin(0, 0);
        this.bpm = 102; 
        this.interval = 60 / this.bpm;
        
        const currentBgmTime = this.soundManager.bgm ? this.soundManager.bgm.seek : 0;
        this.count = Math.floor(currentBgmTime / this.interval);

        this.gf.play('gfDanceLeft');

        this.pressEnter = this.add.sprite(
            100,
            576,
            "titleEnter",
            "ENTER IDLE0000"
        );

        this.pressEnter.setOrigin(0,0);

        this.anims.create({
            key: "titleEnterPressed",
            frames: [
                {
                    key: "titleEnter",
                    frame: "ENTER PRESSED0000"
                },
                {
                    key: "titleEnter",
                    frame: "ENTER PRESSED0001"
                }
            ],
            frameRate: 24,
            repeat: -1
        });

        this.titleTextColors = [
            0x33FFFF,
            0x3333CC
        ];

        this.titleTextAlphas = [
            1,
            0.64
        ];

        const colorStart = Phaser.Display.Color.ValueToColor(this.titleTextColors[0]);
        const colorEnd = Phaser.Display.Color.ValueToColor(this.titleTextColors[1]);

        const alphaStart = this.titleTextAlphas[0];
        const alphaEnd = this.titleTextAlphas[1];

        this.tweens.add({
            targets: { progress: 0 },
            progress: 100,
            duration: 1000,
            loop: -1,
            yoyo: true,
            ease: "Quad.easeInOut",
            onUpdate: (tween, target) => {
                if (this.pressed) return;
                const interpolatedColor = Phaser.Display.Color.Interpolate.ColorWithColor(
                    colorStart,
                    colorEnd,
                    100,
                    target.progress
                );

                const hexColor = Phaser.Display.Color.GetColor(
                    interpolatedColor.r,
                    interpolatedColor.g,
                    interpolatedColor.b
                );
            
                this.pressEnter.setTint(hexColor);

                const currentAlpha = Phaser.Math.Interpolation.Linear([alphaStart, alphaEnd], target.progress / 100);

                this.pressEnter.setAlpha(currentAlpha);
            }
        });

        this.pressed = false;

        this.cameras.main.fadeIn(5000,255,255,255);
    }

    onUpdate(time, delta) {
        if (this.inputManager.wasPressed("accept") && !this.pressed) {
            this.pressEnter.setTint(0xFFFFFF);
            this.pressEnter.setAlpha(1);
            this.pressEnter.play("titleEnterPressed");
            this.soundManager.playSE("confirmMenu");
            this.pressed = true;
            this.time.delayedCall(1000, () => {
                this.startTransition("MainMenuScene");
            });
        }
        if (!this.soundManager.bgm) return;

        const current = this.soundManager.bgm.seek;

        while ((this.count) * this.interval < current) {
            this.dance();
            this.count++;
        }
    }

    dance() {
        if (!this.gf) return;
        this.logo.play("logoBump");

        if (this.count % 2 === 0) {
            this.gf.play('gfDanceLeft');
        } else {
            this.gf.play('gfDanceRight');
        }
    }
}

export class MainMenuScene extends FNFScene {
    constructor() {
        super("MainMenuScene");
    }

    preload() {
        this.load.image("menuBG","assets/images/menuBG.png");
        this.load.image("menuDesat","assets/images/menuDesat.png");
        this.load.atlas("menu_freeplay","assets/images/menu_freeplay.png","assets/data/menu_freeplay.json");
        this.load.atlas("menu_options","assets/images/menu_options.png","assets/data/menu_options.json");
        this.load.atlas("menu_online","assets/images/menu_online.png","assets/data/menu_online.json");
    }

    onCreate() {
        this.container = this.add.container(640,0);
        this.bg = this.add.image(640,360,"menuBG").setOrigin(0.5,0.5);
        this.magenta = this.add.image(640,360,"menuDesat").setOrigin(0.5,0.5);
        this.bg.setDepth(10);
        this.magenta.setTint(0xFFfd719b);
        this.magenta.setScale(1.175);
        this.bg.setScale(1.175);
        this.freeplay = this.add.sprite(0,160,"menu_freeplay","freeplay idle0000").setOrigin(0.5,0);
        this.freeplay.idleKey = "freeplay_idle";
        this.freeplay.selectedKey = "freeplay_selected";

        this.online = this.add.sprite(0,340,"menu_online","online basic0000").setOrigin(0.5,0);
        this.online.idleKey = "online_idle";
        this.online.selectedKey = "online_selected";

        this.options = this.add.sprite(0,520,"menu_options","options basic0000").setOrigin(0.5,0);
        this.options.idleKey = "options_idle";
        this.options.selectedKey = "options_selected";

        this.createAnimations();

        this.container.add([this.freeplay,this.online,this.options]);

        this.menuSprites = [this.freeplay, this.online, this.options];
        this.menuItems = [
            { name: "freeplay", hue: 160 },
            { name: "online", hue: 110 },
            { name: "options", hue: 140 }
        ];

        this.currentIndex = 0;
        this.isTransitioning = false;

        this.accepted = false;

        this.changeSelection(0);

        this.container.setDepth(200);

        this.fx = this.bg.postFX.addColorMatrix();
        this.enterTransition();
    }

    createAnimations() {
        this.anims.create({
            key: "freeplay_idle",
            frames: this.anims.generateFrameNames("menu_freeplay",{
                prefix: "freeplay idle",
                start: 0,
                end: 8,
                suffix: "",
                zeroPad: 4
            }),
            frameRate: 24,
            repeat: -1
        });

        this.anims.create({
            key: "freeplay_selected",
            frames: this.anims.generateFrameNames("menu_freeplay",{
                prefix: "freeplay selected",
                start: 0,
                end: 2,
                suffix: "",
                zeroPad: 4
            }),
            frameRate: 24,
            repeat: -1
        });

        this.anims.create({
            key: "online_idle",
            frames: this.anims.generateFrameNames("menu_online",{
                prefix: "online basic",
                start: 0,
                end: 8,
                suffix: "",
                zeroPad: 4
            }),
            frameRate: 24,
            repeat: -1
        });

        this.anims.create({
            key: "online_selected",
            frames: this.anims.generateFrameNames("menu_online",{
                prefix: "online white",
                start: 0,
                end: 2,
                suffix: "",
                zeroPad: 4
            }),
            frameRate: 24,
            repeat: -1
        });

        this.anims.create({
            key: "options_idle",
            frames: this.anims.generateFrameNames("menu_options",{
                prefix: "options basic",
                start: 0,
                end: 8,
                suffix: "",
                zeroPad: 4
            }),
            frameRate: 24,
            repeat: -1
        });

        this.anims.create({
            key: "options_selected",
            frames: this.anims.generateFrameNames("menu_options",{
                prefix: "options white",
                start: 0,
                end: 2,
                suffix: "",
                zeroPad: 4
            }),
            frameRate: 24,
            repeat: -1
        });
    }

    onUpdate(time,delta) {
        if (this.isTransitioning) return;

        if (this.inputManager.isRepeated("up")) {
            this.changeSelection(-1);
        } else if (this.inputManager.isRepeated("down")) {
            this.changeSelection(1);
        }

        if (this.inputManager.isRepeated("accept") && !this.accepted) {
            this.accepted = true;
            this.selectCurrentItem();
        }

        if (this.inputManager.isRepeated("back") && !this.accepted) {
            this.accepted = true;
            this.scene.start("TitleScene");
        }
    }

    changeSelection(dir) {
        this.soundManager.playSE("scrollMenu");
        let nextIndex = this.currentIndex + dir;
        if (nextIndex < 0) nextIndex = this.menuItems.length -1;
        if (nextIndex >= this.menuItems.length) nextIndex = 0;

        this.currentIndex = nextIndex;

        for (let i = 0; i < this.menuSprites.length; i++) {
            const sprite = this.menuSprites[i];
            if (i === this.currentIndex) {
                sprite.anims.play(sprite.selectedKey,true);
            } else {
                sprite.anims.play(sprite.idleKey,true);
            }
        }

        const currentY = this.container.y + this.menuSprites[this.currentIndex].y;
    }

    selectCurrentItem() {
        const item = this.menuItems[this.currentIndex];

        const targetSprite = this.menuSprites[this.currentIndex];

        for (const [index, sprite] of this.menuSprites.entries()) {
            if (index === this.currentIndex) {
                continue;
            }
            sprite.visible = false;
        }

        let newSceneName = "";
        let initData = null;
        switch (item.name) {
            case "freeplay":
                newSceneName = "FreeplayScene";
                break;
            case "online":
                newSceneName = "OnlineScene";
                break;
            case "options":
                newSceneName = "OptionScene";
                break;
        }

        this.soundManager.playSE("confirmMenu");

        const blinkDuration = 1000;
        const blinkInterval = 50;
        const bg = this.bg;
        this.bg.visible = false;

        let elapsedTime = 0;
        let lastBlinkTime = 0;
        let i = 0;

        const updateBlink = (time, delta) => {
            elapsedTime += delta;

            if (elapsedTime - lastBlinkTime >= blinkInterval) {
                targetSprite.visible = !targetSprite.visible;
                lastBlinkTime = elapsedTime;

                if (targetSprite.visible === false) {
                    if (i % 2 === 0) {
                        this.bg.visible = !this.bg.visible;
                    }
                    i++;
                }
            }

            if (elapsedTime >= blinkDuration) {
                this.events.off("update", updateBlink);
                targetSprite.visible = true;
                targetSprite._isBlinking = false;
                this.startTransition(newSceneName,initData);
            }
        };

        this.events.on("update", updateBlink);
    }
}

export class FreeplayScene extends FNFScene {
    constructor() {
        super("FreeplayScene");
    }

    init() {
        this.songList = [];
    }

    async onCreate() {
        const songDatas = [];
        try {
            const modsConfig = await loadAndGetJson(this,"modsConfig","mods/modList.json");
            for (const modName of modsConfig.mods) {
                const weekJsonPath = `mods/${modName}/weeks/weeks.json`;
                const weeksConfig = await loadAndGetJson(this,`weeks_json_${modName}`.toLowerCase(),weekJsonPath);
                for (const weekName of weeksConfig.weeks) {
                    const weekDetailPath = `mods/${modName}/weeks/${weekName}.json`;
                    const weekDetail = await loadAndGetJson(this,`detail_json_${modName}_${weekName}`.toLowerCase(),weekDetailPath);
                    for (const song of weekDetail.songs) {
                        const songData = {};

                        /*
                        <---書き換え可能なアセット--->
                        HURTNOTE_assets.png / xml
                        HURTnoteSplashes.png / xml
                        NOTE_assets.png / xml
                        bad.png
                        combo.png
                        go.png
                        good.png
                        healthBar.png
                        noteSplashes.png / xml
                        ready.png
                        set.png
                        shit.png
                        sick.png
                        fnf_loss_sfx.ogg
                        intro1.ogg
                        intro2.ogg
                        intro3.ogg
                        introGo.ogg
                        <---必須のアセット--->
                        Inst.ogg
                        Voices.ogg   or   Voices-Opponent.ogg / Voices-Player.ogg
                        */

                        songData.filePath = `mods/${modName}`;
                        songData.name = song[0].replaceAll(" ","-").toLowerCase();

                        const requiredAssets = [
                            "images/HURTNOTE_assets.png",
                            "images/HURTNOTE_assets.json",
                            "images/HURTnoteSplashes.png",
                            "images/HURTnoteSplashes.json",
                            "images/NOTE_assets.png",
                            "images/NOTE_assets.json",
                            "images/bad.png",
                            "images/combo.png",
                            "images/go.png",
                            "images/good.png",
                            "images/healthBar.png",
                            "images/noteSplashes.png",
                            "images/noteSplashes.json",
                            "images/ready.png",
                            "images/set.png",
                            "images/shit.png",
                            "images/sick.png",
                            "sounds/fnf_loss_sfx.ogg",
                            "sounds/intro1.ogg",
                            "sounds/intro2.ogg",
                            "sounds/intro3.ogg",
                            "sounds/introGo.ogg",
                            `songs/${songData.name}/Inst.ogg`,
                            `songs/${songData.name}/Voices.ogg`,
                            `songs/${songData.name}/Voices-Opponent.ogg`,
                            `songs/${songData.name}/Voices-Player.ogg`
                        ];

                        songData.assetsExist = await newAssetsExist(songData.filePath,requiredAssets);
                        songData.color = song[2];
                        songData.difficulties = weekDetail.difficulties || "Easy, Normal, Hard";

                        const iconPath = `images/icons/icon-${song[1]}`
                        let _iconPath = "";
                        let isJsonAtlas = false;
                        if (await checkFileExists(`mods/${modName}/${iconPath}.png`)) {
                            _iconPath = `mods/${modName}/${iconPath}`;
                        }
                        else if (await checkFileExists(`mods/${iconPath}.png`)) {
                            _iconPath = `mods/${iconPath}`;
                        }
                        else if (await checkFileExists(`assets/shared/${iconPath}.png`)) {
                            _iconPath = `assets/shared/${iconPath}`;
                        }

                        if (_iconPath !== "") {
                            if (await checkFileExists(`${_iconPath}.json`)) {
                                isJsonAtlas = true;
                            }

                            songData.isAtlas = isJsonAtlas;

                            const lowerIconPath = `${iconPath}`.toLowerCase()

                            if (isJsonAtlas) {
                                this.load.atlas(lowerIconPath,`${_iconPath}.png`,`${_iconPath}.json`);
                            }
                            else {
                                this.load.image(lowerIconPath,`${_iconPath}.png`);
                            }

                            songData.icon = lowerIconPath;
                        }
                        songDatas.push(songData);
                    }
                }
            }
            await waitUntilLoaded(this);
        } catch (error) {
            alert(error);
            console.error("Modの読み込みエラー",error);
        }
        if (this.texts && this.texts.length > 0) {
            this.texts.forEach(text => { if(text.destroy) text.destroy(); });
        }
        this.songDatas = songDatas;

        const texts = [];
        for (const songData of songDatas) {
            const songText = this.drawText(0,0,songData.name,"bold",0);
            songText.addValue("icon",songData.icon);
            texts.push(songText);
        }
        this.menuCursor = this.addMenuCursor(texts);
        if (this.menuCursor) {
            this.menuCursor.row = 0;
        }
        this.texts = texts;
        this.selected = false;

        this.bg = this.add.image(640,360,"menuDesat").setOrigin(0.5,0.5);
        const tintColor = Phaser.Display.Color.GetColor(songDatas[0].color[0],songDatas[0].color[1],songDatas[0].color[2]);
        this.bg.setTint(tintColor);
        this.bg.setScale(1.175);
        this.events.on("cursorAccepted", async (index) => {
            this.selected = true;
            this.soundManager.stopAll();

            const diffs = this.getDifficulties(this.songDatas[index]);
            const selectedDiff = diffs[this.curDifficulty] || "Normal";
            const playData = { ...this.songDatas[index], difficulty: selectedDiff };

            this.startTransition("PlayScene", playData, () => {});
        });

        this.events.on("moveCursor",(index) => {
            const currentBgColor = this.songDatas[index].color;
            this.tweenTint(this.bg,currentBgColor[0],currentBgColor[1],currentBgColor[2]);

            this.changeDifficulty(0);
        })
        this.enterTransition();

        this.curDifficulty = 1;
        this.lerpScore = 0;
        this.intendedScore = 0;

        this.scoreBG = this.add.rectangle(1280, 0, 420, 66, 0x000000, 0.6)
            .setOrigin(1, 0)
            .setDepth(500);
        this.scoreText = this.add.text(1270, 5, "PERSONAL BEST: 0", {
            fontFamily: "vcr",
            fontSize: "32px",
            fill: "#ffffff"
        }).setOrigin(1, 0).setDepth(501);

        this.diffText = this.add.text(1280 - 190, 40, "< NORMAL >", {
            fontFamily: "vcr",
            fontSize: "24px",
            fill: "#ffffff"
        }).setOrigin(0.5, 0).setDepth(501);

        this.changeDifficulty(0);
    }

    tweenTint(image,targetR,targetG,targetB,duration = 1000) {
        if (!image || !image.active) return;

        const currentTint = image.tintTopLeft; 
        const startColor = Phaser.Display.Color.IntegerToColor(currentTint);

        const endColor = Phaser.Display.Color.ValueToColor({r: targetR,g: targetG,b: targetB });

        if (image.colorTween) {
            image.colorTween.stop();
        }

        image.colorTween = this.tweens.addCounter({
            from: 0,
            to: 100,
            duration: duration,
            ease: "Linear",
            onUpdate: (tween) => {
                const colorObject = Phaser.Display.Color.Interpolate.ColorWithColor(
                    startColor,
                    endColor,
                    100,
                    tween.getValue()
                );
                const colorHex = Phaser.Display.Color.GetColor(colorObject.r,colorObject.g,colorObject.b);
                image.setTint(colorHex);
            }
        });
    }

    getDifficulties(songData) {
        if (!songData || !songData.difficulties) return ["Easy", "Normal", "Hard"];
        if (Array.isArray(songData.difficulties)) return songData.difficulties;
        return songData.difficulties.split(",").map(d => d.trim());
    }

    changeDifficulty(dir) {
        if (!this.menuCursor || !this.songDatas) return;
        const currentSong = this.songDatas[this.menuCursor.index];
        const diffs = this.getDifficulties(currentSong);

        if (dir !== 0) {
            this.soundManager.playSE("scrollMenu");
        }

        this.curDifficulty += dir;
        if (this.curDifficulty < 0) this.curDifficulty = diffs.length - 1;
        if (this.curDifficulty >= diffs.length) this.curDifficulty = 0;

        const diffName = diffs[this.curDifficulty];

        if (diffs.length <= 1) {
            this.diffText.setText(diffName.toUpperCase());
        } else {
            this.diffText.setText(`< ${diffName.toUpperCase()} >`);
        }

        if (typeof SaveManager.getScore === "function") {
            this.intendedScore = SaveManager.getScore(currentSong.name, diffName) || 0;
        } else {
            this.intendedScore = 0;
        }
    }

    onUpdate(time,delta) {
        if (this.inputManager.wasPressed("back")) {
            if (!this.selected) {
                this.selected = true;
                if (this.menuCursor) {
                    this.menuCursor.destroy();
                    this.menuCursor = null;
                }
                this.startTransition("MainMenuScene");
            }
        }

        if (!this.menuCursor || !this.texts) return;

        let i = 0;
        for (const text of this.texts) {
            if (!text) continue; 

            if (this.menuCursor.index === i) {
                if (text.alpha !== 1.0) {
                    text.alpha = 1.0;
                }
            } else {
                if (text.alpha !== 0.6) {
                    text.alpha = 0.6;
                }
            }
            i++
        }

        if (!this.selected) {
            if (this.inputManager.isRepeated("left")) {
                this.changeDifficulty(-1);
            }
            if (this.inputManager.isRepeated("right")) {
                this.changeDifficulty(1);
            }
        }

        this.lerpScore = Math.floor(this.lerp(this.lerpScore, this.intendedScore, Math.min((delta / 1000) * 12, 1)));
        if (Math.abs(this.lerpScore - this.intendedScore) <= 10) {
            this.lerpScore = this.intendedScore;
        }
        this.scoreText.setText(`PERSONAL BEST: ${this.lerpScore}`);

        const panelWidth = Math.max(this.scoreText.width + 20, 260);
        this.scoreBG.width = panelWidth;
        this.scoreBG.setOrigin(1, 0);
        this.diffText.x = 1280 - (panelWidth / 2);
    }
}

const browserToPhaserMap = {
    'Escape': 'ESC',
    'Space': 'Space',
    'ArrowUp': 'Up',
    'ArrowDown': 'Down',
    'ArrowLeft': 'Left',
    'ArrowRight': 'Right',
    'ControlLeft': 'Ctrl',
    'ControlRight': 'Ctrl',
    'ShiftLeft': 'Shift',
    'ShiftRight': 'Shift',
    'AltLeft': 'Alt',
    'AltRight': 'Alt',
    'Enter': 'Enter',
    'Backspace': 'BackSpace',
    'Tab': 'Tab'
};

// キー入力を受け取る関数（キーバインド設定画面などで使用）
function getPhaserKeyString(event) {
    if (browserToPhaserMap[event.code]) {
        return browserToPhaserMap[event.code];
    }

    if (event.code.startsWith('Key')) {
        return event.code.replace('Key', ''); 
    }

    if (event.code.startsWith('Digit')) {
        const numMap = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'];
        const num = parseInt(event.code.replace('Digit', ''), 10);
        return numMap[num] || null;
    }

    return event.key.toUpperCase();
}

export class OptionScene extends FNFScene {
    constructor() {
        super("OptionScene");
    }

    preload() {
        this.load.json("optionSettings","assets/data/optionSettings.json");
        this.load.atlas("checkboxanim","assets/images/checkboxanim.png","assets/data/checkboxanim.json");
    }

    onCreate() {
        const options = Object.keys(this.registry.get("options"));
        const texts = [];
        for (const option of options) {
            const text = this.drawText(0,0,option,"bold");
            texts.push(text);
        }
        this.menuCursor = this.addMenuCursor(texts,1,"static",640,240,false,120);
        this.texts = texts;
        this.settings = this.cache.json.get("optionSettings");
        this.bg = this.add.image(640,360,"menuDesat").setOrigin(0.5,0.5);
        this.bg.setTint(0xFFEA71FD);
        this.bg.setScale(1.175);

        this.events.on("cursorAccepted",(index) => {
            this.enter(index);
        });

        let checkOnFrames = this.anims.generateFrameNames("checkboxanim", { 
            prefix: "checkbox anim", 
            start: 0, 
            end: 9, 
            zeroPad: 4 
        });

        checkOnFrames.push({ key: "checkboxanim", frame: "checkbox finish0000" });

        this.anims.create({ 
            key: "check_on", 
            frames: checkOnFrames, 
            frameRate: 24, 
            repeat: 0 
        });

        let checkOffFrames = this.anims.generateFrameNames("checkboxanim", { 
            prefix: "checkbox anim reverse",
            start: 0,
            end: 7,
            zeroPad: 4
        });

        checkOffFrames.push({ key: "checkboxanim", frame: "checkbox0000" });

        this.anims.create({
            key: "check_off",
            frames: checkOffFrames,
            frameRate: 24,
            repeat: 0
        });

        this.positionNames = ["main"];

        this.isBinding = true;
        this.time.delayedCall(500, () => {
            this.isBinding = false;
        });

        this.enterTransition();
    }

    onUpdate(time,delta) {
        if (this.isBinding) {
            return;
        }

        let i = 0;
        if (this.inputManager.wasPressed("back")) {
            this.back();
            return;
        }
        if (this.positionNames.at(-1) === "main") {
            this.showDescription(null);
            if (!this.menuCursor) return;
            for (const text of this.texts) {
                if (this.menuCursor.index === i) {
                    if (!text.text.startsWith(">")) {
                        text.text = `>${text.text}<`;
                        text.updateText();
                    }
                } else {
                    if (text.text.startsWith(">")) {
                        text.text = text.text.slice(1,-1);
                        text.updateText();
                    }
                }
                i++;
            }
        } else {
            if (!this.menuCursor) return;
            const options = this.registry.get("options");
            const currentPosition = options[this.positionNames.at(-1)];
            const currentItem = Object.keys(currentPosition)[this.menuCursor.index];
            this.showDescription(currentPosition[currentItem]?.description);
            if (currentPosition[currentItem]?.type === "int") {
                if (this.inputManager.isRepeated("left")) {
                    currentPosition[currentItem].value --;
                    if (currentPosition[currentItem].value < currentPosition[currentItem].min) currentPosition[currentItem].value = currentPosition[currentItem].min;
                    this.texts[this.menuCursor.index].changeValue("int",currentPosition[currentItem].value);
                    options[this.positionNames.at(-1)][currentItem].value = currentPosition[currentItem].value;
                    this.saveOptions(options);
                }
                if (this.inputManager.isRepeated("right")) {
                    currentPosition[currentItem].value ++;
                    if (currentPosition[currentItem].value > currentPosition[currentItem].max) currentPosition[currentItem].value = currentPosition[currentItem].max;
                    this.texts[this.menuCursor.index].changeValue("int",currentPosition[currentItem].value);
                    options[this.positionNames.at(-1)][currentItem].value = currentPosition[currentItem].value;
                    this.saveOptions(options);
                }
            }
            for (const text of this.texts) {
                if (this.menuCursor.index === i) {
                    if (text.alpha !== 1.0) {
                        text.alpha = 1.0;
                    }
                } else {
                    if (text.alpha !== 0.6) {
                        text.alpha = 0.6;
                    }
                }
                i++;
            }
        }
    }

    back() {
        if (this.isBinding) return;
        const options = this.registry.get("options");
        this.changeFPS(options.graphics.Fps.value,options.graphics.VSync.value);
        switch(this.positionNames.length) {
            case 1:
                if (this.menuCursor) {
                    this.menuCursor.destroy();
                    this.menuCursor = null;
                }
                this.startTransition("MainMenuScene");
                break;
            default:
                const current = this.positionNames.pop();
                this.setItems(this.positionNames.at(-1),current);
        }
    }

    enter(index) {
        switch (this.positionNames.at(-1)) {
            case "main": {
                const options = Object.keys(this.registry.get("options"));
                this.positionNames.push(options[index]);
                this.setItems(options[index]);
                break;
            }
            default: {
                const options = this.registry.get("options");
                const currentPosition = options[this.positionNames.at(-1)];
                const currentItem = Object.keys(currentPosition)[Math.floor(index / this.menuCursor?.cols)];
                switch (currentPosition[currentItem]?.type) {
                    case "bool": {
                        let newValue = null;
                        if (currentPosition[currentItem].value === true) {
                            newValue = false;
                            this.texts[index]?.valueObj.anims.play("check_off");
                        } else {
                            newValue = true;
                            this.texts[index]?.valueObj.anims.play("check_on");
                        }
                        options[this.positionNames.at(-1)][currentItem].value = newValue;
                        this.saveOptions(options);

                        if (currentItem === "FpsCounter") {
                            if (!newValue) {
                                this.scene.sleep("DebugScene");
                            } else {
                                this.scene.wake("DebugScene");
                                this.scene.bringToTop("DebugScene");
                            }
                        }
                        break;
                    }
                    case "keybind": {

                        if (this.isBinding) return;
                        this.isBinding = true;

                        const targetTextObj = this.texts[index];

                        targetTextObj.text = ">-<";
                        targetTextObj.updateText();

                        this.input.keyboard.once("keydown", (event) => {

                            const newKey = getPhaserKeyString(event);

                            const keySlotIndex = index % 2; 

                            currentPosition[currentItem].value[keySlotIndex] = newKey;
                            this.saveOptions(options);

                            targetTextObj.text = newKey;
                            targetTextObj.updateText();

                            this.soundManager.playSE("scrollMenu");
                            this.inputManager.keyCache = {};

                            this.time.delayedCall(200, () => {
                                this.isBinding = false;
                            });
                        });
                        break;
                    }
                }
            }
        }
    }

    setItems(key, current = null) {
        if (this.texts && this.texts.length > 0) {
            for (const text of this.texts) {
                if (text && text.destroy) {
                    text.destroy();
                }
            }
        }
        this.texts = [];
        this.menuCursor.destroy();
    
        if (this.labels && this.labels.length > 0) {
            for (const label of this.labels) {
                if (label && label.destroy) {
                    label.destroy();
                }
            }
        }
        this.labels = [];
    
        if (key === "main") {
            const options = Object.keys(this.registry.get("options"));
            for (const option of options) {
                const text = this.drawText(0, 0, option, "bold");
                this.texts.push(text);
            }
            this.menuCursor = this.addMenuCursor(this.texts, 1, "static", 640, 240, false, 120);
            const index = options.indexOf(current);
            if (index >= 0) {
                this.menuCursor.row = index;
            }
        } else {
            const itemObjects = this.registry.get("options")[key];
            
            let cursorType = "v-slice";
            let startx = 90;
            let columns = this.settings[key]?.cols || 1;
    
            for (const itemKey in itemObjects) {
                const item = itemObjects[itemKey];
                
                if (item.type === "keybind") {
                    cursorType = "static";
                    startx = 540;
                    columns = 2;
    
                    const labelText = this.drawText(140, 0, `${itemKey}`, "bold", 0);
                    this.labels.push(labelText);
    
                    const key1Text = this.drawText(540, 10, `${item.value[0] ?? "---"}`, "normal", 0);
                    const key2Text = this.drawText(840, 10, `${item.value[1] ?? "---"}`, "normal", 0);

                    labelText.addFollowTarget(key1Text);
                    
                    this.texts.push(key1Text, key2Text);
    
                } else {
                    const text = this.drawText(startx, 0, `${itemKey}`, "normal", 0);
                    text.addValue(item.type, item.value);
                    this.texts.push(text);
                }
            }
            
            this.menuCursor = this.addMenuCursor(this.texts, columns, cursorType, startx);
        }
    }

    showDescription(text) {
        if (this.currentDescriptionText === text) {
            return;
        }
        if (this.descriptionObjects && this.descriptionObjects.length > 0) {
            this.descriptionObjects.forEach(obj => {
                if (obj) obj.destroy();
            });
            this.descriptionObjects = [];
        }
        if (!text) {
            this.descriptionObjects = [];
            return;
        }
        const blackBand = this.add.rectangle(0,615,1280,105,0x000000,0.6).setOrigin(0,0);
        blackBand.setDepth(1500);
        const description = this.add.text(60,640,`${text}`,{
            fontFamily: "vcr",
            fontSize: "20px",
            fill: "#ffffff"
        }).setOrigin(0,0);
        description.setDepth(1600);
        this.currentDescriptionText = text;
        this.descriptionObjects = [blackBand,description];
    }

    getValueFromPattern(requestedIndex) {
        const base = requestedIndex - 1;

        const group = Math.floor(base / 2);

        const offset = base % 2;

        const originalIndex = (group * 3) + offset + 1;

        return originalIndex;
    }

    saveOptions(newOptions) {
        SaveManager.saveOptions(newOptions);
        this.registry.set("options",newOptions);
    }
}

export class PlayScene extends FNFScene {
    constructor() {
        super("PlayScene");
    }

    init(data) {
        this.data = data;
        this.difficulty = data.difficulty || "Normal";
    }

    preload() {
        this.loadCommonAssets();

        this.clearSongCache();

        const songName = this.data.name;
        const basePath = this.data.filePath;

        const diffSuffix = this.difficulty.toLowerCase() === "normal" ? "" : `-${this.difficulty.toLowerCase()}`;
        const chartPath = `${basePath}/data/${songName}/${songName}${diffSuffix}.json`;
        this.load.json("chartData", chartPath);

        this.load.audio("Inst", `${basePath}/songs/${songName}/Inst.ogg`);

        if (this.data.assetsExist[`songs/${songName}/Voices.ogg`]) {
            this.load.audio("Voices", `${basePath}/songs/${songName}/Voices.ogg`);
        } else {
            if (this.data.assetsExist[`songs/${songName}/Voices-Player.ogg`]) {
                this.load.audio("Voices-Player", `${basePath}/songs/${songName}/Voices-Player.ogg`);
            }
            if (this.data.assetsExist[`songs/${songName}/Voices-Opponent.ogg`]) {
                this.load.audio("Voices-Opponent", `${basePath}/songs/${songName}/Voices-Opponent.ogg`);
            }
        }
    }

    async onCreate() {
        this.ready = false;
        const rawChart = this.cache.json.get("chartData");
        
        const songInfo = (rawChart && typeof rawChart.song === "object") ? rawChart.song : rawChart;

        if (!songInfo) {
            alert("譜面データの構造が不正です:", rawChart);
            return;
        }

        this.chartData = songInfo;

        this.normalizeChart = normalizeChart(this.chartData);
        this.conductor = new Conductor(this.soundManager);
        this.conductor.setChangeBPM(this.normalizeChart.bpmSegments);

        const displaySongName = (typeof songInfo.song === "string") ? songInfo.song : (songInfo.songName || this.data.name);

        const player1 = songInfo.player1 || "bf";
        const player2 = songInfo.player2 || "dad";
        const gfVersion = songInfo.gfVersion || songInfo.player3 || "gf";
        const stageName = songInfo.stage || "stage";

        const charNames = [...new Set([player1, player2, gfVersion])];
        for (const charName of charNames) {
            const jsonPath = await this.findAssetPath(`characters/${charName}.json`);
            if (jsonPath) {
                this.load.json(`char_json_${charName}`, jsonPath);
            }
        }

        const stageJsonPath = await this.findAssetPath(`stages/${stageName}.json`);
        if (stageJsonPath) {
            this.load.json(`stage_json_${stageName}`, stageJsonPath);
        }

        await waitUntilLoaded(this);

        for (const charName of charNames) {
            const charData = this.cache.json.get(`char_json_${charName}`);
            if (charData && charData.image) {
                const imgPath = await this.findAssetPath(`images/${charData.image}.png`);
                const jsonPath = await this.findAssetPath(`images/${charData.image}.json`);
                if (imgPath && jsonPath) {
                    if (this.textures.exists(`char_tex_${charName}`)) {
                        this.textures.remove(`char_tex_${charName}`);
                    }
                    this.load.atlas(`char_tex_${charName}`,imgPath,jsonPath);
                }
            }
        }

        await this.loadStageImages(stageName);

        await waitUntilLoaded(this);

        const CharactersAndStage = {
            player1: player1,
            player2: player2,
            gf: gfVersion,
            stage: stageName
        }

        this.createCharacters(CharactersAndStage);
        this.songStarted = false;

        this.startCountdown(songInfo);

        this.ready = true;
    }

    async findAssetPath(subPath) {
        const candidates = [
            `${this.data.filePath}/${subPath}`,
            `mods/${subPath}`,
            `assets/shared/${subPath}`,
            `assets/${subPath}`
        ];
        for (const path of candidates) {
            if (await checkFileExists(path)) {
                return path;
            }
        }
        return null;
    }

    async loadStageImages(stageName) {
        if (stageName === "stage") {
            const assets = ["stageback", "stagefront", "stage_light", "stagecurtains"];
            for (const name of assets) {
                const path = await this.findAssetPath(`images/${name}.png`);
                if (path) {
                    this.load.image(name, path);
                }
            }
        } else {
            const path = await this.findAssetPath(`images/${stageName}.png`);
            this.load.image(stageName,path)
        }
    }

    clearSongCache() {
        if (this.cache.json.exists("chartData")) this.cache.json.remove("chartData");
        ["Inst", "Voices", "Voices-Player", "Voices-Opponent"].forEach(key => {
            if (this.cache.audio.exists(key)) this.cache.audio.remove(key);
        });
    }

    loadCommonAssets() {
        const requiredAssets = [
            ["HURTNOTE_assets.png", "/images"],
            ["HURTnoteSplashes.png", "/images"],
            ["NOTE_assets.png", "/images"],
            ["bad.png", "/images"],
            ["combo.png", "/images"],
            ["go.png", "/images"],
            ["good.png", "/images"],
            ["healthBar.png", "/images"],
            ["noteSplashes.png", "/images"],
            ["ready.png", "/images"],
            ["set.png", "/images"],
            ["shit.png", "/images"],
            ["sick.png", "/images"],
            ["fnf_loss_sfx.ogg", "/sounds"],
            ["intro1.ogg", "/sounds"],
            ["intro2.ogg", "/sounds"],
            ["intro3.ogg", "/sounds"],
            ["introGo.ogg", "/sounds"],
        ];

        const atlasList = [
            "HURTNOTE_assets.png",
            "HURTnoteSplashes.png",
            "NOTE_assets.png",
            "noteSplashes.png"
        ];

        const basePath = this.data.filePath;
        const defaultPath = "assets/shared";

        for (const [fileName, folder] of requiredAssets) {
            const key = fileName.replace(/\.[^/.]+$/, "");
            const exist = this.data.assetsExist[`${folder.slice(1)}/${fileName}`];
            const targetRoot = exist ? basePath : defaultPath;
            const fullPath = `${targetRoot}${folder}/${fileName}`;

            if (fileName.endsWith('.png')) {
                if (this.textures.exists(key)) this.textures.remove(key);
                if (atlasList.includes(fileName)) {
                    const jsonName = fileName.replace('.png', '.json');
                    const jsonRoot = this.data.assetsExist[`${folder.slice(1)}/${jsonName}`] ? basePath : defaultPath;
                    this.load.atlas(key, fullPath, `${jsonRoot}${folder}/${jsonName}`);
                } else {
                    this.load.image(key, fullPath);
                }
            } else if (fileName.endsWith('.ogg')) {
                if (this.cache.audio.exists(key)) this.cache.audio.remove(key);
                this.load.audio(key, fullPath);
            }
        }
    }

    createCharacters(assets) {
        if (assets.stage === "stage") {
            const assets = ["stageback", "stagefront", "stage_light", "stagecurtains"];
            this.stage = [
                this.add.image(-600,-200,"stageback").setScale(1.0).setOrigin(0,0).setDepth(100),
                this.add.image(-650,600,"stagefront").setScale(1.1).setOrigin(0,0).setDepth(200),
                this.add.image(-125,-100,"stage_light").setScale(1.1).setOrigin(0,0).setDepth(300),
                this.add.image(1225,-100,"stage_light").setFlipX(true).setScale(1.1).setOrigin(0,0).setDepth(300),
                this.add.image(-500,-300,"stagecurtains").setScale(0.9).setOrigin(0,0).setDepth(400)
            ];
        } else {
            this.stage = this.add.image(640,360,assets.stage).setOrigin(0.5,0.5);
        }

        const stage_json = this.cache.json.get(`stage_json_${assets.stage}`);

        if (stage_json.defaultZoom) {
            this.cameras.main.setZoom(stage_json.defaultZoom);
        }

        const setupCharacter = (charName, stagePos, isPlayer, depth) => {
            const texKey = `char_tex_${charName}`;
            const charJson = this.cache.json.get(`char_json_${charName}`);

            const sprite = this.add.sprite(0, 0, texKey).setOrigin(0, 0).setDepth(depth);

            if (charJson) {
                const scale = charJson.scale || 1;
                sprite.setScale(scale);

                const offsetX = charJson.position ? charJson.position[0] : 0;
                const offsetY = charJson.position ? charJson.position[1] : 0;
                sprite.baseX = stagePos[0] + offsetX;
                sprite.baseY = stagePos[1] + offsetY
                sprite.setPosition(sprite.baseX,sprite.baseY);
                sprite.charName = charName;
                sprite.dataJson = charJson;

                let flipX = Boolean(charJson.flip_x);
                if (isPlayer) flipX = !flipX;
                sprite.setFlipX(flipX);

                sprite.offsets = {};

                if (Array.isArray(charJson.animations)) {
                    charJson.animations.forEach(animData => {
                        const animKey = `${charName}_${animData.anim}`;
                        if (!this.anims.exists(animKey)) {
                            const allFrames = this.textures.get(texKey).getFrameNames();
                            let matchedFrames = allFrames
                                .filter(name => name.startsWith(animData.name) && /^\d+$/.test(name.slice(animData.name.length)))
                                .sort();

                            if (animData.indices && animData.indices.length > 0) {
                                matchedFrames = animData.indices
                                    .map(idx => matchedFrames[idx])
                                    .filter(Boolean);
                            }

                            if (matchedFrames.length > 0) {
                                this.anims.create({
                                    key: animKey,
                                    frames: matchedFrames.map(frame => ({ key: texKey, frame })),
                                    frameRate: animData.fps || 24,
                                    repeat: animData.loop ? -1 : 0
                                });
                            }
                        }
                        sprite.offsets[animData.anim] = animData.offsets;
                    });
                }

                sprite.playAnim = (anim) => {
                    if (!this.anims.exists(`${sprite.charName}_${anim}`)) return;
                    sprite.play(`${sprite.charName}_${anim}`);
                    const ofs = sprite.offsets[anim] || [0,0];
                    sprite.setPosition(sprite.baseX-ofs[0],sprite.baseY-ofs[1]);
                }

                sprite.hasDance = false;

                if (this.anims.exists(`${charName}_idle`)) {
                    sprite.playAnim("idle");
                    sprite.beat = false;
                } else if (this.anims.exists(`${charName}_danceLeft`)) {
                    sprite.playAnim("danceLeft");
                    sprite.hasDance = true;
                    sprite.left = true;
                }
            } else {
                sprite.setPosition(stagePos[0], stagePos[1]);
                sprite.hasDance = false;
            }

            return sprite;
        };

        this.gf = setupCharacter(assets.gf, stage_json.girlfriend, false, 1000);
        this.player2 = setupCharacter(assets.player2, stage_json.opponent, false, 2000);
        this.player1 = setupCharacter(assets.player1, stage_json.boyfriend, true, 3000);

        if (assets.player2 === assets.gf) {
            this.gf.visible = false;
            this.player2.setPosition(this.gf.x,this.gf.y);
            this.player2.setDepth(this.gf.depth);
            this.player2.baseX = this.gf.baseX;
            this.player2.baseY = this.gf.baseY;
        }

        this.camHUD = this.cameras.add(0, 0, 1280, 720);
        this.camHUD.ignore(this.children.list);

        this.hudGroup = this.add.container(0,0);
        this.cameras.main.ignore(this.hudGroup);

        this.characters = [this.gf,this.player2,this.player1];

        const camTargetX = this.player2.x + (this.player2.displayWidth / 2) + 150;
        const camTargetY = this.player2.y + (this.player2.displayHeight / 2) - 100;

        this.camFollow = this.add.zone(camTargetX,camTargetY);
        this.cameras.main.startFollow(this.camFollow,true,0.04,0.04);

        this.cameras.main.centerOn(camTargetX,camTargetY);
    }

    createStrumline() {
        const animations = ["left confirm","down confirm","up confirm","right confirm","left press","down press","up press","right press"];

        for (const anim of animations) {
            if (!this.anims.exists(anim)) {
                this.anims.create({
                    key: anim,
                    frames: this.anims.generateFrameNames("NOTE_assets",{
                        prefix: anim,
                        start: 0,
                        end: 3,
                        zeroPad: 4
                    }),
                    frameRate: 24,
                    repeat: 0
                });
            }
        }

        const colors = ["purple", "blue", "green", "red"];


        for (const color of colors) {
            for (let i = 1; i <= 2; i++) {
                const animName = `note splash ${color} ${i}`;
                const hurtAnimName = `hurt_${animName}`;

                if (!this.anims.exists(animName)) {
                    this.anims.create({
                        key: animName,
                        frames: this.anims.generateFrameNames("noteSplashes", {
                            prefix: animName,
                            start: 0,
                            end: 3,
                            zeroPad: 4
                        }),
                        frameRate: 24,
                        repeat: 0,
                        hideOnComplete: true
                    });
                }

                if (!this.anims.exists(hurtAnimName)) {
                    this.anims.create({
                        key: hurtAnimName,
                        frames: this.anims.generateFrameNames("HURTnoteSplashes", {
                            prefix: animName,
                            start: 0,
                            end: 3,
                            zeroPad: 4
                        }),
                        frameRate: 24,
                        repeat: 0,
                        hideOnComplete: true
                    });
                }
            }
        }

        this.opponentStrums = [];
        this.playerStrums = [];

        const dirs = ["LEFT", "DOWN", "UP", "RIGHT"];
        const animDirs = ["left", "down", "up", "right"];
    }

    startCountdown(songInfo) {
        this.cameras.main.fadeIn(500, 0, 0, 0);

        this.crochet = (60 / this.conductor.curBPM) * 1000;
        this.songTime = -this.crochet * 5;
        this.songStarted = false;
    }

    onUpdate(time,delta) {
        if (this.ready) {
            if (!this.songStarted) {
                this.songTime += delta;
                this.conductor.update(this.songTime);
            } else {
                this.soundManager.update();
                this.conductor.update();
            }

            if (this.conductor.beat) {
                switch(this.conductor.curBeat) {
                    case -4:
                        this.soundManager.playSE("intro3");
                        break;
                    case -3:
                        this.soundManager.playSE("intro2");
                        const img1 = this.add.image(640,360,"ready").setDepth(5000);
                        this.hudGroup.add(img1);
                        this.tweens.add({
                            targets: img1,
                            alpha: 0,
                            duration: this.crochet,
                            ease: "Linear",
                            onComplete: () => img1.destroy()
                        })
                        break;
                    case -2:
                        this.soundManager.playSE("intro1");
                        const img2 = this.add.image(640,360,"set").setDepth(5000);
                        this.hudGroup.add(img2);
                        this.tweens.add({
                            targets: img2,
                            alpha: 0,
                            duration: this.crochet,
                            ease: "Linear",
                            onComplete: () => img2.destroy()
                        })
                        break;
                    case -1:
                        this.soundManager.playSE("introGo");
                        const img3 = this.add.image(640,360,"go").setDepth(5000);
                        this.hudGroup.add(img3);
                        this.tweens.add({
                            targets: img3,
                            alpha: 0,
                            duration: this.crochet,
                            ease: "Linear",
                            onComplete: () => img3.destroy()
                        })
                        break;
                    case 0:
                        const voicesKeys = {};
                        if (this.cache.audio.exists("Voices-Player")) {
                            voicesKeys.player = "Voices-Player"
                        if (this.cache.audio.exists("Voices-Opponent")) {
                            voicesKeys.opponent = "Voices-Opponent"
                        }
                        } else {
                            voicesKeys.player = "Voices";
                        }
                        this.soundManager.playSong("Inst",voicesKeys);

                        this.songStarted = true;
                }

                for (const char of this.characters) {
                    if (char && char.visible) {
                        if (char.hasDance) {
                            const  anim = char.left? "danceRight" : "danceLeft";
                            char.playAnim(anim);
                            char.left = !char.left;
                        } else {
                            if (char.beat) {
                                char.playAnim("idle");
                            }
                            char.beat = !char.beat;
                        }
                    }
                }
            }
        }
    }
}