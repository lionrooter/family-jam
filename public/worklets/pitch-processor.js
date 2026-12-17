class PitchFrameProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.frameSize = opts.frameSize || 2048;
    this.hopSize = opts.hopSize || 512;
    this.ring = new Float32Array(this.frameSize);
    this.writeIndex = 0;
    this.samplesSinceEmit = 0;
    this.filled = false;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];
    const len = channel.length;

    for (let i = 0; i < len; i++) {
      this.ring[this.writeIndex] = channel[i];
      this.writeIndex = (this.writeIndex + 1) % this.frameSize;
      if (this.writeIndex === 0) {
        this.filled = true;
      }
      this.samplesSinceEmit++;

      if (this.filled && this.samplesSinceEmit >= this.hopSize) {
        this.samplesSinceEmit = 0;
        const frame = new Float32Array(this.frameSize);
        const firstLen = this.frameSize - this.writeIndex;
        frame.set(this.ring.subarray(this.writeIndex), 0);
        if (this.writeIndex > 0) {
          frame.set(this.ring.subarray(0, this.writeIndex), firstLen);
        }
        this.port.postMessage(
          { type: 'pcm', samples: frame, sampleRate, currentTime },
          [frame.buffer]
        );
      }
    }

    return true;
  }
}

registerProcessor('pitch-frame-processor', PitchFrameProcessor);
