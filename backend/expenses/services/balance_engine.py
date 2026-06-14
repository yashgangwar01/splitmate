import datetime
from decimal import Decimal, ROUND_HALF_UP
from django.db.models import Q
from django.contrib.auth import get_user_model
from expenses.models import Group, GroupMembership, Expense, ExpenseSplit, Settlement

User = get_user_model()


class BalanceEngine:
    def __init__(self, group_id: int, as_of_date: datetime.date = None, exchange_rate_usd: float = 83.5):
        try:
            self.group = Group.objects.get(id=group_id)
        except Group.DoesNotExist:
            raise ValueError(f"Group with ID {group_id} does not exist.")
        self.as_of_date = as_of_date
        self.exchange_rate_usd = Decimal(str(exchange_rate_usd))

    def _is_user_active_on_date(self, user, target_date):
        """
        Helper checking if the user was active in the group on the specified date.
        """
        # Ensure we compare date object to date object
        if isinstance(target_date, datetime.datetime):
            target_date = target_date.date()

        memberships = GroupMembership.objects.filter(
            group=self.group,
            user=user,
            joined_at__date__lte=target_date
        )
        active = memberships.filter(
            Q(left_at__isnull=True) | Q(left_at__date__gte=target_date)
        ).exists()
        return active

    def _should_include_user_in_expense(self, user, expense):
        """
        Evaluates exclusion rules:
        - Date check inside membership window (Sam, Meera, etc.).
        - Dev only participated in trip expenses containing 'trip' or 'dev' keyword.
        """
        if not self._is_user_active_on_date(user, expense.date):
            return False

        # Dev trip tag filter
        if user.username.lower() == 'dev':
            title = expense.title.lower()
            notes = (expense.notes or '').lower()
            is_trip = 'trip' in title or 'dev' in title or 'trip' in notes
            if not is_trip:
                return False

        return True

    def compute_raw_balances(self) -> dict:
        """
        Calculates user raw net balances: positive = owed, negative = owes.
        """
        from collections import defaultdict
        balances = defaultdict(Decimal)

        # Initialize balances for all group members
        members = User.objects.filter(memberships__group=self.group).distinct()
        for m in members:
            balances[m.id] = Decimal('0.00')

        # 1. Add credits/debits from non-deleted expenses
        expenses_qs = Expense.objects.filter(group=self.group, is_deleted=False)
        if self.as_of_date:
            expenses_qs = expenses_qs.filter(date__lte=self.as_of_date)

        for expense in expenses_qs:
            # Payer gets +total_amount_inr
            if self._should_include_user_in_expense(expense.paid_by, expense):
                balances[expense.paid_by.id] += expense.amount_inr

            # Split participants get -split_amount
            for split in expense.splits.all():
                if self._should_include_user_in_expense(split.user, expense):
                    balances[split.user.id] -= split.amount

        # 2. Add settlements
        settlements_qs = Settlement.objects.filter(group=self.group)
        if self.as_of_date:
            settlements_qs = settlements_qs.filter(date__lte=self.as_of_date)

        for settlement in settlements_qs:
            amount_inr = settlement.amount
            if settlement.currency == 'USD':
                amount_inr = settlement.amount * self.exchange_rate_usd

            # paid_by gets +amount (gave money to settle, moves balance up)
            # paid_to gets -amount (took money, moves balance down)
            if self._is_user_active_on_date(settlement.paid_by, settlement.date):
                balances[settlement.paid_by.id] += amount_inr
            if self._is_user_active_on_date(settlement.paid_to, settlement.date):
                balances[settlement.paid_to.id] -= amount_inr

        return dict(balances)

    def compute_simplified_debts(self) -> list:
        """
        Minimizes transactions using greedy matching.
        Returns list of debts: [{"from": user_id, "to": user_id, "amount": Decimal}]
        """
        balances = self.compute_raw_balances()

        # Separate debtors and creditors
        debtors = []
        creditors = []
        for user_id, bal in balances.items():
            bal = bal.quantize(Decimal('0.01'))
            if bal < Decimal('-0.01'):
                debtors.append({'user_id': user_id, 'balance': bal})
            elif bal > Decimal('0.01'):
                creditors.append({'user_id': user_id, 'balance': bal})

        # Sort: debtors ascending (most negative first)
        debtors.sort(key=lambda x: x['balance'])
        # Sort: creditors descending (most positive first)
        creditors.sort(key=lambda x: x['balance'], reverse=True)

        simplified_debts = []
        d_idx = 0
        c_idx = 0

        while d_idx < len(debtors) and c_idx < len(creditors):
            debtor = debtors[d_idx]
            creditor = creditors[c_idx]

            debt_amount = min(-debtor['balance'], creditor['balance'])

            simplified_debts.append({
                "from": debtor['user_id'],
                "to": creditor['user_id'],
                "amount": debt_amount.quantize(Decimal('0.01'))
            })

            debtor['balance'] += debt_amount
            creditor['balance'] -= debt_amount

            if debtor['balance'].quantize(Decimal('0.01')) == Decimal('0.00'):
                d_idx += 1
            if creditor['balance'].quantize(Decimal('0.01')) == Decimal('0.00'):
                c_idx += 1

        return simplified_debts

    def get_expense_breakdown_for_user(self, user_id: int) -> list:
        """
        Traceable ledger history for a single user.
        """
        user = User.objects.get(id=user_id)
        
        # Get expenses
        expenses_qs = Expense.objects.filter(group=self.group, is_deleted=False)
        if self.as_of_date:
            expenses_qs = expenses_qs.filter(date__lte=self.as_of_date)
        expenses = list(expenses_qs)

        # Get settlements
        settlements_qs = Settlement.objects.filter(group=self.group)
        if self.as_of_date:
            settlements_qs = settlements_qs.filter(date__lte=self.as_of_date)
        settlements = list(settlements_qs)

        # Merge & sort chronologically
        transactions = []
        for exp in expenses:
            transactions.append({'type': 'expense', 'date': exp.date, 'id': exp.id, 'obj': exp})
        for setl in settlements:
            transactions.append({'type': 'settlement', 'date': setl.date, 'id': setl.id, 'obj': setl})

        transactions.sort(key=lambda x: (x['date'], x['id']))

        breakdown = []
        cumulative_balance = Decimal('0.00')

        for tx in transactions:
            if tx['type'] == 'expense':
                expense = tx['obj']
                if not self._should_include_user_in_expense(user, expense):
                    continue

                paid_amount = expense.amount_inr if expense.paid_by_id == user_id else Decimal('0.00')
                split = expense.splits.filter(user_id=user_id).first()
                split_amount = split.amount if split else Decimal('0.00')

                if paid_amount == Decimal('0.00') and split_amount == Decimal('0.00'):
                    continue

                your_share = paid_amount - split_amount
                cumulative_balance += your_share

                breakdown.append({
                    "expense_id": expense.id,
                    "title": expense.title,
                    "date": expense.date.isoformat(),
                    "your_share": float(your_share),
                    "cumulative_balance": float(cumulative_balance)
                })

            elif tx['type'] == 'settlement':
                settlement = tx['obj']
                if not self._is_user_active_on_date(user, settlement.date):
                    continue

                if settlement.paid_by_id != user_id and settlement.paid_to_id != user_id:
                    continue

                amount_inr = settlement.amount
                if settlement.currency == 'USD':
                    amount_inr = settlement.amount * self.exchange_rate_usd

                your_share = amount_inr if settlement.paid_by_id == user_id else -amount_inr
                cumulative_balance += your_share

                breakdown.append({
                    "expense_id": None,
                    "settlement_id": settlement.id,
                    "title": f"Settlement: {settlement.paid_by.username} -> {settlement.paid_to.username}",
                    "date": settlement.date.isoformat(),
                    "your_share": float(your_share),
                    "cumulative_balance": float(cumulative_balance)
                })

        return breakdown

    def get_summary(self) -> dict:
        """
        Consolidated summary dictionary.
        """
        raw_balances = self.compute_raw_balances()
        simplified_debts = self.compute_simplified_debts()

        serialized_balances = {}
        for uid, bal in raw_balances.items():
            user = User.objects.get(id=uid)
            serialized_balances[user.username] = float(bal)

        serialized_debts = []
        for debt in simplified_debts:
            from_user = User.objects.get(id=debt['from'])
            to_user = User.objects.get(id=debt['to'])
            serialized_debts.append({
                "from": from_user.username,
                "to": to_user.username,
                "amount": float(debt['amount'])
            })

        memberships = GroupMembership.objects.filter(group=self.group)
        breakdowns = {}
        for m in memberships:
            breakdowns[m.user.username] = self.get_expense_breakdown_for_user(m.user.id)

        return {
            "group_id": self.group.id,
            "group_name": self.group.name,
            "raw_balances": serialized_balances,
            "simplified_debts": serialized_debts,
            "breakdowns": breakdowns
        }

    @staticmethod
    def calculate_equal_split(total_amount: Decimal, users: list) -> dict:
        """
        Calculates equal splits, distributing penny remainder to the first participant alphabetically.
        """
        if not users:
            return {}

        num_users = len(users)
        sorted_users = sorted(users, key=lambda u: u.name or u.username)

        # Base share
        base_share = (total_amount / Decimal(num_users)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

        # Allocate base shares
        shares = {u.id: base_share for u in sorted_users}
        sum_shares = sum(shares.values())
        remainder = total_amount - sum_shares

        # Distribute penny remainder to the first user
        if remainder != Decimal('0.00'):
            first_user = sorted_users[0]
            shares[first_user.id] += remainder

        return shares
