# SDK-Playground
Testing out the generalizing of the OSS SDk


## Launch

[SDK Playground](https://aaron-ragsdale.github.io/SDK-Playground/). Serve via HTTPS or localhost. Start the camera, then select a test.

- Tracking: compare live, transparent, grid, skeleton and cursor-only modes.
- Touch targets, follow target, grab and move, and cross-body tracking.
- Compare models, delegates, execution paths, capture resolution, filtering and rate ceilings. Stop camera before changing inference settings.
- Add animated objects and bounded main-thread CPU work while tracking. Clear load to recover.
- Record a session then export CSV or JSON. Exports include settings, raw normalized cursor coordinates, timing summaries and interaction events. No video or images. Coordinates are private motion data; review before sharing.

The SDK is vendored unchanged from [OpenSportSense-SDK commit 60363e8](https://github.com/aaron-ragsdale/OpenSportSense-SDK/tree/60363e8228db4fd9ed3f5a008d167e51284fac3e/src/vision), so workers load from the same origin. Update the whole vendor directory together and update the revision logged in app.js. The playground imports createVision, createTracker and cameraMap; UI and interaction logic are application code. Automatic mode adapts the inference rate and prefers workers with fallback. It does not benchmark/select models automatically. Hand model supports wrist anchors only. Result age is from browser callback, not physical latency; rendering FPS counts draw calls; skipped counts include rate limiting. Target distance and hits do not establish real landmark accuracy. Compare the same movement and lighting across scene modes.

