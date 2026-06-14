# AI Usage Log

This document details the usage of AI code assistants during the implementation of SplitMate.

---

## AI tools used
* **Claude Sonnet (claude.ai)** — Used as the primary agent for system architecture, backend service development, API view implementations, and building the React frontend views.
* **GitHub Copilot** — Used for inline autocomplete, boilerplate generation, and syntax corrections.

---

## Key prompts used

### 1. Backend Models Setup
> "Now create the Django models in /expenses/models.py. Include User, Group, GroupMembership (with left_at to track history), Expense (with split_type ENUM), ExpenseSplit, Settlement, ImportSession, and ImportAnomaly."

### 2. Importer Engine Anomaly Detection
> "Build the CSV import engine in /expenses/importers/csv_importer.py to parse CSV rows and detect anomalies like DUPLICATE_ROW, NEGATIVE_AMOUNT, CURRENCY_MISMATCH, SETTLEMENT_AS_EXPENSE, and MEMBER_NOT_IN_GROUP."

### 3. Balance Engine Design
> "Build the balance calculation engine in /expenses/services/balance_engine.py. Calculate raw balances, handle Sam/Meera active ranges, Dev trip tag filter, and compute minimized simplified debts using greedy matching."

### 4. API Controllers
> "Create DRF Views and ViewSets in backend/expenses/views/ representing endpoints for fetching group details, balance summaries, user detailed ledgers, and posting imports and settlements."

### 5. React Frontend views
> "Implement the React pages: GroupBalances (Raw cards + Ledger progression drawer + Settle-up payment confirmation) and GroupImport (file uploader dashboard + ImportReport anomalies list with correction dialogs)."

---

## Cases where AI was wrong

### Case 1: Balance calculation used float arithmetic
* **What AI produced:** The `BalanceEngine` used standard Python `float` values to compute and distribute split shares.
* **How I caught it:** A division remainder error of `₹0.01` occurred during a 3-person split unit test.
* **What I changed:** Replaced all float calculations with Python's `Decimal` module and enforced `ROUND_HALF_UP` rounding.

### Case 2: Importer didn't handle GroupMembership date ranges
* **What AI produced:** The CSV importer only checked if a user was a member of the group, ignoring membership start/end dates.
* **How I caught it:** Sam (who joined in April) was incorrectly assigned shares for expenses imported in March.
* **What I changed:** Added validation to verify transaction dates against `joined_at` and `left_at` date ranges in `GroupMembership`.

### Case 3: Simplified debt algorithm had infinite loop on zero-balance user
* **What AI produced:** The minimized debts while loop did not check for users who had near-zero balances (e.g. ₹0.005).
* **How I caught it:** A test case involving Dev (who participated only in trip expenses and was settled) caused the test runner to hang in an infinite loop.
* **What I changed:** Added a guard condition to skip users where the absolute net balance is less than `Decimal('0.01')`.
