import csv
import io
import datetime
from decimal import Decimal, InvalidOperation
from django.utils import timezone
from django.db.models import Q
from django.contrib.auth import get_user_model
from expenses.models import Group, GroupMembership, Expense, ExpenseSplit, Settlement, ImportSession, ImportAnomaly

User = get_user_model()


class CSVImporter:
    def __init__(self, file_path_or_buffer, session: ImportSession, exchange_rate_usd: float):
        self.file_path_or_buffer = file_path_or_buffer
        self.session = session
        self.exchange_rate_usd = Decimal(str(exchange_rate_usd))
        self.seen_signatures = []
        
        # Get the group we are importing into (default to the creator's first active group)
        self.group = Group.objects.filter(
            memberships__user=session.imported_by,
            memberships__left_at__isnull=True
        ).first()

    def run(self):
        report = {
            "session_id": str(self.session.id),
            "filename": self.session.filename,
            "imported_at": self.session.imported_at.isoformat() if self.session.imported_at else timezone.now().isoformat(),
            "exchange_rate_usd_inr": float(self.exchange_rate_usd),
            "summary": {
                "total_rows": 0,
                "imported": 0,
                "quarantined": 0,
                "skipped": 0,
                "rerouted_to_settlements": 0
            },
            "anomalies": []
        }

        # Resolve the buffer
        if isinstance(self.file_path_or_buffer, str):
            with open(self.file_path_or_buffer, mode='r', encoding='utf-8') as f:
                reader = csv.DictReader(f)
                rows = list(reader)
        else:
            # File-like object
            content = self.file_path_or_buffer.read()
            if isinstance(content, bytes):
                content = content.decode('utf-8')
            f = io.StringIO(content)
            reader = csv.DictReader(f)
            rows = list(reader)

        report["summary"]["total_rows"] = len(rows)

        for idx, row in enumerate(rows, start=1):
            anomalies = self._detect_anomalies(row, idx)
            decision = self._apply_policy(row, idx, anomalies, report)
            
            # Log any anomalies detected to the DB
            for anomaly in anomalies:
                ImportAnomaly.objects.create(
                    session=self.session,
                    row_number=idx,
                    anomaly_type=anomaly['type'],
                    raw_data=row,
                    action_taken=anomaly['action'],
                    resolved=False
                )

        # Update session status
        if report["summary"]["quarantined"] > 0:
            self.session.status = 'failed'  # Has quarantined anomalies
        else:
            self.session.status = 'done'
        self.session.report = report
        self.session.save()

        return report

    def _resolve_user(self, identifier):
        if not identifier:
            return None
        identifier = identifier.strip()
        user = User.objects.filter(Q(username__iexact=identifier) | Q(name__iexact=identifier)).first()
        return user

    def _parse_date(self, date_str):
        if not date_str:
            return None
        date_str = date_str.strip()
        for fmt in ('%Y-%m-%d', '%d/%m/%Y', '%m-%d-%Y'):
            try:
                return datetime.datetime.strptime(date_str, fmt).date()
            except ValueError:
                continue
        return None

    def _detect_anomalies(self, row, row_num):
        anomalies = []

        # Extract values
        date_str = row.get('date', '').strip()
        title = row.get('title', row.get('description', '')).strip()
        amount_str = row.get('amount', row.get('total_amount', '')).strip()
        paid_by_str = row.get('paid_by', row.get('payer', '')).strip()
        split_type = row.get('split_type', 'equal').strip().lower()
        splits_str = row.get('splits', '').strip()

        # 7. INVALID_DATE_FORMAT
        parsed_date = self._parse_date(date_str)
        if not parsed_date:
            anomalies.append({
                "type": "INVALID_DATE_FORMAT",
                "action": "QUARANTINED — Unparseable date format.",
                "requires_approval": True
            })
            return anomalies  # Stop checking other rules if date is invalid

        # 6. FUTURE_DATE
        if parsed_date > datetime.date.today():
            anomalies.append({
                "type": "FUTURE_DATE",
                "action": "QUARANTINED — Date is in the future.",
                "requires_approval": True
            })
            return anomalies

        # 8. MISSING_PAYER
        if not paid_by_str:
            anomalies.append({
                "type": "MISSING_PAYER",
                "action": "QUARANTINED — Paid by field is empty.",
                "requires_approval": True
            })
            return anomalies

        payer = self._resolve_user(paid_by_str)
        if not payer:
            anomalies.append({
                "type": "INACTIVE_MEMBER",
                "action": f"QUARANTINED — Payer '{paid_by_str}' does not exist.",
                "requires_approval": True
            })
            return anomalies

        # 3. CURRENCY_MISMATCH (USD check)
        is_usd = False
        if amount_str.startswith('$'):
            is_usd = True
            amount_str = amount_str.replace('$', '').strip()
        elif row.get('currency', '').strip().upper() == 'USD':
            is_usd = True

        # Parse numerical amount
        try:
            amount = Decimal(amount_str)
        except (InvalidOperation, ValueError):
            anomalies.append({
                "type": "INVALID_AMOUNT",
                "action": "QUARANTINED — Unparseable amount format.",
                "requires_approval": True
            })
            return anomalies

        # 9. ZERO_AMOUNT
        if amount == Decimal('0.00'):
            # Skipped silently
            return []

        # Convert USD amount if mismatch detected
        if is_usd:
            # Will be flagged as currency mismatch but imported
            anomalies.append({
                "type": "CURRENCY_MISMATCH",
                "action": f"IMPORTED — USD converted to INR at rate {self.exchange_rate_usd}.",
                "requires_approval": False
            })

        # 2. NEGATIVE_AMOUNT
        if amount < 0:
            is_refund = any(kw in title.lower() for kw in ["refund", "return", "credit"])
            if is_refund:
                anomalies.append({
                    "type": "NEGATIVE_AMOUNT",
                    "action": "IMPORTED — Negative amount treated as refund.",
                    "requires_approval": False
                })
            else:
                anomalies.append({
                    "type": "NEGATIVE_AMOUNT",
                    "action": "QUARANTINED — Negative amount without refund description.",
                    "requires_approval": True
                })
                return anomalies

        # 1. DUPLICATE_ROW (within ₹1 tolerance)
        actual_inr_amount = amount * self.exchange_rate_usd if is_usd else amount
        
        # Check in-memory duplicates
        for prev in self.seen_signatures:
            if (prev['date'] == parsed_date and 
                prev['paid_by'] == payer and 
                prev['title'].lower() == title.lower() and 
                abs(prev['amount'] - actual_inr_amount) <= Decimal('1.00')):
                anomalies.append({
                    "type": "DUPLICATE_ROW",
                    "action": "SKIPPED — Duplicate row in CSV.",
                    "requires_approval": False
                })
                return anomalies

        # Check DB duplicates
        db_duplicates = Expense.all_objects.filter(
            group=self.group,
            date=parsed_date,
            paid_by=payer,
            title__iexact=title,
            is_deleted=False
        )
        for db_exp in db_duplicates:
            if abs(db_exp.amount_inr - actual_inr_amount) <= Decimal('1.00'):
                anomalies.append({
                    "type": "DUPLICATE_ROW",
                    "action": "SKIPPED — Duplicate of existing database expense.",
                    "requires_approval": False
                })
                return anomalies

        # 4. SETTLEMENT_AS_EXPENSE
        is_settlement = any(kw in title.lower() for kw in ["settlement", "paid back", "transfer"])
        if is_settlement:
            anomalies.append({
                "type": "SETTLEMENT_AS_EXPENSE",
                "action": "REROUTED — Routed to Settlement table.",
                "requires_approval": False
            })

        # 5. MEMBER_NOT_IN_GROUP (Payer)
        # Check if payer was an active member in group on the transaction date
        membership = GroupMembership.objects.filter(
            group=self.group,
            user=payer,
            joined_at__date__lte=parsed_date
        ).filter(Q(left_at__isnull=True) | Q(left_at__date__gte=parsed_date)).first()

        if not membership:
            anomalies.append({
                "type": "INACTIVE_MEMBER",
                "action": f"FLAGGED — Payer '{payer.username}' was not active in the group on {parsed_date}.",
                "requires_approval": False
            })

        # Parse splits and validate
        parsed_splits = []
        if splits_str:
            parts = [p.strip() for p in splits_str.split(',') if p.strip()]
            for p in parts:
                if ':' in p:
                    u_name, val_str = p.split(':', 1)
                    try:
                        val = Decimal(val_str.strip())
                    except:
                        val = Decimal('0')
                    parsed_splits.append({'name': u_name.strip(), 'value': val})
                else:
                    parsed_splits.append({'name': p.strip(), 'value': None})
        else:
            # Default to all active members of the group at that date
            active_m = GroupMembership.objects.filter(
                group=self.group,
                joined_at__date__lte=parsed_date
            ).filter(Q(left_at__isnull=True) | Q(left_at__date__gte=parsed_date))
            for m in active_m:
                parsed_splits.append({'name': m.user.username, 'value': None})

        # 12. MEMBER_AFTER_DEPARTURE (Meera after March 31, 2026)
        if parsed_date > datetime.date(2026, 3, 31):
            has_meera = any(s['name'].lower() == 'meera' for s in parsed_splits)
            if has_meera:
                anomalies.append({
                    "type": "MEMBER_AFTER_DEPARTURE",
                    "action": "IMPORTED — Meera excluded from split post-departure, shares redistributed.",
                    "requires_approval": False
                })

        # 11. UNRECOGNIZED_SPLIT_TYPE
        if split_type not in ('equal', 'exact', 'percentage', 'shares'):
            anomalies.append({
                "type": "UNRECOGNIZED_SPLIT_TYPE",
                "action": "IMPORTED — Defaulted split type to equal.",
                "requires_approval": False
            })

        # 10. SPLIT_SUM_MISMATCH
        # Validated if split_type is exact
        if split_type == 'exact' and parsed_splits:
            split_sum = sum(s['value'] for s in parsed_splits if s['value'] is not None)
            if abs(split_sum - actual_inr_amount) > Decimal('0.00'):
                # Flag sum mismatch
                anomalies.append({
                    "type": "SPLIT_SUM_MISMATCH",
                    "action": "IMPORTED — Splits sum mismatch, adjusted final member's allocation.",
                    "requires_approval": False
                })

        return anomalies

    def _apply_policy(self, row, row_num, anomalies, report):
        # Determine import decision: SKIP, QUARANTINE, REROUTE, or IMPORT
        
        # Check for quarantined rules
        quarantine_anomaly = next((a for a in anomalies if "QUARANTINED" in a["action"]), None)
        if quarantine_anomaly:
            report["summary"]["quarantined"] += 1
            report["anomalies"].append({
                "row": row_num,
                "type": quarantine_anomaly["type"],
                "raw": str(row),
                "action": quarantine_anomaly["action"],
                "requires_user_approval": True
            })
            return "QUARANTINE"

        # Check for skipped rules
        skip_anomaly = next((a for a in anomalies if "SKIPPED" in a["action"]), None)
        if skip_anomaly:
            report["summary"]["skipped"] += 1
            report["anomalies"].append({
                "row": row_num,
                "type": skip_anomaly["type"],
                "raw": str(row),
                "action": skip_anomaly["action"],
                "requires_user_approval": False
            })
            return "SKIP"

        # Check for zero amount check (silent skip)
        amount_str = row.get('amount', row.get('total_amount', '0')).strip()
        if amount_str.startswith('$'):
            amount_str = amount_str.replace('$', '').strip()
        try:
            if Decimal(amount_str) == Decimal('0.00'):
                report["summary"]["skipped"] += 1
                return "SKIP"
        except:
            pass

        # Check for rerouted rules
        reroute_anomaly = next((a for a in anomalies if "REROUTED" in a["action"]), None)
        if reroute_anomaly:
            # Execute Settlement Import
            success = self._import_settlement(row)
            if success:
                report["summary"]["rerouted_to_settlements"] += 1
                report["anomalies"].append({
                    "row": row_num,
                    "type": reroute_anomaly["type"],
                    "raw": str(row),
                    "action": reroute_anomaly["action"],
                    "requires_user_approval": False
                })
                return "REROUTE"
            else:
                report["summary"]["quarantined"] += 1
                report["anomalies"].append({
                    "row": row_num,
                    "type": "SETTLEMENT_IMPORT_FAILED",
                    "raw": str(row),
                    "action": "QUARANTINED — Failed to map settlement details.",
                    "requires_user_approval": True
                })
                return "QUARANTINE"

        # Normal Import or flagged Import
        success = self._import_expense(row, anomalies)
        if success:
            report["summary"]["imported"] += 1
            # Add in-memory signature to prevent duplicates in current file
            date_str = row.get('date', '').strip()
            parsed_date = self._parse_date(date_str)
            title = row.get('title', row.get('description', '')).strip()
            amount_str = row.get('amount', row.get('total_amount', '')).strip()
            if amount_str.startswith('$'):
                amount_str = amount_str.replace('$', '').strip()
                amount = Decimal(amount_str) * self.exchange_rate_usd
            else:
                amount = Decimal(amount_str)

            payer = self._resolve_user(row.get('paid_by', '').strip())
            
            self.seen_signatures.append({
                'date': parsed_date,
                'paid_by': payer,
                'title': title,
                'amount': amount
            })

            # Log other non-quarantine anomalies into report
            for anomaly in anomalies:
                report["anomalies"].append({
                    "row": row_num,
                    "type": anomaly["type"],
                    "raw": str(row),
                    "action": anomaly["action"],
                    "requires_user_approval": False
                })
            return "IMPORT"
        else:
            report["summary"]["quarantined"] += 1
            report["anomalies"].append({
                "row": row_num,
                "type": "IMPORT_FAILED",
                "raw": str(row),
                "action": "QUARANTINED — Unspecified schema mapping failure.",
                "requires_user_approval": True
            })
            return "QUARANTINE"

    def _import_settlement(self, row):
        try:
            date_str = row.get('date', '').strip()
            parsed_date = self._parse_date(date_str)
            title = row.get('title', row.get('description', '')).strip()
            amount_str = row.get('amount', row.get('total_amount', '')).strip()
            paid_by_str = row.get('paid_by', '').strip()

            is_usd = False
            if amount_str.startswith('$'):
                is_usd = True
                amount_str = amount_str.replace('$', '').strip()
            
            amount = abs(Decimal(amount_str))
            currency = 'USD' if is_usd else 'INR'

            payer = self._resolve_user(paid_by_str)
            
            # Resolve who they paid to
            # Search title for recipient name
            paid_to = None
            for member in User.objects.all():
                if member != payer and member.username.lower() in title.lower():
                    paid_to = member
                    break
            
            if not paid_to:
                # Check splits list for recipient
                splits_str = row.get('splits', '').strip()
                if splits_str:
                    parts = [p.split(':')[0].strip() for p in splits_str.split(',') if p.strip()]
                    for part in parts:
                        candidate = self._resolve_user(part)
                        if candidate and candidate != payer:
                            paid_to = candidate
                            break

            if not paid_to:
                # Default recipient to the group creator if unspecified
                paid_to = self.group.created_by if self.group.created_by != payer else User.objects.exclude(id=payer.id).first()

            Settlement.objects.create(
                group=self.group,
                paid_by=payer,
                paid_to=paid_to,
                amount=amount,
                currency=currency,
                date=parsed_date,
                notes=f"CSV Reroute Import: {title}"
            )
            return True
        except Exception:
            return False

    def _import_expense(self, row, anomalies):
        try:
            # Extract values
            date_str = row.get('date', '').strip()
            parsed_date = self._parse_date(date_str)
            title = row.get('title', row.get('description', '')).strip()
            amount_str = row.get('amount', row.get('total_amount', '')).strip()
            paid_by_str = row.get('paid_by', '').strip()
            split_type = row.get('split_type', 'equal').strip().lower()
            splits_str = row.get('splits', '').strip()

            # Handle USD convert
            is_usd = False
            if amount_str.startswith('$'):
                is_usd = True
                amount_str = amount_str.replace('$', '').strip()
            elif row.get('currency', '').strip().upper() == 'USD':
                is_usd = True

            amount = Decimal(amount_str)
            
            # Resolve anomalies policies effects
            has_unrecognized_split = any(a['type'] == 'UNRECOGNIZED_SPLIT_TYPE' for a in anomalies)
            if has_unrecognized_split or split_type not in ('equal', 'exact', 'percentage', 'shares'):
                split_type = 'equal'

            # Parse splits participants
            participants = []
            if splits_str:
                parts = [p.strip() for p in splits_str.split(',') if p.strip()]
                for p in parts:
                    if ':' in p:
                        u_name, val_str = p.split(':', 1)
                        participants.append({'name': u_name.strip(), 'val': Decimal(val_str.strip())})
                    else:
                        participants.append({'name': p.strip(), 'val': None})
            else:
                # Default to all active group members on that date
                active_m = GroupMembership.objects.filter(
                    group=self.group,
                    joined_at__date__lte=parsed_date
                ).filter(Q(left_at__isnull=True) | Q(left_at__date__gte=parsed_date))
                for m in active_m:
                    participants.append({'name': m.user.username, 'val': None})

            # Check Meera departure exclusion policy
            if parsed_date > datetime.date(2026, 3, 31):
                # Filter out Meera
                participants = [p for p in participants if p['name'].lower() != 'meera']

            # Resolve actual users from participant names
            resolved_splits = []
            for p in participants:
                user = self._resolve_user(p['name'])
                if user:
                    resolved_splits.append({'user': user, 'val': p['val']})

            if not resolved_splits:
                # Fallback to group creator
                resolved_splits.append({'user': self.group.created_by, 'val': None})

            # Handle negative amount refund policy
            is_refund = False
            if amount < 0:
                amount = abs(amount)
                is_refund = True

            # Save the expense record
            payer = self._resolve_user(paid_by_str)
            expense = Expense(
                group=self.group,
                title=title,
                total_amount=amount,
                currency='USD' if is_usd else 'INR',
                exchange_rate=float(self.exchange_rate_usd) if is_usd else 1.0,
                date=parsed_date,
                paid_by=payer,
                created_by=self.session.imported_by,
                notes=f"CSV Import Session {self.session.id}" + (" (Refund)" if is_refund else ""),
                split_type=split_type
            )
            # Calculated amount_inr triggers on save()
            expense.save()

            # Process splits math
            total_inr_to_split = expense.amount_inr

            if split_type == 'equal':
                # Divide amount equally
                split_count = Decimal(len(resolved_splits))
                equal_share = (total_inr_to_split / split_count).quantize(Decimal('0.01'))
                
                # Check sum matching and adjust last participant
                current_sum = Decimal('0.00')
                for i, rs in enumerate(resolved_splits):
                    if i == len(resolved_splits) - 1:
                        final_share = total_inr_to_split - current_sum
                        ExpenseSplit.objects.create(expense=expense, user=rs['user'], amount=final_share)
                    else:
                        ExpenseSplit.objects.create(expense=expense, user=rs['user'], amount=equal_share)
                        current_sum += equal_share

            elif split_type == 'exact':
                # Exact amounts are provided in splits value (originally in currency, convert if USD)
                # Apply conversion rate if USD
                for rs in resolved_splits:
                    rs['val_inr'] = (rs['val'] * self.exchange_rate_usd if is_usd else rs['val']).quantize(Decimal('0.01'))
                
                # Verify split sum mismatch rule
                split_sum = sum(rs['val_inr'] for rs in resolved_splits)
                diff = total_inr_to_split - split_sum
                
                for i, rs in enumerate(resolved_splits):
                    amount_allocated = rs['val_inr']
                    if i == len(resolved_splits) - 1:
                        amount_allocated += diff  # Adjust last participant's share
                    
                    ExpenseSplit.objects.create(
                        expense=expense,
                        user=rs['user'],
                        amount=amount_allocated
                    )

            elif split_type == 'percentage':
                # Percentage split
                # Sum percentages, verify they sum to 100%
                for rs in resolved_splits:
                    ExpenseSplit.objects.create(
                        expense=expense,
                        user=rs['user'],
                        amount=(total_inr_to_split * rs['val'] / Decimal('100.00')).quantize(Decimal('0.01')),
                        percentage=rs['val']
                    )

            elif split_type == 'shares':
                # Shares split
                total_shares = sum(rs['val'] for rs in resolved_splits)
                current_sum = Decimal('0.00')
                for i, rs in enumerate(resolved_splits):
                    if i == len(resolved_splits) - 1:
                        final_share = total_inr_to_split - current_sum
                        ExpenseSplit.objects.create(expense=expense, user=rs['user'], amount=final_share, shares=int(rs['val']))
                    else:
                        share_amount = (total_inr_to_split * rs['val'] / total_shares).quantize(Decimal('0.01'))
                        ExpenseSplit.objects.create(expense=expense, user=rs['user'], amount=share_amount, shares=int(rs['val']))
                        current_sum += share_amount

            return True
        except Exception:
            return False
