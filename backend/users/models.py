from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """
    Custom user model for SplitMate authentication.
    """
    name = models.CharField(max_length=255, blank=True)
    email = models.EmailField(unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    # Use email as the primary login field or username.
    # To keep it simple and standard, we keep username but make email unique and add name.
    
    def __str__(self):
        return self.name or self.username or self.email
