# Voice input

Transcription edits a composer draft. It does not submit an agent turn. Audio is
temporary client input, and only normal message submission sends the resulting
text. The web and desktop
composer send a short WAV clip to the environment, which forwards it to a
speech-to-text API (`voice.transcribe`; see [Speech to text](../user/speech-to-text.md)).

Insertion checks the draft's owner and revision captured before recording, so a late transcript
cannot overwrite a draft that was edited or replaced.

## Live preview

The dimmed words while recording come from Whisper running in a [web worker](../../apps/web/src/lib/liveTranscription/liveTranscription.worker.ts),
never from the server, and they are not the transcript: the server answer replaces them, and they
only stand in when the server fails. Four constraints shape it:

- The ONNX runtime is bundled with the app. The desktop CSP allows neither CDN scripts nor `blob:`
  modules, so `env.useWasmCache` stays off and `wasmPaths` points at the emitted assets.
- Cache Storage throws on the desktop's `t3code://` origin, so downloaded model files go to the
  origin private file system through a custom cache. Without it every launch downloads them again.
- The app is not cross-origin isolated, so the WASM fallback is single-threaded. Enabling COOP/COEP
  would block the cross-origin images and frames the app embeds.
- transformers.js has no language detection and silently decodes multilingual Whisper as English.
  The worker asks the model for the language token itself, once it has 2.5 s of audio, and keeps it
  for the recording.
