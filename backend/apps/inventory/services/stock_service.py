from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.core.services.periods import refusal
from apps.inventory.models import Product, StockBalance, StockMovement
from apps.inventory.services import lots


class StockService:
    @staticmethod
    @transaction.atomic
    def post_transaction(transaction_obj, user=None, *, as_it_was=False, fresh_on=None):
        """
        ترحيل الحركة المخزنية:
        - تحديث أرصدة المخزون
        - تحديث متوسط التكلفة عند الوارد
        - منع الصرف لو الكمية غير كافية
        - تحويل الحالة إلى posted

        `as_it_was` and `fresh_on` are for the serial numbers and batches: see `lots.move`.
        """

        if transaction_obj.status != 'draft':
            raise ValueError("Only draft transactions can be posted.")

        closed = refusal(transaction_obj.company_id, transaction_obj.date)
        if closed:
            raise ValueError(closed)

        # One order for every document: two that move the same products never wait for each other in a circle.
        items = sorted(transaction_obj.items.select_related('product'), key=lambda item: item.product_id)
        if not items:
            raise ValueError("Cannot post an empty stock transaction.")

        tx_type = transaction_obj.transaction_type
        company = transaction_obj.company
        source_warehouse = transaction_obj.source_warehouse
        destination_warehouse = transaction_obj.destination_warehouse

        for item in items:
            product = item.product
            quantity = item.quantity
            unit_cost = item.unit_cost or Decimal("0.00")

            # =========================
            # IN
            # =========================
            if tx_type == 'IN':
                balance, _ = StockBalance.objects.select_for_update().get_or_create(
                    company=company,
                    product=product,
                    warehouse=source_warehouse,
                    defaults={
                        'quantity': Decimal("0.00"),
                        'reserved_quantity': Decimal("0.00"),
                    }
                )

                balance.quantity += quantity
                balance.save(update_fields=['quantity', 'updated_at'])

                if unit_cost > 0:
                    StockService._update_average_cost_on_in(product, quantity, unit_cost)

            # =========================
            # OUT
            # =========================
            elif tx_type == 'OUT':
                balance, _ = StockBalance.objects.select_for_update().get_or_create(
                    company=company,
                    product=product,
                    warehouse=source_warehouse,
                    defaults={
                        'quantity': Decimal("0.00"),
                        'reserved_quantity': Decimal("0.00"),
                    }
                )

                available_qty = balance.quantity - balance.reserved_quantity
                if available_qty < quantity:
                    raise ValueError(
                        f"Insufficient stock for product '{product}'. "
                        f"Available: {available_qty}, Required: {quantity}"
                    )

                balance.quantity -= quantity
                balance.save(update_fields=['quantity', 'updated_at'])

            # =========================
            # TRANSFER
            # =========================
            elif tx_type == 'TRANSFER':
                if not destination_warehouse:
                    raise ValueError("Destination warehouse is required for transfer transactions.")

                # Always in the same order, so that a transfer back at the same moment does not wait in a circle.
                balances = {}
                for warehouse in sorted((source_warehouse, destination_warehouse), key=lambda place: place.pk):
                    balances[warehouse.pk], _ = StockBalance.objects.select_for_update().get_or_create(
                        company=company,
                        product=product,
                        warehouse=warehouse,
                        defaults={
                            'quantity': Decimal("0.00"),
                            'reserved_quantity': Decimal("0.00"),
                        }
                    )
                source_balance = balances[source_warehouse.pk]
                destination_balance = balances[destination_warehouse.pk]

                available_qty = source_balance.quantity - source_balance.reserved_quantity
                if available_qty < quantity:
                    raise ValueError(
                        f"Insufficient stock for product '{product}' in source warehouse. "
                        f"Available: {available_qty}, Required: {quantity}"
                    )

                source_balance.quantity -= quantity
                destination_balance.quantity += quantity

                source_balance.save(update_fields=['quantity', 'updated_at'])
                destination_balance.save(update_fields=['quantity', 'updated_at'])

            else:
                raise ValueError(f"Unsupported transaction type: {tx_type}")

        lots.move(transaction_obj, items, as_it_was=as_it_was, fresh_on=fresh_on)

        transaction_obj.status = 'posted'
        transaction_obj.posted_by = user
        transaction_obj.posted_at = timezone.now()
        transaction_obj.save(
            update_fields=['status', 'posted_by', 'posted_at', 'updated_at']
        )

        return transaction_obj

    @staticmethod
    def create_movement(transaction_obj, product, quantity, unit_cost=None, note=None, lots=()):
        """
        إنشاء سطر حركة مخزنية أثناء كون المستند Draft.
        """
        if transaction_obj.status != 'draft':
            raise ValueError("Cannot add items to a non-draft transaction.")

        return StockMovement.objects.create(
            transaction=transaction_obj,
            product=product,
            quantity=quantity,
            unit_cost=unit_cost or Decimal("0.00"),
            note=note,
            lots=list(lots),
        )

    @staticmethod
    def _update_average_cost_on_in(product, incoming_qty, incoming_unit_cost):
        """
        تحديث متوسط التكلفة المرجح عند الحركات الواردة فقط.
        """
        incoming_qty = Decimal(incoming_qty)
        incoming_unit_cost = Decimal(incoming_unit_cost)

        # Locked and read again before the quantities: another receipt of this product may have changed the cost.
        old_avg_cost = (
            Product.all_objects.select_for_update(no_key=True)
            .values_list('average_cost', flat=True)
            .get(pk=product.pk)
        ) or Decimal("0.00")
        # What the log says the cost was before.
        product._original_state["average_cost"] = old_avg_cost

        total_qty = (
            StockBalance.objects.filter(product=product, company=product.company)
            .aggregate(total=Sum('quantity'))
            .get('total')
            or Decimal("0.00")
        )

        old_total_qty = total_qty - incoming_qty

        if total_qty <= 0:
            new_avg_cost = incoming_unit_cost
        else:
            old_total_value = old_total_qty * old_avg_cost
            new_total_value = incoming_qty * incoming_unit_cost
            new_avg_cost = (old_total_value + new_total_value) / total_qty

        product.average_cost = new_avg_cost.quantize(
            Decimal("0.01"),
            rounding=ROUND_HALF_UP
        )
        product.save(update_fields=['average_cost', 'updated_at'])
