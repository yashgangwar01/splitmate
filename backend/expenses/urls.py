from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import GroupViewSet, ExpenseViewSet, SettlementViewSet, ImportSessionViewSet

router = DefaultRouter()
router.register(r'groups', GroupViewSet, basename='group')
router.register(r'expenses', ExpenseViewSet, basename='expense')
router.register(r'settlements', SettlementViewSet, basename='settlement')
router.register(r'imports', ImportSessionViewSet, basename='import')

urlpatterns = [
    path('', include(router.urls)),
]
