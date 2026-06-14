from .base import *
from decouple import config
import dj_database_url

DEBUG = True

ALLOWED_HOSTS = ['*']

# Databases
DATABASES = {
    'default': dj_database_url.config(
        default=f"sqlite:///{BASE_DIR}/db.sqlite3",
        conn_max_age=600
    )
}

# CORS Development configuration
CORS_ALLOW_ALL_ORIGINS = True
CORS_ALLOW_CREDENTIALS = True
