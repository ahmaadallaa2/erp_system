from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from django.db.models import Q
from django.core.exceptions import ValidationError

from apps.accounting.models import Journal, JournalEntry, JournalItem, Account
from apps.accounting.services import cost_centers
from apps.accounting.services.system_accounts import system_account


class AccountingService:
    @staticmethod
    def _get_or_create_journal(company, code, name, journal_type):
        journal, _ = Journal.objects.get_or_create(
            company=company,
            code=code,
            defaults={
                'name': name,
                'type': journal_type,
            }
        )
        return journal

    @staticmethod
    def _get_account_by_code(company, code):
        return Account.objects.get(
            company=company,
            code=code,
            is_deleted=False
        )

    @staticmethod
    @transaction.atomic
    def create_purchase_invoice_entry(
        invoice,
        inventory_account_code='1004',
        payable_account_code='2001',
        inventory_amount=None,
        rounding_account_code='5003',
    ):
        """
        إنشاء قيد محاسبي لفاتورة مشتريات:
        - مدين: المخزون
        - دائن: المورد

        inventory_amount is the stock value the movements record (default: the
        invoice total). Two-decimal unit costs can make it differ from the
        total by a few cents; that landed-cost rounding difference goes to
        rounding_account_code (5003 Purchase Expenses), debit or credit, and no
        line is added when there is no difference (F-05).
        """

        if getattr(invoice, 'journal_entry_id', None):
            return invoice.journal_entry

        journal = AccountingService._get_or_create_journal(
            company=invoice.company,
            code='PUR',
            name='دفتر المشتريات',
            journal_type='purchase'
        )

        # Invoice numbers are sequential per branch, so another branch may
        # already have an entry with the same reference: only an entry of this
        # branch's invoice, or an unlinked one, counts as a duplicate.
        if JournalEntry.objects.filter(
            company=invoice.company,
            reference=invoice.invoice_number,
            journal=journal,
            is_deleted=False
        ).filter(
            Q(purchase_invoice__isnull=True) | Q(purchase_invoice__branch=invoice.branch)
        ).exists():
            raise ValidationError("تم إنشاء قيد لهذه الفاتورة مسبقًا.")

        total_purchase_amount = Decimal(invoice.total_amount or Decimal('0.00'))
        if total_purchase_amount <= Decimal('0.00'):
            raise ValidationError("لا يمكن إنشاء قيد لفاتورة مشتريات بإجمالي صفر.")

        inventory_value = (
            invoice.net_amount if inventory_amount is None else Decimal(inventory_amount)
        )
        rounding_difference = invoice.net_amount - inventory_value

        inventory_acc = AccountingService._get_account_by_code(invoice.company, inventory_account_code)
        payable_acc = AccountingService._get_account_by_code(invoice.company, payable_account_code)
        rounding_acc = None
        if rounding_difference != Decimal('0.00'):
            rounding_acc = Account.objects.filter(
                company=invoice.company,
                code=rounding_account_code,
                is_deleted=False,
                is_active=True,
                is_postable=True,
            ).first()
            if rounding_acc is None:
                raise ValidationError(
                    f"Account {rounding_account_code} (Purchase Expenses) is missing or not postable; "
                    "it receives landed-cost rounding differences."
                )

        entry = JournalEntry.objects.create(
            company=invoice.company,
            branch=invoice.branch,
            journal=journal,
            date=invoice.invoice_date,
            reference=invoice.invoice_number,
            notes=f"إثبات فاتورة مشتريات رقم {invoice.invoice_number} - المورد: {invoice.supplier.name}",
            status='draft',
        )

        JournalItem.objects.create(
            entry=entry,
            account=inventory_acc,
            description=f"إثبات مخزون من فاتورة مشتريات {invoice.invoice_number}",
            debit=inventory_value,
            credit=Decimal('0.00')
        )

        if rounding_acc is not None:
            JournalItem.objects.create(
                entry=entry,
                account=rounding_acc,
                description=f"فرق تقريب تكلفة الشحن والتخليص - فاتورة مشتريات {invoice.invoice_number}",
                debit=max(rounding_difference, Decimal('0.00')),
                credit=max(-rounding_difference, Decimal('0.00')),
            )

        if invoice.tax_amount:
            JournalItem.objects.create(
                entry=entry,
                account=system_account(invoice.company, 'vat_input'),
                description=f"ضريبة مدخلات - فاتورة مشتريات {invoice.invoice_number}",
                debit=invoice.tax_amount,
                credit=Decimal('0.00')
            )

        JournalItem.objects.create(
            entry=entry,
            account=payable_acc,
            partner=invoice.supplier,
            description=f"استحقاق على المورد - فاتورة {invoice.invoice_number}",
            debit=Decimal('0.00'),
            credit=total_purchase_amount
        )

        cost_centers.charge(entry, invoice.cost_center)
        entry.post()

        return entry

    @staticmethod
    @transaction.atomic
    def create_sales_invoice_entry(
        invoice,
        receivable_account_code='1003',
        revenue_account_code='4001',
        cogs_account_code='5001',
        inventory_account_code='1004',
        cost_of_goods=None,
    ):
        """
        إنشاء قيد محاسبي لفاتورة مبيعات آجل:
        - مدين: العملاء
        - دائن: الإيرادات

        cost_of_goods is the cost of the stock movements of the invoice. Without it, today's average cost is used.
        """

        if getattr(invoice, 'journal_entry_id', None):
            return invoice.journal_entry

        journal = AccountingService._get_or_create_journal(
            company=invoice.company,
            code='SAL',
            name='دفتر المبيعات',
            journal_type='sale'
        )

        # See create_purchase_invoice_entry: invoice numbers repeat across branches.
        if JournalEntry.objects.filter(
            company=invoice.company,
            reference=invoice.invoice_number,
            journal=journal,
            is_deleted=False
        ).filter(
            Q(sales_invoice__isnull=True) | Q(sales_invoice__branch=invoice.branch)
        ).exists():
            raise ValidationError("تم إنشاء قيد لهذه الفاتورة مسبقًا.")

        receivable_acc = AccountingService._get_account_by_code(invoice.company, receivable_account_code)
        revenue_acc = AccountingService._get_account_by_code(invoice.company, revenue_account_code)
        cogs_acc = AccountingService._get_account_by_code(invoice.company, cogs_account_code)
        inventory_acc = AccountingService._get_account_by_code(invoice.company, inventory_account_code)

        total_sales_amount = Decimal(invoice.total_amount or Decimal('0.00'))
        if total_sales_amount <= Decimal('0.00'):
            raise ValidationError("لا يمكن إنشاء قيد لفاتورة مبيعات بإجمالي صفر.")

        if cost_of_goods is None:
            cost_of_goods = Decimal('0.00')
            for item in invoice.items.select_related('product'):
                if item.product and item.product.product_type != 'service':
                    unit_cost = Decimal(item.product.average_cost or Decimal('0.00'))
                    quantity = Decimal(item.quantity or Decimal('0.00'))
                    cost_of_goods += quantity * unit_cost
        total_cogs = cost_of_goods.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

        entry = JournalEntry.objects.create(
            company=invoice.company,
            branch=invoice.branch,
            journal=journal,
            date=invoice.date,
            reference=invoice.invoice_number,
            notes=f"إثبات فاتورة مبيعات رقم {invoice.invoice_number} - العميل: {invoice.customer.name}",
            status='draft',
        )

        JournalItem.objects.create(
            entry=entry,
            account=receivable_acc,
            partner=invoice.customer,
            description=f"مستحقات عميل - فاتورة {invoice.invoice_number}",
            debit=total_sales_amount,
            credit=Decimal('0.00')
        )

        JournalItem.objects.create(
            entry=entry,
            account=revenue_acc,
            description=f"إيراد مبيعات - فاتورة {invoice.invoice_number}",
            debit=Decimal('0.00'),
            credit=invoice.net_amount
        )

        if invoice.tax_amount:
            JournalItem.objects.create(
                entry=entry,
                account=system_account(invoice.company, 'vat_output'),
                description=f"ضريبة مخرجات - فاتورة {invoice.invoice_number}",
                debit=Decimal('0.00'),
                credit=invoice.tax_amount
            )

        if total_cogs > Decimal('0.00'):
            JournalItem.objects.create(
                entry=entry,
                account=cogs_acc,
                description=f"تكلفة بضاعة مباعة - فاتورة {invoice.invoice_number}",
                debit=total_cogs,
                credit=Decimal('0.00')
            )

            JournalItem.objects.create(
                entry=entry,
                account=inventory_acc,
                description=f"خفض المخزون - فاتورة {invoice.invoice_number}",
                debit=Decimal('0.00'),
                credit=total_cogs
            )

        cost_centers.charge(entry, invoice.cost_center)
        entry.post()

        return entry

    @staticmethod
    @transaction.atomic
    def create_payment_journal_entry(
        payment,
        receivable_account_code='1003',
        payable_account_code='2001'
    ):
        """
        إنشاء القيد المحاسبي فقط للسند المالي:
        inbound  = قبض من عميل
        outbound = صرف لمورد
        """

        if payment.journal_entry_id:
            raise ValidationError("يوجد قيد يومية مرتبط بهذا السند بالفعل.")

        journal_type = 'cash' if payment.payment_method == 'cash' else 'bank'
        journal_code = 'CSH' if payment.payment_method == 'cash' else 'BNK'
        journal_name = 'دفتر الخزينة' if payment.payment_method == 'cash' else 'دفتر البنك'

        journal = AccountingService._get_or_create_journal(
            company=payment.company,
            code=journal_code,
            name=journal_name,
            journal_type=journal_type
        )

        cash_or_bank_acc = payment.account

        if cash_or_bank_acc.company_id != payment.company_id:
            raise ValidationError("حساب السند لا يتبع نفس الشركة.")

        if not cash_or_bank_acc.is_postable:
            raise ValidationError("يجب أن يكون حساب الخزينة/البنك قابلاً للترحيل.")

        if cash_or_bank_acc.account_type != 'asset':
            raise ValidationError("حساب السند يجب أن يكون من نوع أصل.")

        # A refund goes back through the account of the other side: a customer is refunded from the receivables.
        to_supplier = (payment.payment_type == 'outbound') != payment.is_refund
        partner_acc_code = payable_account_code if to_supplier else receivable_account_code
        partner_acc = AccountingService._get_account_by_code(payment.company, partner_acc_code)

        if payment.payment_type == 'outbound':
            current_cash_balance = cash_or_bank_acc.current_balance
            if Decimal(payment.amount) > current_cash_balance:
                raise ValidationError(
                    f"رصيد الحساب المالي ({current_cash_balance}) لا يكفي لصرف المبلغ المطلوب ({payment.amount})."
                )

        entry = JournalEntry.objects.create(
            company=payment.company,
            branch=payment.branch,
            journal=journal,
            date=payment.date,
            reference=payment.voucher_number,
            notes=payment.notes or f"سند {payment.get_payment_type_display()} - {payment.partner.name}",
            status='draft',
        )

        if payment.payment_type == 'outbound':
            JournalItem.objects.create(
                entry=entry,
                account=partner_acc,
                partner=payment.partner,
                description="رد مبلغ للعميل" if payment.is_refund else "سداد للمورد",
                debit=Decimal(payment.amount),
                credit=Decimal('0.00')
            )
            JournalItem.objects.create(
                entry=entry,
                account=cash_or_bank_acc,
                description="صرف من الخزينة / البنك",
                debit=Decimal('0.00'),
                credit=Decimal(payment.amount)
            )
        else:
            JournalItem.objects.create(
                entry=entry,
                account=cash_or_bank_acc,
                description="تحصيل إلى الخزينة / البنك",
                debit=Decimal(payment.amount),
                credit=Decimal('0.00')
            )
            JournalItem.objects.create(
                entry=entry,
                account=partner_acc,
                partner=payment.partner,
                description="رد مبلغ من المورد" if payment.is_refund else "تحصيل من العميل",
                debit=Decimal('0.00'),
                credit=Decimal(payment.amount)
            )

        cost_centers.charge(entry, payment.cost_center)
        entry.post()
        return entry
