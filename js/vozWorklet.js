// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Procesador de audio de la voz en directo: convierte el micro a PCM de 16 bits a 16 kHz
// (lo que pide Gemini Live) y lo entrega en trozos de 100 ms. Corre en el hilo de audio.
class RutivoPcm16 extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000; // sampleRate: el del audio del móvil (44,1 o 48 kHz)
    this.pos = 0; // posición fraccionaria pendiente
    this.acc = 0;
    this.n = 0;
    this.out = new Int16Array(1600);
    this.i = 0;
    this.on = true;
    this.port.onmessage = (e) => { if (e.data && typeof e.data.on === 'boolean') this.on = e.data.on; };
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    let level = 0;
    for (let k = 0; k < ch.length; k++) {
      const v = ch[k];
      level += v * v;
      // Media de las muestras que caen en cada muestra de 16 kHz (baja la frecuencia sin «pitidos»)
      this.acc += v;
      this.n++;
      this.pos += 1;
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio;
        const s = Math.max(-1, Math.min(1, this.acc / this.n));
        this.out[this.i++] = s < 0 ? s * 0x8000 : s * 0x7fff;
        this.acc = 0;
        this.n = 0;
        if (this.i === this.out.length) {
          if (this.on) this.port.postMessage({ pcm: this.out.buffer, level: Math.sqrt(level / ch.length) }, [this.out.buffer]);
          this.out = new Int16Array(1600);
          this.i = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('rutivo-pcm16', RutivoPcm16);
