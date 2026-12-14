# Third-party components

The built-in AI voice in `tts/` uses these open-source projects:

| Component | Files | License |
| --- | --- | --- |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) text-to-speech model, 8-bit ONNX export from [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) | `tts/model.part*`, `tts/voices/*.bin`, `tts/vocab.json` | Apache-2.0 |
| [kokoro-js](https://github.com/hexgrad/kokoro) text normalisation | `tts/kokoro-text.js` | Apache-2.0 |
| [phonemizer.js](https://github.com/xenova/phonemizer.js) (includes eSpeak NG, GPL-3.0-or-later) | `tts/phonemizer.js` | Apache-2.0 |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | `tts/ort*.mjs`, `tts/ort*.wasm` | MIT |

`tts/model.part00` to `model.part04` are one model file split into pieces; the app joins them after download.
