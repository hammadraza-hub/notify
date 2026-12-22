# Priority Alerts code map

Open [graph.html](graph.html) locally to search for a class or function. Download the HTML first if you are browsing GitHub. The viewer loads vis-network from unpkg. The [report](GRAPH_REPORT.md) and [graph data](graph.json) can be read offline.

Try `CaptureService` for incoming notifications, `RustBackend` for the Android bridge, `LocalStore` for persistence, and `PremiumBilling` for purchases. Graphify uses static analysis. The map can miss cross-language calls, dynamic dispatch, Android XML resources and Gradle logic. It does not verify runtime behavior.

## Refresh from the repository root

Use Python 3.12 in a virtual environment and the [Graphify CLI](https://github.com/Graphify-Labs/graphify).

```sh
python -m pip install graphifyy==0.9.132
graphify extract . --code-only --max-workers 2
graphify cluster-only .
```

Review the outputs before committing. Keep the cache, manifest, local paths and credentials private.

## Ponytail in Codex

The project includes the [Ponytail skill](https://github.com/DietrichGebert/ponytail/tree/c01848810e995f356b91dfcf5d1d24fa8c5dda67/skills/ponytail) under `.agents/skills/ponytail` with its MIT license. Open Codex in the repository and use `$ponytail` in a new conversation. This project setup does not register global hooks.
