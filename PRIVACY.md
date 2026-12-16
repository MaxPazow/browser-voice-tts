# Privacy and permissions

**System voice** is the default. The reader filters out voices marked remote and voices supplied by other Chrome extensions. It does not send text to the ElevenLabs helper in this mode.

**ElevenLabs** is optional. Chrome requests access to the loopback host (Chrome host permissions span ports). The extension connects to 127.0.0.1 on port 18763. The helper reads the key from its own environment and sends the chosen text, model and voice ID to ElevenLabs. One additional chunk may be in flight when playback stops. Use a system voice for sensitive text.

**Muse** is the only site with an automatic content script. It looks for reply controls and adds a speaker button. Clicking that button extracts the reply, omitting code blocks and controls. On other sites the extension uses the selected text supplied by Chrome's context menu. You can also paste text into the popup.

**Storage** keeps preferences and the helper pairing code in local extension storage. The latest passage is in session storage for replay. Reload the extension to clear it. The helper saves its pairing code in a local file. Treat that code like a password. Stop the helper and remove the token file before restarting to rotate the code. Reconnect each Chrome profile.

The offscreen document plays cloud audio when the popup closes. The extension has no analytics or telemetry.
