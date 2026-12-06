---
'@rosen-bridge/watcher-data-extractor': patch
'@rosen-bridge/cardano-scanner': patch
---

- Reset `result` and `paymentTxId` when `EventTriggerAction` reverts a forked spending block.
- Compare `item.hash === intersectPoint.id` instead of assigning in `CardanoOgmiosScanner.findIntersection`.
