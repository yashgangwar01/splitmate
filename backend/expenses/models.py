from decimal import Decimal
from django.db import models
from django.conf import settings
from django.core.exceptions import ValidationError


class Group(models.Model):
    """
    Represents a shared expense group (e.g. flatmates, trip group).
    """
    name = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='created_groups'
    )

    def __str__(self):
        return self.name


class GroupMembership(models.Model):
    """
    Tracks group memberships history.
    When a member leaves, left_at is set. Members with left_at=None are currently active.
    """
    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name='memberships')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='memberships')
    joined_at = models.DateTimeField(auto_now_add=True)
    left_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        unique_together = ('group', 'user', 'left_at')

    def __str__(self):
        status = "Active" if self.left_at is None else f"Left on {self.left_at}"
        return f"{self.user.name or self.user.username} in {self.group.name} ({status})"


class ActiveExpenseManager(models.Manager):
    """
    Default manager to only return non-deleted expenses.
    """
    def get_queryset(self):
        return super().get_queryset().filter(is_deleted=False)


class Expense(models.Model):
    """
    Represents an expense incurred in a group.
    """
    CURRENCY_CHOICES = [
        ('INR', 'Indian Rupee'),
        ('USD', 'US Dollar'),
    ]

    SPLIT_CHOICES = [
        ('equal', 'Equal'),
        ('exact', 'Exact'),
        ('percentage', 'Percentage'),
        ('shares', 'Shares'),
    ]

    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name='expenses')
    title = models.CharField(max_length=255)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES, default='INR')
    amount_inr = models.DecimalField(max_digits=12, decimal_places=2, editable=False)
    exchange_rate = models.FloatField(null=True, blank=True)
    date = models.DateField()
    paid_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='paid_expenses'
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='created_expenses'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    is_deleted = models.BooleanField(default=False)
    notes = models.TextField(blank=True, default='')
    split_type = models.CharField(max_length=15, choices=SPLIT_CHOICES, default='equal')

    # Managers
    objects = ActiveExpenseManager()
    all_objects = models.Manager()

    def clean(self):
        super().clean()
        if self.currency == 'USD' and self.exchange_rate is None:
            raise ValidationError({'exchange_rate': 'Exchange rate must be stored for USD expenses.'})

    def save(self, *args, **kwargs):
        if self.currency == 'INR':
            self.exchange_rate = 1.0
            self.amount_inr = self.total_amount
        elif self.currency == 'USD':
            if self.exchange_rate is None:
                # Default exchange rate if clean wasn't called (e.g. django shell or seed)
                self.exchange_rate = 83.0
            self.amount_inr = self.total_amount * Decimal(str(self.exchange_rate))
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.title} - {self.total_amount} {self.currency} in {self.group.name}"


class ExpenseSplit(models.Model):
    """
    Represents how an expense is split among group members.
    """
    expense = models.ForeignKey(Expense, on_delete=models.CASCADE, related_name='splits')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='splits')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    percentage = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    shares = models.IntegerField(null=True, blank=True)

    def __str__(self):
        return f"{self.user.name or self.user.username} - {self.amount} for {self.expense.title}"


class Settlement(models.Model):
    """
    Represents a payment between two users to settle debts within a group.
    """
    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name='settlements')
    paid_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='settlements_paid'
    )
    paid_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='settlements_received'
    )
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, choices=Expense.CURRENCY_CHOICES, default='INR')
    date = models.DateField()
    notes = models.TextField(blank=True, default='')

    def __str__(self):
        return f"{self.paid_by} paid {self.amount} {self.currency} to {self.paid_to}"


class ImportSession(models.Model):
    """
    Represents a CSV import session.
    """
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('done', 'Done'),
        ('failed', 'Failed'),
    ]

    filename = models.CharField(max_length=255)
    imported_at = models.DateTimeField(auto_now_add=True)
    imported_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='import_sessions'
    )
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='pending')
    report = models.JSONField(null=True, blank=True)

    def __str__(self):
        return f"Session {self.id}: {self.filename} ({self.status})"


class ImportAnomaly(models.Model):
    """
    Represents validation errors or discrepancies caught during imports.
    """
    session = models.ForeignKey(ImportSession, on_delete=models.CASCADE, related_name='anomalies')
    row_number = models.IntegerField()
    anomaly_type = models.CharField(max_length=100)
    raw_data = models.JSONField()
    action_taken = models.CharField(max_length=255, blank=True, default='')
    resolved = models.BooleanField(default=False)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='resolved_anomalies',
        null=True,
        blank=True
    )
    resolved_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"Anomaly row {self.row_number} in session {self.session.id}"
