# Architectural Decision Records (ADRs)

This document details the critical design decisions made during the development of SplitMate.

---

## Decision: Django over Node/Express
**Context:** Choosing a backend framework to handle rapid schema migrations, robust relational constraints, and core math logic.
**Options considered:**
1. **Node.js / Express** — Pros: Unified language (JS) with frontend, fast HTTP I/O. Cons: Lack of structured ORM features out of the box (requires Prisma/Sequelize setup), migration handling is manual, no built-in admin dashboard.
2. **Django / Python** — Pros: Robust ORM with migrations, automatic admin dashboard interface, built-in decimal and math libraries (avoiding floating point issues), Django REST Framework handles validation schemas easily. Cons: Higher memory footprint, slower raw thread performance.
**Choice:** Django
**Reason:** The application requires strict transaction integrity, numerical split accuracy, and multi-table relationships. Django's ORM, Django REST Framework, and automatic admin portal provided a robust backend.
**Trade-offs accepted:** Accept Python's slower execution speed compared to Node's asynchronous event loop; however, for an expense tracking platform, relational database query performance is the primary constraint.

---

## Decision: Store `amount_inr` denormalized vs computing at query time
**Context:** Determining how to represent and aggregate foreign currency expenses (USD) converted to INR.
**Options considered:**
1. **Query-Time Calculation** — Pros: Stored data is fully normalized. Cons: Expensive query joins; changes in historical exchange rates would alter past balances.
2. **Denormalized Storage** — Pros: Stores the computed exchange rate and resulting INR amount directly in the `Expense` table on save. Queries are simple sums. Cons: Data redundancy.
**Choice:** Denormalized Storage
**Reason:** Storing `amount_inr` on save locks in the conversion math at the time of the transaction. This guarantees that past ledger balances remain frozen even if currency conversion rates change. It also speeds up raw balance queries.
**Trade-offs accepted:** Accepted minor database column redundancy (storing both USD amount, exchange rate, and computed INR amount).

---

## Decision: Handling Meera's expenses after her departure date
**Context:** Policy selection when a CSV contains Meera's splits for transactions after her departure date (March 31, 2026).
**Options considered:**
1. **Quarantine Row** — Pros: Alerts the user of discrepancies. Cons: Disrupts imports for minor issues.
2. **Auto-Exclude & Redistribute** — Pros: Clean, automated resolution. Excludes Meera and divides her split among remaining active participants. Cons: May mask data entry errors.
**Choice:** Auto-Exclude & Redistribute
**Reason:** Since Meera's departure date is fixed (March 31, 2026), any subsequent charges under her name are invalid. Auto-excluding her and dividing the remainder among other active members allows the import to finish while correcting the split. It is logged as a non-blocking warning.
**Trade-offs accepted:** The importer silently redistributes Meera's share. If Meera was billed in error, it will not block the import, but the transaction will still be saved.

---

## Decision: Duplicate detection tolerance (₹1 vs exact match)
**Context:** Defining matching criteria to detect duplicate rows in CSV imports.
**Options considered:**
1. **Exact Float Match** — Pros: Easiest to code. Cons: Fails if floating-point conversions or rounding offsets differ by a fraction of a rupee.
2. **₹1 Tolerance Range** — Pros: Detects duplicates even with rounding discrepancies. Cons: Might flag two separate but identical purchases (e.g. two separate ₹150 bus tickets bought on the same day).
**Choice:** ₹1 Tolerance Range
**Reason:** CSV exports from splitwise or banks often have slight rounding deviations or exchange differences. Implementing a `₹1.00` absolute difference boundary ensures duplicates are caught despite small rounding issues.
**Trade-offs accepted:** Identical transactions on the same day (e.g., buying two identical coffees for ₹150 each) must be verified or uploaded manually.

---

## Decision: Penny rounding strategy
**Context:** Allocating penny remainders in equal splits (e.g., dividing ₹100.00 among 3 users leads to a ₹0.01 remainder).
**Options considered:**
1. **Truncation** — Pros: Easy. Cons: Leaves a floating penny unassigned, causing group totals to mismatch.
2. **Fractional Pennies** — Pros: Mathematically exact. Cons: Hard to settle in real life.
3. **Alphabetical Distribution** — Pros: Allocates the extra penny to the first participant sorted alphabetically by name/username. Cons: Slightly favors users down the alphabet.
**Choice:** Alphabetical Distribution
**Reason:** This strategy distributes the exact remainder of division (using `ROUND_HALF_UP`) to a single user (the first alphabetically). It ensures the sum of all splits matches the total amount exactly down to the last penny, keeping accounting ledgers balanced.
**Trade-offs accepted:** The first user alphabetically (e.g., Aisha) occasionally absorbs or pays an extra penny.

---

## Decision: Settlements as a separate table vs negative expenses
**Context:** Deciding how to represent settlements (repayments) in the database.
**Options considered:**
1. **Negative Expenses** — Pros: Single table for all transactions. Cons: Distorts expense reports (e.g., showing negative costs).
2. **Separate Settlement Entity** — Pros: Clean separation. Settlements contain specific fields (from/to) and are not treated as group operational expenses. Cons: Double-table lookups for balance calculation.
**Choice:** Separate Settlement Entity
**Reason:** Settlements represent a change of hands between two users, not group consumption. Treating settlements separately keeps expense analysis accurate and simplifies debt reconciliation.
**Trade-offs accepted:** The balance calculation engine must query two tables (Expenses and Settlements) and merge them chronologically.

---

## Decision: Quarantine vs auto-reject for anomalies needing user approval
**Context:** Handling major validation errors (e.g., missing payer, invalid dates) in CSV imports.
**Options considered:**
1. **Auto-Reject** — Pros: Keeps database clean. Cons: The user must fix the CSV file manually and re-upload the entire file.
2. **Quarantine System** — Pros: Flags bad rows inside a "pending review" queue. The user can correct and approve them directly from the web interface. Cons: Requires complex UI and state tracking.
**Choice:** Quarantine System
**Reason:** A quarantine system prevents data loss. Instead of rejecting the upload, SplitMate saves the invalid rows in a temporary state. The user can review, edit, and approve them in the web UI, which saves time.
**Trade-offs accepted:** Requires managing intermediate import states.

---

## Decision: Currency conversion: live rate at import vs fixed rate per session
**Context:** Handling USD to INR exchange rates.
**Options considered:**
1. **Live API Fetch** — Pros: Always uses current market rates. Cons: Network requests can fail; rates change daily, which can lead to inconsistent calculations.
2. **Fixed Session Exchange Rate** — Pros: The user configures a fixed rate during the import process. Cons: The user must look up the current rate.
**Choice:** Fixed Session Exchange Rate
**Reason:** Allowing the user to input the exchange rate for the session ensures consistency. The user has control over the rate, and it remains static, which keeps balances stable.
**Trade-offs accepted:** The user must manually input the exchange rate during the upload.
