# FlowLens · Vision Operations

A browser-local computer vision app that makes a detection pipeline observable. Use a real image, local video, or opt-in camera. See the sampled frame, model output, review decision, and an exportable session log. No sample data is injected into the app.

## Explore the live site

[Overview](https://aumansh.github.io/FlowLens/) · [Live workspace](https://aumansh.github.io/FlowLens/demo.html) · [Dataset & results](https://aumansh.github.io/FlowLens/evidence.html) · [Run it step by step](https://aumansh.github.io/FlowLens/guide.html) · [How it works](https://aumansh.github.io/FlowLens/method.html)

## Warehouse use case

Review after-hours entrance footage alongside a door log. Follow the [warehouse setup guide](https://aumansh.github.io/FlowLens/guide.html#warehouse). Flags are queued for a human to review: the system does not identify people, classify weapons, verify authorization, or send alarms. The site does not claim pilot outcomes.

## Try it

1. Open an image or video, or choose **Use camera**. Set your confidence preference before analysis.
2. Press **Start analysis**. The first usable frame triggers a model download. Use Chrome or another modern browser. Camera requires HTTPS or localhost and explicit permission.
3. Watch the overlay and the orchestration trace. An amber box is an observation, not a published count. Select **Closed area** before analyzing to flag a stable positive count for human review; no authorization is inferred from pixels.
4. Stop the analysis and export the session as JSON. Clear it to reset the threshold and erase the in-memory session.

## Four cooperating components

| Component | Responsibility |
|---|---|
| Source agent | Takes a bounded snapshot from an explicitly chosen source. Processes one frame at a time. |
| Quality gate | Uses local brightness and contrast checks to abstain before inference. |
| Vision model | Runs public COCO-SSD with TensorFlow.js and keeps person boxes for review. |
| Review agent | Applies the selected confidence cutoff and, for moving footage, requires three consecutive sampled counts to agree. |

These are cooperating software components in a deterministic orchestrator, not four LLMs or a distributed multi-agent system. An in-flight result from a stopped session is discarded. The app samples rather than processing every video frame. A still image has no temporal consensus. Agreement does not establish accuracy, and confidence scores are not calibrated probabilities.

The model and public JavaScript assets download from their providers. The app does not upload media or store footage. The JSON contains session counts, decisions and timing, never pixels. No face recognition, cross-frame identity tracking, weapon classification workflow, or automated alerts. This is not a substitute for independently verified occupancy measurements or safety decisions.

## Run locally

```bash
python -m http.server 8000
# Open http://localhost:8000
node --test *.test.mjs
```

No build step. React renders the dashboard; small ES modules hold input handling, orchestration and reporting. Test fixtures validate the decision logic only, not real-world model accuracy. The vision runtime requires network access the first time it loads.

## Academic lineage

A standalone follow-on to [Major Project 1](https://github.com/AUMANSH/MAJOR-PROJECT-1). The original coursework repo is unchanged by this project. FlowLens does not reuse notebook claims or checkpoints. The contribution here is an operational web workflow and visible decision trace, not a claim of patent novelty. The underlying models and techniques are prior work.

- [TensorFlow.js COCO-SSD](https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd)
- [COCO dataset](https://cocodataset.org/)

The bundled TensorFlow.js runtime is Apache-2.0. The distributed 4.22.0 bundle is unchanged except for two compatibility fallbacks using `globalThis` instead of dynamic evaluation, so the site's script policy can continue to block `eval`. See [TensorFlow-LICENSE.txt](TensorFlow-LICENSE.txt).

[Launch the live FlowLens demo](https://aumansh.github.io/FlowLens/)

**Project by Aumansh Vijayendra Gupta.**
