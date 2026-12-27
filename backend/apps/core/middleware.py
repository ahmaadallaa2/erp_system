import threading

from django.utils.deprecation import MiddlewareMixin

_local = threading.local()


def get_current_user():
    """The user of the request that runs now, or None outside a request (a command, a test of a service)."""
    return getattr(getattr(_local, "request", None), "user", None)


class ThreadLocalMiddleware(MiddlewareMixin):
    """
    Lets a model know who changes it. It keeps the request and not its user: the API reads the token only after all
    middleware ran, so the user of an API request is not known yet when this runs.
    """

    def process_request(self, request):
        _local.request = request

    def process_response(self, request, response):
        _local.request = None
        return response

    def process_exception(self, request, exception):
        _local.request = None
