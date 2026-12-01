/** Groups microphone samples into 20 ms packets of signed 16-bit mono PCM. */
class BrowserVoiceInput extends AudioWorkletProcessor {
  samples = new Int16Array(sampleRate / 50);
  offset = 0;

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const value of channel) {
      this.samples[this.offset++] = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
      if (this.offset === this.samples.length) {
        this.port.postMessage(this.samples.buffer, [this.samples.buffer]);
        this.samples = new Int16Array(sampleRate / 50);
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor("browser-voice-input", BrowserVoiceInput);
