from datetime import timedelta
from decimal import Decimal

from apps.inventory.models import Product, StockBalance
from apps.purchase_decisions.history import read_history, stock_at_end_of_days
from apps.sales.services.sales_service import SalesService

from .base import TODAY, DecisionTestCase, ago


class HistoryTests(DecisionTestCase):
    def read(self, product, warehouse=None, today=TODAY):
        return read_history(warehouse or self.store, [product.pk], today)[product.pk]

    def sold(self, product, **options):
        reading = self.read(product, **options)
        first = TODAY - timedelta(days=len(reading.days))
        return {(TODAY - first).days - n: day.sold for n, day in enumerate(reading.days) if day.sold}

    def test_it_has_26_weeks_that_end_yesterday(self):
        reading = self.read(self.fan)
        self.assertEqual(len(reading.days), 182)
        self.assertEqual(self.sold(self.fan), {week * 7: 2 for week in range(1, 27)})
        self.assertEqual(reading.stock_now, 8)
        self.assertEqual(reading.days[-1].stock_at_end, 8)

    def test_it_starts_with_the_first_movement_in_this_warehouse(self):
        self.stock("IN", ago(200), self.cable, 9, warehouse=self.jeddah_store)
        self.stock("TRANSFER", ago(30), self.cable, 4, warehouse=self.jeddah_store, to=self.store)
        reading = self.read(self.cable)
        self.assertEqual(len(reading.days), 30)
        self.assertEqual({day.stock_at_end for day in reading.days}, {4})

    def test_a_product_that_was_never_here_has_no_history(self):
        reading = self.read(self.cable)
        self.assertEqual((reading.days, reading.stock_now), ((), 0))

    def test_only_posted_invoices_of_the_warehouse_are_demand(self):
        self.stock("IN", ago(60), self.cable, 50)
        self.stock("IN", ago(60), self.cable, 50, warehouse=self.jeddah_store)
        self.sell(ago(10), self.cable, 3)
        self.sell(ago(10), self.cable, "1.50")
        self.sell(ago(9), self.cable, 5, post=False)
        self.sell(ago(8), self.cable, 7, warehouse=self.jeddah_store)
        SalesService.cancel_invoice(self.sell(ago(7), self.cable, 9))
        self.stock("OUT", ago(6), self.cable, 2)
        self.stock("TRANSFER", ago(5), self.cable, 4, to=self.jeddah_store)
        self.assertEqual(self.sold(self.cable), {10: Decimal("4.50")})

    def test_the_stock_of_a_past_day_is_rebuilt_from_the_movements(self):
        self.stock("IN", ago(5), self.cable, 10)
        self.sell(ago(4), self.cable, 10)
        self.stock("IN", ago(2), self.cable, 6)
        self.stock("TRANSFER", ago(1), self.cable, 1, to=self.jeddah_store)
        self.assertEqual([day.stock_at_end for day in self.read(self.cable).days], [10, 0, 0, 6, 5])

    def test_what_is_dated_after_today_does_not_count_yet(self):
        self.stock("IN", TODAY + timedelta(days=3), self.fan, 100)
        self.sell(TODAY, self.fan, 1)
        self.assertEqual(self.read(self.fan).stock_now, 7)
        self.assertEqual(StockBalance.objects.get(warehouse=self.store, product=self.fan).quantity, 107)

    def test_a_stock_that_later_documents_push_below_zero_reads_as_nothing(self):
        """A purchase dated in the future can cover a sale dated today."""
        self.stock("IN", TODAY + timedelta(days=3), self.cable, 5)
        self.sell(TODAY, self.cable, 2)
        self.assertEqual(self.read(self.cable).stock_now, 0)

    def test_the_stock_of_a_period(self):
        got = stock_at_end_of_days(self.store, [self.heater.pk, self.cable.pk], ago(21), ago(19))
        self.assertEqual(got, {self.heater.pk: [3, 2, 2], self.cable.pk: [0, 0, 0]})

    def test_more_products_need_no_more_queries(self):
        products = list(Product.objects.filter(company=self.company).values_list("pk", flat=True))
        with self.assertNumQueries(4):
            read_history(self.store, products, TODAY)
