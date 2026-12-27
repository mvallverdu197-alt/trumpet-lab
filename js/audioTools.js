// Precision Web Audio Metronome, Transposed Brass Drone & Rest Timer

const NOTE_SEMITONES = {
  C: 0, 'C#': 1, D: 2, Eb: 3, E: 4, F: 5,
  'F#': 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11
};

export class AudioTools {
  constructor({ onBeat, onBpmChange, onRestTick, onRestDone }) {
    this.ctx = null;
    this.onBeat = onBeat || (() => {});
    this.onBpmChange = onBpmChange || (() => {});
    this.onRestTick = onRestTick || (() => {});
    this.onRestDone = onRestDone || (() => {});

    // Metronome state
    this.isPlaying = false;
    this.bpm = 80;
    this.beatsPerBar = 4;
    this.currentBeat = 0;
    this.barCount = 0;
    this.nextNoteTime = 0;
    this.timerId = null;
    this.progressive = false;
    this.silentMode = false;
    this.tapTimes = [];

    // Drone state
    this.droneActive = false;
    this.droneNodes = null;
    this.droneNote = 'C';
    this.transpose = 'Bb'; // 'Bb' or 'C'

    // Rest timer state
    this.restTimer = null;
    this.restRemaining = 35;
    this.restRunning = false;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  setBpm(val) {
    this.bpm = Math.max(30, Math.min(240, Math.round(Number(val) || 80)));
    this.onBpmChange(this.bpm);
  }

  setTimeSig(sig) {
    const map = { '2/4': 2, '3/4': 3, '4/4': 4, '6/8': 6 };
    this.beatsPerBar = map[sig] || 4;
    this.currentBeat = 0;
  }

  tapTempo() {
    const now = performance.now();
    if (this.tapTimes.length && now - this.tapTimes[this.tapTimes.length - 1] > 2200) {
      this.tapTimes = [];
    }
    this.tapTimes.push(now);
    if (this.tapTimes.length > 5) this.tapTimes.shift();
    if (this.tapTimes.length >= 2) {
      let sum = 0;
      for (let i = 1; i < this.tapTimes.length; i++) sum += this.tapTimes[i] - this.tapTimes[i - 1];
      const avgMs = sum / (this.tapTimes.length - 1);
      this.setBpm(60000 / avgMs);
    }
  }

  toggleMetronome() {
    if (this.isPlaying) {
      this.stopMetronome();
    } else {
      this.startMetronome();
    }
    return this.isPlaying;
  }

  startMetronome() {
    this.ensureContext();
    this.isPlaying = true;
    this.currentBeat = 0;
    this.barCount = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.06;
    this.timerId = setInterval(() => this._scheduler(), 25);
  }

  stopMetronome() {
    this.isPlaying = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  _scheduler() {
    while (this.nextNoteTime < this.ctx.currentTime + 0.1) {
      this._scheduleBeat(this.currentBeat, this.barCount, this.nextNoteTime);
      const secPerBeat = 60.0 / this.bpm;
      this.nextNoteTime += secPerBeat;
      this.currentBeat++;
      if (this.currentBeat >= this.beatsPerBar) {
        this.currentBeat = 0;
        this.barCount++;
        if (this.progressive && this.barCount > 0 && this.barCount % 4 === 0 && this.bpm < 220) {
          this.setBpm(this.bpm + 2);
        }
      }
    }
  }

  _scheduleBeat(beatIdx, barIdx, time) {
    const isMutedBar = this.silentMode && (barIdx % 4 === 3);
    const isAccent = beatIdx === 0 || (this.beatsPerBar === 6 && beatIdx === 3);

    if (!isMutedBar) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(beatIdx === 0 ? 1320 : isAccent ? 980 : 780, time);
      gain.gain.setValueAtTime(beatIdx === 0 ? 0.35 : 0.2, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.045);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(time);
      osc.stop(time + 0.05);
    }

    const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000);
    setTimeout(() => {
      if (this.isPlaying) this.onBeat(beatIdx, this.beatsPerBar, isMutedBar);
    }, delayMs);
  }

  // ---------- Brass Drone ----------
  getDroneFrequency(noteName, transposeMode) {
    const semi = NOTE_SEMITONES[noteName] ?? 0;
    // Reference C4 = 261.63 Hz; Bb trumpet sounds 2 semitones lower -> C written = Bb3 (233.08 Hz)
    const shift = transposeMode === 'Bb' ? -2 : 0;
    const midi = 60 + semi + shift;
    // Keep drone in warm middle/low register (F3..E4)
    const warmMidi = midi > 64 ? midi - 12 : midi;
    return 440 * Math.pow(2, (warmMidi - 69) / 12);
  }

  startDrone(noteName = this.droneNote, transposeMode = this.transpose) {
    this.ensureContext();
    this.stopDrone();
    this.droneNote = noteName;
    this.transpose = transposeMode;
    const freq = this.getDroneFrequency(noteName, transposeMode);

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, this.ctx.currentTime);
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq / 2, this.ctx.currentTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 3.2, this.ctx.currentTime);
    filter.Q.setValueAtTime(1.2, this.ctx.currentTime);

    gain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.11, this.ctx.currentTime + 0.25);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    osc1.start();
    osc2.start();
    this.droneNodes = { osc1, osc2, filter, gain };
    this.droneActive = true;
  }

  stopDrone() {
    if (this.droneNodes && this.ctx) {
      const { osc1, osc2, gain } = this.droneNodes;
      try {
        gain.gain.cancelScheduledValues(this.ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + 0.12);
        osc1.stop(this.ctx.currentTime + 0.15);
        osc2.stop(this.ctx.currentTime + 0.15);
      } catch {}
    }
    this.droneNodes = null;
    this.droneActive = false;
  }

  toggleDrone(noteName, transposeMode) {
    if (this.droneActive) {
      this.stopDrone();
    } else {
      this.startDrone(noteName, transposeMode);
    }
    return this.droneActive;
  }

  updateDronePitch(noteName, transposeMode) {
    this.droneNote = noteName;
    this.transpose = transposeMode;
    if (this.droneActive) {
      this.startDrone(noteName, transposeMode);
    }
  }

  // ---------- Rest Timer ----------
  startRest(seconds) {
    this.stopRest();
    this.restRemaining = Math.max(3, Math.round(seconds));
    this.restRunning = true;
    this.onRestTick(this.restRemaining, true);
    this.restTimer = setInterval(() => {
      this.restRemaining--;
      if (this.restRemaining <= 0) {
        this.stopRest();
        this._playChime();
        this.onRestTick(0, false);
        this.onRestDone();
      } else {
        this.onRestTick(this.restRemaining, true);
      }
    }, 1000);
  }

  stopRest() {
    if (this.restTimer) {
      clearInterval(this.restTimer);
      this.restTimer = null;
    }
    this.restRunning = false;
  }

  _playChime() {
    try {
      this.ensureContext();
      const now = this.ctx.currentTime;
      [660, 880].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.12);
        gain.gain.setValueAtTime(0.16, now + i * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.35);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now + i * 0.12);
        osc.stop(now + i * 0.12 + 0.38);
      });
    } catch {}
  }
}
