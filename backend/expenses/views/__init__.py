from django.utils import timezone
from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.response import Response
from django.contrib.auth import get_user_model
from django.shortcuts import get_object_or_404
from ..models import Group, GroupMembership, Expense, Settlement, ImportSession
from ..serializers import (
    GroupSerializer, GroupMembershipSerializer, ExpenseSerializer,
    SettlementSerializer, ImportSessionSerializer
)

User = get_user_model()


class GroupViewSet(viewsets.ModelViewSet):
    """
    ViewSet to manage expense groups.
    Enforces that users can only interact with groups they are active members of.
    """
    serializer_class = GroupSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        # Fetch groups where the logged-in user is an active member
        return Group.objects.filter(
            memberships__user=self.request.user,
            memberships__left_at__isnull=True
        ).distinct()

    def perform_create(self, serializer):
        # Set the creator and automatically add them as a member
        group = serializer.save(created_by=self.request.user)
        GroupMembership.objects.create(
            group=group,
            user=self.request.user,
            left_at=None
        )

    @action(detail=True, methods=['post'], url_path='members')
    def add_member(self, request, pk=None):
        """
        Custom action to add a member to the group: POST /api/expenses/groups/<id>/members/
        Body: {"user_id": 1}
        """
        group = self.get_object()
        user_id = request.data.get('user_id')
        if not user_id:
            return Response({"error": "user_id is required"}, status=status.HTTP_400_BAD_REQUEST)

        user_to_add = get_object_or_404(User, id=user_id)

        # Check membership history
        membership = GroupMembership.objects.filter(group=group, user=user_to_add).first()
        if membership:
            if membership.left_at is None:
                return Response({"message": "User is already an active member of this group."}, status=status.HTTP_400_BAD_REQUEST)
            else:
                # Reactivate user membership
                membership.left_at = None
                membership.joined_at = timezone.now()
                membership.save()
                return Response(GroupMembershipSerializer(membership).data, status=status.HTTP_200_OK)

        # Create new membership
        membership = GroupMembership.objects.create(
            group=group,
            user=user_to_add,
            left_at=None
        )
        return Response(GroupMembershipSerializer(membership).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['delete'], url_path='members/(?P<user_id>[0-9]+)')
    def remove_member(self, request, pk=None, user_id=None):
        """
        Custom action to remove a member from the group: DELETE /api/expenses/groups/<id>/members/<user_id>/
        Sets left_at, preserving history.
        """
        group = self.get_object()
        user_to_remove = get_object_or_404(User, id=user_id)

        membership = GroupMembership.objects.filter(group=group, user=user_to_remove, left_at__isnull=True).first()
        if not membership:
            return Response({"error": "User is not an active member of this group."}, status=status.HTTP_400_BAD_REQUEST)

        # Soft delete membership: record left_at time
        membership.left_at = timezone.now()
        membership.save()
        return Response({"message": f"Successfully removed user from the group."}, status=status.HTTP_200_OK)


class ExpenseViewSet(viewsets.ModelViewSet):
    """
    ViewSet to manage group expenses.
    Excludes soft-deleted records by default, unless include_deleted=true.
    """
    serializer_class = ExpenseSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        # Enforce that user can only see expenses of groups they actively belong to
        user_active_groups = Group.objects.filter(
            memberships__user=self.request.user,
            memberships__left_at__isnull=True
        )

        include_deleted = self.request.query_params.get('include_deleted', 'false').lower() == 'true'
        if include_deleted:
            queryset = Expense.all_objects.filter(group__in=user_active_groups)
        else:
            queryset = Expense.objects.filter(group__in=user_active_groups)

        # Group filtering parameter
        group_id = self.request.query_params.get('group')
        if group_id:
            queryset = queryset.filter(group_id=group_id)

        return queryset.distinct()

    def perform_create(self, serializer):
        # Check permissions to make sure user belongs to the target group
        group = serializer.validated_data['group']
        is_member = GroupMembership.objects.filter(group=group, user=self.request.user, left_at__isnull=True).exists()
        if not is_member:
            raise permissions.exceptions.PermissionDenied("You are not an active member of this group.")
        serializer.save(created_by=self.request.user)

    def destroy(self, request, *args, **kwargs):
        # Implement soft-deletion
        instance = self.get_object()
        instance.is_deleted = True
        instance.save()
        return Response(status=status.HTTP_204_NO_CONTENT)


class SettlementViewSet(viewsets.ModelViewSet):
    """
    ViewSet to log and query settlements between users in a group.
    """
    serializer_class = SettlementSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user_active_groups = Group.objects.filter(
            memberships__user=self.request.user,
            memberships__left_at__isnull=True
        )
        queryset = Settlement.objects.filter(group__in=user_active_groups)

        group_id = self.request.query_params.get('group')
        if group_id:
            queryset = queryset.filter(group_id=group_id)

        return queryset.distinct()

    def perform_create(self, serializer):
        group = serializer.validated_data['group']
        is_member = GroupMembership.objects.filter(group=group, user=self.request.user, left_at__isnull=True).exists()
        if not is_member:
            raise permissions.exceptions.PermissionDenied("You are not an active member of this group.")
        serializer.save()


class ImportSessionViewSet(viewsets.ModelViewSet):
    """
    ViewSet to list and audit CSV import sessions.
    """
    serializer_class = ImportSessionSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return ImportSession.objects.filter(imported_by=self.request.user)

    def perform_create(self, serializer):
        serializer.save(imported_by=self.request.user)
