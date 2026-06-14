# Project Scope & Database Schema

## Section 1: Database Schema

### Entity-Relationship Diagram

```text
  +------------------+           +----------------------+
  |       User       |           |   GroupMembership    |
  |------------------|           |----------------------|
  | id (PK)          |<---+      | id (PK)              |
  | username (Unique)|    |      | group_id (FK Group)  |
  | email            |    +-----| user_id (FK User)    |
  | name             |    |      | joined_at            |
  | created_at       |    |      | left_at (Nullable)   |
  +------------------+    |      +----------------------+
       ^          ^       |
       |          |       |
       | paid_by  | user  |
       |          |       |
  +----+------+   +-------+------+
  |  Expense  |           | ExpenseSplit |
  |-----------|           |--------------|
  | id (PK)   |           | id (PK)      |
  | group_id  |<----------| expense_id   |
  | title     |           | user_id      |
  | total_amt |           | amount       |
  | currency  |           | percentage   |
  | amount_inr|           | shares       |
  | exch_rate |           +--------------+
  | date      |
  | split_type|
  +-----------+
       ^
       |
  +----+------+
  | Settlement|
  |-----------|
  | id (PK)   |
  | group_id  |
  | paid_by   |
  | paid_to   |
  | amount    |
  | currency  |
  +-----------+
```

### Table Definitions

#### 1. User Table (`users_user`)
Extends `AbstractUser`. Stores credentials and user metadata.
* `id` (BigInt, PK)
* `username` (VarChar(150), Unique)
* `name` (VarChar(255))
* `email` (EmailField)
* `created_at` (DateTimeField)

#### 2. Group Table (`expenses_group`)
Represents an expense group.
* `id` (BigInt, PK)
* `name` (VarChar(255))
* `created_at` (DateTimeField)
* `created_by_id` (BigInt, FK to User, PROTECT)

#### 3. GroupMembership Table (`expenses_groupmembership`)
Logs membership history for audit trails.
* `id` (BigInt, PK)
* `group_id` (BigInt, FK to Group, CASCADE)
* `user_id` (BigInt, FK to User, CASCADE)
* `joined_at` (DateTimeField)
* `left_at` (DateTimeField, Nullable)
* **Constraints**: Unique constraint on `(group_id, user_id, left_at)` ensuring a user is only active in a group once at any given time.

#### 4. Expense Table (`expenses_expense`)
Main expense ledger entries.
* `id` (BigInt, PK)
* `group_id` (BigInt, FK to Group, CASCADE)
* `title` (VarChar(255))
* `total_amount` (Decimal(12,2))
* `currency` (VarChar(3)) - `'INR'` or `'USD'`
* `amount_inr` (Decimal(12,2), read-only computed on save)
* `exchange_rate` (Float, Nullable)
* `date` (DateField)
* `paid_by_id` (BigInt, FK to User, PROTECT)
* `created_by_id` (BigInt, FK to User, PROTECT)
* `created_at` (DateTimeField)
* `is_deleted` (Boolean, default False)
* `notes` (TextField)
* `split_type` (VarChar(15)) - `'equal'`, `'exact'`, `'percentage'`, `'shares'`

#### 5. ExpenseSplit Table (`expenses_expensesplit`)
Detailed allocations per participant for an expense.
* `id` (BigInt, PK)
* `expense_id` (BigInt, FK to Expense, CASCADE)
* `user_id` (BigInt, FK to User, PROTECT)
* `amount` (Decimal(12,2))
* `percentage` (Decimal(5,2), Nullable)
* `shares` (Integer, Nullable)

#### 6. Settlement Table (`expenses_settlement`)
Logs direct peer-to-peer settlement payments.
* `id` (BigInt, PK)
* `group_id` (BigInt, FK to Group, CASCADE)
* `paid_by_id` (BigInt, FK to User, PROTECT)
* `paid_to_id` (BigInt, FK to User, PROTECT)
* `amount` (Decimal(12,2))
* `currency` (VarChar(3))
* `date` (DateField)
* `notes` (TextField)

#### 7. ImportSession Table (`expenses_importsession`)
Maintains CSV upload logs and anomaly records.
* `id` (BigInt, PK)
* `filename` (VarChar(255))
* `imported_at` (DateTimeField)
* `imported_by_id` (BigInt, FK to User, PROTECT)
* `status` (VarChar(10)) - `'pending'`, `'done'`, `'failed'`
* `report` (JSONField, Nullable)

#### 8. ImportAnomaly Table (`expenses_importanomaly`)
Flagged warnings or quarantines raised during imports.
* `id` (BigInt, PK)
* `session_id` (BigInt, FK to ImportSession, CASCADE)
* `row_number` (Integer)
* `anomaly_type` (VarChar(100))
* `raw_data` (JSONField)
* `action_taken` (VarChar(255))
* `resolved` (Boolean, default False)
* `resolved_by_id` (BigInt, FK to User, Nullable, PROTECT)
* `resolved_at` (DateTimeField, Nullable)

---

### Database Schema Design Decisions

#### Why GroupMembership is a separate table instead of a standard ManyToMany field?
* **A standard ManyToMany relationship** in Django only tracks association (`group_id`, `user_id`). It is stateless.
* **GroupMembership** requires stateful historic audit trails: we must track *when* members join (`joined_at`) and *when* members leave (`left_at`).
* Having join and leave timestamps allows the **Balance Calculation Engine** to evaluate membership ranges, ensuring Meera is not billed for items after March 31, 2026, and Sam is not billed for items prior to April 15, 2026.

#### Why `amount_inr` is stored denormalized in the Expense table?
* **Query Performance**: The balance engine iterates through hundreds of expenses. If currency exchange math (involving floats/decimals and fetching rates) had to be computed at query time, query execution times would degrade.
* **Immutability of Conversion Rates**: The exchange rate at the time of the transaction (e.g., $10 converted at ₹83.50 on date of import) must be locked. Normalizing or fetching live rates dynamically later would distort historic accounting records if exchange rates fluctuate.

---

## Section 2: Anomaly Log Matrix

The CSV Import Engine flags the following 12+ anomaly categories:

| # | Anomaly Type | CSV Rows Affected (Example) | Detection Method | Policy Applied | Rationale |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | `INVALID_DATE_FORMAT` | `date: "15-Feb-2026"` | Regex fails to match YYYY-MM-DD, DD/MM/YYYY, or MM-DD-YYYY | **QUARANTINED**. Row skipped, logged as anomaly. | Prevents writing unparseable date values to database. |
| **2** | `FUTURE_DATE` | `date: "2030-01-01"` | Compares parsed date against `datetime.date.today()` | **QUARANTINED**. Row skipped, logged as anomaly. | Prevents logging future expenses. |
| **3** | `MISSING_PAYER` | `paid_by: ""` | Empty check on payer column | **QUARANTINED**. Row skipped, logged as anomaly. | An expense cannot exist without a valid payer. |
| **4** | `INACTIVE_MEMBER` | `paid_by: "stranger"` | Look up user; check active membership range on transaction date | **QUARANTINED** (for payer error) or **FLAGGED** (for split participants). | Protects group from split allocations containing non-members. |
| **5** | `INVALID_AMOUNT` | `amount: "twenty"` | Decimal conversion triggers `InvalidOperation` | **QUARANTINED**. Row skipped, logged as anomaly. | Prevents unparseable quantities from breaking split math. |
| **6** | `ZERO_AMOUNT` | `amount: "0.00"` | Check if absolute amount is equal to 0 | **SKIPPED SILENTLY**. Ignored during loop. | No financial impact; doesn't warrant logging an anomaly. |
| **7** | `CURRENCY_MISMATCH` | `amount: "$45.00"` | Checks for `$` prefix or USD tag when group is base INR | **IMPORTED**. Converts amount using exchange rate, flags row. | Automates currency conversion for convenience while preserving details. |
| **8** | `NEGATIVE_AMOUNT` | `amount: "-500.00"` | Numeric value check `< 0` | **IMPORTED** as refund if title contains keywords, else **QUARANTINED**. | Refunds reduce balances; simple errors are quarantined. |
| **9** | `DUPLICATE_ROW` | Two rows: `₹150 Dinner` | Compares date, payer, title, and amount (within ₹1 tolerance) | **SKIPPED**. Row ignored, logged as anomaly. | Prevents accidental double-importing of identical bank rows. |
| **10** | `SETTLEMENT_AS_EXPENSE`| `title: "Transfer to Rohan"` | Checks for keywords: "settlement", "transfer", "paid back" | **REROUTED**. Creates Settlement record, skips Expense. | Properly records debt settlement instead of raising group costs. |
| **11** | `MEMBER_AFTER_DEPARTURE`| `date: "2026-04-10" splits: "meera"`| Checks participant dates against left_at date | **IMPORTED**. Excludes Meera, redistributes splits. | Respects departure boundaries; splits are allocated only to active users. |
| **12** | `UNRECOGNIZED_SPLIT_TYPE`| `split_type: "custom"`| Checks value against valid splits list | **IMPORTED**. Defaults split type to `equal`. | Ensures calculation code doesn't crash on invalid split ENUMs. |
| **13** | `SPLIT_SUM_MISMATCH` | `amount: 100, splits: "a:40,b:50"` | Sum of splits differs from total amount | **IMPORTED**. Adjusts share of final user to match total. | Ensures mathematical consistency in exact splits. |
