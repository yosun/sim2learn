# First Vertical Mastery Loop

Worldmatica's first mastery loop is deliberately narrow:

1. A GRE-style projectile-motion diagnostic records the learner's answer.
2. Each option maps to one explicit concept or misconception.
3. Worldmatica generates a controlled-comparison world through the existing atomic world-loading pipeline.
4. The learner runs the experiment; Worldmatica records physical evidence from both projected bodies.
5. A novel aircraft-release question tests transfer.
6. The assessment reports `improved`, `retained`, or `needs-support` from the pre/post evidence.

## Native ownership boundaries

- The experiment remains a validated Semantic World Document. React does not author or infer its physical meaning.
- The mastery session is a separate validated learning document. It never becomes runtime physics or Three.js state.
- Rapier supplies transient measurements only. Those measurements are copied into a typed learner event after the interaction.
- The world is loaded atomically. A failed generated experiment leaves the prior valid world intact.

## LearnMagical reference use

The implementation borrows four portable design patterns, not project structure:

- a pure state-transition core;
- explicit learning objectives and evidence rules;
- an append-only, user-visible event trace;
- creation provenance attached to the generated artifact.

No LearnMagical UI, creation scaffold, reducer, or repository dependency is imported. Shared SDK extraction is intentionally deferred until the loop itself is validated with learners.
