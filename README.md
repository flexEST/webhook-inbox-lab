# Webhook Inbox Lab

Replay a conversation between a fictional webhook sender and an order inbox without hitting a live endpoint. See when apparently harmless retries turn into duplicate shipments, which deliveries wait for missing versions, and whether the order invariants you care about hold.

## Run it

Use Node.js 24+ (native TypeScript execution, no dependencies or install step):

```sh
npm run demo
node cli.ts --naive fixtures/delivery-storm.json
npm test
```

The demo sends shipment v3 first and retries it twice, then sends creation and payment. The inbox waits for the earlier events and dispatches exactly once, even when another shipment request arrives under a new version. The deliberately broken `--naive` model attempts four dispatches and exits 1. Both are simulations; nothing is shipped. A second order never receives version 1 and stays pending. Add `--json` to print a structured trace for CI.

## Write a regression fixture

Copy `fixtures/delivery-storm.json`. Give each synthetic delivery a unique event `id` (reuse it to model retries), an `order`, a positive integer `version` starting at 1 for each order, and a `kind`: `created`, `paid`, `ship_requested`, or `cancelled`. List deliveries in arrival order. For each order set `expect` to the expected final `state`, `shipments` counter, and remaining `pending` versions. Exit codes: 0 = assertions passed; 1 = assertion failed; 2 = invalid input.

The ordered model treats a repeated event ID or equivalent version as a duplicate. A reused ID with different content, or a different action claiming an already-recorded version, is reported as a conflict and leaves the first claim unchanged. An invalid transition consumes its version without changing order state. A persistent version gap is left buffered and visible in the assertions. These are explicit choices for the model, not universal production rules.

This is a deterministic, in-memory fixture runner. It does not accept webhooks over the network, model durable storage or concurrent workers, validate signatures, or integrate with a shipping system. In production, real dispatch requires durability and idempotency across process crashes, not just counters.

Run the built-in suite in CI with `npm test`; run additional fixtures with `node cli.ts fixtures/my-case.json`.
