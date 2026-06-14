from django.contrib import admin
from django.urls import path, include
from expenses.views.import_views import ImportView, ImportReportView
from expenses.views.balance_views import GroupBalanceView, UserBalanceBreakdownView, SimplifiedDebtsView

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/users/', include('users.urls')),
    path('api/expenses/', include('expenses.urls')),
    path('api/import/', ImportView.as_view(), name='import-csv'),
    path('api/import/<int:session_id>/report/', ImportReportView.as_view(), name='import-report'),
    path('api/groups/<int:id>/balances/', GroupBalanceView.as_view(), name='group-balances'),
    path('api/groups/<int:id>/balances/user/<int:user_id>/', UserBalanceBreakdownView.as_view(), name='user-balance-breakdown'),
    path('api/groups/<int:id>/balances/simplified/', SimplifiedDebtsView.as_view(), name='simplified-debts'),
]
