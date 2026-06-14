from rest_framework import status, permissions
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser
from django.shortcuts import get_object_or_404
from expenses.models import ImportSession
from expenses.importers.csv_importer import CSVImporter


class ImportView(APIView):
    """
    Endpoint for uploading a CSV of expenses.
    POST /api/import/
    """
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = (MultiPartParser, FormParser)

    def post(self, request, *args, **kwargs):
        file_obj = request.FILES.get('file')
        if not file_obj:
            return Response({"error": "No file uploaded"}, status=status.HTTP_400_BAD_REQUEST)

        # Parse optional exchange_rate parameter
        try:
            exchange_rate = float(request.data.get('exchange_rate', 83.5))
        except ValueError:
            return Response({"error": "Invalid exchange rate value"}, status=status.HTTP_400_BAD_REQUEST)

        # Create import session
        session = ImportSession.objects.create(
            filename=file_obj.name,
            imported_by=request.user,
            status='pending'
        )

        try:
            # Execute the CSVImporter
            importer = CSVImporter(file_obj, session, exchange_rate)
            report = importer.run()
            return Response(report, status=status.HTTP_201_CREATED)
        except Exception as e:
            session.status = 'failed'
            session.save()
            return Response(
                {"error": "Failed to process the CSV import", "details": str(e)},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class ImportReportView(APIView):
    """
    Endpoint to retrieve the report of an import session.
    GET /api/import/<session_id>/report/
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, session_id, *args, **kwargs):
        session = get_object_or_404(ImportSession, id=session_id, imported_by=request.user)
        return Response(session.report or {}, status=status.HTTP_200_OK)
