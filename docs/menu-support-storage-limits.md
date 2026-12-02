# Durable capacity for menus and support

Migrations 0023 and 0024 add bounded write policies. They do not delete existing data or rewrite accepted generations. Menu limits apply to new weeks; updates of an existing week remain possible below the snapshot size limit, and an unchanged historical oversized snapshot is not overwritten simply to enforce a new limit. A permanently full store is an explicit capacity error, not a reason to silently drop history.

Support applies early quota checks before object uploads and final limits in the transactional database write. Ticket details expose scoped attachment download URLs rather than returning inline data with every thread read. Data export retains separate behavior. If the attachment bucket is not available, only a small inline fallback is accepted.

Before production activation, apply both migrations to staging and verify normal personal and family menu saves, ticket creation and replies, legacy and R2 attachment downloads, and capacity responses with synthetic accounts. Confirm deduplication and cleanup on refused writes. Rollback of the application does not require deletion of any rows; do not remove the database guards by default. A GitHub merge or successful Pages build is not evidence that remote D1 migrations were applied.
