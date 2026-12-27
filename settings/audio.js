// IMA ADPCM, mono 8 kHz. Each clip starts with a little-endian sample count,
// then low nibble first. Predictor and step index reset to zero per clip.
function encodeVoice(samples) {
  if (!samples.length || samples.length > 40000) return null;
  const steps = [7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,
    55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,
    371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,
    1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,
    7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,
    27086,29794,32767];
  const adjust = [-1,-1,-1,-1,2,4,6,8];
  const out = new Uint8Array(2 + Math.ceil(samples.length/2));
  out[0] = samples.length;
  out[1] = samples.length >> 8;
  let index = 0, prediction = 0;
  for (let i=0; i<samples.length; i++) {
    let delta = Math.round(samples[i]*32767) - prediction;
    let code = delta < 0 ? 8 : 0;
    delta = Math.abs(delta);
    let step = steps[index], change = step >> 3;
    for (let bit=4; bit; bit>>=1, step>>=1) {
      if (delta >= step) {
        code |= bit;
        delta -= step;
        change += step;
      }
    }
    prediction = Math.max(-32768,Math.min(32767,prediction+(code&8?-change:change)));
    index = Math.max(0,Math.min(88,index+adjust[code&7]));
    out[2+(i>>1)] |= code << ((i&1)*4);
  }
  let bytes = "";
  for (let i=0; i<out.length; i+=4096)
    bytes += String.fromCharCode.apply(null,out.subarray(i,i+4096));
  return {bytes};
}

async function convertAudio(files) {
  const clips = new Map();
  if (!files.length) return clips;
  const Context = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Context) return clips;
  const decoder = new Context(1,1,8000);
  let size = 0;
  for (const [name, bytes] of files) {
    if (size >= 2*1024*1024) break;
    try {
      const decoded = await decoder.decodeAudioData(bytes.slice().buffer);
      if (decoded.sampleRate !== 8000 || decoded.length > 40000) continue;
      const mono = new Float32Array(decoded.length);
      for (let ch=0; ch<decoded.numberOfChannels; ch++) {
        const samples = decoded.getChannelData(ch);
        for (let i=0; i<mono.length; i++) mono[i] += samples[i]/decoded.numberOfChannels;
      }
      const clip = encodeVoice(mono);
      if (clip) {
        clips.set(name, clip);
        size += clip.bytes.length;
      }
    } catch (_) { /* Leave unreadable clips out and keep usable text. */ }
  }
  return clips;
}
if (typeof module !== "undefined") module.exports = encodeVoice;
