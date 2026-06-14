from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model
from expenses.models import Group, GroupMembership

User = get_user_model()


class Command(BaseCommand):
    help = 'Seeds the database with test users and an initial expense group'

    def handle(self, *args, **options):
        self.stdout.write("Seeding database records...")

        # 1. Create 6 Users
        users_data = [
            {'username': 'aisha', 'email': 'aisha@splitmate.com', 'name': 'Aisha'},
            {'username': 'rohan', 'email': 'rohan@splitmate.com', 'name': 'Rohan'},
            {'username': 'priya', 'email': 'priya@splitmate.com', 'name': 'Priya'},
            {'username': 'meera', 'email': 'meera@splitmate.com', 'name': 'Meera'},
            {'username': 'sam', 'email': 'sam@splitmate.com', 'name': 'Sam'},
            {'username': 'dev', 'email': 'dev@splitmate.com', 'name': 'Dev'},
        ]

        users = []
        for data in users_data:
            user, created = User.objects.get_or_create(
                username=data['username'],
                defaults={
                    'email': data['email'],
                    'name': data['name'],
                }
            )
            if created:
                user.set_password('password123')
                user.save()
                self.stdout.write(self.style.SUCCESS(f"User '{user.username}' created successfully."))
            else:
                self.stdout.write(self.style.WARNING(f"User '{user.username}' already exists."))
            users.append(user)

        if not users:
            self.stdout.write(self.style.ERROR("No users created. Seeding aborted."))
            return

        # 2. Create Group "Flat 4"
        group, created = Group.objects.get_or_create(
            name='Flat 4',
            defaults={
                'created_by': users[0]  # Created by Aisha
            }
        )

        if created:
            self.stdout.write(self.style.SUCCESS(f"Group '{group.name}' created by {group.created_by.username}."))
        else:
            self.stdout.write(self.style.WARNING(f"Group '{group.name}' already exists."))

        # 3. Create Group Memberships
        for user in users:
            membership, m_created = GroupMembership.objects.get_or_create(
                group=group,
                user=user,
                defaults={
                    'left_at': None
                }
            )
            if m_created:
                self.stdout.write(self.style.SUCCESS(f"Added user '{user.username}' to group '{group.name}'."))
            else:
                self.stdout.write(self.style.WARNING(f"User '{user.username}' already in group '{group.name}'."))

        self.stdout.write(self.style.SUCCESS("Database seeding completed!"))
