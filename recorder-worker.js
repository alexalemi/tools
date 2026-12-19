// Speech to text for recorder.html, off the main thread so the page stays responsive.
// The audio never leaves the device; only the model is downloaded, once, and the browser keeps it.
import { pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

const MODEL = 'onnx-community/whisper-base.en';
let loading = null;

function load() {
  loading ??= pipeline('automatic-speech-recognition', MODEL, {
    device: 'wasm', dtype: 'q8',
    progress_callback: p => { if (p.status === 'progress_total') postMessage({ type: 'loading', percent: p.progress }); },
  }).catch(e => { loading = null; throw e; }); // so the next try starts afresh
  return loading;
}

let queue = Promise.resolve(); // one note at a time
onmessage = ({ data: { id, samples } }) => {
  queue = queue.then(async () => {
    try {
      const transcribe = await load();
      postMessage({ type: 'working', id });
      const { text } = await transcribe(samples, { chunk_length_s: 30, stride_length_s: 5 });
      postMessage({ type: 'done', id, text: text.trim() });
    } catch (e) {
      postMessage({ type: 'error', id, message: e?.message ?? String(e) });
    }
  });
};
