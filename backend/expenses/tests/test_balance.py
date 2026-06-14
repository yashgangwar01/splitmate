import datetime
from decimal import Decimal
from django.test import TestCase
from django.contrib.auth import get_user_model
from django.utils import timezone
from expenses.models import Group, GroupMembership, Expense, ExpenseSplit, Settlement
from expenses.services.balance_engine import BalanceEngine

User = get_user_model()


class BalanceEngineTests(TestCase):

    def setUp(self):
        # Create users
        self.user_a = User.objects.create_user(username='aisha', email='aisha@test.com', password='password123', name='Aisha')
        self.user_b = User.objects.create_user(username='rohan', email='rohan@test.com', password='password123', name='Rohan')
        self.user_c = User.objects.create_user(username='priya', email='priya@test.com', password='password123', name='Priya')
        self.user_sam = User.objects.create_user(username='sam', email='sam@test.com', password='password123', name='Sam')

        # Create group
        self.group = Group.objects.create(name='Flat 4', created_by=self.user_a)

        # Permanent memberships (Aisha, Rohan, Priya)
        self.m_a = GroupMembership.objects.create(group=self.group, user=self.user_a)
        GroupMembership.objects.filter(id=self.m_a.id).update(joined_at=timezone.make_aware(datetime.datetime(2026, 1, 1)))

        self.m_b = GroupMembership.objects.create(group=self.group, user=self.user_b)
        GroupMembership.objects.filter(id=self.m_b.id).update(joined_at=timezone.make_aware(datetime.datetime(2026, 1, 1)))

        self.m_c = GroupMembership.objects.create(group=self.group, user=self.user_c)
        GroupMembership.objects.filter(id=self.m_c.id).update(joined_at=timezone.make_aware(datetime.datetime(2026, 1, 1)))

        # Sam joins mid-April (April 15, 2026)
        self.sam_membership = GroupMembership.objects.create(group=self.group, user=self.user_sam)
        GroupMembership.objects.filter(id=self.sam_membership.id).update(
            joined_at=timezone.make_aware(datetime.datetime(2026, 4, 15))
        )

    def test_penny_rounding(self):
        # Split 100.00 among Aisha, Rohan, and Priya (alphabetical check: Aisha, Priya, Rohan)
        users = [self.user_a, self.user_b, self.user_c]
        shares = BalanceEngine.calculate_equal_split(Decimal('100.00'), users)

        # Aisha is first alphabetically (name: 'Aisha', username: 'aisha')
        # Priya is second (name: 'Priya', username: 'priya')
        # Rohan is third (name: 'Rohan', username: 'rohan')
        # Aisha should get the extra penny: 33.34. The others get 33.33.
        self.assertEqual(shares[self.user_a.id], Decimal('33.34'))
        self.assertEqual(shares[self.user_c.id], Decimal('33.33'))
        self.assertEqual(shares[self.user_b.id], Decimal('33.33'))
        self.assertEqual(sum(shares.values()), Decimal('100.00'))

    def test_sam_exclusion(self):
        # Create an expense on March 15 (before Sam joins on April 15)
        expense = Expense.objects.create(
            group=self.group,
            title='Internet March',
            total_amount=Decimal('90.00'),
            currency='INR',
            date=datetime.date(2026, 3, 15),
            paid_by=self.user_a,
            created_by=self.user_a,
            split_type='equal'
        )
        # Splits are between Aisha, Rohan, Priya (Sam is excluded because he is inactive)
        ExpenseSplit.objects.create(expense=expense, user=self.user_a, amount=Decimal('30.00'))
        ExpenseSplit.objects.create(expense=expense, user=self.user_b, amount=Decimal('30.00'))
        ExpenseSplit.objects.create(expense=expense, user=self.user_c, amount=Decimal('30.00'))
        # Try to split for Sam (even if logged in DB, the engine should skip it on active membership window check)
        ExpenseSplit.objects.create(expense=expense, user=self.user_sam, amount=Decimal('30.00'))

        engine = BalanceEngine(self.group.id)
        raw_balances = engine.compute_raw_balances()

        # Sam was not active on March 15, so his balance change should be exactly 0
        self.assertEqual(raw_balances[self.user_sam.id], Decimal('0.00'))
        # Aisha gets +90 (paid) - 30 (split) = +60
        self.assertEqual(raw_balances[self.user_a.id], Decimal('60.00'))
        # Rohan gets -30
        self.assertEqual(raw_balances[self.user_b.id], Decimal('-30.00'))

    def test_simplified_debts_minimization(self):
        # Setup:
        # Aisha owes Rohan 100.00 (Dinner expense paid by Rohan, split with Aisha)
        expense1 = Expense.objects.create(
            group=self.group,
            title='Dinner',
            total_amount=Decimal('100.00'),
            currency='INR',
            date=datetime.date(2026, 2, 1),
            paid_by=self.user_b,
            created_by=self.user_a,
            split_type='exact'
        )
        ExpenseSplit.objects.create(expense=expense1, user=self.user_a, amount=Decimal('100.00'))
        ExpenseSplit.objects.create(expense=expense1, user=self.user_b, amount=Decimal('0.00'))

        # Rohan owes Priya 50.00 (Rent share)
        expense2 = Expense.objects.create(
            group=self.group,
            title='Rent',
            total_amount=Decimal('50.00'),
            currency='INR',
            date=datetime.date(2026, 2, 2),
            paid_by=self.user_c,
            created_by=self.user_a,
            split_type='exact'
        )
        ExpenseSplit.objects.create(expense=expense2, user=self.user_b, amount=Decimal('50.00'))
        ExpenseSplit.objects.create(expense=expense2, user=self.user_c, amount=Decimal('0.00'))

        # Net positions:
        # Aisha: -100
        # Rohan: +100 (from dinner) - 50 (from rent) = +50
        # Priya: +50
        # Minimization: Aisha should pay Rohan 50.00, Aisha should pay Priya 50.00.
        engine = BalanceEngine(self.group.id)
        debts = engine.compute_simplified_debts()

        self.assertEqual(len(debts), 2)
        
        # Verify debt details
        aisha_to_rohan = next(d for d in debts if d['to'] == self.user_b.id)
        self.assertEqual(aisha_to_rohan['from'], self.user_a.id)
        self.assertEqual(aisha_to_rohan['amount'], Decimal('50.00'))

        aisha_to_priya = next(d for d in debts if d['to'] == self.user_c.id)
        self.assertEqual(aisha_to_priya['from'], self.user_a.id)
        self.assertEqual(aisha_to_priya['amount'], Decimal('50.00'))
