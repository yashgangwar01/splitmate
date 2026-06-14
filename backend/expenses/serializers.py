from decimal import Decimal
from rest_framework import serializers
from django.contrib.auth import get_user_model
from users.serializers import UserSerializer
from .models import Group, GroupMembership, Expense, ExpenseSplit, Settlement, ImportSession, ImportAnomaly

User = get_user_model()


class GroupMembershipSerializer(serializers.ModelSerializer):
    user_detail = UserSerializer(source='user', read_only=True)

    class Meta:
        model = GroupMembership
        fields = ('id', 'group', 'user', 'user_detail', 'joined_at', 'left_at')
        read_only_fields = ('id', 'joined_at')


class GroupSerializer(serializers.ModelSerializer):
    created_by_detail = UserSerializer(source='created_by', read_only=True)
    active_members = serializers.SerializerMethodField()
    memberships = GroupMembershipSerializer(many=True, read_only=True)

    class Meta:
        model = Group
        fields = ('id', 'name', 'created_at', 'created_by', 'created_by_detail', 'active_members', 'memberships')
        read_only_fields = ('id', 'created_at', 'created_by')

    def get_active_members(self, obj):
        # Retrieve memberships where left_at is None
        active_memberships = obj.memberships.filter(left_at__isnull=True)
        return UserSerializer([m.user for m in active_memberships], many=True).data


class ExpenseSplitSerializer(serializers.ModelSerializer):
    user_detail = UserSerializer(source='user', read_only=True)

    class Meta:
        model = ExpenseSplit
        fields = ('id', 'user', 'user_detail', 'amount', 'percentage', 'shares')
        read_only_fields = ('id',)


class ExpenseSerializer(serializers.ModelSerializer):
    created_by_detail = UserSerializer(source='created_by', read_only=True)
    paid_by_detail = UserSerializer(source='paid_by', read_only=True)
    splits = ExpenseSplitSerializer(many=True)

    class Meta:
        model = Expense
        fields = (
            'id', 'group', 'title', 'total_amount', 'currency', 'amount_inr',
            'exchange_rate', 'date', 'paid_by', 'paid_by_detail', 'created_by',
            'created_by_detail', 'created_at', 'is_deleted', 'notes', 'split_type', 'splits'
        )
        read_only_fields = ('id', 'amount_inr', 'created_by', 'created_at')

    def validate(self, attrs):
        total_amount = attrs.get('total_amount')
        splits = attrs.get('splits', [])
        split_type = attrs.get('split_type', 'equal')

        if not splits:
            raise serializers.ValidationError("At least one split allocation is required.")

        # 1. Sum of split amounts must equal total_amount
        split_sum = sum(s.get('amount') for s in splits)
        if abs(split_sum - total_amount) > Decimal('0.01'):
            raise serializers.ValidationError(
                f"The sum of split amounts ({split_sum}) must equal the total expense amount ({total_amount})."
            )

        # 2. Split type math validation
        if split_type == 'equal':
            expected_amount = (total_amount / Decimal(len(splits))).quantize(Decimal('0.01'))
            for s in splits:
                if abs(s.get('amount') - expected_amount) > Decimal('0.05'):
                    raise serializers.ValidationError(
                        f"For equal splits, each share must be approximately {expected_amount}."
                    )
        elif split_type == 'percentage':
            percentage_sum = sum(s.get('percentage') for s in splits if s.get('percentage') is not None)
            if abs(percentage_sum - Decimal('100.00')) > Decimal('0.01'):
                raise serializers.ValidationError("The sum of split percentages must equal 100%.")
            for s in splits:
                percentage = s.get('percentage')
                if percentage is None:
                    raise serializers.ValidationError("Percentage must be provided for each split in a percentage split type.")
                expected_amount = (total_amount * percentage / Decimal('100.00')).quantize(Decimal('0.01'))
                if abs(s.get('amount') - expected_amount) > Decimal('0.05'):
                    raise serializers.ValidationError(
                        f"Split amount ({s.get('amount')}) does not align with percentage ({percentage}%)."
                    )
        elif split_type == 'shares':
            total_shares = sum(s.get('shares') for s in splits if s.get('shares') is not None)
            if total_shares <= 0:
                raise serializers.ValidationError("Total shares must be greater than zero.")
            for s in splits:
                shares = s.get('shares')
                if shares is None or shares < 0:
                    raise serializers.ValidationError("Positive integer shares must be provided for each split in shares split type.")
                expected_amount = (total_amount * Decimal(shares) / Decimal(total_shares)).quantize(Decimal('0.01'))
                if abs(s.get('amount') - expected_amount) > Decimal('0.05'):
                    raise serializers.ValidationError(
                        f"Split amount ({s.get('amount')}) does not align with shares ({shares} of {total_shares})."
                    )

        return attrs

    def create(self, validated_data):
        splits_data = validated_data.pop('splits')
        expense = Expense.objects.create(**validated_data)
        for split_data in splits_data:
            ExpenseSplit.objects.create(expense=expense, **split_data)
        return expense

    def update(self, instance, validated_data):
        splits_data = validated_data.pop('splits', None)
        instance = super().update(instance, validated_data)
        if splits_data is not None:
            # Recreate splits to ensure consistency
            instance.splits.all().delete()
            for split_data in splits_data:
                ExpenseSplit.objects.create(expense=instance, **split_data)
        return instance


class SettlementSerializer(serializers.ModelSerializer):
    paid_by_detail = UserSerializer(source='paid_by', read_only=True)
    paid_to_detail = UserSerializer(source='paid_to', read_only=True)

    class Meta:
        model = Settlement
        fields = ('id', 'group', 'paid_by', 'paid_by_detail', 'paid_to', 'paid_to_detail', 'amount', 'currency', 'date', 'notes')
        read_only_fields = ('id',)


class ImportSessionSerializer(serializers.ModelSerializer):
    imported_by_detail = UserSerializer(source='imported_by', read_only=True)

    class Meta:
        model = ImportSession
        fields = ('id', 'filename', 'imported_at', 'imported_by', 'imported_by_detail', 'status')
        read_only_fields = ('id', 'imported_at', 'imported_by')


class ImportAnomalySerializer(serializers.ModelSerializer):
    resolved_by_detail = UserSerializer(source='resolved_by', read_only=True)

    class Meta:
        model = ImportAnomaly
        fields = ('id', 'session', 'row_number', 'anomaly_type', 'raw_data', 'action_taken', 'resolved', 'resolved_by', 'resolved_by_detail', 'resolved_at')
        read_only_fields = ('id',)
