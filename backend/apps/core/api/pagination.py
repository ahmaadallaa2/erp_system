from rest_framework.pagination import PageNumberPagination


class DefaultPagination(PageNumberPagination):
    """Pages of a list that grows without limit: `?page=2&page_size=50`."""

    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 100


class OptionalPagination(DefaultPagination):
    """Pages only when the request sends `page` or `page_size`.

    Lists that existed before pagination keep answering a plain array to the
    clients that still expect one.
    """

    def paginate_queryset(self, queryset, request, view=None):
        if not {self.page_query_param, self.page_size_query_param} & request.query_params.keys():
            return None
        return super().paginate_queryset(queryset, request, view)

    def get_paginated_response_schema(self, schema):
        return {"oneOf": [schema, super().get_paginated_response_schema(schema)]}
