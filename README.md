# SplitMate

SplitMate is a production-ready shared expense tracking web application that allows users to split bills, calculate balances, audit group transactions, and settle up debts. The application minimizes transaction routes automatically and detects anomalies in imported CSV statements to maintain accounting integrity.

## Tech Stack

| Layer | Technology | Description |
| :--- | :--- | :--- |
| **Backend** | Python 3.14 / Django 4.2 / Django REST Framework (DRF) | Core API engine, CSV importer, and balance minimization |
| **Frontend** | React 18 / Vite / Tailwind CSS / TanStack React Query | High-fidelity interactive SPA dashboard and auditing tool |
| **Database** | PostgreSQL / SQLite (Local) | Relational storage for transactions, memberships, and logs |
| **Deploy** | Railway (Backend) & Vercel (Frontend) | Scalable production hosting and static site hosting |

## Environment Variables

### Backend (`backend/.env`)
| Key | Description | Example / Default |
| :--- | :--- | :--- |
| `SECRET_KEY` | Django application secret key for encryption and signing | `django-insecure-prod-key...` |
| `DEBUG` | Enable/disable Django debug mode | `True` (Local) / `False` (Production) |
| `ALLOWED_HOSTS` | Hosts allowed to access the Django API | `localhost,127.0.0.1` |
| `DATABASE_URL` | Connection string for PostgreSQL (if in production) | `postgres://user:pass@host:port/db` |
| `VITE_API_URL` | Root URL for the frontend API client requests | `http://localhost:8000/api` |

### Frontend (`frontend/.env`)
| Key | Description | Example / Default |
| :--- | :--- | :--- |
| `VITE_API_URL` | Base URL pointing to the deployed Django API endpoint | `http://localhost:8000/api` |

## Local Setup Instructions

### 1. Clone & Set Up Directory
Clone the repository and navigate to the project directory:
```bash
git clone <repository_url> spreetail
cd spreetail
```

### 2. Configure Backend Environment
Create the `.env` file in the `backend/` directory:
```bash
cd backend
cp .env.example .env
```
Ensure database configurations are set.

### 3. Initialize virtualenv & Packages
Create the Python virtual environment, activate it, and install required libraries:
```bash
python -m venv venv
# On Windows (PowerShell):
.\venv\Scripts\Activate.ps1
# On macOS/Linux:
source venv/bin/activate

pip install -r requirements.txt
```

### 4. Database Migrations
Run migrations to set up database schemas:
```bash
python manage.py migrate
```

### 5. Seed Database
Seed the database with default users (`aisha`, `rohan`, `priya`, `meera`, `sam`, `dev`), group `"Flat 4"`, and active membership logs:
```bash
python manage.py seed
```

### 6. Configure Frontend Environment
Navigate to the `frontend/` folder, copy the example environment file, and install NPM packages:
```bash
cd ../frontend
cp .env.example .env
npm install
```

### 7. Run Dev Servers
Start both servers locally:
* **Backend Django server** (runs on `http://localhost:8000`):
  ```bash
  # Inside backend/ (with active virtualenv)
  python manage.py runserver
  ```
* **Frontend Vite server** (runs on `http://localhost:5173`):
  ```bash
  # Inside frontend/
  npm run dev
  ```

---

## Running Unit Tests
We maintain 17 automated unit tests covering the balance logic, Meera's date exclusions, Sam's start window, Dev's trip filter tags, and CSV importer anomaly detections:
```bash
cd backend
.\venv\Scripts\python.exe manage.py test
```

---

## Deployment Instructions

### Backend Deployment (Railway)
1. Log into [Railway.app](https://railway.app) and create a new project.
2. Link the repository, selecting the `backend/` subfolder as the deploy root.
3. Provision a **PostgreSQL** database service inside Railway.
4. Set environment variables on the Django service:
   - `DATABASE_URL` (linked to PostgreSQL variable)
   - `SECRET_KEY` (secure token string)
   - `DEBUG` = `False`
   - `ALLOWED_HOSTS` = `<railway_app_domain>`
5. Deploy. Railway will execute migrations automatically via start scripts or Procfiles.

### Frontend Deployment (Vercel)
1. Log into [Vercel](https://vercel.com) and create a new project.
2. Link the repository, setting the `frontend/` subfolder as the project root.
3. Set Build and Output settings:
   - Framework Preset: **Vite**
   - Output Directory: `dist`
4. Define Environment Variables:
   - `VITE_API_URL` = `<your_deployed_railway_backend_url>/api`
5. Click **Deploy**.

## AI Tools Used
* **Claude (claude.ai)** — Primary code generation, component assembly, and logic planning.
* **GitHub Copilot** — Inline autocomplete, boilerplates, and type hinting.
