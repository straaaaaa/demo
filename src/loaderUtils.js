// 【修正】JSONはPhaserを通さず、直接fetchで取得してキャッシュに入れる
export async function loadAndGetJson(scene, key, url) {
    if (scene.cache.json.exists(key)) {
        return scene.cache.json.get(key);
    }

    try {
        const response = await fetch(url);
        if (!response.ok) {
            console.error(`File not found: ${url}`);
            return null;
        }
        const data = await response.json();
        
        // Phaserのキャッシュに手動で追加する
        scene.cache.json.add(key, data);
        return data;
    } catch (error) {
        console.error(`Failed to load JSON from ${url}:`, error);
        return null;
    }
}

// 画像などのロード用（元のままでOK、ただしtotalToLoadを使う）
export function waitUntilLoaded(scene) {
    return new Promise((resolve) => {
        if (scene.load.list.size === 0 && !scene.load.isLoading()) {
            resolve();
            return;
        }
        scene.load.once('complete', () => {
            resolve();
        });
        if (!scene.load.isLoading()) {
            scene.load.start();
        }
    });
}


export async function checkFileExists(url) {
  try {
    const response = await fetch(url, { method: 'HEAD' });
    return response.ok;
  } catch (error) {
    console.error('通信エラーが発生しました:', error);
    return false;
  }
}

export async function newAssetsExist(basePath,files) {
    const formatPath = basePath.endsWith('/') ? basePath : `${basePath}/`;

    const promises = files.map(async (file) => {
        const fileUrl = `${formatPath}${file}`;
        try {
            const response = await fetch(fileUrl,{method: "HEAD"});
            return [file,response.ok];
        } catch (error) {
            return [file,false];
        }
    });

    const results = await Promise.all(promises);

    return Object.fromEntries(results);
}

export class BPMSegment {
    constructor(startStep, startTime, bpm) {
        this.startStep = startStep;
        this.startTime = startTime;
        this.bpm = bpm;
        this.stepCrochet = 60000 / (bpm * 4);
    }

    timeToStep(time) {
        return this.startStep +
            Math.floor((time - this.startTime) / this.stepCrochet);
    }
}

export function normalizeChart(songData,) {

    const result = {
        bpmSegments: [],
        notes: [],
        events: []
    }

    const psychSong = (songData && typeof songData.song === "object") ? songData.song : songData;

    let currentBPM = psychSong.bpm;
    let stepCrochet = 60000 / (currentBPM * 4);
    
    let curTime = 0;
    let curStep = 0;

    // 初期 BPM
    result.bpmSegments.push(new BPMSegment(0,curTime,currentBPM));

    for (const section of psychSong.notes) {
        // BPM 変更
        if (section.changeBPM && section.bpm !== currentBPM) {
            currentBPM = section.bpm;
            stepCrochet = 60000 / (currentBPM * 4);

            result.bpmSegments.push(new BPMSegment(curStep,curTime,currentBPM))

            result.events.push({
                time: curTime,
                type: "addChangeBPM",
                v1: currentBPM,
                v2: null
            });
        }

        const mustHit = section.mustHitSection;

        for (const note of section.sectionNotes) {
            const [strumTime, rawLane, sustainMs] = note;

            if (rawLane === -1) {
                result.events.push({
                    time: strumTime,
                    type: note[2],
                    v1: note[3],
                    v2: note[4]
                });
            } else {
                const lane = rawLane % 4;
                const isOpponent = rawLane >= 4;
                const finalMustHit = mustHit ? !isOpponent : isOpponent;

                result.notes.push({
                    time: strumTime,
                    lane: lane,
                    mustHit: finalMustHit,
                    sustainTime: sustainMs
                });
            }
        }
        curTime += stepCrochet * (section.lengthInSteps || section.sectionBeats * 4 || 16);
        curStep += section.lengthInSteps || section.sectionBeats * 4 || 16;
    }

    for (const events of psychSong.events || []) {
        const time = events[0]
        for (const event of events[1]) {
            result.events.push({
                time: time,
                type: event[0],
                v1: event[1],
                v2: event[2]
            })
        }
    }

    result.notes.sort((a,b) => a.time-b.time);
    result.events.sort((a,b) => a.time-b.time);

    return result;
}