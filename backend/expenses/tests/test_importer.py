import datetime
import io
from decimal import Decimal
from django.test import TestCase
from django.contrib.auth import get_user_model
from django.utils import timezone
from expenses.models import Group, GroupMembership, Expense, ExpenseSplit, Settlement, ImportSession, ImportAnomaly
from expenses.importers.csv_importer import CSVImporter

User = get_user_model()


class CSVImporterTests(TestCase):

    def setUp(self):
        # Create users
        self.user1 = User.objects.create_user(username='aisha', email='aisha@test.com', password='password123', name='Aisha')
        self.user2 = User.objects.create_user(username='rohan', email='rohan@test.com', password='password123', name='Rohan')
        self.user3 = User.objects.create_user(username='meera', email='meera@test.com', password='password123', name='Meera')

        # Create group and active memberships
        self.group = Group.objects.create(name='Flat 4', created_by=self.user1)
        
        # Membership ranges:
        # Aisha and Rohan are permanent
        GroupMembership.objects.create(group=self.group, user=self.user1, joined_at=timezone.make_aware(datetime.datetime(2026, 1, 1)))
        GroupMembership.objects.create(group=self.group, user=self.user2, joined_at=timezone.make_aware(datetime.datetime(2026, 1, 1)))
        
        # Meera leaves on March 31, 2026
        self.meera_membership = GroupMembership.objects.create(
            group=self.group,
            user=self.user3,
            joined_at=timezone.make_aware(datetime.datetime(2026, 1, 1)),
            left_at=timezone.make_aware(datetime.datetime(2026, 3, 31, 23, 59, 59))
        )

        # Create import session
        self.session = ImportSession.objects.create(
            filename='test_export.csv',
            imported_by=self.user1,
            status='pending'
        )

    def test_duplicate_detection(self):
        csv_data = (
            "date,title,amount,paid_by,split_type,splits\n"
            "2026-02-15,Dinner,150.00,aisha,equal,\"aisha,rohan\"\n"
            "2026-02-15,Dinner,150.00,aisha,equal,\"aisha,rohan\"\n"  # Duplicate row
        )
        csv_file = io.StringIO(csv_data)
        importer = CSVImporter(csv_file, self.session, exchange_rate_usd=83.5)
        report = importer.run()

        self.assertEqual(report["summary"]["imported"], 1)
        self.assertEqual(report["summary"]["skipped"], 1)
        
        # Check that one duplicate anomaly is logged
        duplicate_anomalies = [a for a in report["anomalies"] if a["type"] == "DUPLICATE_ROW"]
        self.assertEqual(len(duplicate_anomalies), 1)
        self.assertFalse(duplicate_anomalies[0]["requires_user_approval"])

    def test_settlement_rerouting(self):
        csv_data = (
            "date,title,amount,paid_by,split_type,splits\n"
            "2026-02-15,Transfer to Rohan,50.00,aisha,equal,rohan\n"  # Settlement keyword "Transfer"
        )
        csv_file = io.StringIO(csv_data)
        importer = CSVImporter(csv_file, self.session, exchange_rate_usd=83.5)
        report = importer.run()

        self.assertEqual(report["summary"]["imported"], 0)
        self.assertEqual(report["summary"]["rerouted_to_settlements"], 1)
        
        # Verify Settlement created
        self.assertEqual(Settlement.objects.count(), 1)
        settlement = Settlement.objects.first()
        self.assertEqual(settlement.paid_by, self.user1)
        self.assertEqual(settlement.paid_to, self.user2)
        self.assertEqual(settlement.amount, Decimal('50.00'))

    def test_member_after_departure(self):
        # Expense date April 5, 2026 (post March 31, 2026)
        csv_data = (
            "date,title,amount,paid_by,split_type,splits\n"
            "2026-04-05,WiFi Bill,120.00,aisha,equal,\"aisha,rohan,meera\"\n"
        )
        csv_file = io.StringIO(csv_data)
        importer = CSVImporter(csv_file, self.session, exchange_rate_usd=83.5)
        report = importer.run()

        self.assertEqual(report["summary"]["imported"], 1)
        
        # Check Meera was excluded and split redistributed
        expense = Expense.objects.first()
        splits = ExpenseSplit.objects.filter(expense=expense)
        
        # Should only split between Aisha and Rohan (120 / 2 = 60 each)
        self.assertEqual(splits.count(), 2)
        self.assertFalse(splits.filter(user=self.user3).exists())
        self.assertEqual(splits.get(user=self.user1).amount, Decimal('60.00'))
        self.assertEqual(splits.get(user=self.user2).amount, Decimal('60.00'))
        
        # Check MEMBER_AFTER_DEPARTURE anomaly flagged
        departure_anomalies = [a for a in report["anomalies"] if a["type"] == "MEMBER_AFTER_DEPARTURE"]
        self.assertEqual(len(departure_anomalies), 1)

    def test_usd_conversion(self):
        csv_data = (
            "date,title,amount,paid_by,split_type,splits\n"
            "2026-02-15,Cloud Subscription,$10.00,aisha,equal,\"aisha,rohan\"\n"
        )
        csv_file = io.StringIO(csv_data)
        importer = CSVImporter(csv_file, self.session, exchange_rate_usd=85.0)
        report = importer.run()

        self.assertEqual(report["summary"]["imported"], 1)
        
        expense = Expense.objects.first()
        self.assertEqual(expense.currency, 'USD')
        self.assertEqual(expense.exchange_rate, 85.0)
        self.assertEqual(expense.total_amount, Decimal('10.00'))
        # 10 USD * 85.0 rate = 850.00 INR
        self.assertEqual(expense.amount_inr, Decimal('850.00'))
        
        # Currency mismatch anomaly flagged
        currency_anomalies = [a for a in report["anomalies"] if a["type"] == "CURRENCY_MISMATCH"]
        self.assertEqual(len(currency_anomalies), 1)
