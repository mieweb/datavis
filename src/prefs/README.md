# Perspective persistence (`src/prefs`)

The seam between DataVis perspectives and wherever a host stores them. datavis-ace's `Prefs` already supports pluggable backends through `PREFS_BACKEND_REGISTRY`; this folder adds a typed, promise-based `PerspectiveStore` interface with sharing metadata on top of it.

| File | Purpose |
| --- | --- |
| [`perspective-store.ts`](./perspective-store.ts) | Public types: `PerspectiveRecord`, `PerspectiveStore`, options, `PerspectiveAccess`. |
| [`perspective-merge.ts`](./perspective-merge.ts) | Pure rules: merging shipped defaults, shared and private records; copy-on-write saves; default resolution; permissions; filter stripping. Unit-tested without a DOM. |
| [`perspective-store-backend.ts`](./perspective-store-backend.ts) | Adapts a store to the datavis-ace backend contract (`registerPerspectiveStore`) and exposes access info, reset and sharing to the UI. |
| [`local-perspective-store.ts`](./local-perspective-store.ts) | Reference store on `localStorage`. |

```mermaid
flowchart LR
  Prefs["datavis-ace Prefs"] -->|"load / save / delete (callbacks)"| Backend["PerspectiveStoreBackend"]
  Backend -->|"plan writes"| Merge["perspective-merge (pure rules)"]
  Backend -->|"list / save / remove (promises)"| Store["Host PerspectiveStore"]
  UI["PrefsToolbar / PerspectiveManagerDialog"] -->|"getAccess, resetToDefault, setVisibility"| Backend
  classDef ace fill:#e8f5e9,stroke:#2e7d32
  classDef nitro fill:#e3f2fd,stroke:#1565c0
  classDef host fill:#fff3e0,stroke:#e65100
  class Prefs ace
  class Backend,Merge,UI nitro
  class Store host
```

Key rules (see `perspective-merge.ts`):

- Shipped `defaults` are system perspectives visible to everyone; a store record with the same id replaces one (how admins customise defaults).
- A user who can't edit a shared perspective (`canWrite` false) gets a private copy-on-write override (`overridesId`), shown under the shared perspective's id; saving content identical to the shared version, or "Reset to default", removes it.
- The opening perspective is the user's last selection, else the most specific `isDefault` (private, team, everyone, system).
- `persistFilters: false` strips `filter` from the `view` and `mirage` module configs before every save.
