(function (global) {
  "use strict";

  const GP = (global.GeyserPlanimeter = global.GeyserPlanimeter || {});

  /**
   * Lightweight procedural Web Audio synthesizer for crisp brass/steam UI
   * feedback with zero external audio assets.
   */
  class UISound {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.unlocked = false;
      this.ambienceGain = null;
      this.ambienceStarted = false;
    }

    unlock() {
      if (this.unlocked) {
        return;
      }
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) {
        return;
      }
      try {
        if (!this.ctx) {
          this.ctx = new AudioCtx();
        }
        if (this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => {});
        }
        this.unlocked = true;
        this._startAmbience();
      } catch (_) {
        this.ctx = null;
      }
    }

    _startAmbience() {
      if (this.ambienceStarted || !this.ctx) return;
      try {
        const len = this.ctx.sampleRate * 2;
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          last = (last + 0.02 * white) / 1.02;
          data[i] = last * 2.2;
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;

        const filter = this.ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 180;

        const gain = this.ctx.createGain();
        gain.gain.value = this.muted ? 0 : 0.045;

        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        src.start();

        this.ambienceGain = gain;
        this.ambienceStarted = true;
      } catch (_) {
        // Ignore ambience errors on restricted browsers
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.ambienceGain && this.ctx) {
        this.ambienceGain.gain.setTargetAtTime(
          this.muted ? 0 : 0.045,
          this.ctx.currentTime,
          0.08
        );
      }
      if (!this.muted) {
        this.unlock();
        this.playClick();
      }
      return this.muted;
    }

    _canPlay() {
      return !this.muted && this.ctx && this.ctx.state === "running";
    }

    _tone(freqStart, freqEnd, duration, volume, type = "sine", delay = 0) {
      if (!this._canPlay()) {
        return;
      }
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.012, duration * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    _steamBurst(duration, volume, filterFreq = 900) {
      if (!this._canPlay()) {
        return;
      }
      const sampleRate = this.ctx.sampleRate;
      const frameCount = Math.max(1, Math.floor(sampleRate * duration));
      const buffer = this.ctx.createBuffer(1, frameCount, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < frameCount; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / frameCount);
      }

      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(filterFreq, this.ctx.currentTime);
      filter.Q.setValueAtTime(0.9, this.ctx.currentTime);

      const gain = this.ctx.createGain();
      const now = this.ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      noise.start(now);
      noise.stop(now + duration + 0.03);
    }

    playHover() {
      this._tone(520, 610, 0.055, 0.022, "triangle");
    }

    playClick() {
      this._tone(340, 220, 0.075, 0.05, "triangle");
      this._tone(680, 740, 0.055, 0.022, "sine", 0.01);
    }

    playConfirm() {
      this._steamBurst(0.28, 0.045, 1100);
      this._tone(330, 440, 0.14, 0.055, "triangle");
      this._tone(494, 659, 0.22, 0.04, "sine", 0.055);
    }

    playBack() {
      this._tone(410, 290, 0.095, 0.04, "triangle");
    }

    playLocked() {
      this._tone(165, 130, 0.09, 0.05, "sawtooth");
      this._tone(135, 110, 0.11, 0.04, "sawtooth", 0.075);
    }

    playStep() {
      this._tone(420, 500, 0.045, 0.03, "triangle");
    }

    playInvalid() {
      this._tone(190, 120, 0.11, 0.055, "sawtooth");
    }

    playCapture() {
      this._steamBurst(0.22, 0.035, 1300);
      this._tone(392, 392, 0.14, 0.048, "triangle", 0);
      this._tone(494, 494, 0.16, 0.048, "triangle", 0.06);
      this._tone(587, 659, 0.28, 0.055, "sine", 0.12);
    }

    playSuccess() {
      this._steamBurst(0.28, 0.04, 1500);
      this._tone(392, 392, 0.18, 0.055, "triangle", 0);
      this._tone(523.25, 523.25, 0.2, 0.055, "triangle", 0.08);
      this._tone(659.25, 659.25, 0.24, 0.058, "sine", 0.16);
      this._tone(783.99, 783.99, 0.42, 0.06, "sine", 0.24);
    }

    playFailure() {
      this._tone(260, 210, 0.18, 0.055, "sawtooth", 0);
      this._tone(195, 145, 0.32, 0.055, "sawtooth", 0.12);
    }

    playLowBattery() {
      this._tone(880, 740, 0.08, 0.04, "square", 0);
      this._tone(660, 580, 0.09, 0.035, "square", 0.11);
    }

    playDash() {
      this._steamBurst(0.2, 0.055, 1650);
      this._tone(220, 520, 0.14, 0.055, "triangle", 0);
      this._tone(440, 260, 0.12, 0.035, "sine", 0.06);
    }

    playEruption() {
      this._steamBurst(0.38, 0.045, 720);
      this._tone(110, 68, 0.34, 0.05, "sawtooth", 0);
    }
  }

  GP.UISound = UISound;
})(window);
