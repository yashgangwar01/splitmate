import datetime
from rest_framework import status, permissions
from rest_framework.views import APIView
from rest_framework.response import Response
from django.shortcuts import get_object_or_404
from django.contrib.auth import get_user_model
from expenses.models import Group, GroupMembership
from expenses.services.balance_engine import BalanceEngine

User = get_user_model()


class GroupBalanceView(APIView):
    """
    Endpoint: GET /api/groups/{id}/balances/
    Returns the consolidated raw balances, simplified debts, and per-user ledgers.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, id, *args, **kwargs):
        group = get_object_or_404(Group, id=id)
        # Check active group membership
        is_member = GroupMembership.objects.filter(group=group, user=request.user, left_at__isnull=True).exists()
        if not is_member:
            return Response({"error": "Access denied. You are not a member of this group."}, status=status.HTTP_403_FORBIDDEN)

        as_of_date_str = request.query_params.get('as_of_date')
        as_of_date = None
        if as_of_date_str:
            try:
                as_of_date = datetime.datetime.strptime(as_of_date_str, '%Y-%m-%d').date()
            except ValueError:
                return Response({"error": "Invalid date format. Use YYYY-MM-DD."}, status=status.HTTP_400_BAD_REQUEST)

        engine = BalanceEngine(group.id, as_of_date=as_of_date)
        return Response(engine.get_summary(), status=status.HTTP_200_OK)


class UserBalanceBreakdownView(APIView):
    """
    Endpoint: GET /api/groups/{id}/balances/user/{user_id}/
    Returns the detailed ledger progression for a specific user.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, id, user_id, *args, **kwargs):
        group = get_object_or_404(Group, id=id)
        is_member = GroupMembership.objects.filter(group=group, user=request.user, left_at__isnull=True).exists()
        if not is_member:
            return Response({"error": "Access denied. You are not a member of this group."}, status=status.HTTP_403_FORBIDDEN)

        target_user = get_object_or_404(User, id=user_id)

        as_of_date_str = request.query_params.get('as_of_date')
        as_of_date = None
        if as_of_date_str:
            try:
                as_of_date = datetime.datetime.strptime(as_of_date_str, '%Y-%m-%d').date()
            except ValueError:
                return Response({"error": "Invalid date format. Use YYYY-MM-DD."}, status=status.HTTP_400_BAD_REQUEST)

        engine = BalanceEngine(group.id, as_of_date=as_of_date)
        breakdown = engine.get_expense_breakdown_for_user(target_user.id)
        return Response(breakdown, status=status.HTTP_200_OK)


class SimplifiedDebtsView(APIView):
    """
    Endpoint: GET /api/groups/{id}/balances/simplified/
    Returns only minimized transaction debts ("who pays whom").
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, id, *args, **kwargs):
        group = get_object_or_404(Group, id=id)
        is_member = GroupMembership.objects.filter(group=group, user=request.user, left_at__isnull=True).exists()
        if not is_member:
            return Response({"error": "Access denied. You are not a member of this group."}, status=status.HTTP_403_FORBIDDEN)

        as_of_date_str = request.query_params.get('as_of_date')
        as_of_date = None
        if as_of_date_str:
            try:
                as_of_date = datetime.datetime.strptime(as_of_date_str, '%Y-%m-%d').date()
            except ValueError:
                return Response({"error": "Invalid date format. Use YYYY-MM-DD."}, status=status.HTTP_400_BAD_REQUEST)

        engine = BalanceEngine(group.id, as_of_date=as_of_date)
        debts = engine.compute_simplified_debts()

        formatted_debts = []
        for debt in debts:
            from_user = User.objects.get(id=debt['from'])
            to_user = User.objects.get(id=debt['to'])
            formatted_debts.append({
                "from": from_user.username,
                "to": to_user.username,
                "amount": float(debt['amount'])
            })

        return Response(formatted_debts, status=status.HTTP_200_OK)
