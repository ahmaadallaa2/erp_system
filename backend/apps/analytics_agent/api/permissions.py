from rest_framework.permissions import BasePermission

from apps.users.roles import ROLE_AI_ADMIN, ROLE_AI_USER, has_role


class IsAIUser(BasePermission):
    message = "The AIUser role is needed to ask questions."

    def has_permission(self, request, view):
        # Company admins pass every role check of the ERP (F-15).
        return has_role(request.user, ROLE_AI_USER)


class IsAIAdmin(BasePermission):
    message = "The AIAdmin role is needed to read traces."

    def has_permission(self, request, view):
        return has_role(request.user, ROLE_AI_ADMIN)
