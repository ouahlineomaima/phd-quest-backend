# Failed Atlas transfer: diagnostic findings

Historical scope: the first failed-attempt investigation did not retry migration or reuse its consumed approval. The original exception remains unrecovered. A **later, separately authorized new instrumented attempt succeeded**, followed by post-commit integrity verification and eight user-validated production acceptance checks; see [closure](RELEASE-STATUS.md). Production is now authoritative. The original failed journal, authorization, encrypted backups and keys remain preserved; keep the local source writer stopped. The investigation's temporary Render suspension is historical, not an instruction to suspend accepted production daily use.

## Confirmed failure of error reporting

The former final catch in `scripts/research-migration/atlas-cli.cjs` accepted only uppercase string error codes. Numeric MongoDB codes were replaced with `ATLAS_OPERATION_FAILED`; the exception name, message, command, collection, labels and operation stage were discarded. Session/client cleanup exceptions could also mask the primary failure.

The failed process did not retain its original exception. Its signed attempt journal exists; its prepared/final receipts do not. The original failure is bounded to after journal creation and before preparation of the receipt. An exact historical MongoDB code, message or failing collection **cannot be recovered from these artifacts**. Atlas Free does not permit downloading server logs. Do not substitute a later diagnostic error for the missing original error. [Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)

## Evidence

- **PASS:** the real destination's read-only transaction prefix, including pinned marker read and all snapshot reads; 80 observed commands, no writes. Catalog commands ran outside the transaction session.
- **PASS:** non-writing `explain` of an upsert against the first production collection (`auth_users`). This checks current permissions, not their historical state. Explain does not apply writes. [MongoDB explain](https://www.mongodb.com/docs/manual/reference/command/explain/)
- **PASS:** a separately user-approved synthetic Atlas namespace: snapshot read, insert, post-insert capture and abort.
- **PASS:** a second synthetic test with the source's schema/index definitions and 160 newly generated fake records, including BSON numeric wrappers. Exact BSON verification passed; transaction time was approximately 12 seconds; no failed commands. The transaction was aborted, and all test collections were removed.
- **PASS:** 11 offline diagnostic tests cover numeric codes, private-data omission, command/stage metadata, unknown commit results and preservation of primary errors during cleanup. No broad regression suite or live provider test was repeated.

The diagnostic setup separately encountered `8000 / AtlasError`: a 53-byte test database name exceeded the tier's 38-byte limit, and an ungranted short namespace was denied catalog access. The user subsequently granted the separate short diagnostic namespace. Its scoped privileges did not permit `dropDatabase`; cleanup used ownership-checked removal of empty synthetic collections instead. These setup errors are **not evidence of the original production failure**.

## Compatibility and restrictions

The inspected runtime uses Node 24.22.3, MongoDB Node driver 6.20.0 and BSON 6.10.4. Driver 6.20 meets MongoDB 8's documented driver-version requirement, and the synthetic transaction passed on the actual Atlas deployment. No driver upgrade or transaction-atomicity change is justified by this evidence. [Driver compatibility](https://www.mongodb.com/docs/drivers/compatibility/)

Atlas Free supports the deployment's tested transaction/read path, with tier throughput limits. MongoDB transactions normally have a runtime limit of one minute. `listCollections` and `listIndexes` cannot run _inside_ a transaction; observed catalog operations used separate sessions. Neither an unsupported catalog command, insufficient current write permissions, transaction lifetime exhaustion, nor a general driver incompatibility was reproduced as the original cause. [Transaction restrictions](https://www.mongodb.com/docs/manual/core/transactions/), [runtime limits](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/)

## Minimal correction and next gate

Implemented locally: preserve numeric MongoDB code/codeName, allowlisted labels, safe command metadata and precise transfer stages. Messages are normalized from an allowlist; raw errors, commands, stack traces, credentials, document values and private identifiers are never emitted. Cleanup preserves the primary exception and reports secondary cleanup failures separately. An error never proves whether a commit succeeded; receipt/fingerprint reconciliation remains mandatory.

No transfer-behavior correction is claimed: the historical database failure remains unresolved. Snapshot/majority guarantees, destination identity pins, collision checks, insertion allowlist, consumed-authorization refusal and no-retry policy remain unchanged.

Before another real attempt: review this uncertainty, obtain **new explicit approval**, refresh expired preview/backup/restore evidence, use a new run/authorization and retain all old evidence. Use the new diagnostics for any separately approved instrumented attempt; never replay the consumed one. Keep write privileges scoped to production and remove the temporary synthetic-namespace grant when no longer needed. No new attempt, rollback, merge, push or deployment is authorized by this investigation.
