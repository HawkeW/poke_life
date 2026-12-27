# Domain docs

## Layout

This repository uses a single-context layout:

- `CONTEXT.md`: domain vocabulary and context at the repository root.
- `docs/adr/`: architecture decision records.

## Before exploring

Read `CONTEXT.md` and ADRs relevant to the work.

If these files do not exist, proceed silently. Do not suggest creating
them upfront. Domain-modeling workflows create them when domain terms
or decisions are resolved.

## Vocabulary

Use the terms defined in `CONTEXT.md` in issues, proposals, and code.
Avoid synonyms that the glossary explicitly rejects.

If a needed concept is missing, reconsider whether it belongs to the
domain or record the gap for domain modeling.

## ADR conflicts

Explicitly flag proposals that contradict an existing ADR, citing the
ADR and explaining why the decision may need to be revisited.
