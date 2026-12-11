# Release CI corrections

PR4 failed in the Nest declaration-emitting build with TS4053: public planning preview/confirmation methods inferred the unexported resource ImportIssue type. Export that existing interface; no runtime code, validation or API behavior changes. B4's authenticated build disables declaration emission, explaining why that accepted build did not expose this failure.

Recheck only the failed Nest build; preserve the existing CI stages and reuse successful B4/B5 evidence. No authenticated/frontend rebuild, database operation or regression campaign is needed. Help & Guide impact: type visibility changes no user workflow or JSON contract, so no in-app update is necessary. PR merges, deployment and production changes remain prohibited.
