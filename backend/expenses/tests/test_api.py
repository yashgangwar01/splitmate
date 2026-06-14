from decimal import Decimal
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase
from django.contrib.auth import get_user_model
from expenses.models import Group, GroupMembership, Expense, ExpenseSplit, Settlement

User = get_user_model()


class SplitMateAPITests(APITestCase):

    def setUp(self):
        # Create users
        self.user1 = User.objects.create_user(username='aisha', email='aisha@test.com', password='password123', name='Aisha')
        self.user2 = User.objects.create_user(username='rohan', email='rohan@test.com', password='password123', name='Rohan')
        self.user3 = User.objects.create_user(username='priya', email='priya@test.com', password='password123', name='Priya')
        
        # Create group and add memberships
        self.group = Group.objects.create(name='Flat 4', created_by=self.user1)
        GroupMembership.objects.create(group=self.group, user=self.user1)
        GroupMembership.objects.create(group=self.group, user=self.user2)

    def test_registration(self):
        url = reverse('register')
        data = {
            'username': 'new_user',
            'email': 'new@test.com',
            'password': 'password123',
            'name': 'New User'
        }
        response = self.client.post(url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['username'], 'new_user')

    def test_login_jwt(self):
        url = reverse('token_obtain_pair')
        data = {
            'username': 'aisha',
            'password': 'password123'
        }
        response = self.client.post(url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn('access', response.data)

    def test_add_group_member(self):
        self.client.force_authenticate(user=self.user1)
        url = reverse('group-add-member', kwargs={'pk': self.group.id})
        data = {'user_id': self.user3.id}
        response = self.client.post(url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(GroupMembership.objects.filter(group=self.group, user=self.user3, left_at__isnull=True).exists())

    def test_remove_group_member(self):
        self.client.force_authenticate(user=self.user1)
        url = reverse('group-remove-member', kwargs={'pk': self.group.id, 'user_id': self.user2.id})
        response = self.client.delete(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        membership = GroupMembership.objects.get(group=self.group, user=self.user2)
        self.assertIsNotNone(membership.left_at)

    def test_create_expense_equal_split(self):
        self.client.force_authenticate(user=self.user1)
        url = reverse('expense-list')
        data = {
            'group': self.group.id,
            'title': 'Dinner Party',
            'total_amount': '150.00',
            'currency': 'INR',
            'date': '2026-06-14',
            'paid_by': self.user1.id,
            'split_type': 'equal',
            'splits': [
                {'user': self.user1.id, 'amount': '75.00'},
                {'user': self.user2.id, 'amount': '75.00'}
            ]
        }
        response = self.client.post(url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Expense.objects.count(), 1)
        self.assertEqual(ExpenseSplit.objects.count(), 2)

    def test_create_expense_invalid_split_sum(self):
        self.client.force_authenticate(user=self.user1)
        url = reverse('expense-list')
        data = {
            'group': self.group.id,
            'title': 'Dinner Party',
            'total_amount': '150.00',
            'currency': 'INR',
            'date': '2026-06-14',
            'paid_by': self.user1.id,
            'split_type': 'equal',
            'splits': [
                {'user': self.user1.id, 'amount': '50.00'},
                {'user': self.user2.id, 'amount': '50.00'}
            ]
        }
        response = self.client.post(url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_create_expense_percentage_split_success(self):
        self.client.force_authenticate(user=self.user1)
        url = reverse('expense-list')
        data = {
            'group': self.group.id,
            'title': 'Electricity Bill',
            'total_amount': '200.00',
            'currency': 'INR',
            'date': '2026-06-14',
            'paid_by': self.user1.id,
            'split_type': 'percentage',
            'splits': [
                {'user': self.user1.id, 'amount': '120.00', 'percentage': '60.00'},
                {'user': self.user2.id, 'amount': '80.00', 'percentage': '40.00'}
            ]
        }
        response = self.client.post(url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_create_expense_percentage_split_invalid_percentage_sum(self):
        self.client.force_authenticate(user=self.user1)
        url = reverse('expense-list')
        data = {
            'group': self.group.id,
            'title': 'Electricity Bill',
            'total_amount': '200.00',
            'currency': 'INR',
            'date': '2026-06-14',
            'paid_by': self.user1.id,
            'split_type': 'percentage',
            'splits': [
                {'user': self.user1.id, 'amount': '100.00', 'percentage': '50.00'},
                {'user': self.user2.id, 'amount': '100.00', 'percentage': '40.00'}
            ]
        }
        response = self.client.post(url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_create_expense_usd_amount_inr_calculation(self):
        self.client.force_authenticate(user=self.user1)
        url = reverse('expense-list')
        data = {
            'group': self.group.id,
            'title': 'Subscription',
            'total_amount': '10.00',
            'currency': 'USD',
            'exchange_rate': 83.5,
            'date': '2026-06-14',
            'paid_by': self.user1.id,
            'split_type': 'equal',
            'splits': [
                {'user': self.user1.id, 'amount': '5.00'},
                {'user': self.user2.id, 'amount': '5.00'}
            ]
        }
        response = self.client.post(url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        expense = Expense.objects.get(id=response.data['id'])
        self.assertEqual(expense.amount_inr, Decimal('835.00'))

    def test_soft_delete_expense(self):
        self.client.force_authenticate(user=self.user1)
        expense = Expense.objects.create(
            group=self.group,
            title='Movie Tickets',
            total_amount=Decimal('30.00'),
            currency='INR',
            date='2026-06-14',
            paid_by=self.user1,
            created_by=self.user1
        )
        ExpenseSplit.objects.create(expense=expense, user=self.user1, amount=Decimal('15.00'))
        ExpenseSplit.objects.create(expense=expense, user=self.user2, amount=Decimal('15.00'))

        self.assertEqual(Expense.objects.count(), 1)
        
        url = reverse('expense-detail', kwargs={'pk': expense.id})
        response = self.client.delete(url)
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)

        self.assertEqual(Expense.objects.count(), 0)
        self.assertEqual(Expense.all_objects.count(), 1)
        self.assertTrue(Expense.all_objects.first().is_deleted)
