from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from .models import User

# Register Custom User model using standard UserAdmin interface
admin.site.register(User, UserAdmin)
